/**
 * The OAuth endpoints MCP clients call themselves: discovery (RFC 9728, RFC 8414), registration (RFC 7591), tokens and
 * revocation (RFC 7009). None of them looks at the Console's session cookie. The owner's part is /oauth/authorize.
 */

import { ApiError } from "../../common/api-error";
import { readJson, readText } from "../../http";
import { MCP_PATH } from "../endpoint";
import { MCP_SCOPES, mcpServerEnabled } from "../keys";
import { requestConsoleOrigin } from "../keys-http";
import { oauthAvailable } from "./authorize";
import { OAuthError, registerClient } from "./clients";
import { redeemCode, refreshTokens, revokeToken, type TokenSet } from "./grants";

export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource" + MCP_PATH;

function reply(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
}

function failure(error: unknown): Response {
  if (error instanceof OAuthError) return reply({ error: error.code, error_description: error.message }, error.status);
  if (error instanceof ApiError) return reply({ error: "invalid_request", error_description: "The request body can't be read." }, error.status);
  console.error("OMA OAuth request failed", error instanceof Error ? error.name : "Unknown error");
  return reply({ error: "server_error", error_description: "The request failed. Try again." }, 500);
}

/** While the MCP server is off, or its address can't carry OAuth, nothing is there to discover. */
function discovery(request: Request, document: (origin: string) => object): Response {
  const origin = requestConsoleOrigin(request);
  const response = mcpServerEnabled() && oauthAvailable(origin) ? reply(document(origin)) : reply({ error: "not_found" }, 404);
  response.headers.set("Access-Control-Allow-Origin", "*");
  return response;
}

export function protectedResourceMetadata(request: Request): Response {
  return discovery(request, (origin) => ({
    resource: origin + MCP_PATH, resource_name: "Open Marketing Agency", authorization_servers: [origin],
    scopes_supported: MCP_SCOPES, bearer_methods_supported: ["header"],
  }));
}

export function authorizationServerMetadata(request: Request): Response {
  return discovery(request, (origin) => ({
    issuer: origin,
    authorization_endpoint: origin + "/oauth/authorize",
    token_endpoint: origin + "/oauth/token",
    registration_endpoint: origin + "/oauth/register",
    revocation_endpoint: origin + "/oauth/revoke",
    scopes_supported: MCP_SCOPES,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    // Claude and ChatGPT use a metadata document only when "none" and the flag below are both here.
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  }));
}

/** New sign-ins and tokens wait while the server is off; existing connections stay for when it is on again. */
function requireOAuth(request: Request) {
  if (!mcpServerEnabled()) throw new OAuthError("temporarily_unavailable", "OMA's MCP server is turned off.", 503);
  if (!oauthAvailable(requestConsoleOrigin(request))) throw new OAuthError("invalid_request", "OAuth needs an HTTPS Console address.");
}

export async function registerResponse(request: Request): Promise<Response> {
  try {
    requireOAuth(request);
    const client = registerClient(await readJson(request, 32 * 1024));
    return reply({
      client_id: client.id, client_id_issued_at: Math.floor(client.createdAt / 1000), ...(client.name && { client_name: client.name }),
      redirect_uris: client.redirectUris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: "none", scope: MCP_SCOPES.join(" "),
    }, 201);
  } catch (error) {
    return failure(error);
  }
}

async function readForm(request: Request): Promise<(name: string) => string | undefined> {
  if (!/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new OAuthError("invalid_request", "Send the request as application/x-www-form-urlencoded.");
  }
  const form = new URLSearchParams(await readText(request, 16 * 1024));
  return (name) => {
    const values = form.getAll(name);
    if (values.length > 1) throw new OAuthError("invalid_request", `Send ${name} once.`);
    return values[0] || undefined;
  };
}

function required(field: (name: string) => string | undefined, name: string): string {
  const value = field(name);
  if (!value) throw new OAuthError("invalid_request", `Send ${name}.`);
  return value;
}

export async function tokenResponse(request: Request): Promise<Response> {
  try {
    requireOAuth(request);
    const field = await readForm(request);
    const grantType = required(field, "grant_type");
    const resource = field("resource")?.replace(/\/$/, "");
    let tokens: TokenSet;
    if (grantType === "authorization_code") {
      tokens = redeemCode({ code: required(field, "code"), clientId: required(field, "client_id"), redirectUri: field("redirect_uri"),
        verifier: required(field, "code_verifier"), resource });
    } else if (grantType === "refresh_token") {
      tokens = refreshTokens({ token: required(field, "refresh_token"), clientId: required(field, "client_id"), resource });
    } else throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
    return reply({
      access_token: tokens.accessToken, token_type: "Bearer", expires_in: tokens.expiresIn, refresh_token: tokens.refreshToken,
      // What the owner allowed, which can be less than the app asked for.
      scope: tokens.scopes.join(" "),
    });
  } catch (error) {
    return failure(error);
  }
}

/** Answers 200 for an unknown token too, so it says nothing about which tokens exist. */
export async function revokeResponse(request: Request): Promise<Response> {
  try {
    revokeToken(required(await readForm(request), "token"));
    return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error);
  }
}
