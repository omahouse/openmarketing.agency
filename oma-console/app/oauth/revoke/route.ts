/** An MCP client that signs out ends its connection (RFC 7009). */

import { revokeResponse } from "@/lib/server/mcp/oauth/http";

export function POST(request: Request) {
  return revokeResponse(request);
}
