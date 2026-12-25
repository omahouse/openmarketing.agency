/** Shows a saved campaign: its Overview first, then its plan, the owner's instructions, results, agents and setup. */

"use client";

import { useActionState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { changeCampaignRunAction, syncCampaignToolsAction, updateAppLoginAction } from "@/app/actions/workspace";
import { campaignKind, campaignWord } from "@/app/onboarding/campaign-look";
import { AppLoginSettings } from "@/components/app-login";
import { useChatScope } from "@/components/ask-oma";
import { CampaignAgentSync, CampaignPlanEditor } from "@/components/campaign-editors";
import { CampaignProgress } from "@/components/campaign-progress";
import { CampaignModeSettings } from "@/components/campaign-mode-settings";
import { CampaignSettings } from "@/components/campaign-settings";
import { CampaignTools } from "@/components/campaign-tools";
import { CampaignWork } from "@/components/campaign-work";
import { ToolsChip } from "@/components/campaign-tool-sync";
import type { HarborTone } from "@/components/design-system";
import { WorkspaceAnalytics } from "@/components/workspace-analytics";
import { campaignLifecycleLabel } from "@/components/workspace-records";
import { CampaignToolsContext, useCampaignToolsState } from "@/lib/use-campaign-tools-state";
import { parseTaskGroup } from "@/lib/campaign-task-groups";
import type { CampaignKanbanStatus, CampaignToolConnections, SavedCampaign } from "@/lib/server/agent-workspace";

// The URL names stay as they were, so links the agent builds (?view=overview for the plan) keep working.
const views = ["progress", "overview", "instructions", "analytics", "assets", "agents", "tools", "settings", "activity", "tasks"] as const;
type View = typeof views[number];

const tabs: { label: string; view: View; also?: View[] }[] = [
  { label: "Overview", view: "progress", also: ["activity", "tasks"] },
  { label: "Plan", view: "overview" },
  { label: "Instructions", view: "instructions" },
  { label: "Results", view: "analytics" },
  { label: "Assets", view: "assets" },
  { label: "Agents", view: "agents" },
  { label: "Setup", view: "tools", also: ["settings"] },
];

export function CampaignDetail({
  campaign,
  kanban,
  overview,
  dashboard,
  agents,
  instructions,
  assets,
  assetCount,
  agentNames,
  tone,
  waiting,
  tools,
  hostKeys = false,
}: {
  campaign: SavedCampaign;
  kanban: CampaignKanbanStatus;
  /** The plan, shown on the Plan tab. */
  overview: ReactNode;
  /** The Overview tab: what's waiting for the reviewer and the agents' activity. */
  dashboard: ReactNode;
  agents: ReactNode;
  /** The Instructions tab: the owner's standing instructions, read only while the tab is open. */
  instructions?: ReactNode;
  /** The Assets tab: what the agents made for this campaign, read only while the tab is open. */
  assets?: ReactNode;
  /** How many assets the campaign has, shown on the Assets tab; unknown when they couldn't be listed. */
  assetCount?: number;
  agentNames: Record<string, string>;
  /** The campaign's colour, the same as its card on Campaigns. */
  tone: HarborTone;
  /** How many drafts wait for approval, shown on the Overview tab. */
  waiting: number;
  /** The page's check of the campaign's tools, which the campaign's shared tools state starts from. */
  tools?: CampaignToolConnections;
  /** The hosting service supplies the model, so a campaign that uses it has no model to choose. */
  hostKeys?: boolean;
}) {
  const query = useSearchParams();
  const router = useRouter();
  const { id: campaignId, lifecycleState } = campaign;

  useEffect(() => {
    if (lifecycleState !== "pausing") return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function checkPause() {
      if (!controller.signal.aborted) {
        try {
          if (!document.hidden) {
            const response = await fetch(`/api/campaigns/${campaignId}/lifecycle`, {
              signal: controller.signal, cache: "no-store",
            });
            if (response.ok) {
              const { state } = await response.json();
              if (!controller.signal.aborted && (state === "paused" || state === "resumed")) router.refresh();
            }
          }
        } catch {
          // The workspace may be temporarily unreachable while the VM restarts.
        } finally {
          if (!controller.signal.aborted) timer = setTimeout(() => void checkPause(), 4000);
        }
      }
    }
    void checkPause();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [campaignId, lifecycleState, router]);

  const requestedView = query.get("view");
  const view: View = requestedView === "deploy" || requestedView === "mcp" ? "settings"
    : views.find((id) => id === requestedView)
      ?? (requestedView === "team" || query.has("agent") ? "tools" : "progress");
  // `?view=tasks&status=done` opens the task list on one group, such as from the Overview's tally.
  const taskFilter = view === "tasks" ? parseTaskGroup(query.get("status")) : undefined;
  const path = "/campaigns/" + campaign.id;
  const [runResult, runAction, runPending] = useActionState(changeCampaignRunAction.bind(null, campaign.id), {});
  const installed = campaign.installationState === "installed";
  const deploymentState = campaignLifecycleLabel(campaign);
  const running = deploymentState === "Running";
  const pausing = deploymentState === "Pausing…";
  const { configuration, name, description } = campaign;
  // Its word ("Social") names its kind on the line above its name.
  const word = campaignWord(name, description);
  const kind = campaignKind(word);
  // The chat beside the page is this campaign's: it names it over its box.
  useChatScope(name);
  // The server checks the selected sources at start; a legacy MCP record may no longer be active.
  const blocked = Boolean(campaign.integrationConfigInvalid);
  // One check of the campaign's tools for every tab, which also syncs saved tool changes while the campaign is open.
  const toolsState = useCampaignToolsState({ campaign, initial: tools, busy: runPending || pausing || blocked, sync: syncCampaignToolsAction });
  // Starting or resuming needs every tool connected; the server checks too, this says so before the click.
  const toolsMissing = !running && toolsState.missing.length > 0;
  const runBlocked = blocked || toolsMissing;
  const runLabel = running ? "Pause" : installed ? "Resume" : "Start";

  function viewLink(nextView: View) {
    const params = new URLSearchParams(query.toString());
    params.set("view", nextView);
    params.delete("agent");
    return { href: path + "?" + params.toString(), prefetch: false, scroll: false };
  }

  return (
    <CampaignToolsContext.Provider value={toolsState}>
    <div className="cmp-page campaign-detail" data-tint={tone}>
      {/* As drawn: back, the breadcrumb, then the run button at the far end. */}
      <header className="cmp-topbar">
        <nav className="cmp-crumb" aria-label="Breadcrumb">
          <Link className="cmp-back" href="/campaigns" aria-label="Back to Campaigns"><ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /></Link>
          <Link href="/campaigns">Campaigns</Link> <span aria-hidden="true">/</span> <strong className="cmp-crumb-name">{name}</strong>
        </nav>
        <ToolsChip tools={toolsState} href={viewLink("tools").href} />
        {configuration && (!running && runBlocked && !pausing && view !== "tools" ? (
          <Link className="cmp-run" {...viewLink("tools")}>
            {blocked ? "Set up required tools" : `Connect tools to ${installed ? "resume" : "start"}`}
          </Link>
        ) : (
          <form action={runAction} className="cmp-run-form">
            <input type="hidden" name="revision" value={configuration.revision} />
            <input type="hidden" name="state" value={running ? "paused" : "resumed"} />
            <button type="submit" className="cmp-run" disabled={runPending || pausing || (!running && runBlocked)}>
              {runPending ? (running ? "Pausing…" : "Starting…") : pausing ? "Pausing…" : runLabel}
            </button>
          </form>
        ))}
      </header>
      <div className="cmp-top">
        <div className="cmp-title">
          <p className="cmp-kind">
            <i aria-hidden="true" />{kind ?? word}
            {/* Running goes without saying; any other state is worth a word. */}
            {!running && <span className="cmp-status" data-state={deploymentState}>{deploymentState}</span>}
          </p>
          <h1>{name}</h1>
          {description && <p className="cmp-sub">{description}</p>}
        </div>
        {runResult.error && !runPending && <p className="cmp-problem" role="alert">{runResult.error}</p>}
        <nav className="cmp-tabs" aria-label="Campaign sections">
          {tabs.map(({ label, view: id, also }) => {
            const current = view === id || Boolean(also?.includes(view));
            return (
              <Link key={id} {...viewLink(id)} className="cmp-tab" aria-current={current ? "page" : undefined}>
                {label}
                {id === "progress" && waiting > 0 && <span className="cmp-badge" aria-label={`${waiting} need you`}>{waiting}</span>}
                {id === "assets" && Boolean(assetCount) && <span className="cmp-badge" aria-label={`${assetCount} made`}>{assetCount}</span>}
              </Link>
            );
          })}
        </nav>
      </div>

      {view === "progress" && dashboard}
      {(view === "activity" || view === "tasks") && <>
        <Link className="cmp-link" {...viewLink("progress")}>Back to Overview</Link>
        {/* Keyed by the group, so a link to another group opens on it. */}
        <CampaignProgress key={taskFilter ?? "all"} campaign={campaign.id} agents={agentNames} kanban={kanban} group={taskFilter} />
      </>}
      {view === "overview" && <>
        {configuration
          ? <CampaignPlanEditor campaign={campaign} revision={configuration.revision}>
            {overview}
          </CampaignPlanEditor>
          : overview}
      </>}
      {view === "instructions" && <div className="set-page">{instructions}</div>}
      {/* Results: what it changed, from the connected tools, as the design leads with it; then what OMA did, from its own records. */}
      {view === "analytics" && <>
        <WorkspaceAnalytics key={campaign.id} id={campaign.id} />
        <CampaignWork key={"work:" + campaign.id} campaign={campaign.id} />
      </>}
      {view === "assets" && assets}
      {view === "agents" && <>
        {agents}
        {configuration && !query.get("agent") && <CampaignAgentSync campaignId={campaign.id} revision={configuration.revision} />}
      </>}
      {(view === "tools" || view === "settings") && (
        <div className="set-page set-cards">
          <header className="set-page-head">
            <h2>Setup</h2>
            <p>The tools, model and publishing rules this campaign runs with.</p>
          </header>
          <CampaignTools key={campaign.id} campaign={campaign} disabled={pausing || runPending || blocked} />
          {campaign.appLogin && <AppLoginSettings campaignId={campaign.id} login={campaign.appLogin} update={updateAppLoginAction} />}
          {configuration ? <>
            {!(hostKeys && !configuration.provider && !configuration.modelId && !configuration.baseUrl) && <CampaignSettings key={configuration.mode ?? "approve"} campaignId={campaign.id} configuration={configuration}
              firstStart={!installed} canStart={!runBlocked && !runPending} running={running} />}
            <CampaignModeSettings campaignId={campaign.id} configuration={configuration} installed={installed} running={running} />
          </> : <p className="cmp-problem">Campaign settings are unavailable. Check the agent workspace and reload.</p>}
        </div>
      )}
    </div>
    </CampaignToolsContext.Provider>
  );
}
