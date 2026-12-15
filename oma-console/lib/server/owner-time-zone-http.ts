/** Reads and saves the owner's time zone. A save reaches the default agent and every campaign role at once. */

import { savedTimeZone, timeZoneUpdate, type TimeZoneUpdate } from "../time-zone";
import { workspaceRequest, WorkspaceRequestError } from "./agent-workspace";
import { ApiError } from "./common/api-error";
import { json, readJson, sameOriginPost } from "./http";

const PATH = "/workspace/agents/default/timezone";

function requestWorkspace(body?: TimeZoneUpdate) {
  return body ? workspaceRequest(PATH, body, "POST") : workspaceRequest(PATH);
}

export async function ownerTimeZoneResponse(request: Request, getOwner: () => Promise<{ id: string } | null>,
                                            send: typeof requestWorkspace = requestWorkspace) {
  if (!await getOwner()) return json({ error: "Sign in to see your time zone." }, 401);
  const update = request.method === "POST";
  if (update && !sameOriginPost(request)) return json({ error: "Change your time zone from Settings." }, 403);
  try {
    if (!update) return json(savedTimeZone.parse(await send()));
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      return json({ error: "Expected a JSON request." }, 415);
    }
    const parsed = timeZoneUpdate.safeParse(await readJson(request, 1024));
    if (!parsed.success) return json({ error: "Choose a time zone from the list." }, 422);
    return json(savedTimeZone.parse(await send(parsed.data)));
  } catch (error) {
    if (error instanceof ApiError) return json({ error: "Invalid request." }, error.status);
    if (error instanceof WorkspaceRequestError && [404, 409, 422, 503].includes(error.status)) {
      return json({ error: error.status === 404 ? "Update OMA to change your time zone here." : error.message }, error.status);
    }
    return json({ error: "Could not reach OMA. Try again in a moment." }, 503);
  }
}
