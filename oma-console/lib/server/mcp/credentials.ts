/** What an MCP client may present as its Bearer token: an API key, or an OAuth access token made for this endpoint. */

import { mcpKeyActive, verifyMcpApiKey, type McpPrincipal } from "./keys";
import { mcpGrantActive, verifyMcpAccessToken } from "./oauth/grants";

/** Resolve a presented token to its owner, or null. `resource` is this server's endpoint URL. */
export function verifyMcpCredential(token: string, resource: string): McpPrincipal | null {
  return verifyMcpApiKey(token) ?? verifyMcpAccessToken(token, resource);
}

/** Whether the key or OAuth connection behind an earlier call still works. */
export function mcpCredentialActive(credentialId: string, now = Date.now()): boolean {
  return mcpKeyActive(credentialId, now) || mcpGrantActive(credentialId, now);
}
