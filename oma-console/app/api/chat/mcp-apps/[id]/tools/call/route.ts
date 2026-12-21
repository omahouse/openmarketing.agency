/**
 * A tool call from an MCP App view, sent to the view's own server through oma-agent. A change answers 409
 * `confirmation_required` until the owner confirms it in the Console and the view's host retries with `confirmed`.
 */

import { json } from "@/lib/server/http";
import { callMcpAppTool } from "@/lib/server/mcp-apps";
import { appRoute } from "../../../respond";

export async function POST(request: Request, { params }: RouteContext<"/api/chat/mcp-apps/[id]/tools/call">) {
  const { id } = await params;
  return appRoute(request, async (body) => {
    const { status, body: answer } = await callMcpAppTool(id, body);
    return json(answer, status);
  });
}
