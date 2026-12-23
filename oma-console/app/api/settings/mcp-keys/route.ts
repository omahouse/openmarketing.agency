import { getSessionUser } from "@/lib/dal";
import { mcpKeysResponse } from "@/lib/server/mcp/keys-http";
import { aiClientsChanged, countChange } from "@/lib/server/settings-events";

async function handle(request: Request) {
  const connection = new URL(request.url).searchParams.has("connection");
  return countChange(request, (asked) => mcpKeysResponse(asked, getSessionUser),
    (body, method) => aiClientsChanged(body, method, connection));
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
