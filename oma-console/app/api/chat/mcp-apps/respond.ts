/** Shared checks for the chat's MCP App routes: a signed-in owner, and for POSTs a same-origin JSON request. */

import { getSessionUser } from "@/lib/dal";
import { AgentChatError } from "@/lib/server/agent-chat";
import { ApiError } from "@/lib/server/common/api-error";
import { json, readJson, sameOriginPost } from "@/lib/server/http";

/** Run `work` for a signed-in owner; a POST must come from the Console itself and carry JSON within `limit` bytes. */
export async function appRoute(request: Request, work: (body: unknown) => Promise<Response>, limit = 256 * 1024) {
  if (!await getSessionUser()) return json({ error: "Sign in to use apps in chat." }, 401);
  let body: unknown;
  if (request.method === "POST") {
    if (!sameOriginPost(request)) return json({ error: "Use apps in chat from the Console." }, 403);
    const type = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json") return json({ error: "App requests require JSON." }, 415);
    try {
      body = await readJson(request, limit);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.detail }, error.status);
      throw error;
    }
  }
  try {
    return await work(body);
  } catch (error) {
    if (error instanceof AgentChatError) return json({ error: error.message }, error.status);
    throw error;
  }
}
