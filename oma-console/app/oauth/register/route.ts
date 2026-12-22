/** An MCP client registers itself before it asks the owner for access (RFC 7591). */

import { registerResponse } from "@/lib/server/mcp/oauth/http";

export function POST(request: Request) {
  return registerResponse(request);
}
