/**
 * Where the `secret` widget posts what the owner typed (`/api/secrets/<id>`). The widget runs in the AI client's sandbox,
 * so requests come from another origin and carry no Console cookie: the request's one-time token authorizes them. Any
 * origin may ask, because nothing here depends on who the browser is signed in as.
 */

import { z } from "zod";

import { ApiError } from "../common/api-error";
import { json, keepAliveJson, readJson } from "../http";
import { mcpServerEnabled } from "./keys";
import { refreshConsole } from "./registry";
import { submitSecretForm } from "./secret-requests";

const submission = z.strictObject({
  token: z.string().min(1).max(128),
  values: z.record(z.string().max(128), z.string().max(8192)),
});

function crossOrigin(response: Response): Response {
  response.headers.set("Access-Control-Allow-Origin", "*");
  return response;
}

export function secretFormPreflight(): Response {
  return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
  } });
}

/** Lets the widget find out that the client allows it to reach Console before it asks for anything. */
export function secretFormReachable(): Response {
  return crossOrigin(json({ ok: true }));
}

export async function secretFormSubmit(request: Request, id: string): Promise<Response> {
  if (!mcpServerEnabled()) return crossOrigin(json({ error: "OMA’s MCP server is turned off." }, 403));
  let body: unknown;
  try {
    body = await readJson(request, 64 * 1024);
  } catch (error) {
    if (error instanceof ApiError) return crossOrigin(json({ error: "Couldn’t read the form. Try again." }, error.status));
    throw error;
  }
  const parsed = submission.safeParse(body);
  if (!parsed.success) return crossOrigin(json({ error: "Check what you entered and try again." }, 422));
  // Some saves apply the change on the host first, which can outlast a proxy's idle limit.
  return crossOrigin(keepAliveJson(async () => {
    const { error, refresh } = await submitSecretForm(id, parsed.data.token, parsed.data.values);
    if (refresh) refreshConsole(...refresh);
    return error ? json({ error }, 422) : json({ saved: true });
  }, "Couldn’t save this. Check that OMA is running and try again."));
}
