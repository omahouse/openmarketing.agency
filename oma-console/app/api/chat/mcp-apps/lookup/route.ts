/** Which tool calls in a saved chat have an MCP App view, so history shows them as the live chat did. */

import { json } from "@/lib/server/http";
import { lookupMcpApps } from "@/lib/server/mcp-apps";
import { appRoute } from "../respond";

export async function POST(request: Request) {
  return appRoute(request, async (body) => json(await lookupMcpApps(body)), 32 * 1024);
}
