/**
 * MCP tools for campaigns: list, read, plan, settings, mode, instructions, agents, tools and integrations, lifecycle,
 * deploy, jobs, activity, progress, monitoring, work and analytics.
 *
 * Each tool calls the same `lib/server` functions as the Console's campaign server actions (`app/actions/workspace.ts`),
 * route handlers (`app/api/campaigns/**`) and pages, and repeats their thin orchestration: the agent-setup gate,
 * revision passing, CRLF normalisation and the same Console pages refreshed afterwards.
 */

import { z } from "zod";

import { analyticsDateRange } from "../../../analytics";
import { needsConnectStep, needsAppLogin, needsBadgeChoice, appLoginProblem, unconnectedTools } from "../../../campaign-tools-view";
import { listingAsk, publicationIssues, waitingForYou } from "../../../campaign-overview";
import { catalogError, takesApiKey } from "../../../model-catalog";
import { agentRole } from "../../../onboarding-progress";
import { campaignChannels } from "../../../platform-look";
import { campaignAgentIds, campaignLifecycleLabel } from "../../../../components/workspace-records";
import { listCampaignPublications, loadPublicationCalendar, type CampaignPublication } from "../../agent-publications";
import {
  addCampaignToolWithConnection, applyCampaignInstructions, campaignJobUpdate, campaignUpdate, changeCampaignRunState, loadAgentProfile,
  loadAgentWorkspace, loadModelCatalog, readCampaignInstructions, readCampaignKanbanStatus, readCampaignToolConnections, readInstructionsVersion,
  refreshCampaignToolConnections, requestComposioSignIn, saveCampaignConfiguration, saveCampaignInstructions,
  saveCampaignIntegrationConnection, saveCampaignJobSchedule, saveCampaignMode, saveCampaignPlan, searchCampaignIntegrations, startCampaignWhenReady,
  syncCampaignAgents, syncCampaignTools, undoCampaignInstructions, updateCampaignAppLogin, updateCampaignIntegrations,
  workspaceId, workspaceRequest, WorkspaceRequestError, type AgentWorkspace, type CampaignConfigurationResult, type SavedCampaign,
} from "../../agent-workspace";
import {
  generateAnalytics, prepareCampaignDashboard, queryAnalytics, queryLegacyAnalytics, readOrStartAnalytics, readSavedAnalytics, requireAnalyticsCampaign,
} from "../../analytics";
import { campaignActivityQuery, readCampaignActivity } from "../../campaign-activity";
import { readCampaignBlockers } from "../../campaign-blockers";
import { planMonitoring, readMonitoringPlan } from "../../campaign-monitoring";
import { readCampaignCollector, readCampaignObservations } from "../../campaign-observations";
import { campaignTaskId, readCampaignProgress, readCampaignTaskActivity } from "../../campaign-progress";
import { readCampaignWork } from "../../campaign-work";
import { ApiError } from "../../common/api-error";
import { isProjectSetupComplete, readProjectSetup } from "../../project-setup";
import { defineTool, McpToolError, refreshConsole, type ToolArea, type ToolContext } from "../registry";
import { askOwner, destinationUrl } from "./ask-owner";

const ACTIONS = "action:app/actions/workspace.ts#";

// ---------------------------------------------------------------------------------------------------------------------
// Shared inputs and helpers
// ---------------------------------------------------------------------------------------------------------------------

const campaignId = workspaceId.describe("Campaign id, from list_campaigns (for example `seo`).");
const campaignRevision = z.string().regex(/^[a-f0-9]{64}$/)
  .describe("The campaign's current revision: `configuration.revision` from read_campaign (or `revision` from list_campaigns). A stale one is refused; read again and retry.");
const integrationId = workspaceId.describe("Tool (integration) id, such as `discord`: `integrations[].id` from read_campaign_tools, or `results[].id` from search_campaign_integrations.");
const connectionId = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const integrationBinding = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("oma-managed").describe("A local app OMA runs, such as Ghost or WordPress."),
    instance_id: connectionId.describe("`deployments[].instance_id` from read_campaign_tools."),
    app_id: workspaceId.describe("`deployments[].app_id` from read_campaign_tools."),
    deployment_id: connectionId.describe("`deployments[].deployment_id` from read_campaign_tools."),
  }),
  z.object({ source: z.literal("composio").describe("The tool's Composio connection (sign in with request_composio_sign_in).") }),
  z.object({
    source: z.literal("external-mcp").describe("An approved external MCP endpoint."),
    endpoint_id: connectionId.describe("`external_endpoints[].id` from read_campaign_tools."),
  }),
]);

/** `requireAgentSetup` without its redirect: a key holder is told to finish setup in Console. */
async function requireSetup(context: ToolContext) {
  // Loaded on use: agent-setup is `server-only`, which plain Node scripts (the parity test) can't import.
  const { needsAgentSetup } = await import("../../agent-setup");
  if (needsAgentSetup(context.user.id)) {
    throw new McpToolError("Finish agent setup in Console (/agent-setup) before changing campaigns.", { code: "agent_setup_required" });
  }
}

/** What `refreshCampaign` in the workspace actions revalidates. */
function refreshCampaign(id: string) {
  if (workspaceId.safeParse(id).success) refreshConsole("/campaigns/" + id, "/campaigns");
}

/** `runCampaignAction`: the setup gate, the operation, then the campaign pages refreshed whatever happened. */
async function runCampaignChange(id: string, context: ToolContext, operation: () => Promise<CampaignConfigurationResult>) {
  await requireSetup(context);
  try {
    return campaignResult(await operation());
  } finally {
    refreshCampaign(id);
  }
}

/** A configuration result's `error` fails the tool, keeping what was confirmed (state, revision) in the details. */
function campaignResult(result: CampaignConfigurationResult) {
  if (result.error) {
    throw new McpToolError(result.error, Object.fromEntries(Object.entries({
      state: result.state, revision: result.configuration?.revision, deployed: result.deployed,
    }).filter(([, value]) => value !== undefined)));
  }
  return result;
}

/** Re-throw a workspace failure the route handler passes through; anything else becomes the route's own fallback copy. */
function routeFailure(error: unknown, fallback: string, known?: number[]): never {
  if (error instanceof McpToolError || error instanceof z.ZodError) throw error;
  if (error instanceof ApiError) throw new McpToolError(error.message, { status: error.status });
  if (error instanceof WorkspaceRequestError && (!known || known.includes(error.status))
    && !(error.status === 404 && error.message === "Unknown workspace request.")) throw error;
  throw new McpToolError(fallback);
}

async function loadRecords(): Promise<AgentWorkspace> {
  const { records, error } = await loadAgentWorkspace();
  if (error) throw new McpToolError(error);
  if (!records) throw new McpToolError("OMA's agent workspace isn't connected. Check that oma-agent is running.");
  return records;
}

function findCampaign(records: AgentWorkspace, id: string): SavedCampaign {
  const campaign = records.campaigns.find((item) => item.id === id);
  if (!campaign) throw new McpToolError("Campaign not found.", { status: 404 });
  return campaign;
}

/** The lead first, then each role: the crew as Console lists it. */
function team(records: AgentWorkspace, campaign: SavedCampaign) {
  const ids = campaignAgentIds(records, campaign);
  return [...ids.filter((id) => id === campaign.orchestrator), ...ids.filter((id) => id !== campaign.orchestrator)];
}

const day = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------------------------------
// Reading campaigns
// ---------------------------------------------------------------------------------------------------------------------

const listCampaigns = defineTool({
  name: "list_campaigns",
  title: "List campaigns",
  app: "campaigns",
  description: "List every saved campaign as the Console's Campaigns page shows it: id, name, status (Draft, Running, Paused, "
    + "Pausing…, Setup incomplete), revision, its team, tools, channels, task counts, playbook and brand. Start here: the "
    + "`id` and `revision` feed every other campaign tool.",
  access: "read",
  input: {},
  covers: ["page:app/(console)/(workspace)/campaigns/page.tsx"],
  run: async (_input, context) => {
    const project = readProjectSetup(context.user.id);
    const { records, error } = await loadAgentWorkspace();
    const setup = { complete: isProjectSetupComplete(project), onboardingDone: project?.setup.status === "done" };
    if (!records) return { campaigns: [], error: error ?? "OMA's agent workspace isn't connected.", setup };
    const ids = records.campaigns.map(({ id }) => id);
    const now = Date.now();
    const [calendar, tools] = await Promise.all([
      ids.length ? loadPublicationCalendar({ start: new Date(now - 30 * day).toISOString(), end: new Date(now + 30 * day).toISOString() })
        .catch(() => ({ publications: [] })) : { publications: [] },
      Promise.all(ids.map((id) => readCampaignToolConnections(id).then(
        ({ integrations }) => integrations?.map(({ id: tool, name, composio }) => ({ id: tool, name, composio })) ?? [], () => [],
      ))),
    ]);
    const published = Map.groupBy(calendar.publications, ({ campaignId: id }) => id);
    const campaigns = await Promise.all(records.campaigns.map(async (campaign, index) => {
      const playbook = records.playbooks.find((item) => item.id === campaign.playbookId);
      const brand = records.brands.find((item) => item.id === playbook?.brandId);
      const crew = team(records, campaign);
      return {
        id: campaign.id, name: campaign.name, description: campaign.description, notice: campaign.notice,
        status: campaignLifecycleLabel(campaign), installed: campaign.installationState === "installed",
        mode: campaign.mode ?? campaign.configuration?.mode, revision: campaign.configuration?.revision,
        blocked: Boolean(campaign.integrationConfigInvalid),
        kanban: await readCampaignKanbanStatus(campaign),
        agentCount: crew.length,
        team: crew.map((id) => id === campaign.orchestrator ? "Team lead" : agentRole(id)),
        tools: tools[index],
        channels: campaignChannels(tools[index].map(({ id }) => id), published.get(campaign.id) ?? []),
        playbook: playbook && { id: playbook.id, name: playbook.name },
        brand: brand && { id: brand.id, name: brand.name },
        awaitingApproval: campaign.state?.awaitingApproval,
      };
    }));
    return { campaigns, ...(error && { error }), setup };
  },
});

const readCampaign = defineTool({
  name: "read_campaign",
  title: "Read campaign",
  description: "Read one campaign as its Console page shows it: plan (goals, steps, revisions, learnings), status, mode and "
    + "model settings (with `configuration.revision`, the revision every campaign write needs), team and their scheduled "
    + "jobs, Done/Doing/Next, task counts, tasks blocked on the owner, drafts waiting for approval, tools still to connect, "
    + "the product sign-in and the badge choice. `connectStep` says what must be settled before a draft first starts "
    + "(the Console's connect step). Get `id` from list_campaigns.",
  access: "read",
  input: { id: campaignId },
  covers: [
    "page:app/(console)/(workspace)/campaigns/[id]/page.tsx",
    "page:app/(console)/(workspace)/campaigns/[id]/connect/page.tsx",
  ],
  run: async ({ id }) => {
    const records = await loadRecords();
    const campaign = findCampaign(records, id);
    const started = campaign.installationState === "installed";
    const [tools, kanban, blockers, published] = await Promise.all([
      // Read-only: the page's refresh may save a working Composio choice; refresh_campaign_tools does that explicitly.
      readCampaignToolConnections(id).catch(() => undefined),
      readCampaignKanbanStatus(campaign),
      readCampaignBlockers(campaign),
      listCampaignPublications(id, undefined, 50).then(
        ({ publications }): { items: CampaignPublication[]; error?: string } => ({ items: publications }),
        () => ({ items: [], error: "Couldn’t load the drafts waiting for you." })),
    ]);
    const playbook = records.playbooks.find((item) => item.id === campaign.playbookId);
    const brand = records.brands.find((item) => item.id === playbook?.brandId);
    const crew = team(records, campaign);
    const unconnected = tools ? unconnectedTools(tools).map(({ id: tool, name }) => ({ id: tool, name })) : undefined;
    const waiting = waitingForYou(published.items);
    const issues = publicationIssues(published.items);
    // The plan's flow diagram is the page's drawing of `plans`; the steps themselves are returned.
    const { configuration, ...record } = campaign;
    delete record.flow;
    return {
      ...record,
      status: campaignLifecycleLabel(campaign),
      started,
      configuration,
      revision: configuration?.revision,
      playbook: playbook && { id: playbook.id, name: playbook.name },
      brand: brand && { id: brand.id, name: brand.name },
      agents: crew.map((agentId) => {
        const agent = records.agents.find((item) => item.id === agentId && item.campaignId === campaign.id);
        return {
          id: agentId, lead: agentId === campaign.orchestrator, role: agentId === campaign.orchestrator ? "Team lead" : agentRole(agentId),
          missing: !agent,
          ...(agent && { name: agent.name, model: agent.model, revision: agent.revision, toolsets: agent.toolsets, skills: agent.skills,
            jobs: agent.jobs, scheduleEditable: campaign.agentIds.includes(agentId) && agentId !== `${campaign.id}__analyst` }),
        };
      }),
      kanban,
      blockers,
      publications: {
        waitingForApproval: waiting.map(({ id: publication, platform, kind }) => ({ id: publication, platform, kind })),
        issues: issues.length,
        listingQuestions: listingAsk(published.items)?.questions,
        ...(published.error && { error: published.error }),
      },
      tools: tools ? { configured: tools.configured, unconnected, count: tools.integrations?.length ?? 0 } : { error: "Couldn’t check tool connections." },
      appLoginProblem: appLoginProblem(campaign.appLogin),
      connectStep: {
        needed: needsConnectStep({ started, later: false, unconnected: unconnected?.length ?? 0,
          appLogin: needsAppLogin(campaign.appLogin), badges: needsBadgeChoice(configuration) }),
        unconnectedTools: unconnected?.length ?? 0,
        needsAppLogin: needsAppLogin(campaign.appLogin),
        needsBadgeChoice: needsBadgeChoice(configuration),
      },
    };
  },
});

const readCampaignAgent = defineTool({
  name: "read_campaign_agent",
  title: "Read campaign agent",
  description: "Read one campaign agent's record (role, model, toolsets, skills, scheduled jobs and revision) and its saved "
    + "profile document, as Console's agent profile page shows it. Agent ids are `agents[].id` from read_campaign, such as `seo__writer`.",
  access: "read",
  input: { agentId: workspaceId.describe("Agent id, from read_campaign `agents[].id`.") },
  covers: ["page:app/(console)/(workspace)/workspace/agents/[id]/page.tsx"],
  run: async ({ agentId }) => {
    const records = await loadRecords();
    const agent = records.agents.find((item) => item.id === agentId);
    if (!agent) throw new McpToolError("Agent not found.", { status: 404 });
    const campaign = records.campaigns.find((item) => item.id === agent.campaignId);
    const result = await loadAgentProfile(agentId);
    return { agent, campaign: campaign && { id: campaign.id, name: campaign.name }, ...result };
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Plan, run state, settings and mode
// ---------------------------------------------------------------------------------------------------------------------

const setCampaignRunState = defineTool({
  name: "set_campaign_run_state",
  title: "Start or pause campaign",
  description: "Start (`resumed`) or pause (`paused`) a campaign, as the Console's Start/Pause button does. Starting checks every "
    + "tool is connected first and, for a draft, installs it with its saved model settings; the agents then work and may "
    + "publish per the campaign's mode. Needs the revision from read_campaign.",
  access: "write",
  openWorld: true,
  input: {
    id: campaignId, revision: campaignRevision,
    state: z.enum(["paused", "resumed"]).describe("`resumed` starts or resumes the campaign; `paused` stops it."),
  },
  covers: [ACTIONS + "changeCampaignRunAction"],
  run: ({ id, revision, state }, context) => runCampaignChange(id, context, () => changeCampaignRunState(id, { revision, state })),
});

const startWhenReadyTool = defineTool({
  name: "start_campaign_when_ready",
  title: "Start campaign when ready",
  description: "Have a campaign start by itself once it is installed and everything it needs is connected: its tools, and the test "
    + "account or the directory badge choice when it asks for one. It starts at once when nothing is missing, or as soon as the "
    + "last thing is there; its agents then work and may publish per the campaign's mode. Call it again after a start failed "
    + "(`startWhenReady` in read_campaign says why), or with enabled false to take it back. Needs no revision.",
  access: "write",
  openWorld: true,
  idempotent: true,
  input: { id: campaignId, enabled: z.boolean().default(true).describe("false: don't start it by itself any more.") },
  covers: ["action:app/actions/first-campaign.ts#finishInstructionsAction", "action:app/actions/first-campaign.ts#startAgainAction"],
  run: async ({ id, enabled }, context) => {
    await requireSetup(context);
    try {
      return { id, startsWhenReady: enabled, ...await startCampaignWhenReady(id, enabled) };
    } catch (error) {
      routeFailure(error, "Couldn’t save when this campaign starts. Try again.");
    } finally {
      refreshCampaign(id);
    }
  },
});

const saveCampaignPlanTool = defineTool({
  name: "save_campaign_plan",
  title: "Save campaign plan",
  description: "Replace a campaign's name, description, goals and plan steps, then sync the agents (a running campaign is "
    + "paused, synced and resumed). Send the full lists: read_campaign's `goals` and `plans` with your edits. Up to 32 goals and 32 steps.",
  access: "write",
  idempotent: true,
  input: {
    id: campaignId, revision: campaignRevision,
    name: z.string().trim().min(1).max(120).describe("Campaign name."),
    description: z.string().max(4000).describe("Campaign description; empty string for none."),
    goals: z.array(z.string().max(2000)).max(32).describe("Every goal, in order. Blank entries are dropped."),
    plans: z.array(z.string().max(2000)).max(32).describe("Every plan step, in order. Blank entries are dropped."),
  },
  covers: [ACTIONS + "saveCampaignPlanAction"],
  run: ({ id, revision, name, description, goals, plans }, context) => runCampaignChange(id, context, () => saveCampaignPlan(id, {
    revision, name, description, goals: goals.filter((value) => value.trim()), plans: plans.filter((value) => value.trim()),
  })),
});

const modelInput = {
  provider: z.string().max(80).optional().describe("Model provider id as in Settings (for example `openai-api`); empty for the installation default. Omit to keep the saved value."),
  modelId: z.string().max(200).optional().describe("Model id; empty with an empty provider uses the installation default. Omit to keep the saved value."),
  baseUrl: z.string().max(2048).optional().describe("HTTPS base URL for a custom endpoint, else empty. Omit to keep the saved value."),
  askOwnerForKey: z.boolean().optional().describe("true: the owner enters this campaign's own model API key through a Console link, and nothing is saved until then. Omit to keep the saved key."),
};

/** No model key: secrets never travel through MCP. */
type ModelInput = { revision: string; provider?: string; modelId?: string; baseUrl?: string };

/** The settings form's fields; omitted ones keep the campaign's saved values, as the pre-filled form does. */
async function settingsForm(id: string, input: ModelInput) {
  let saved = { provider: "", modelId: "", baseUrl: "" };
  if (input.provider === undefined || input.modelId === undefined || input.baseUrl === undefined) {
    const configuration = findCampaign(await loadRecords(), id).configuration;
    if (!configuration) throw new McpToolError("Campaign settings were not found.", { status: 404 });
    saved = configuration;
  }
  return {
    revision: input.revision, provider: input.provider ?? saved.provider, modelId: input.modelId ?? saved.modelId,
    baseUrl: input.baseUrl ?? saved.baseUrl, modelKey: "",
  };
}

type ModelSettings = { provider: string; modelId: string; baseUrl: string };
const sameModel = (a?: ModelSettings, b?: ModelSettings) =>
  a !== undefined && a.provider === b?.provider && a.modelId === b.modelId && a.baseUrl === b.baseUrl;

/** A first start needs every tool connected; say so before the owner is asked for a key. Starting checks again. */
async function requireConnectedTools(id: string) {
  let missing: Array<{ name: string }> = [];
  try {
    missing = unconnectedTools(await readCampaignToolConnections(id));
    // As starting does, let the agent link a tool that was connected in Composio meanwhile.
    if (missing.length) missing = unconnectedTools(await refreshCampaignToolConnections(id, true));
  } catch (error) {
    if (!(error instanceof WorkspaceRequestError)) throw error;
  }
  if (!missing.length) return;
  const names = new Intl.ListFormat("en-GB", { type: "conjunction" }).format(missing.map(({ name }) => name));
  throw new McpToolError(`Connect ${names} before starting, or remove ${missing.length === 1 ? "it" : "them"} from the campaign’s tools.`);
}

/** Ask for a campaign's own model key; the settings (and the first start) wait for it. */
async function askForCampaignKey(id: string, input: ModelInput, context: ToolContext, start: boolean) {
  await requireSetup(context);
  const form = await settingsForm(id, input);
  const campaign = findCampaign(await loadRecords(), id);
  let replaced = campaign.configuration;
  if (replaced?.revision !== form.revision) throw new McpToolError("This campaign changed. Read it again and retry.", { status: 409 });
  if (start && campaign.lifecycleState === "resumed") throw new McpToolError("This campaign is already running. Use save_campaign_settings.");
  if (!campaignUpdate.safeParse({ ...form, modelKey: "x" }).success) {
    throw new McpToolError("A campaign's own key needs a model id and a provider or an HTTPS base URL.", { status: 422 });
  }
  const catalog = form.provider ? await loadModelCatalog() : undefined;
  if (form.provider && !takesApiKey(catalog, form.provider)) throw new McpToolError("This provider doesn't take an API key.", { status: 422 });
  const invalid = form.provider && form.provider !== "litellm-proxy" ? catalogError(catalog, form.provider, "x") : undefined;
  if (invalid) throw new McpToolError(invalid);
  if (start) await requireConnectedTools(id);
  const provider = catalog?.providers.find((item) => item.provider === form.provider && item.id !== "custom")?.name ?? (form.provider || "Model");
  return askOwner(context, {
    title: start ? "Add a key and start the campaign" : "Add the campaign’s API key",
    fields: [{ name: "modelKey", label: `${provider} API key`, hint: `For ${form.modelId} in ${campaign.name}.`, destination: form.baseUrl || provider, maxLength: 4096 }],
    refresh: ["/campaigns/" + id, "/campaigns"],
    save: async ({ modelKey }) => {
      // Connecting a tool or a save that stopped partway changes the revision, so the link goes by the settings it replaces.
      const { configuration: current, lifecycleState } = findCampaign(await loadRecords(), id);
      if (!current || !(sameModel(current, replaced) || sameModel(current, form))) {
        throw new McpToolError("The campaign’s model settings changed after this link was made. Ask your AI client for a new one.");
      }
      if (start && lifecycleState === "resumed") throw new McpToolError("This campaign is already running, so the key wasn’t saved.");
      const result = await saveCampaignConfiguration(id, { ...form, revision: current.revision, modelKey }, start);
      if (result.configuration) replaced = result.configuration;
      if (result.error) throw new McpToolError(result.error);
      if (start) void prepareCampaignDashboard({ userId: context.user.id, id }).catch(() => {});
      return { revision: result.configuration?.revision, ...(result.state && { state: result.state }) };
    },
  });
}

const saveCampaignSettings = defineTool({
  name: "save_campaign_settings",
  title: "Save campaign model settings",
  app: "secret",
  description: "Save the model a campaign's agents use (provider, model, base URL) and sync the campaign; a running one is "
    + "paused, synced and resumed. Current values are in read_campaign `configuration`. A campaign-only API key is never "
    + "taken here: with `askOwnerForKey` the result has status needs_owner and a Console link where the owner enters it. Saves keep it. "
    + "Use deploy_campaign for a draft's first start.",
  access: "write",
  idempotent: true,
  input: { id: campaignId, revision: campaignRevision, ...modelInput },
  covers: [ACTIONS + "saveCampaignSettingsAction"],
  run: async (input, context) => input.askOwnerForKey ? askForCampaignKey(input.id, input, context, false)
    : runCampaignChange(input.id, context, async () => saveCampaignConfiguration(input.id, await settingsForm(input.id, input))),
});

const deployCampaign = defineTool({
  name: "deploy_campaign",
  title: "Deploy and start campaign",
  app: "secret",
  description: "First start of a draft campaign, as its Settings tab's Start button: save the model settings, check its tools "
    + "are connected, install the campaign and start it, then design its Results dashboard in the background. Omitted model "
    + "fields keep the saved values. With `askOwnerForKey` the campaign starts once the owner enters its key on the Console link this "
    + "returns (status needs_owner). Settle read_campaign's `connectStep` first.",
  access: "write",
  openWorld: true,
  input: { id: campaignId, revision: campaignRevision, ...modelInput },
  covers: [ACTIONS + "deployCampaignAction"],
  run: async (input, context) => input.askOwnerForKey ? askForCampaignKey(input.id, input, context, true) : runCampaignChange(input.id, context, async () => {
    const result = await saveCampaignConfiguration(input.id, await settingsForm(input.id, input), true);
    // Deploy writes the monitoring plan; the dashboard is designed from it in the background.
    if (!result.error) void prepareCampaignDashboard({ userId: context.user.id, id: input.id }).catch(() => {});
    return result;
  }),
});

const saveCampaignModeTool = defineTool({
  name: "save_campaign_mode",
  title: "Save campaign mode",
  description: "Set how a campaign publishes: `approve` (the owner approves each post), `control` (nothing goes out, scheduled "
    + "work on hold) or `yolo` (posts go out without approval). Optionally also how replies, CAPTCHAs and badge directories "
    + "are handled. Also answers the connect step's badge question: pass the current mode (read_campaign `configuration.mode`) with `badges`.",
  access: "write",
  idempotent: true,
  input: {
    id: campaignId, revision: campaignRevision,
    mode: z.enum(["approve", "control", "yolo"]).describe("Publishing mode. Pass the current one to change only replies, CAPTCHAs or badges."),
    replies: z.enum(["approve", "auto"]).optional().describe("Approve mode only: `auto` sends replies without approval, `approve` asks for each."),
    captchas: z.enum(["ask", "skip"]).optional().describe("`ask` brings listings that stop at a CAPTCHA to the owner (and queues stopped ones again); `skip` skips them. Omit to keep."),
    badges: z.enum(["github", "owner", "skip"]).optional().describe("Badge directories: `github` (OMA adds the badge on GitHub), `owner` (the owner adds it) or `skip`. Omit to keep."),
  },
  covers: [ACTIONS + "saveCampaignModeAction", ACTIONS + "saveBadgeChoiceAction"],
  run: async ({ id, revision, mode, replies, captchas, badges }, context) => {
    await requireSetup(context);
    try {
      const saved = await saveCampaignMode(id, { revision, mode,
        ...(mode === "approve" && replies && { replies }), ...(captchas && { captchas }), ...(badges && { badges }) });
      return { saved: true, mode: saved };
    } finally {
      refreshCampaign(id);
    }
  },
});

const syncCampaignAgentsTool = defineTool({
  name: "sync_campaign_agents",
  title: "Sync campaign agents",
  description: "Give a campaign's agents its saved records (plan, roles, schedules) after they changed, as the Agents tab's "
    + "Sync button: a running campaign is paused, synced and resumed.",
  access: "write",
  idempotent: true,
  input: { id: campaignId, revision: campaignRevision },
  covers: [ACTIONS + "syncCampaignAgentsAction"],
  run: ({ id, revision }, context) => runCampaignChange(id, context, () => syncCampaignAgents(id, revision)),
});

const syncCampaignToolsTool = defineTool({
  name: "sync_campaign_tools",
  title: "Apply campaign tool changes",
  description: "Give the agents the campaign's saved tool changes (after update_campaign_tool or a connection change). A "
    + "running campaign keeps running: cards in progress finish with their old tools, new cards get the new ones.",
  access: "write",
  idempotent: true,
  input: { id: campaignId, revision: campaignRevision },
  covers: [ACTIONS + "syncCampaignToolsAction"],
  run: ({ id, revision }, context) => runCampaignChange(id, context, () => syncCampaignTools(id, revision)),
});

// ---------------------------------------------------------------------------------------------------------------------
// Instructions
// ---------------------------------------------------------------------------------------------------------------------

const readCampaignInstructionsTool = defineTool({
  name: "read_campaign_instructions",
  title: "Read campaign instructions",
  description: "Read the owner's standing instructions for a campaign (the Instructions tab): the text, its `revision` (needed "
    + "to save), the version in effect and every version's state, summary and per-agent edits.",
  access: "read",
  input: { id: campaignId },
  covers: ["page:app/(console)/(workspace)/campaigns/[id]/page.tsx"],
  run: ({ id }) => readCampaignInstructions(id),
});

const saveCampaignInstructionsTool = defineTool({
  name: "save_campaign_instructions",
  title: "Save campaign instructions",
  description: "Save the owner's instructions for a campaign (up to 4,000 characters). The team lead gets them as written and "
    + "a card to apply them to every role; a draft's lead gets them when it starts. Needs `revision` from read_campaign_instructions.",
  access: "write",
  input: {
    id: campaignId,
    revision: z.string().regex(/^[a-f0-9]{64}$/).describe("`revision` from read_campaign_instructions."),
    text: z.string().describe("The full instructions text; replaces the saved text. Up to 4,000 characters."),
  },
  covers: [ACTIONS + "saveCampaignInstructionsAction"],
  run: async ({ id, revision, text }, context) => {
    await requireSetup(context);
    try {
      // As the action: line breaks count as one character, whatever the client sent.
      return await saveCampaignInstructions(id, { revision, text: text.replace(/\r\n?/g, "\n") });
    } finally {
      refreshCampaign(id);
    }
  },
});

const versionInput = z.number().int().positive();

const readInstructionsVersionTool = defineTool({
  name: "read_campaign_instructions_version",
  title: "Read instructions version",
  description: "What one instructions version changed: the instructions before and after, and each affected agent's "
    + "instructions before and after, with diff hunks. Versions are `versions[].version` from read_campaign_instructions.",
  access: "read",
  input: { id: campaignId, version: versionInput.describe("Version number from read_campaign_instructions `versions[].version`.") },
  covers: [ACTIONS + "loadInstructionsVersionAction"],
  run: async ({ id, version }, context) => {
    await requireSetup(context);
    return readInstructionsVersion(id, version);
  },
});

const undoInstructions = defineTool({
  name: "undo_campaign_instructions",
  title: "Undo campaign instructions",
  description: "Undo the instructions version in effect: the text and the agents' instructions go back to the version before "
    + "it. Pass the `current` version from read_campaign_instructions (only a version with `canUndo`).",
  access: "write",
  input: { id: campaignId, version: versionInput.describe("The version in effect: `current` from read_campaign_instructions.") },
  covers: [ACTIONS + "undoCampaignInstructionsAction"],
  run: async ({ id, version }, context) => {
    await requireSetup(context);
    try {
      return await undoCampaignInstructions(id, version);
    } finally {
      refreshCampaign(id);
    }
  },
});

const applyInstructions = defineTool({
  name: "apply_campaign_instructions_version",
  title: "Apply instructions version",
  description: "Apply an earlier or undone instructions version again: replayed exactly when possible (`applyMode: redo`), "
    + "otherwise its text is saved again as a new version for the team lead (`restore`).",
  access: "write",
  input: { id: campaignId, version: versionInput.describe("Version number from read_campaign_instructions `versions[].version`.") },
  covers: [ACTIONS + "applyCampaignInstructionsAction"],
  run: async ({ id, version }, context) => {
    await requireSetup(context);
    try {
      return await applyCampaignInstructions(id, version);
    } finally {
      refreshCampaign(id);
    }
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Tools, connections and the product sign-in
// ---------------------------------------------------------------------------------------------------------------------

const readCampaignTools = defineTool({
  name: "read_campaign_tools",
  title: "Read campaign tools",
  app: "tool-connections",
  description: "Read a campaign's tools and how each connects: saved source (`binding`), Composio connection state, local app "
    + "deployments, approved external MCP endpoints and connections other campaigns or OMA have that can be reused "
    + "(`elsewhere`). Ids here feed save_campaign_tool_connection, reuse_campaign_tool_connection and update_campaign_tool.",
  access: "read",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/tools/route.ts#GET"],
  run: async ({ id }) => {
    try {
      return await readCampaignToolConnections(id);
    } catch (error) {
      routeFailure(error, "Couldn’t check tool connections. Check that oma-agent is running with the updated workspace service.",
        [404, 405, 429, 501, 502]);
    }
  },
});

const refreshCampaignTools = defineTool({
  name: "refresh_campaign_tools",
  title: "Check campaign tool connections",
  app: "tool-connections",
  description: "Check a campaign's tool connections again (Check again in Console) and let the agent save the eligible defaults, "
    + "such as a Composio toolkit that already works. `fresh: true` asks Composio again instead of a recent answer, as after signing in.",
  access: "write",
  idempotent: true,
  openWorld: true,
  input: { id: campaignId, fresh: z.boolean().optional().describe("Ask Composio afresh (after signing in). Default false.") },
  covers: ["route:app/api/campaigns/[id]/tools/route.ts#POST"],
  run: async ({ id, fresh }) => {
    try {
      return await refreshCampaignToolConnections(id, fresh === true);
    } catch (error) {
      routeFailure(error, "Couldn’t update campaign tools. Check that the agent runtime is up to date and try again.",
        [400, 404, 409, 422, 429, 502]);
    }
  },
});

const searchIntegrations = defineTool({
  name: "search_campaign_integrations",
  title: "Search tool catalog",
  description: "Search the catalog of tools a campaign can add (Composio toolkits and OMA's local apps). Add one with "
    + "update_campaign_tool using a result's `id`.",
  access: "read",
  input: {
    query: z.string().max(100).describe("Search text, such as `reddit`; empty lists popular tools."),
    instantOnly: z.boolean().optional().describe("Only tools that run on Composio Instant without a connected account."),
  },
  covers: ["route:app/api/campaign-integrations/route.ts#GET"],
  run: async ({ query, instantOnly }) => {
    try {
      return await searchCampaignIntegrations(query, instantOnly === true);
    } catch (error) {
      if (error instanceof WorkspaceRequestError && [422, 429].includes(error.status)) throw error;
      throw new McpToolError(error instanceof WorkspaceRequestError && [404, 502].includes(error.status)
        ? "Restart or update oma-agent to search the tool catalog." : "Couldn’t search tools. Check that oma-agent is running.");
    }
  },
});

const updateCampaignTool = defineTool({
  name: "update_campaign_tool",
  title: "Add or remove campaign tool",
  description: "Add a tool to a campaign (an id from search_campaign_integrations) or remove one and its saved source. The "
    + "change is staged: apply it to the agents with sync_campaign_tools.",
  access: "write",
  destructive: true,
  input: {
    id: campaignId, revision: campaignRevision, integrationId,
    action: z.enum(["add", "remove"]).describe("`add` the tool, or `remove` it with its saved connection."),
  },
  covers: [ACTIONS + "updateCampaignToolAction"],
  run: ({ id, revision, integrationId: tool, action }, context) => runCampaignChange(id, context,
    () => updateCampaignIntegrations(id, { revision, integration_id: tool, action })),
});

const saveToolConnection = defineTool({
  name: "save_campaign_tool_connection",
  title: "Choose tool connection",
  description: "Choose how one of a campaign's tools connects: a local app deployment, its Composio connection, or an approved "
    + "external MCP endpoint (`binding`), or `null` to clear the choice. The agent verifies the target. Values come from read_campaign_tools.",
  access: "write",
  idempotent: true,
  input: {
    id: campaignId, revision: campaignRevision, integrationId,
    binding: integrationBinding.nullable().describe("Where the tool connects, or null to clear the saved source."),
  },
  covers: [ACTIONS + "saveCampaignIntegrationConnectionAction"],
  run: ({ id, revision, integrationId: tool, binding }, context) => runCampaignChange(id, context,
    () => saveCampaignIntegrationConnection(id, { revision, integration_id: tool, binding })),
});

const reuseToolConnection = defineTool({
  name: "reuse_campaign_tool_connection",
  title: "Add tool with existing connection",
  description: "Add a tool the campaign doesn't have yet and reuse a connection another campaign or OMA already has for it, in "
    + "one step. Pick from read_campaign_tools `elsewhere[].connections[].binding`. If the connection is refused, the tool stays added without a source.",
  access: "write",
  input: {
    id: campaignId, revision: campaignRevision, integrationId,
    binding: integrationBinding.describe("The connection to reuse, from read_campaign_tools `elsewhere`."),
  },
  covers: [ACTIONS + "reuseCampaignToolAction"],
  run: ({ id, revision, integrationId: tool, binding }, context) => runCampaignChange(id, context,
    () => addCampaignToolWithConnection(id, { revision, integration_id: tool, binding })),
});

const composioSignIn = defineTool({
  name: "request_composio_sign_in",
  title: "Get tool sign-in link",
  description: "Get a Composio link where the owner signs in to one of the campaign's tools (it expires in about 10 minutes). "
    + "Give the link to the owner; afterwards call refresh_campaign_tools with `fresh: true`. Refused with `signed_in` when the tool is already connected.",
  access: "write",
  openWorld: true,
  input: { id: campaignId, integrationId },
  covers: [ACTIONS + "composioSignInAction"],
  run: async ({ id, integrationId: tool }, context) => {
    await requireSetup(context);
    try {
      return { url: await requestComposioSignIn(id, tool) };
    } catch (error) {
      if (error instanceof WorkspaceRequestError) {
        throw new McpToolError(error.message, { signedIn: error.code === "signed_in", status: error.status });
      }
      throw new McpToolError("OMA couldn’t get a sign-in link from Composio.");
    }
  },
});

const updateAppLogin = defineTool({
  name: "update_campaign_app_login",
  title: "Set product sign-in",
  app: "secret",
  description: "Manage the test account a campaign uses to sign in to the owner's product (read_campaign `appLogin`): `save` one, "
    + "`remove` the saved one, or `open` to note the product needs no sign-in. The password is never taken here: `save` answers with status "
    + "needs_owner and a Console link where the owner enters it, which saves the account.",
  access: "write",
  input: {
    id: campaignId,
    operation: z.enum(["save", "remove", "open"]).describe("`save` an account, `remove` the saved one, or `open`: no sign-in needed."),
    url: z.string().max(2048).optional().describe("save: the sign-in page URL."),
    identifier: z.string().max(254).optional().describe("save: the email or username."),
    login: z.string().max(64).optional().describe("remove: the saved account's id, read_campaign `appLogin.saved.id`."),
  },
  covers: [ACTIONS + "updateAppLoginAction"],
  run: async ({ id, operation, url, identifier, login }, context) => {
    await requireSetup(context);
    if (operation === "save") {
      const account = identifier?.trim();
      if (!url || !account) throw new McpToolError("Give the sign-in page's url and the account's identifier (email or username).", { status: 422 });
      const { name } = findCampaign(await loadRecords(), id);
      const destination = destinationUrl(url);
      return askOwner(context, {
        title: "Add your product’s test account", refresh: ["/campaigns/" + id, "/campaigns"],
        fields: [{ name: "password", label: `Password for ${account}`, hint: `For ${name}.`, destination, maxLength: 256, verbatim: true }],
        save: ({ password }) => updateCampaignAppLogin(id, { url: destination, identifier: account, password }),
      });
    }
    try {
      await updateCampaignAppLogin(id, operation === "remove" ? { remove: login } : { no_sign_in: true });
      return { done: true };
    } finally {
      refreshCampaign(id);
    }
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Schedules, activity, progress, monitoring, work and analytics
// ---------------------------------------------------------------------------------------------------------------------

const updateJobSchedule = defineTool({
  name: "update_campaign_job_schedule",
  title: "Edit scheduled job",
  description: "Change when one of a campaign agent's scheduled jobs runs. A running campaign is paused, synced and resumed; a "
    + "draft keeps it for its first start. Job ids and the agent `revision` are read_campaign `agents[].jobs[].id` and `agents[].revision`; the analyst's schedules are managed for it.",
  access: "write",
  idempotent: true,
  input: {
    id: campaignId,
    agentId: workspaceId.describe("Agent id, read_campaign `agents[].id`."),
    jobId: z.string().min(1).describe("Job id, read_campaign `agents[].jobs[].id`."),
    revision: z.string().regex(/^[a-f0-9]{64}$/).describe("The agent's `revision` from read_campaign."),
    schedule: z.string().max(1000).describe("Cron expression or interval as the job uses, such as `0 9 * * 1-5` or `every 6h`."),
    timezone: z.string().max(128).nullable().describe("IANA time zone for the schedule, or null for the owner's."),
    repeat: z.number().int().positive().nullable().describe("How many times it runs, or null for no limit."),
  },
  covers: ["route:app/api/campaigns/[id]/jobs/[agentId]/route.ts#PATCH"],
  run: async ({ id, agentId, jobId, revision, schedule, timezone, repeat }) => {
    const parsed = campaignJobUpdate.safeParse({ jobId, revision, schedule, timezone, repeat });
    if (!parsed.success) throw new McpToolError("Check the schedule fields and try again.", { status: 422 });
    try {
      return await saveCampaignJobSchedule(id, agentId, parsed.data);
    } catch (error) {
      routeFailure(error, "Couldn’t confirm the schedule change. Refresh the campaign and check that oma-agent is up to date.",
        [400, 404, 409, 412, 413, 415, 422, 502]);
    } finally {
      refreshCampaign(id);
    }
  },
});

const readActivity = defineTool({
  name: "read_campaign_activity",
  title: "Read campaign activity",
  description: "Read what a campaign's agents did. Without `kind`: a page of up to 30 entries (sessions, task, job and runtime "
    + "logs), filterable by `category` or `agent`, paged with `offset` (`nextOffset`). With `kind`, `profile` and `ref` from an "
    + "entry: that entry's transcript, or with `view` its log text (`log`), one full message (`message`) or a step-by-step run (`run`).",
  access: "read",
  input: {
    id: campaignId,
    category: z.enum(["chat", "agent", "worker", "cron", "delegated"]).optional().describe("List only: one kind of activity."),
    agent: workspaceId.optional().describe("List only: one agent's activity, read_campaign `agents[].id`."),
    sessions: z.boolean().optional().describe("List only: the agents' work sessions only, without runtime, cron and worker log files."),
    kind: z.enum(["session", "task-log", "job-log", "profile-log"]).optional().describe("Detail: the entry's `kind`."),
    profile: z.string().max(64).optional().describe("Detail: the entry's `profile` (may be empty)."),
    ref: z.string().max(200).optional().describe("Detail: the entry's `ref`."),
    view: z.enum(["log", "message", "run"]).optional().describe("Detail: `log` text, one full `message` (sessions), or a `run` breakdown (sessions)."),
    message: z.number().int().positive().optional().describe("Detail with view `message`: the message id."),
    raw: z.boolean().optional().describe("Detail: unformatted log text."),
    offset: z.number().int().min(0).max(2_000_000_000).optional().describe("Paging offset, from a previous `nextOffset`. Default 0."),
  },
  covers: ["route:app/api/campaigns/[id]/activity/route.ts#GET"],
  run: async (input, context) => {
    const query: Record<string, string> = Object.fromEntries(Object.entries({
      category: input.category, agent: input.agent, sessions: input.sessions ? "1" : undefined, kind: input.kind,
      profile: input.kind !== undefined ? input.profile ?? "" : input.profile, ref: input.ref, view: input.view,
      message: input.message?.toString(), format: input.raw ? "raw" : undefined, offset: String(input.offset ?? 0),
    }).filter((entry): entry is [string, string] => entry[1] !== undefined));
    const parsed = campaignActivityQuery.safeParse(query);
    if (!parsed.success) throw new McpToolError("Invalid campaign activity request.", { status: 422 });
    try {
      return await readCampaignActivity(context.user.id, input.id, parsed.data);
    } catch (error) {
      const status = error instanceof WorkspaceRequestError ? error.status : 503;
      throw new McpToolError(status === 404 ? "This campaign activity is unavailable. Confirm the workspace service is up to date."
        : status === 413 ? "This runtime log exceeds the display size limit."
          : "Couldn’t read campaign activity from oma-agent. Try refreshing.", { status: status === 404 || status === 413 ? status : 503 });
    }
  },
});

const readLifecycle = defineTool({
  name: "read_campaign_lifecycle",
  title: "Read campaign run state",
  description: "Read whether a campaign is `resumed` (running), `pausing` or `paused`, straight from the workspace. Poll it "
    + "after set_campaign_run_state while it is pausing.",
  access: "read",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/lifecycle/route.ts#GET"],
  run: async ({ id }) => {
    try {
      return z.object({ state: z.enum(["paused", "pausing", "resumed"]) }).parse(await workspaceRequest(`/workspace/campaigns/${id}/lifecycle`));
    } catch (error) {
      const missing = error instanceof WorkspaceRequestError && error.status === 404;
      throw new McpToolError("Campaign status is unavailable.", { status: missing ? 404 : 503 });
    }
  },
});

const readProgress = defineTool({
  name: "read_campaign_progress",
  title: "Read campaign progress",
  app: "analytics",
  description: "Read a campaign's live progress: its Kanban tasks by status, model budget and recent publications. With "
    + "`task` (a task id from this result), read that task's activity instead.",
  access: "read",
  input: { id: campaignId, task: campaignTaskId.optional().describe("A task id from a previous read_campaign_progress, for its activity.") },
  covers: ["route:app/api/campaigns/[id]/progress/route.ts#GET"],
  run: async ({ id, task }) => {
    try {
      return task ? await readCampaignTaskActivity(id, task) : await readCampaignProgress(id);
    } catch (error) {
      const missing = error instanceof WorkspaceRequestError && error.status === 404;
      throw new McpToolError(missing && task ? "Task not found on this campaign’s board."
        : "Couldn’t read campaign progress. Check that oma-agent is running with the updated workspace service.", { status: missing ? 404 : 503 });
    }
  },
});

const readWork = defineTool({
  name: "read_campaign_work",
  title: "Read what OMA did",
  description: "Read the Results tab's \"What OMA did\" summary for a campaign: sections of work with stages, counts, facts and "
    + "records. Null from an older oma-agent.",
  access: "read",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/work/route.ts#GET"],
  run: async ({ id }) => {
    try {
      return await readCampaignWork(id);
    } catch (error) {
      routeFailure(error, "Campaign results are unavailable. Check that oma-agent is running.");
    }
  },
});

const readMonitoring = defineTool({
  name: "read_campaign_monitoring_plan",
  title: "Read monitoring plan",
  description: "Read a campaign's monitoring plan: what its analyst measures (each measure's question, source, metric and "
    + "window), the gaps it can't measure yet, and whether a new plan is being written.",
  access: "read",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/monitoring/route.ts#GET"],
  run: async ({ id }) => {
    try {
      return await readMonitoringPlan(id);
    } catch (error) {
      routeFailure(error, "The monitoring plan is unavailable. Check that oma-agent is running.");
    }
  },
});

const planMonitoringTool = defineTool({
  name: "plan_campaign_monitoring",
  title: "Plan monitoring again",
  description: "Ask oma-agent to write the campaign's monitoring plan again and queue the analyst's task; the Results dashboard "
    + "is redesigned from the new plan by itself. Poll read_campaign_monitoring_plan until `planning` is false.",
  access: "write",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/monitoring/route.ts#POST"],
  run: async ({ id }, context) => {
    try {
      const started = await planMonitoring(id);
      void prepareCampaignDashboard({ userId: context.user.id, id }).catch(() => {});
      return started;
    } catch (error) {
      routeFailure(error, "The monitoring plan is unavailable. Check that oma-agent is running.");
    }
  },
});

function analyticsFailure(error: unknown): never {
  if (error instanceof WorkspaceRequestError && !(error.status === 404 && error.message === "Unknown workspace request.")) throw error;
  throw new McpToolError("Campaign analytics are unavailable. Check that the agent image supports analytics.", { status: 503 });
}

const readObservations = defineTool({
  name: "read_campaign_observations",
  title: "Read saved measurements",
  description: "Read the raw measurements a campaign's collector saved (source, account, metric, period, value), newest first, "
    + "100 per page; page back with `before` = `next_cursor`. For charts and totals use read_campaign_analytics with a `dateRange`.",
  access: "read",
  input: {
    id: campaignId,
    start: z.iso.datetime({ offset: true }).optional().describe("Only periods ending after this ISO time."),
    end: z.iso.datetime({ offset: true }).optional().describe("Only periods starting before this ISO time."),
    limit: z.number().int().min(1).max(100).optional().describe("Page size, at most 100."),
    before: z.number().int().positive().optional().describe("Older page: `next_cursor` from the previous page."),
  },
  covers: ["route:app/api/campaigns/[id]/analytics/[[...action]]/route.ts#GET"],
  run: async ({ id, start, end, limit, before }) => {
    const filters = new URLSearchParams(Object.entries({ start, end, limit: limit?.toString(), before: before?.toString() })
      .filter((entry): entry is [string, string] => entry[1] !== undefined));
    try {
      return await readCampaignObservations(id, filters);
    } catch (error) {
      analyticsFailure(error);
    }
  },
});

const readCollector = defineTool({
  name: "read_campaign_collector_status",
  title: "Read measurement collector",
  description: "Read the state of a campaign's measurement collector: queued, running, idle or unavailable, the last run's "
    + "outcome and the last successful refresh.",
  access: "read",
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/analytics/[[...action]]/route.ts#GET"],
  run: async ({ id }) => {
    try {
      return await readCampaignCollector(id, false);
    } catch (error) {
      analyticsFailure(error);
    }
  },
});

const refreshCollector = defineTool({
  name: "refresh_campaign_measurements",
  title: "Collect measurements now",
  description: "Ask a campaign's collector to gather its measurements now (Refresh on the Results tab). Poll "
    + "read_campaign_collector_status until it is idle.",
  access: "write",
  openWorld: true,
  input: { id: campaignId },
  covers: ["route:app/api/campaigns/[id]/analytics/[[...action]]/route.ts#POST"],
  run: async ({ id }) => {
    try {
      return await readCampaignCollector(id, true);
    } catch (error) {
      analyticsFailure(error);
    }
  },
});

/** The dashboard without the prompts that made it: the page needs the program only. */
function dashboardView<T extends { report: { generation?: unknown } | null }>(view: T) {
  if (!view.report) return view;
  const report = { ...view.report };
  delete report.generation;
  return { ...view, report };
}

const readAnalyticsTool = defineTool({
  name: "read_campaign_analytics",
  title: "Read campaign dashboard",
  app: "analytics",
  description: "Read a campaign's Results dashboard. Without `dateRange`: the saved dashboard (its OpenUI `source` program) and "
    + "whether one is being generated; the first read of a started campaign starts designing it, unless the key is read-only. With `dateRange`: the "
    + "dashboard's data for that range (measurements, sources and records).",
  access: "read",
  input: {
    id: campaignId,
    dateRange: analyticsDateRange.optional().describe("`7d`, `28d`, `90d` or `all`: read the dashboard's data for this range."),
    legacy: z.boolean().optional().describe("With dateRange: read the older progress-based data instead of saved observations (dashboards made before the collector)."),
  },
  covers: ["route:app/api/workspace/analytics/campaigns/[id]/route.ts#GET"],
  run: async ({ id, dateRange, legacy }, context) => {
    const key = { userId: context.user.id, id };
    try {
      if (dateRange) return legacy ? await queryLegacyAnalytics(id, dateRange) : await queryAnalytics(key, dateRange);
      await requireAnalyticsCampaign(id);
      // Designing a dashboard is a paid model run, so a read-only key gets what is saved.
      const read = context.principal.scopes.includes("oma:write") ? readOrStartAnalytics : readSavedAnalytics;
      return dashboardView(await read(key));
    } catch (error) {
      routeFailure(error, "Couldn’t load analytics. Try refreshing the report.");
    }
  },
});

const generateAnalyticsTool = defineTool({
  name: "generate_campaign_analytics",
  title: "Generate campaign dashboard",
  description: "Design (or with `regenerate`, redesign) a campaign's Results dashboard from its monitoring plan and saved "
    + "measurements. Returns the saved dashboard or `generating: true`; read it again with read_campaign_analytics.",
  access: "write",
  input: { id: campaignId, regenerate: z.boolean().optional().describe("Replace the saved dashboard with a new design.") },
  covers: ["route:app/api/workspace/analytics/campaigns/[id]/route.ts#POST"],
  run: async ({ id, regenerate }, context) => {
    try {
      await requireAnalyticsCampaign(id);
      return dashboardView(await generateAnalytics({ userId: context.user.id, id }, regenerate === true));
    } catch (error) {
      routeFailure(error, "Couldn’t save the analytics report. Try again.");
    }
  },
});

export const area: ToolArea = {
  tools: [
    listCampaigns, readCampaign, readCampaignAgent,
    setCampaignRunState, startWhenReadyTool, saveCampaignPlanTool, saveCampaignSettings, deployCampaign, saveCampaignModeTool,
    syncCampaignAgentsTool, syncCampaignToolsTool,
    readCampaignInstructionsTool, saveCampaignInstructionsTool, readInstructionsVersionTool, undoInstructions, applyInstructions,
    readCampaignTools, refreshCampaignTools, searchIntegrations, updateCampaignTool, saveToolConnection, reuseToolConnection,
    composioSignIn, updateAppLogin,
    updateJobSchedule, readActivity, readLifecycle, readProgress, readWork, readMonitoring, planMonitoringTool,
    readObservations, readCollector, refreshCollector, readAnalyticsTool, generateAnalyticsTool,
  ],
  excluded: {},
};
