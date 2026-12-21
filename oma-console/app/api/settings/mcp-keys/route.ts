import { getSessionUser } from "@/lib/dal";
import { mcpKeysResponse } from "@/lib/server/mcp/keys-http";

async function handle(request: Request) {
  return mcpKeysResponse(request, getSessionUser);
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
