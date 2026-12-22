/**
 * Requests for the owner to enter secrets (keys, tokens, passwords) in Console on behalf of an MCP client. The client
 * gets a link to `/secrets/<id>`; the signed-in owner types the secrets there, and the request's own save step sends
 * them where Console's form would. The client only ever reads the request's status and its non-secret result.
 *
 * In a client with MCP Apps, the `secret` widget shows the same fields in the chat and posts them straight to Console with
 * the request's token (`secret-form-http.ts`). The token can only submit this one request; it reads nothing back.
 *
 * A request belongs to one owner, works once and expires; the secrets themselves are never kept in it. State is in
 * memory (on `globalThis`, which Next.js's separate server bundles share): the Console is a single process, and after a
 * restart the client asks for a new link.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { mcpCredentialActive } from "./credentials";

export type SecretField = {
  name: string;
  label: string;
  /** Where the secret is sent, so the owner can tell a link that would send it somewhere they don't expect. */
  destination: string;
  hint?: string;
  maxLength: number;
  /** A pasted file, such as a JSON key. */
  multiline?: boolean;
  /** Kept exactly as typed: a password may start or end with a space. */
  verbatim?: boolean;
};

export type RefreshPath = string | [string, "page" | "layout"];
export type SecretSave = { result?: unknown; error?: string };
type SecretAsk = {
  title: string;
  fields: SecretField[];
  /** Console pages the save changes. */
  refresh: RefreshPath[];
  /** Saves the secrets. `error` is shown to the owner; `result` goes to the client, so it must hold no secret. */
  save(values: Record<string, string>): Promise<SecretSave>;
};
type SecretRequest = SecretAsk & {
  id: string; userId: string; token: string; state: "pending" | "saving" | "saved"; expiresAt: number; result?: unknown;
  /** The MCP key or OAuth connection that last opened the form; the token works only while that does. */
  openedBy?: string;
};

export type SecretRequestStatus = "pending" | "saving" | "saved" | "expired";
export type SecretRequestView = {
  id: string; status: SecretRequestStatus; expiresAt: string; title: string; fields: SecretField[]; result?: unknown;
};

export const SECRET_REQUEST_TTL_MS = 10 * 60_000;
/** Finished requests stay readable this long, so a client still polling learns how they ended. */
const RETAIN_MS = 60 * 60_000;
const MAX_REQUESTS = 50;

const processScope = globalThis as typeof globalThis & { omaSecretRequests?: Map<string, SecretRequest> };
const requests = (): Map<string, SecretRequest> => processScope.omaSecretRequests ??= new Map<string, SecretRequest>();

function statusOf(request: SecretRequest, now: number): SecretRequestStatus {
  return request.state === "pending" && now >= request.expiresAt ? "expired" : request.state;
}

function view(request: SecretRequest, now: number): SecretRequestView {
  const { id, title, fields, result } = request;
  return { id, status: statusOf(request, now), expiresAt: new Date(request.expiresAt).toISOString(), title, fields, result };
}

export function createSecretRequest(userId: string, ask: SecretAsk, now = Date.now()): SecretRequestView {
  const all = requests();
  for (const [id, request] of all) if (now >= request.expiresAt + RETAIN_MS) all.delete(id);
  // The map is in creation order, so the oldest request makes room.
  while (all.size >= MAX_REQUESTS) all.delete(all.keys().next().value!);
  const id = randomBytes(24).toString("base64url");
  const request: SecretRequest = { ...ask, id, userId, token: randomBytes(32).toString("base64url"), state: "pending", expiresAt: now + SECRET_REQUEST_TTL_MS };
  all.set(id, request);
  return view(request, now);
}

/** The owner's request, or undefined when it is unknown, forgotten or someone else's. */
export function readSecretRequest(userId: string, id: string, now = Date.now()): SecretRequestView | undefined {
  const request = requests().get(id);
  return request?.userId === userId ? view(request, now) : undefined;
}

/** The token the owner's widget, opened with MCP key `keyId`, submits a pending request with. */
export function secretFormToken(userId: string, id: string, keyId: string, now = Date.now()): string | undefined {
  const request = requests().get(id);
  if (request?.userId !== userId || statusOf(request, now) !== "pending") return undefined;
  request.openedBy = keyId;
  return request.token;
}

/** Submit from the widget: the token stands in for the owner's Console sign-in, for this request only. */
export async function submitSecretForm(id: string, token: string, values: Record<string, string>, now = Date.now()) {
  const request = requests().get(id);
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!request || !timingSafeEqual(digest(token), digest(request.token))
    || !request.openedBy || !mcpCredentialActive(request.openedBy, now)) {
    return { error: "This form has expired. Ask your AI client for a new one." };
  }
  return submitSecretRequest(request.userId, id, values, now);
}

/** Save what the owner entered. A failed save leaves the link usable until it expires. */
export async function submitSecretRequest(
  userId: string, id: string, values: Record<string, string>, now = Date.now(),
): Promise<{ error?: string; refresh?: RefreshPath[] }> {
  const request = requests().get(id);
  if (!request || request.userId !== userId || statusOf(request, now) === "expired") {
    return { error: "This link has expired. Ask your AI client for a new one." };
  }
  if (request.state === "saved") return { error: "This link was already used. Ask your AI client for a new one." };
  if (request.state === "saving") return { error: "This is already being saved." };
  const entered: Record<string, string> = Object.fromEntries(request.fields.map(({ name, verbatim }) => {
    const value = values[name] ?? "";
    return [name, verbatim ? value : value.trim()];
  }));
  for (const { name, label, maxLength } of request.fields) {
    if (!entered[name]) return { error: `Enter the ${label}.` };
    if (entered[name].length > maxLength) return { error: `The ${label} is too long.` };
  }

  // Claimed before the first await, so a double submit can't save twice.
  request.state = "saving";
  let saved = false;
  try {
    const { result, error } = await request.save(entered);
    if (error) return { error, refresh: request.refresh };
    request.result = result;
    saved = true;
    return { refresh: request.refresh };
  } finally {
    request.state = saved ? "saved" : "pending";
  }
}

export function resetSecretRequests() {
  requests().clear();
}
