/**
 * Checks what an app asks for before the owner sees it, and builds the addresses that send the owner back to the app.
 * Problems are shown on the page rather than redirected: any app can register, so a redirect nobody clicked would let a
 * link to this Console land on someone else's site.
 */

import { MCP_PATH } from "../endpoint";
import { MCP_SCOPES, mcpServerEnabled, type McpScope } from "../keys";
import { findClient, isLoopbackHost, redirectUriRegistered, type OAuthClient } from "./clients";

const AUTHORIZE_PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;
export type AuthorizeParams = Partial<Record<(typeof AUTHORIZE_PARAMS)[number], string>>;

export type ConnectionRequest = {
  client: OAuthClient;
  /** Whom the owner gives access to, as far as OMA can tell: a site, or null for an app on their own computer, which could be any. */
  site: string | null;
  /** The site the owner goes back to; null for an app on their own computer. */
  returnHost: string | null;
  redirectUri: string; codeChallenge: string; scopes: McpScope[]; state?: string; resource: string;
};
export type AuthorizeCheck = { ok: true; request: ConnectionRequest } | { ok: false; message: string; returnTo?: string };

/** OAuth needs https, except for a Console on the owner's own computer. Keys still work over plain http. */
export function oauthAvailable(origin: string): boolean {
  const url = URL.parse(origin);
  return Boolean(url && (url.protocol === "https:" || isLoopbackHost(url.hostname)));
}

/** The known parameters, or null when one is repeated or oversized. */
export function authorizeParams(input: Record<string, unknown>): AuthorizeParams | null {
  const params: AuthorizeParams = {};
  for (const name of AUTHORIZE_PARAMS) {
    const value = input[name];
    if (value === undefined) continue;
    if (typeof value !== "string" || value.length > 4096) return null;
    params[name] = value;
  }
  return params;
}

/** The scopes OMA knows from a space-separated list. None asked for means full access; the owner can still allow less. */
function requestedScopes(scope: string | undefined): McpScope[] {
  const asked = scope?.split(" ").filter(Boolean) ?? [];
  if (!asked.length || asked.includes("oma:write")) return [...MCP_SCOPES];
  return MCP_SCOPES.filter((known) => asked.includes(known));
}

/** Where the app gets its answer. `iss` tells an app that talks to several servers which one answered (RFC 9207). */
function returnAddress(redirectUri: string, origin: string, answer: Record<string, string | undefined>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries({ ...answer, iss: origin })) if (value !== undefined) url.searchParams.set(name, value);
  return url.href;
}

/** How the connection is listed: the app's own name with what OMA knows about it. */
export function connectionName({ client, site }: ConnectionRequest): string {
  const place = site ?? "on this computer";
  return client.name ? `${client.name} (${place})` : site ?? "An app on this computer";
}

export function approvedAddress(request: ConnectionRequest, origin: string, code: string): string {
  return returnAddress(request.redirectUri, origin, { code, state: request.state });
}

export function deniedAddress(request: ConnectionRequest, origin: string): string {
  return returnAddress(request.redirectUri, origin, { error: "access_denied", state: request.state });
}

/** Call only for the signed-in owner: it may fetch the app's metadata document. */
export async function checkAuthorize(params: AuthorizeParams | null, origin: string, find: (id: string) => Promise<OAuthClient | null> = findClient): Promise<AuthorizeCheck> {
  const refused = (message: string): AuthorizeCheck => ({ ok: false, message });
  if (!mcpServerEnabled()) return refused("OMA’s MCP server is turned off. Turn it on in Settings → AI clients, then connect again.");
  if (!oauthAvailable(origin)) return refused("Signing in from an app needs an HTTPS Console address. Set one up under Settings → Hosting, or use an API key.");
  if (!params?.client_id || !params.redirect_uri) return refused("The link from the app is incomplete. Start again from the app.");
  const client = await find(params.client_id);
  if (!client) return refused("OMA doesn’t know this app or couldn’t read its details. Remove the connection in the app and add it again.");
  if (!redirectUriRegistered(client, params.redirect_uri)) return refused("The app asked to return to an address it hasn’t registered, so OMA stopped here.");

  // From here the app's address is known to be its own, so the page can offer the way back with the reason.
  const { redirect_uri: redirectUri, state } = params;
  const failed = (error: string, message: string): AuthorizeCheck =>
    ({ ok: false, message, returnTo: returnAddress(redirectUri, origin, { error, error_description: message, state }) });
  if (params.response_type !== "code") return failed("unsupported_response_type", "The app asked for a kind of sign-in OMA does not support.");
  if (params.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(params.code_challenge ?? "")) {
    return failed("invalid_request", "The app did not protect this sign-in with PKCE (S256).");
  }
  const resource = origin + MCP_PATH;
  if (params.resource !== undefined && URL.parse(params.resource)?.href.replace(/\/$/, "") !== resource) {
    return failed("invalid_target", "The app asked for access to a different server.");
  }
  const scopes = requestedScopes(params.scope);
  if (!scopes.length) return failed("invalid_scope", "The app asked for access OMA does not have.");

  const back = new URL(redirectUri);
  const returnHost = isLoopbackHost(back.hostname) ? null : back.host;
  return { ok: true, request: {
    client, site: returnHost && (client.host ?? returnHost), returnHost,
    redirectUri, codeChallenge: params.code_challenge!, scopes, state, resource,
  } };
}
