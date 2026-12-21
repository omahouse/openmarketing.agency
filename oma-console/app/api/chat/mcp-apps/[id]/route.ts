/** The MCP App view oma-agent kept for one tool call in the owner's chat: its HTML, policy, input and result. */

import { json } from "@/lib/server/http";
import { readMcpApp } from "@/lib/server/mcp-apps";
import { appRoute } from "../respond";

export async function GET(request: Request, { params }: RouteContext<"/api/chat/mcp-apps/[id]">) {
  const { id } = await params;
  return appRoute(request, async () => json(await readMcpApp(id)));
}
