/**
 * OMA's MCP server: one stateless Streamable HTTP endpoint at `/mcp` that exposes every Console feature as a
 * tool to clients holding an OMA MCP API key. Each request builds a server with only the tools the key's
 * scopes allow, so a read-only key never sees write tools.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ZodError } from "zod";

import { AgentChatError } from "../agent-chat";
import { WorkspaceRequestError } from "../agent-workspace";
import { ApiError } from "../common/api-error";
import { consoleOrigin, UI_EXTENSION, UI_MIME_TYPE, widgetHtml, widgetResourceMeta, widgetSource, widgetUri, type WidgetName } from "./apps";
import { captureServerEvent } from "../product-analytics";
import { verifyMcpCredential } from "./credentials";
import { MCP_SCOPES, mcpServerEnabled, type McpPrincipal } from "./keys";
import { mcpEndpointUrl, requestConsoleOrigin } from "./keys-http";
import { oauthAvailable } from "./oauth/authorize";
import { RESOURCE_METADATA_PATH } from "./oauth/http";
import { McpToolError, ToolResultWithImages, type ConsoleTool, type ToolContext } from "./registry";
import { allTools } from "./tools";

const INSTRUCTIONS = `Open Marketing Agency (OMA) runs marketing campaigns with a team of AI agents.
These tools do everything the OMA Console does: read and steer campaigns, chat with OMA's agent, review and
approve publications, answer blocked tasks, and edit brand, plan and settings. Start with list_campaigns or
read_home; ids come from those results. Writes are checked exactly as in Console, including revisions:
read the record first and pass the revision you read.`;

const PRIVATE_HEADERS = { "Cache-Control": "private, no-store" };

/** Calls per key or OAuth connection per minute. Generous for agents, but bounds a leaked key's blast radius. */
const RATE_LIMIT = 300;
const RATE_WINDOW_MS = 60_000;
const calls = new Map<string, number[]>();

function rateLimited(credentialId: string, now = Date.now()): boolean {
  const recent = (calls.get(credentialId) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    calls.set(credentialId, recent);
    return true;
  }
  recent.push(now);
  calls.set(credentialId, recent);
  return false;
}

export function resetMcpRateLimits() {
  calls.clear();
}

function plain(status: number, body: unknown, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...PRIVATE_HEADERS, ...headers } });
}

function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}) {
  return plain(status, { jsonrpc: "2.0", error: { code: -32000, message }, id: null }, headers);
}

function loopback(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".localhost");
}

/**
 * DNS-rebinding guard from the MCP transport spec: a browser page on another site must not reach the
 * endpoint. Non-browser clients send no Origin and pass; an Origin must be this Console or loopback.
 */
export function allowedOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const parsed = URL.parse(origin);
  if (!parsed) return false;
  if (loopback(parsed.hostname)) return true;
  const url = new URL(request.url);
  const host = request.headers.get("host");
  const candidates = [url.origin, host && `${url.protocol}//${host}`, URL.parse(process.env.OMA_APP_URL ?? "")?.origin];
  return candidates.includes(parsed.origin);
}

function bearer(request: Request): string | undefined {
  return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
}

/** The 401 also starts OAuth: a client that can sign in follows `resource_metadata`. */
function unauthorized(request: Request, message: string) {
  const origin = requestConsoleOrigin(request);
  // Header values must be Latin-1; the readable message goes in the body.
  const challenge = 'Bearer realm="OMA MCP", error="invalid_token", error_description="Send a valid OMA MCP API key or access token"';
  return jsonRpcError(401, message, {
    "WWW-Authenticate": challenge + (oauthAvailable(origin) ? `, resource_metadata="${origin}${RESOURCE_METADATA_PATH}", scope="${MCP_SCOPES.join(" ")}"` : ""),
  });
}

function text(value: unknown): string {
  if (value === undefined || value === null) return "Done.";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

/** Map a failure to a tool error the model can read. Unexpected errors keep their details out of the reply. */
export function toolFailure(error: unknown): CallToolResult {
  let message: string;
  if (error instanceof McpToolError) message = error.message + (error.details ? `\n${JSON.stringify(error.details)}` : "");
  else if (error instanceof WorkspaceRequestError) message = error.message + (error.code ? ` (${error.code})` : "");
  else if (error instanceof AgentChatError) message = error.message;
  else if (error instanceof ApiError) message = typeof error.detail === "string" ? error.detail : JSON.stringify(error.detail);
  else if (error instanceof ZodError) message = "Invalid input: " + error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
  else if (error && typeof error === "object" && String((error as { digest?: unknown }).digest ?? "").startsWith("NEXT_REDIRECT")) {
    message = "This step needs the Console in a browser.";
  } else {
    console.error("OMA MCP tool failed", error instanceof Error ? error.name : "Unknown error");
    message = "The tool failed. Check that OMA is running and try again.";
  }
  return { isError: true, content: [{ type: "text", text: message }] };
}

export function toolsFor(principal: McpPrincipal, tools: ConsoleTool[] = allTools()): ConsoleTool[] {
  return tools.filter((tool) => tool.access === "read" ? principal.scopes.includes("oma:read") : principal.scopes.includes("oma:write"));
}

/** The stack release baked into the Console image as OMA_VERSION; "dev" when the Console runs from a checkout. */
export function mcpServerVersion(env: NodeJS.ProcessEnv = process.env): string {
  return env.OMA_VERSION?.trim() || "dev";
}

/** `structuredContent` must be an object: an array becomes `{ items }`, a lone value `{ value }`. */
export function structuredResult(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) return { items: value };
  if (typeof value === "object") return value as Record<string, unknown>;
  return { value };
}

/** A tool's `_meta.ui` for MCP Apps hosts: its widget and who may call it. */
function toolUiMeta(tool: ConsoleTool): Record<string, unknown> | undefined {
  const ui = {
    ...(tool.app && { resourceUri: widgetUri(tool.app) }),
    ...(tool.appVisibility && { visibility: [...tool.appVisibility] }),
  };
  return Object.keys(ui).length ? { ui } : undefined;
}

/**
 * Serve each widget the key's tools use as a `ui://oma/<widget>` resource. The page is built per request, so it knows
 * whether this key may write and hides write buttons when it may not.
 */
function registerWidgets(server: McpServer, principal: McpPrincipal, tools: ConsoleTool[], requestOrigin?: string) {
  const used = [...new Set(tools.flatMap((tool) => tool.app ? [tool.app] : []))] as WidgetName[];
  for (const name of used) {
    const uri = widgetUri(name);
    const { title, description } = widgetSource(name);
    server.registerResource(`oma-${name}-widget`, uri, { title, description, mimeType: UI_MIME_TYPE }, async () => {
      // The secret form must reach Console even when OMA_APP_URL is unset, at the address its links use.
      const origin = name === "secret" ? requestOrigin ?? consoleOrigin() : consoleOrigin();
      const config = { canWrite: principal.scopes.includes("oma:write"), consoleOrigin: origin, version: mcpServerVersion() };
      return { contents: [{ uri, mimeType: UI_MIME_TYPE, text: widgetHtml(name, config), _meta: widgetResourceMeta(name, config) }] };
    });
  }
}

/** `gone` aborts when the client leaves: a tool that only reads then stops, while one that changes something finishes. */
export function buildMcpServer(principal: McpPrincipal, tools: ConsoleTool[] = allTools(), origin?: string, gone?: AbortSignal): McpServer {
  // The server is stateless, so it can't tailor tools/list to the client's MCP Apps capability: `_meta.ui` and
  // `structuredContent` are always sent, and clients without MCP Apps ignore them and read the text content.
  const server = new McpServer({ name: "oma", title: "Open Marketing Agency", version: mcpServerVersion() },
    { instructions: INSTRUCTIONS, capabilities: { tools: { listChanged: false }, extensions: { [UI_EXTENSION]: { mimeTypes: [UI_MIME_TYPE] } } } });
  const visible = toolsFor(principal, tools);
  registerWidgets(server, principal, visible, origin);
  for (const tool of visible) {
    const meta = toolUiMeta(tool);
    server.registerTool(tool.name, {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input,
      annotations: {
        title: tool.title,
        readOnlyHint: tool.access === "read",
        destructiveHint: tool.access === "write" ? Boolean(tool.destructive) : false,
        idempotentHint: tool.access === "read" || Boolean(tool.idempotent),
        openWorldHint: Boolean(tool.openWorld),
      },
      ...(meta && { _meta: meta }),
    }, async (input: unknown, extra: { signal: AbortSignal }): Promise<CallToolResult> => {
      const signal = gone && tool.access === "read" ? AbortSignal.any([extra.signal, gone]) : extra.signal;
      const context: ToolContext = { principal, user: principal.user, signal, consoleOrigin: origin };
      const began = performance.now();
      const count = (outcome: "success" | "failure") => void captureServerEvent("mcp_tool_called",
        { tool: tool.name, access: tool.access, outcome, duration_ms: Math.round(performance.now() - began) });
      try {
        const result = await tool.run(input as never, context);
        count("success");
        const structured = tool.app ? structuredResult(result instanceof ToolResultWithImages ? result.value : result) : undefined;
        const extra = structured ? { structuredContent: structured } : {};
        if (result instanceof ToolResultWithImages) {
          return { content: [{ type: "text", text: text(result.value) },
            ...result.images.map((image) => ({ type: "image" as const, data: image.data, mimeType: image.mimeType }))], ...extra };
        }
        return { content: [{ type: "text", text: text(result) }], ...extra };
      } catch (error) {
        count("failure");
        return toolFailure(error);
      }
    });
  }
  return server;
}

/** Answer one `/mcp` HTTP request. */
export async function handleMcpRequest(request: Request, tools?: ConsoleTool[]): Promise<Response> {
  if (!allowedOrigin(request)) return jsonRpcError(403, "Requests from this origin are not allowed.");
  // Checked before the key so a turned-off server says nothing about which keys are valid.
  if (!mcpServerEnabled()) {
    return jsonRpcError(403, "OMA's MCP server is turned off. The owner can turn it on in Console under Settings → AI clients, or with oma mcp enable.");
  }
  const token = bearer(request);
  if (!token) return unauthorized(request, "Sign in with OAuth, or send an OMA MCP API key as a Bearer token. Create one in Console under Settings → AI clients.");
  const principal = verifyMcpCredential(token, mcpEndpointUrl(request));
  if (!principal) return unauthorized(request, "This OMA MCP API key or access token is invalid, expired or revoked.");
  if (request.method !== "POST") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return jsonRpcError(405, "Method not allowed.", { Allow: "POST" });
  }
  if (rateLimited(principal.credentialId)) return jsonRpcError(429, "Too many requests. Wait a minute and try again.", { "Retry-After": "60" });

  const server = buildMcpServer(principal, tools, requestConsoleOrigin(request), request.signal);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request, {
      authInfo: { token: principal.credentialId, clientId: principal.credentialId, scopes: principal.scopes },
    });
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  } catch (error) {
    console.error("OMA MCP request failed", error instanceof Error ? error.name : "Unknown error");
    await server.close().catch(() => {});
    return jsonRpcError(500, "Internal Server Error");
  }
}
