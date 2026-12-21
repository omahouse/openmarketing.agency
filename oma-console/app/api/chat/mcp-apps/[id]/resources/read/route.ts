/** A resource read from an MCP App view, limited by oma-agent to the view's own server. */

import { json } from "@/lib/server/http";
import { readMcpAppResource } from "@/lib/server/mcp-apps";
import { appRoute } from "../../../respond";

export async function POST(request: Request, { params }: RouteContext<"/api/chat/mcp-apps/[id]/resources/read">) {
  const { id } = await params;
  return appRoute(request, async (body) => {
    const { status, body: answer } = await readMcpAppResource(id, body);
    return json(answer, status);
  }, 8 * 1024);
}
