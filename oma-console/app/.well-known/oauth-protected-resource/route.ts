/** Tells MCP clients which server signs people in to OMA's MCP endpoint (RFC 9728). */

import { connection } from "next/server";

import { protectedResourceMetadata } from "@/lib/server/mcp/oauth/http";

export async function GET(request: Request) {
  await connection();
  return protectedResourceMetadata(request);
}
