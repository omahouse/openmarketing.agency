/** Third setup screen: a chat that takes the owner from the finished plan to their first running campaign. */

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { Sea } from "@/components/design-system";
import { requireUser } from "@/lib/dal";
import { currentStep } from "@/lib/first-campaign";
import { agentStatus } from "@/lib/server/agent-chat";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { readCampaignInstructions, refreshCampaignToolConnections, workspaceId, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { loadChatHistory } from "@/lib/server/chat-history";
import { readFirstCampaign, screenVersion } from "@/lib/server/first-campaign";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";

import { GuideView } from "./guide-view";
import "./guide.css";

export const metadata: Metadata = { title: "Your first campaign" };

type Search = Promise<{ campaign?: string | string[] }>;

/** How far the sea's horizon sits above the bottom of the screen, in design pixels. */
const horizon = 36;

async function Setup({ searchParams }: { searchParams: Search }) {
  const user = await requireUser();
  requireAgentSetup(user.id);
  const project = readProjectSetup(user.id);
  if (!isProjectSetupComplete(project) || project?.setup.status !== "done") redirect("/onboarding");
  const query = await searchParams;
  let read;
  try {
    read = await readFirstCampaign(user.id, workspaceId.safeParse(query.campaign).data);
  } catch (error) {
    // The research screen explains a lost connection and keeps checking.
    if (error instanceof WorkspaceRequestError) redirect("/onboarding/progress");
    throw error;
  }
  if ("next" in read) redirect(read.next);
  const { screen, records } = read;
  const { guide, campaign } = screen;
  const step = currentStep(guide);
  const [status, history, tools, instructions] = await Promise.all([
    agentStatus("default"),
    loadChatHistory(user.id, undefined, guide.chat),
    // Its tools are known once it is installed; before that, the connect step offers the apps its play always uses. That
    // step asks Composio afresh: the owner may be signing in to one of them just when the plan arrives.
    campaign && !campaign.running && (campaign.setup === "installed" || step === "connect")
      ? refreshCampaignToolConnections(campaign.id, step === "connect").catch(() => undefined) : undefined,
    // Read at every step, so the saved instructions are there when their step opens.
    campaign ? readCampaignInstructions(campaign.id).catch(() => undefined) : undefined,
  ]);
  const record = records.campaigns.find(({ id }) => id === campaign?.id);
  const configuration = record?.configuration;
  return (
    <GuideView key={guide.chat} screen={screen} version={screenVersion(screen)} status={status} history={history}
      tools={tools} appLogin={record?.appLogin} revision={configuration?.revision}
      badges={configuration?.asksBadges ? { mode: configuration.mode ?? "approve", chosen: configuration.badges ?? null } : undefined}
      instructions={instructions && { text: instructions.text, maxLength: instructions.maxLength }} />
  );
}

export default function PlanPage({ searchParams }: { searchParams: Search }) {
  return (
    <div className="fc-page">
      <Sea horizon={horizon} calm />
      <Suspense fallback={<div className="fc-wait" role="status"><span className="sr-only">Opening your campaigns…</span></div>}>
        <Setup searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
