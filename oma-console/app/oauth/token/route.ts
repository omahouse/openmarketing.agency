/** An MCP client exchanges a code or refresh token for its next tokens. */

import { tokenResponse } from "@/lib/server/mcp/oauth/http";

export function POST(request: Request) {
  return tokenResponse(request);
}
