/** One publication's words and media, for the calendar's opened card, which the calendar itself only counts. */

import { getSessionUser } from "@/lib/dal";
import { readCampaignPublication } from "@/lib/server/agent-publications";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";

const headers = { "Cache-Control": "private, no-store" };
type Context = RouteContext<"/api/campaigns/[id]/publications/[publicationId]">;

export async function GET(_request: Request, context: Context) {
  if (!await getSessionUser()) return Response.json({ error: "Sign in to see the publication." }, { status: 401, headers });
  const { id, publicationId } = await context.params;
  try {
    const item = await readCampaignPublication(id, publicationId);
    if (!item) return Response.json({ error: "Publication not found." }, { status: 404, headers });
    return Response.json({ revision: item.revision, text: item.content.text, media: item.content.media }, { headers });
  } catch (error) {
    if (!(error instanceof WorkspaceRequestError)) throw error;
    return Response.json({ error: error.message }, { status: error.status, headers });
  }
}
