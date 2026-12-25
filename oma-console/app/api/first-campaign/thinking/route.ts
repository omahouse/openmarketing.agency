/**
 * What OMA thinks and looks at while it writes the plan of the campaign a person picked, for the setup chat to show as it
 * happens. `after` is the cursor of the answer before, so only what is new comes back.
 */

import { getSessionUser } from "@/lib/dal";
import { workspaceId, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { readCampaignThinking, thinkingCursor } from "@/lib/server/onboarding-progress";
import { readProjectSetup } from "@/lib/server/project-setup";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to set up a campaign." }, { status: 401, headers });
  if (readProjectSetup(user.id)?.setup.status !== "done") {
    return Response.json({ error: "Project setup hasn’t started." }, { status: 404, headers });
  }
  const query = new URL(request.url).searchParams;
  const campaign = workspaceId.safeParse(query.get("campaign"));
  const after = thinkingCursor.optional().safeParse(query.get("after") ?? undefined);
  if (!campaign.success || !after.success) return Response.json({ error: "Reload the page and try again." }, { status: 400, headers });
  try {
    return Response.json(await readCampaignThinking(campaign.data, after.data), { headers });
  } catch (error) {
    if (!(error instanceof WorkspaceRequestError)) throw error;
    return Response.json({ error: error.message }, { status: error.status >= 500 ? 503 : error.status, headers });
  }
}
