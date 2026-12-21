/**
 * Model context MCP App views kept with `ui/update-model-context` travels at the end of the owner's next chat message,
 * after a marker line, as one JSON object the agent reads. The transcript hides that block and says which apps it
 * came from.
 */

import type { McpAppModelContext } from "./mcp-app-host";

const marker = "[OMA_MCP_APP_CONTEXT_V1]";
const lead = "\n\n" + marker + "\n";

export type AppContextEntry = { server: string; tool: string; context: McpAppModelContext };

/** Text blocks only: pictures and other media are not part of a text message. */
function textOnly(context: McpAppModelContext) {
  const content = context.content?.filter((block): block is { type: "text"; text: string } =>
    !!block && typeof block === "object" && "type" in block && block.type === "text" && "text" in block && typeof block.text === "string");
  return {
    ...(content?.length ? { content: content.map(({ text }) => ({ type: "text", text })) } : {}),
    ...(context.structuredContent ? { structuredContent: context.structuredContent } : {}),
  };
}

/**
 * The message with the apps' context after it, within `limit` characters. Apps whose context does not fit are left
 * out, the newest kept first; with none left the message goes as it is.
 */
export function withAppContext(text: string, entries: readonly AppContextEntry[], limit: number) {
  const apps: Array<{ server: string; tool: string } & ReturnType<typeof textOnly>> = [];
  let block = "";
  for (const { server, tool, context } of [...entries].reverse()) {
    const entry = { server, tool, ...textOnly(context) };
    if (!entry.content && !entry.structuredContent) continue;
    const next = lead + JSON.stringify({ apps: [entry, ...apps] });
    if (text.length + next.length > limit) continue;
    apps.unshift(entry);
    block = next;
  }
  return text + block;
}

/** A sent message's own words, and the tools whose app context it carried. */
export function splitAppContext(text: string): { text: string; apps: string[] } {
  const at = text.lastIndexOf(lead);
  if (at < 0) return { text, apps: [] };
  try {
    const parsed: unknown = JSON.parse(text.slice(at + lead.length));
    if (!parsed || typeof parsed !== "object" || !("apps" in parsed) || !Array.isArray(parsed.apps)) return { text, apps: [] };
    const apps = parsed.apps.map((app: unknown) => app && typeof app === "object" && "tool" in app && typeof app.tool === "string" ? app.tool : "")
      .filter(Boolean);
    return { text: text.slice(0, at), apps };
  } catch {
    return { text, apps: [] };
  }
}
