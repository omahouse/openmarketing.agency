/**
 * Tells the setup chat whether anything moved since it was drawn, such as a campaign's plan that is ready now, so an
 * open screen can follow without reading the whole chat again.
 */

import { getSessionUser } from "@/lib/dal";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { readFirstCampaign, screenVersion } from "@/lib/server/first-campaign";
import { readProjectSetup } from "@/lib/server/project-setup";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to set up a campaign." }, { status: 401, headers });
  if (readProjectSetup(user.id)?.setup.status !== "done") {
    return Response.json({ error: "Project setup hasn’t started." }, { status: 404, headers });
  }
  try {
    const read = await readFirstCampaign(user.id);
    return Response.json({ version: "next" in read ? read.next : screenVersion(read.screen) }, { headers });
  } catch (error) {
    if (!(error instanceof WorkspaceRequestError)) throw error;
    return Response.json({ error: error.message }, { status: error.status >= 500 ? 503 : error.status, headers });
  }
}
