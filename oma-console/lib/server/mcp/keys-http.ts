/** The owner's OMA MCP API keys and OAuth connections, for the API keys page and Settings → AI clients. Never served to MCP clients. */

import { ApiError } from "../common/api-error";
import { json, readJson, sameOriginPost } from "../http";
import { createMcpApiKey, listMcpApiKeys, McpKeyError, mcpServerEnabled, revokeMcpApiKey, setMcpServerEnabled } from "./keys";
import { MCP_PATH } from "./endpoint";
import { oauthAvailable } from "./oauth/authorize";
import { listMcpGrants, revokeMcpGrant } from "./oauth/grants";

type Owner = { id: string } | null;

/** The configured public Console origin, else the origin this request reached. */
export function requestConsoleOrigin(request: { url: string; headers: Pick<Headers, "get"> }): string {
  const configured = URL.parse(process.env.OMA_APP_URL ?? "")?.origin;
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(/:$/, "");
  return configured ?? (host ? `${proto}://${host}` : url.origin);
}

/** Where MCP clients connect. */
export function mcpEndpointUrl(request: Request): string {
  return requestConsoleOrigin(request) + MCP_PATH;
}

export async function mcpKeysResponse(request: Request, getOwner: () => Promise<Owner>): Promise<Response> {
  const owner = await getOwner();
  if (!owner) return json({ error: "Sign in to manage AI client keys." }, 401);
  if (request.method === "GET") {
    return json({
      enabled: mcpServerEnabled(), endpoint: mcpEndpointUrl(request), keys: listMcpApiKeys(owner.id),
      oauth: oauthAvailable(requestConsoleOrigin(request)), connections: listMcpGrants(owner.id),
    });
  }
  if (!sameOriginPost(request)) return json({ error: "Manage AI client keys from Settings." }, 403);
  try {
    if (request.method === "PUT") {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return json({ error: "Expected a JSON request." }, 415);
      const body = await readJson(request, 256) as { enabled?: unknown } | null;
      if (typeof body?.enabled !== "boolean") return json({ error: "Send enabled: true or false." }, 422);
      return json({ enabled: setMcpServerEnabled(body.enabled) });
    }
    if (request.method === "POST") {
      if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return json({ error: "Expected a JSON request." }, 415);
      const body = await readJson(request, 2048) as { name?: unknown; scopes?: unknown; expiresInDays?: unknown } | null;
      // The password may have changed while the body arrived, which ended this session and revoked every key.
      if ((await getOwner())?.id !== owner.id) return json({ error: "Sign in to manage AI client keys." }, 401);
      const { key, record } = createMcpApiKey(owner.id, body ?? {});
      return json({ key, record, endpoint: mcpEndpointUrl(request) }, 201);
    }
    if (request.method === "DELETE") {
      const query = new URL(request.url).searchParams;
      const connection = query.get("connection");
      if (connection !== null) {
        if (!revokeMcpGrant(owner.id, connection)) return json({ error: "This app was not found or is already disconnected." }, 404);
        return json({ revoked: connection });
      }
      const id = query.get("id") ?? "";
      if (!/^[a-z0-9]{16}$/.test(id) || !revokeMcpApiKey(owner.id, id)) return json({ error: "This key was not found or is already revoked." }, 404);
      return json({ revoked: id });
    }
    return json({ error: "Method not allowed." }, 405);
  } catch (error) {
    if (error instanceof McpKeyError) return json({ error: error.message }, 422);
    if (error instanceof ApiError) return json({ error: "Invalid request." }, error.status);
    throw error;
  }
}
