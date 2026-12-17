/** Where the real screen of the publisher's browser is, while a publication waits on a person's step. */

import { getSessionUser } from "@/lib/dal";
import { readLiveScreen } from "@/lib/server/agent-live-browser";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";

const headers = { "Cache-Control": "private, no-store" };
type Context = RouteContext<"/api/campaigns/[id]/publications/[publicationId]/browser/screen">;

export async function GET(_request: Request, context: Context) {
  if (!await getSessionUser()) return Response.json({ error: "Sign in to see the browser." }, { status: 401, headers });
  const { id, publicationId } = await context.params;
  try {
    return Response.json(await readLiveScreen(id, publicationId), { headers });
  } catch (error) {
    const status = error instanceof WorkspaceRequestError ? error.status : 503;
    const message = error instanceof WorkspaceRequestError ? error.message : "Couldn’t reach the publisher’s browser.";
    return Response.json({ error: message }, { status, headers });
  }
}
