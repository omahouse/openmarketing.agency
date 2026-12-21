/** OMA's MCP endpoint: every Console feature as a tool for clients that hold an OMA MCP API key. */

import { connection } from "next/server";

import { handleMcpRequest } from "@/lib/server/mcp/server";

async function handle(request: Request) {
  // Key checks read the database and the clock on the incoming request.
  await connection();
  return handleMcpRequest(request);
}

export { handle as GET, handle as POST, handle as DELETE };
