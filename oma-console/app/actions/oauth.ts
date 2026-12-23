"use server";

import { redirect } from "next/navigation";

import { me } from "@/lib/backend";
import { requireAccessToken, requireUser } from "@/lib/dal";
import { approvedAddress, authorizeParams, checkAuthorize, connectionName, deniedAddress, type AuthorizeParams } from "@/lib/server/mcp/oauth/authorize";
import { createCode } from "@/lib/server/mcp/oauth/grants";
import { pageConsoleOrigin } from "@/lib/server/mcp/oauth/page";
import { captureServerEvent } from "@/lib/server/product-analytics";

export type ConnectState = { error?: string; returnTo?: string };

/** The signed-in owner allows or refuses an app's request. Everything the page showed is checked again here. */
export async function answerConnectionAction(asked: AuthorizeParams, _previous: ConnectState, form: FormData): Promise<ConnectState> {
  await requireUser();
  const origin = await pageConsoleOrigin();
  const check = await checkAuthorize(authorizeParams(Object(asked)), origin);
  if (!check.ok) return { error: check.message };
  if (form.get("answer") !== "allow") return { returnTo: deniedAddress(check.request, origin) };

  // Reading the app's details can take a moment; a password changed meanwhile ended this session and every connection.
  const owner = await me(await requireAccessToken());
  if (!owner.ok) redirect("/login");
  const { client, redirectUri, codeChallenge, resource } = check.request;
  const scopes = form.get("access") === "full" ? check.request.scopes : check.request.scopes.filter((scope) => scope === "oma:read");
  const code = createCode({
    userId: owner.data.id, clientId: client.id, clientName: connectionName(check.request), redirectUri, codeChallenge, scopes, resource,
  });
  void captureServerEvent("mcp_connection_approved", { can_write: scopes.includes("oma:write") });
  return { returnTo: approvedAddress(check.request, origin, code) };
}
