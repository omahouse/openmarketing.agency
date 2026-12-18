/** A publisher card's open tab for a person's step (no listing yet): a picture to look at, and their clicks and typing. */

import { getSessionUser } from "@/lib/dal";
import { actInLiveBrowser, readLiveBrowser } from "@/lib/server/agent-live-browser";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { sameOriginPost } from "@/lib/server/http";

const headers = { "Cache-Control": "private, no-store" };
type Context = RouteContext<"/api/campaigns/[id]/tasks/[taskId]/browser">;

function failure(error: unknown) {
  const status = error instanceof WorkspaceRequestError ? error.status : 503;
  const message = error instanceof WorkspaceRequestError ? error.message : "Couldn’t reach the publisher’s browser.";
  return Response.json({ error: message }, { status, headers });
}

export async function GET(_request: Request, context: Context) {
  if (!await getSessionUser()) return Response.json({ error: "Sign in to see the browser." }, { status: 401, headers });
  const { id, taskId } = await context.params;
  try {
    return Response.json(await readLiveBrowser(id, taskId), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request, context: Context) {
  if (!sameOriginPost(request)) return Response.json({ error: "Use the browser from the Console." }, { status: 403, headers });
  if (!await getSessionUser()) return Response.json({ error: "Sign in to use the browser." }, { status: 401, headers });
  const { id, taskId } = await context.params;
  let action: unknown;
  try {
    action = await request.json();
  } catch {
    return Response.json({ error: "Send a click, text, key or scroll." }, { status: 422, headers });
  }
  try {
    return Response.json(await actInLiveBrowser(id, taskId, action), { headers });
  } catch (error) {
    return failure(error);
  }
}
