/** Tells MCP clients how to sign in to OMA with OAuth (RFC 8414). */

import { connection } from "next/server";

import { authorizationServerMetadata } from "@/lib/server/mcp/oauth/http";

export async function GET(request: Request) {
  await connection();
  return authorizationServerMetadata(request);
}
