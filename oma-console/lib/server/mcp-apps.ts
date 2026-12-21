/**
 * The Console's proxy for MCP App views oma-agent keeps per tool call (`GET /v1/mcp-apps/{id}`, `lookup`,
 * `{id}/tools/call`, `{id}/resources/read`). The browser only names a tool call ID; the agent decides which server the
 * call reaches and whether it needs the owner's confirmation.
 */

import { z } from "zod";

import { mcpAppId, type McpAppRecord } from "../mcp-app-host";
import { AgentChatError, requestAgentApps } from "./agent-chat";

export const maxLookupIds = 200;
const htmlLimit = 1024 * 1024;

const id = z.string().regex(mcpAppId);
const domains = z.array(z.string().max(512)).max(64).optional().catch(undefined);
const record = z.object({
  version: z.literal(1),
  toolCallId: id,
  server: z.string().min(1).max(128),
  tool: z.string().min(1).max(128),
  resourceUri: z.string().startsWith("ui://").max(2048),
  html: z.string().min(1).max(htmlLimit),
  csp: z.object({ connectDomains: domains, resourceDomains: domains, frameDomains: domains, baseUriDomains: domains })
    .nullish().catch(null),
  permissions: z.record(z.string(), z.unknown()).nullish().catch(null),
  prefersBorder: z.boolean().nullish().catch(null),
  toolInput: z.record(z.string(), z.unknown()).nullish().catch(null),
  toolResult: z.record(z.string(), z.unknown()).nullish().catch(null),
});
const lookupInput = z.object({ ids: z.array(id).max(maxLookupIds) });
const lookupAnswer = z.object({ ids: z.array(z.string()) });
const toolCall = z.object({
  name: z.string().min(1).max(128).regex(/^[^\u0000-\u001f]+$/),
  arguments: z.record(z.string(), z.unknown()).optional(),
  confirmed: z.boolean().optional(),
}).strict();
const resourceRead = z.object({ uri: z.string().min(1).max(2048) }).strict();

function appPath(toolCallId: unknown) {
  const parsed = id.safeParse(toolCallId);
  if (!parsed.success) throw new AgentChatError(404, "This app view is no longer available.");
  return "/" + encodeURIComponent(parsed.data);
}

/** The kept view for one tool call, as the iframe host needs it. */
export async function readMcpApp(toolCallId: unknown): Promise<McpAppRecord> {
  const path = appPath(toolCallId);
  const { status, payload } = await requestAgentApps(path);
  if (status === 404 || status === 405 || status === 501) throw new AgentChatError(404, "This app view is no longer available.");
  if (status !== 200) throw new AgentChatError(502, `oma-agent couldn’t read this app view (HTTP ${status}).`);
  const parsed = record.safeParse(payload);
  if (!parsed.success || "/" + encodeURIComponent(parsed.data.toolCallId) !== path) {
    throw new AgentChatError(502, "oma-agent returned an invalid app view.");
  }
  const app = parsed.data;
  return {
    toolCallId: app.toolCallId, server: app.server, tool: app.tool, resourceUri: app.resourceUri, html: app.html,
    csp: app.csp ?? null, permissions: app.permissions ?? null, prefersBorder: app.prefersBorder ?? null,
    toolInput: app.toolInput ?? {}, toolResult: app.toolResult ?? { content: [] },
  };
}

/** Which of these tool calls have a kept view. An agent without app records has none. */
export async function lookupMcpApps(input: unknown): Promise<{ ids: string[] }> {
  const parsed = lookupInput.safeParse(input);
  if (!parsed.success) throw new AgentChatError(422, `Name up to ${maxLookupIds} valid tool call IDs.`);
  const asked = new Set(parsed.data.ids);
  if (!asked.size) return { ids: [] };
  const { status, payload } = await requestAgentApps("/lookup", { body: { ids: [...asked] } });
  if ([404, 405, 501].includes(status)) return { ids: [] };
  const answer = lookupAnswer.safeParse(payload);
  if (status !== 200 || !answer.success) throw new AgentChatError(502, "oma-agent couldn’t look up app views.");
  return { ids: [...new Set(answer.data.ids.filter((item) => asked.has(item)))] };
}

/** One app-initiated call answered with the agent's status and JSON, so the bridge can map refusals itself. */
type AppAnswer = { status: number; body: unknown };

function relay({ status, payload }: { status: number; payload: unknown }, what: string): AppAnswer {
  if ([200, 403, 404, 409].includes(status) && payload && typeof payload === "object") return { status, body: payload };
  if (status === 422 || status === 400) return { status: 422, body: { error: `oma-agent refused this ${what}.` } };
  return { status: 502, body: { error: `oma-agent couldn’t complete this ${what} (HTTP ${status}).` } };
}

export async function callMcpAppTool(toolCallId: unknown, input: unknown): Promise<AppAnswer> {
  const path = appPath(toolCallId);
  const parsed = toolCall.safeParse(input);
  if (!parsed.success) throw new AgentChatError(422, "Name a tool and give its arguments as an object.");
  const { name, arguments: args, confirmed } = parsed.data;
  // Tool calls can run as long as the agent lets them; the agent applies its own limit.
  return relay(await requestAgentApps(path + "/tools/call", {
    body: { name, arguments: args ?? {}, ...(confirmed ? { confirmed: true } : {}) }, timeout: 120_000,
  }), "tool call");
}

export async function readMcpAppResource(toolCallId: unknown, input: unknown): Promise<AppAnswer> {
  const path = appPath(toolCallId);
  const parsed = resourceRead.safeParse(input);
  if (!parsed.success) throw new AgentChatError(422, "Name the resource URI to read.");
  return relay(await requestAgentApps(path + "/resources/read", { body: { uri: parsed.data.uri }, timeout: 30_000 }), "resource read");
}
