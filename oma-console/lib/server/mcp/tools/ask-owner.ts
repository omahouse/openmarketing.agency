/**
 * How a tool gets a secret. Secrets never travel through MCP: a tool argument reaches the AI client's model provider,
 * the client's transcripts and every other tool in that chat. A tool takes the settings around the secret and answers
 * with a Console link where the owner enters it, which the `secret` widget (`app: "secret"`) also shows as a form in the
 * chat; `check_secret_request` follows either.
 */

import { WorkspaceRequestError } from "../../agent-workspace";
import { ApiError } from "../../common/api-error";
import { consoleOrigin } from "../apps";
import { McpToolError, type ToolContext } from "../registry";
import { secretRequestPath } from "../../../secret-links";
import { createSecretRequest, type RefreshPath, type SecretField } from "../secret-requests";

/** The Console address this client's owner opens, without a trailing slash. */
export const ownerOrigin = (context: ToolContext) => context.consoleOrigin ?? consoleOrigin() ?? "";

/** The failure's own copy when it was written for people; anything else stays out of the page. */
function saveError(error: unknown): string {
  if (error instanceof McpToolError || error instanceof WorkspaceRequestError || error instanceof ApiError) return error.message;
  console.error("OMA secret request failed", error instanceof Error ? error.name : "Unknown error");
  return "Couldn’t save this. Check that OMA is running and try again.";
}

/**
 * Ask the owner for `fields`. `save` runs when they submit, throws copy the owner can act on, and resolves with what the
 * client may see. Check everything that isn't secret before calling this, so the client hears about mistakes, not the owner.
 */
export function askOwner(context: ToolContext, ask: {
  title: string; fields: SecretField[]; refresh?: RefreshPath[];
  save(values: Record<string, string>, context: ToolContext): Promise<unknown>;
}) {
  const request = createSecretRequest(context.user.id, {
    title: ask.title, fields: ask.fields, refresh: ask.refresh ?? [],
    save: async (values) => {
      try {
        // The tool call ended long ago, so its abort signal must not reach the save. Errors are read here because the page
        // runs in another server bundle, where `instanceof` doesn't recognise this bundle's classes.
        return { result: await ask.save(values, { ...context, signal: new AbortController().signal }) };
      } catch (error) {
        return { error: saveError(error) };
      }
    },
  });
  return {
    status: "needs_owner" as const,
    request_id: request.id,
    url: ownerOrigin(context) + secretRequestPath(request.id),
    asks_for: request.fields.map(({ label }) => label),
    expires_at: request.expiresAt,
    next_step: "Nothing is saved yet. The owner enters the secret in the form shown with this result, if your client shows one, or on this "
      + "Console link, so always give them the link too. Then call check_secret_request until it is saved. Never ask for a secret in a message.",
  };
}

/** A secret sent as an argument anyway: say how to ask for it instead. */
export function secretInArguments(what: string, how: string): McpToolError {
  return new McpToolError(`OMA doesn't take ${what} over MCP, so it never passes through this chat. ${how}`,
    { status: 422, code: "secret_in_console" });
}

/** The http(s) address a secret would be sent to, as the owner should see it. */
export function destinationUrl(value: string): string {
  const url = URL.parse(value.trim());
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
    throw new McpToolError("Enter a full web address that starts with https://, without a username or password in it.", { status: 422 });
  }
  return url.href;
}
