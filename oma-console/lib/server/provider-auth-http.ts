/** Relays model-provider catalog reads, device sign-in and Claude sign-in for the installation owner; credentials stay on the agent. */

import type { z } from "zod";
import { claudeSignIn, claudeSignInRequest } from "@/lib/claude-sign-in";
import { providerAuthRequest, providerAuthStarted, providerAuthStatus } from "@/lib/provider-auth";
import type { ModelCatalog } from "../model-catalog";
import { loadModelCatalog, workspaceRequest, WorkspaceRequestError } from "./agent-workspace";
import { ApiError } from "./common/api-error";
import { json, readJson, sameOriginPost } from "./http";

type Owner = () => Promise<{ id: string } | null>;

type Send = (body: object) => Promise<unknown>;

const relayTo = (path: string): Send => (body) => workspaceRequest(path, body, "POST");

export function providerAuthResponse(request: Request, getOwner: Owner, send = relayTo("/workspace/agents/provider-auth")) {
  return signInResponse(request, getOwner, send, providerAuthRequest,
    ({ action }) => action === "start" ? providerAuthStarted : providerAuthStatus);
}

export function claudeSignInResponse(request: Request, getOwner: Owner, send = relayTo("/workspace/agents/claude-sign-in")) {
  return signInResponse(request, getOwner, send, claudeSignInRequest, () => claudeSignIn);
}

async function signInResponse<Body extends object>(request: Request, getOwner: Owner, send: Send,
  accepts: z.ZodType<Body>, returns: (body: Body) => z.ZodType) {
  if (!await getOwner()) return json({ error: "Sign in to connect a model provider." }, 401);
  if (!sameOriginPost(request)) return json({ error: "Connect model providers from the Console." }, 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return json({ error: "Expected a JSON request." }, 415);
  }
  try {
    const parsed = accepts.safeParse(await readJson(request, 1024));
    if (!parsed.success) return json({ error: "Invalid sign-in request." }, 422);
    const result = returns(parsed.data).safeParse(await send(parsed.data));
    if (!result.success) return json({ error: "The agent returned an invalid sign-in response." }, 502);
    return json(result.data);
  } catch (error) {
    if (error instanceof ApiError || error instanceof WorkspaceRequestError) return json({ error: error.message }, error.status);
    return json({ error: "Provider sign-in requires an updated, running OMA Agent." }, 503);
  }
}

export async function modelCatalogResponse(
  getOwner: Owner, load: (refresh: boolean) => Promise<ModelCatalog | undefined> = loadModelCatalog, refresh = false,
) {
  if (!await getOwner()) return json({ error: "Sign in to choose a model." }, 401);
  const catalog = await load(refresh);
  return catalog ? json(catalog) : json({ error: "The agent couldn’t list its providers. Check that it’s running." }, 503);
}
