import type { Metadata } from "next";
import { after } from "next/server";
import { Suspense } from "react";

import { changeCampaignRunAction } from "@/app/actions/workspace";
import { CampaignLibrary } from "@/components/campaign-library";
import { roleLabel } from "@/components/design-system";
import { Loading } from "@/components/ui";
import { campaignAgentIds, campaignLifecycleLabel } from "@/components/workspace-records";
import { requireUser } from "@/lib/dal";
import { agentRole } from "@/lib/onboarding-progress";
import { loadPublicationCalendar } from "@/lib/server/agent-publications";
import { loadAgentWorkspace, readCampaignKanbanStatus, readCampaignToolConnections } from "@/lib/server/agent-workspace";
import { startMissingDashboards } from "@/lib/server/analytics";
import { isProjectSetupComplete, readProjectSetup } from "@/lib/server/project-setup";
import { campaignChannels } from "@/lib/platform-look";
import "@/components/campaign-pages.css";
import "@/components/onboarding-banner.css";
import "@/components/workspace-document.css";
import "./campaigns.css";

export const metadata: Metadata = { title: "Campaigns" };

const day = 24 * 60 * 60 * 1000;

/**
 * What each campaign works with: every tool it uses, as its Tools tab lists them, and the platforms its posts from a
 * month ago to a month ahead went to that aren't among those tools.
 */
async function loadTools(ids: string[]) {
  const now = Date.now();
  const [calendar, tools] = await Promise.all([
    loadPublicationCalendar({ start: new Date(now - 30 * day).toISOString(), end: new Date(now + 30 * day).toISOString() })
      .catch(() => ({ publications: [] })),
    Promise.all(ids.map((id) => readCampaignToolConnections(id).then(
      ({ integrations }) => integrations?.map(({ id: tool, name, composio }) => ({ id: tool, name, composio })) ?? [], () => [],
    ))),
  ]);
  const published = new Map<string, string[]>();
  for (const { campaignId, platform } of calendar.publications) published.set(campaignId, [...published.get(campaignId) ?? [], platform]);
  return new Map(ids.map((id, index) => [id, {
    tools: tools[index], channels: campaignChannels(tools[index].map(({ id: tool }) => tool), published.get(id) ?? []),
  }]));
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<Loading label="Loading campaigns…" />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const user = await requireUser();
  const project = readProjectSetup(user.id);
  const { records, error } = await loadAgentWorkspace();
  // A started campaign's dashboard is designed as soon as its plan exists, before the owner opens Results.
  if (records) {
    const started = records.campaigns.filter((campaign) => campaign.installationState === "installed").map((campaign) => campaign.id);
    after(() => startMissingDashboards(user.id, started));
  }
  const toolsOf = records?.campaigns.length ? await loadTools(records.campaigns.map(({ id }) => id)) : undefined;
  const saved = records && await Promise.all(records.campaigns.map(async (campaign) => {
    const playbook = records.playbooks.find((item) => item.id === campaign.playbookId);
    const brand = records.brands.find((item) => item.id === playbook?.brandId);
    const agentIds = campaignAgentIds(records, campaign);
    // The crew as onboarding's plan shows it: the lead first, as "Team lead", then each role, such as "Outreach researcher".
    const team = [...agentIds.filter((id) => id === campaign.orchestrator), ...agentIds.filter((id) => id !== campaign.orchestrator)]
      .map((id) => id === campaign.orchestrator ? "Team lead" : roleLabel(agentRole(id)));
    return {
      id: campaign.id, name: campaign.name, description: campaign.description, notice: campaign.notice,
      status: campaignLifecycleLabel(campaign),
      installed: campaign.installationState === "installed",
      revision: campaign.configuration?.revision,
      blocked: Boolean(campaign.integrationConfigInvalid),
      kanban: await readCampaignKanbanStatus(campaign),
      agentCount: agentIds.length, team, ...toolsOf?.get(campaign.id), playbook: playbook && { id: playbook.id, name: playbook.name },
      brand: brand && { id: brand.id, name: brand.name },
    };
  }));
  return (
    <CampaignLibrary
      saved={saved}
      setup={isProjectSetupComplete(project) ? undefined : { needsRetry: project?.setup.status === "done" }}
      onboarding={project?.setup.status === "done" && isProjectSetupComplete(project)}
      error={error}
      changeRun={changeCampaignRunAction}
    />
  );
}
