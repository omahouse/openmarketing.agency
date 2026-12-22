/** Takes a secret typed into the MCP Apps form in an AI client's chat, straight from the form to Console. */

import { connection } from "next/server";

import { secretFormPreflight, secretFormReachable, secretFormSubmit } from "@/lib/server/mcp/secret-form-http";

export async function GET() {
  await connection();
  return secretFormReachable();
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return secretFormSubmit(request, (await params).id);
}

export async function OPTIONS() {
  await connection();
  return secretFormPreflight();
}
