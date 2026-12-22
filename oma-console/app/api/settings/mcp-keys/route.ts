import { getSessionUser } from "@/lib/dal";
import { mcpKeysResponse } from "@/lib/server/mcp/keys-http";
import { aiClientsChanged, countChange } from "@/lib/server/settings-events";

async function handle(request: Request) {
  return countChange(request, (asked) => mcpKeysResponse(asked, getSessionUser), aiClientsChanged);
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
