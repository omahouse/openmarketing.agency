/**
 * MCP tools for onboarding, project setup, agent setup and leaving setup.
 *
 * Each tool calls the same `lib/server` functions as the Console's onboarding actions, routes and pages. Where the
 * Console redirects (`requireAgentSetup`, `goToWorkspace`, `finishSetup`), the tool makes the same state change and
 * returns `next`, the Console screen the owner would land on.
 */

import { z } from "zod";

import { phaseHome } from "@/lib/onboarding-progress";
import { planFiles, planRequest } from "@/lib/onboarding-attachments";
import { AgentChatError, answerAgentPrompt, getAgentRunProgress } from "../../agent-chat";
import { loadAgentWorkspace, workspaceId, WorkspaceRequestError } from "../../agent-workspace";
import { pickFirstCampaign, readFirstCampaign } from "../../first-campaign";
import {
  beginOnboarding, completeOnboarding, readOnboarding as readLegacyOnboarding, refreshOnboarding, skipOnboarding,
  submitOnboardingAnswer,
} from "../../onboarding";
import {
  confirmOnboarding, onboardingHome, onboardingSite, readCampaignThinking, readOnboardingPostMedia, readOnboardingProgress,
  readOnboardingReport, requestOnboardingChanges, steerOnboardingChanges, thinkingCursor,
} from "../../onboarding-progress";
import {
  describesProject, filesOnlySetup, isProjectSetupComplete, maxProjectFiles, readProjectFiles, readProjectSetup,
  retrySavedProjectSetup, sendProjectSetup, skipSavedProjectSetup, splitProjectLink, validateProjectDescription,
  validateProjectLinks, type ProjectSetupAnswers,
} from "../../project-setup";
import { defineTool, McpToolError, refreshConsole, type ToolArea } from "../registry";
import { mcpFileBase64, mcpFileBytes, saveOnboardingFile, saveOnboardingFilePart, startOnboardingFile } from "./onboarding/files";
import { agentSetupNeeded, requireAgentsReady } from "./onboarding/setup";

/** Images up to this size come back inline as base64; bigger ones only as metadata. */
const maxInlineImageBytes = 1024 * 1024;

/** A failure the action would show: the agent's own message, or the action's fallback copy. */
function actionFailure(error: unknown, fallback: string, log: string): never {
  if (error instanceof McpToolError) throw error;
  if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, { status: error.status });
  console.error(log, error instanceof Error ? error.name : "Unknown error");
  throw new McpToolError(fallback);
}

/** The plan screen's guard (`requireLinkedUser`): agents set up and a project link saved. */
async function requireLinkedProject(userId: string) {
  await requireAgentsReady(userId);
  if (readProjectSetup(userId)?.setup.status !== "done") throw new McpToolError("Add your project link first.", { next: "/onboarding" });
}

/** Where the Console sends the owner now: the screen `app/onboarding/page.tsx` and `app/agent-setup/page.tsx` pick. */
async function nextScreen(userId: string) {
  if (await agentSetupNeeded(userId)) return "/agent-setup";
  const project = readProjectSetup(userId);
  if (project?.setup.status === "skipped") return "/campaigns";
  if (isProjectSetupComplete(project)) return onboardingHome(userId);
  return "/onboarding";
}

/** The run that received the project link, while the onboarding board hasn't started: its state and any question. */
async function setupRun(userId: string) {
  const delivery = readProjectSetup(userId)?.delivery;
  if (!delivery?.runHandle || delivery.boardStarted) return null;
  try {
    const { status, message, failureReason, prompt, updatedAt } = await getAgentRunProgress(userId, delivery.runHandle, "default");
    return { status, message, failureReason, prompt, updatedAt };
  } catch (error) {
    if (error instanceof AgentChatError) return { status: "unavailable" as const, message: error.message };
    throw error;
  }
}

/** One message for the single field, written for the way it was filled in (as `submitProjectSetup` words it). */
function linkError(value: unknown, errors: { websiteUrl?: string; githubUrl?: string }) {
  if (typeof value !== "string" || !value.trim()) return "Add your website or GitHub link, a few words about your business, or files.";
  if (errors.githubUrl) return "Use a GitHub repository link, such as github.com/owner/project.";
  return "That doesn’t look like a web address. Try yourbrand.com, or describe your business in a sentence.";
}

const projectFileInput = z.object({
  id: z.string().regex(/^[a-f0-9]{16}$/).describe("The id upload_onboarding_file or upload_onboarding_file_part returned."),
  name: z.string().min(1).max(200).describe("The file name."),
  size: z.number().int().positive().describe("The file size in bytes."),
  type: z.string().max(120).describe("The file's media type, or an empty string."),
});

const planFileInput = z.object({
  name: z.string().min(1).max(255).describe("The file name."),
  type: z.string().max(120).describe("The file's media type, or an empty string."),
  size: z.number().int().positive().describe("The file size in bytes."),
  path: z.string().max(1024).describe("The saved path upload_onboarding_file returned (…/oma/uploads/onboarding/<id>/<name>)."),
});

// --- Status and progress -------------------------------------------------------------------------------------------

const readOnboardingStatus = defineTool({
  name: "read_onboarding_status",
  title: "Read onboarding status",
  description: "Read where the owner is in setup: whether the agents' model still needs choosing (agent setup), the saved "
    + "project link, description and files, whether delivery to oma-agent needs a retry, any question the setup run is "
    + "waiting on (answer it with answer_project_setup_question), and `next`, the Console screen setup continues on. "
    + "Call this first, before start_project_setup or read_onboarding_progress.",
  access: "read",
  input: {},
  covers: ["page:app/onboarding/page.tsx", "page:app/agent-setup/page.tsx"],
  run: async (_input, context) => {
    const userId = context.user.id;
    const needsAgentSetup = await agentSetupNeeded(userId);
    const project = readProjectSetup(userId);
    const setup = project?.setup;
    const status = {
      needsAgentSetup,
      projectSetup: setup?.status ?? "not_started",
      isProjectSetupComplete: isProjectSetupComplete(project),
      ...(setup?.status === "done" && {
        websiteUrl: setup.websiteUrl, githubUrl: setup.githubUrl, description: setup.description ?? null, files: setup.files ?? [],
        site: onboardingSite(userId),
      }),
      // The start screen offers a retry when a link was saved but oma-agent didn't take it.
      needsRetry: Boolean(project?.delivery) && !isProjectSetupComplete(project),
      setupRun: needsAgentSetup ? null : await setupRun(userId),
      next: await nextScreen(userId),
    };
    if (!needsAgentSetup) return status;
    // The agent setup screen: the shared model both agents use, chosen with save_agent_model.
    const { records, error } = await loadAgentWorkspace();
    const models = records?.standaloneModels;
    return {
      ...status,
      agentModels: models ? {
        default: models.default, maintenance: models.maintenance, composioUrl: models.composioUrl, hasComposioKey: models.hasComposioKey,
      } : null,
      ...(!models && { agentModelsError: error ?? "Both agents must be available. Check that oma-agent is running and try again." }),
    };
  },
});

const readOnboardingProgressTool = defineTool({
  name: "read_onboarding_progress",
  title: "Read onboarding progress",
  description: "Read onboarding research and plan progress, as the progress and plan screens show it: the phase (starting, "
    + "researching, review, launching, saved), each research step, the feed, launch progress, the plan's campaign ids, "
    + "the campaigns picked so far (`setup`, with how far each is), whether a revision is running, and the findings each "
    + "finished step saved. In the review phase, set up one campaign with set_up_campaign or ask for changes with "
    + "request_onboarding_plan_changes. Needs a project link saved.",
  access: "read",
  input: {
    detail: z.enum(["summary", "full"]).default("summary")
      .describe("summary keeps the last 20 feed items and the activity totals; full returns every feed item and worker action."),
  },
  covers: ["route:app/api/onboarding/route.ts#GET", "page:app/onboarding/progress/page.tsx"],
  run: async (input, context) => {
    const userId = context.user.id;
    await requireAgentsReady(userId);
    if (readProjectSetup(userId)?.setup.status !== "done") throw new McpToolError("Project setup hasn’t started.", { status: 404 });
    let progress;
    try {
      progress = await readOnboardingProgress(userId);
    } catch (error) {
      if (!(error instanceof WorkspaceRequestError)) throw error;
      throw new McpToolError(error.message, { status: error.status >= 500 ? 503 : error.status });
    }
    const screen = progress.phase === "review" && !progress.revising ? "/onboarding/plan" : phaseHome[progress.phase];
    if (input.detail === "full") return { ...progress, screen };
    const { feed, activity, ...rest } = progress;
    return { ...rest, feed: feed.slice(-20), feedTotal: feed.length, ...(activity && { activityTotals: activity.totals }), screen };
  },
});

const readOnboardingReportTool = defineTool({
  name: "read_onboarding_report",
  title: "Read onboarding report",
  description: "Read the full Markdown report a finished onboarding research step saved (findings with `report: true` in "
    + "read_onboarding_progress): brand profile, market report, search foundation, own posts, or the playbook.",
  access: "read",
  input: { step: z.enum(["brand", "market", "search", "posts", "playbook"]).describe("The research step whose report to read.") },
  covers: ["route:app/api/onboarding/report/[step]/route.ts#GET"],
  run: async (input, context) => {
    if (readProjectSetup(context.user.id)?.setup.status !== "done") throw new McpToolError("This report was not found.", { status: 404 });
    let markdown;
    try {
      markdown = await readOnboardingReport(input.step);
    } catch (error) {
      if (!(error instanceof WorkspaceRequestError)) throw error;
      throw new McpToolError(error.message, { status: error.status >= 500 ? 503 : error.status });
    }
    if (!markdown) throw new McpToolError("This report isn’t ready yet.", { status: 404 });
    return { step: input.step, markdown };
  },
});

const readOnboardingPostImage = defineTool({
  name: "read_onboarding_post_image",
  title: "Read onboarding post image",
  description: "Read one image of the brand's own posts collected during onboarding research (named in a posts finding's "
    + "previews in read_onboarding_progress). Returns its media type, size and Console path; with includeContent, images "
    + "up to 1 MB also come back as base64.",
  access: "read",
  input: {
    platform: z.string().regex(/^[a-z]{1,20}$/).describe("The platform, such as x or linkedin."),
    post: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).describe("The collected post's id."),
    file: z.string().regex(/^media-\d{1,2}\.(?:jpe?g|png|webp)$/).describe("The image file name, such as media-0.jpg."),
    includeContent: z.boolean().default(false).describe("Also return the image bytes as base64 when they are 1 MB or less."),
  },
  covers: ["route:app/api/onboarding/media/[platform]/[post]/[file]/route.ts#GET"],
  run: async (input) => {
    let image;
    try {
      image = await readOnboardingPostMedia(input.platform, input.post, input.file);
    } catch (error) {
      if (!(error instanceof WorkspaceRequestError)) throw error;
      const status = error.status === 404 ? 404 : error.status === 503 ? 503 : 502;
      throw new McpToolError(status === 404 ? "This image was not found." : error.message, { status });
    }
    const bytes = Buffer.byteLength(image.content, "base64");
    const inline = input.includeContent && bytes <= maxInlineImageBytes;
    return {
      mediaType: image.mediaType, bytes, path: `/api/onboarding/media/${input.platform}/${input.post}/${input.file}`,
      ...(inline ? { contentBase64: image.content } : input.includeContent && { contentOmitted: "The image is over 1 MB; open its Console path." }),
    };
  },
});

// --- Project setup --------------------------------------------------------------------------------------------------

const startProjectSetup = defineTool({
  name: "start_project_setup",
  title: "Start project setup",
  description: "Start onboarding from the owner's website or GitHub repository link, a few words describing the business "
    + "(when there is no link), or files alone. oma-agent then researches the brand, its market and its public posts, "
    + "and drafts campaigns. Upload files first with upload_onboarding_file and pass what it returned. Once started, "
    + "follow it with read_onboarding_progress. Does nothing new once setup has started; until then, other details replace "
    + "the saved ones.",
  access: "write",
  openWorld: true,
  input: {
    projectLink: z.string().max(2048).optional()
      .describe("A website (yourbrand.com) or GitHub repository link, or a sentence about the business (12 to 2000 characters). Optional when files are given."),
    files: z.array(projectFileInput).max(maxProjectFiles).optional()
      .describe(`Up to ${maxProjectFiles} files saved with upload_onboarding_file, for oma-agent to read about the business.`),
  },
  covers: ["action:app/actions/project-setup.ts#submitProjectSetup"],
  run: async (input, context) => {
    const userId = context.user.id;
    await requireAgentsReady(userId);
    const value = input.projectLink ?? null;
    const attached = readProjectFiles(input.files?.length ? JSON.stringify(input.files) : null);
    if (!attached.ok) throw new McpToolError(attached.error);
    const { files } = attached;
    const described = describesProject(value) ? validateProjectDescription(value) : undefined;
    if (described && !described.ok) throw new McpToolError(described.error);
    const filesOnly = files.length > 0 && (typeof value !== "string" || !value.trim());
    let setup: ProjectSetupAnswers;
    if (filesOnly) setup = filesOnlySetup(files);
    else if (described) setup = described.setup;
    else {
      const links = validateProjectLinks(splitProjectLink(value));
      if (!links.ok) throw new McpToolError(linkError(value, links.errors));
      setup = links.setup;
    }
    if (files.length) setup = { ...setup, files };
    let delivery;
    try {
      delivery = await sendProjectSetup(userId, setup);
    } catch (error) {
      console.error("Project setup failed", error instanceof Error ? error.name : "Unknown error");
      throw new McpToolError("Something went wrong while starting. Try again.");
    }
    if (!delivery.ok) {
      refreshConsole("/onboarding");
      // Saved, but oma-agent didn't take it: retry_project_setup sends it again.
      return { started: false, saved: true, message: delivery.error, next: "/onboarding" };
    }
    refreshConsole("/campaigns", "/onboarding");
    return { started: true, next: "/onboarding/progress" };
  },
});

const retryProjectSetup = defineTool({
  name: "retry_project_setup",
  title: "Retry project setup",
  description: "Send the saved project link, description and files to oma-agent again, when read_onboarding_status shows "
    + "needsRetry (the agent didn't take it) or start_project_setup returned started: false.",
  access: "write",
  openWorld: true,
  input: {},
  covers: ["action:app/actions/project-setup.ts#retryProjectSetup"],
  run: async (_input, context) => {
    const userId = context.user.id;
    await requireAgentsReady(userId);
    let result;
    try {
      result = await retrySavedProjectSetup(userId);
    } catch (error) {
      console.error("Project setup retry failed", error instanceof Error ? error.name : "Unknown error");
      throw new McpToolError("Couldn’t retry project setup. Try again.");
    }
    if (result.error) throw new McpToolError(result.error);
    refreshConsole("/campaigns", "/onboarding");
    return { started: true, next: "/onboarding/progress" };
  },
});

const answerProjectSetupQuestion = defineTool({
  name: "answer_project_setup_question",
  title: "Answer project setup question",
  description: "Answer the question (or approval) the project setup run is waiting on. Read it from read_onboarding_status "
    + "`setupRun.prompt`, and pass its kind, id and generation back with the answer.",
  access: "write",
  input: {
    kind: z.enum(["clarify", "approval"]).describe("The prompt's kind: clarify for a question, approval for a command to allow."),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/).describe("The prompt's id from setupRun.prompt.id."),
    generation: z.number().int().nonnegative().describe("The prompt's generation from setupRun.prompt.generation."),
    answer: z.string().max(16_384)
      .describe("For clarify, the answer text (one of its choices, or your own words). For approval, once or deny."),
  },
  covers: ["action:app/actions/project-setup.ts#answerProjectSetupPrompt"],
  run: async (input, context) => {
    const userId = context.user.id;
    await requireAgentsReady(userId);
    const handle = readProjectSetup(userId)?.delivery?.runHandle;
    if (!handle) throw new McpToolError("This project setup run is no longer available.");
    try {
      await answerAgentPrompt(userId, handle, input, "default");
    } catch (error) {
      if (error instanceof AgentChatError) throw new McpToolError(error.message, { status: error.status });
      console.error("Project setup response failed", error instanceof Error ? error.name : "Unknown error");
      throw new McpToolError("Couldn’t send your response to project setup. Try again.");
    }
    return { answered: true };
  },
});

const skipProjectSetup = defineTool({
  name: "skip_project_setup",
  title: "Skip project setup",
  description: "Skip onboarding and go straight to Campaigns without a project link. Onboarding research then doesn't run; "
    + "only use it when the owner asks to skip setup. Has no effect once a project link was saved.",
  access: "write",
  idempotent: true,
  input: {},
  covers: ["action:app/actions/project-setup.ts#skipProjectSetup"],
  run: async (_input, context) => {
    await requireAgentsReady(context.user.id);
    const skipped = skipSavedProjectSetup(context.user.id);
    refreshConsole("/campaigns", "/onboarding");
    return { skipped, next: "/campaigns" };
  },
});

// --- The plan --------------------------------------------------------------------------------------------------------

const confirmOnboardingPlan = defineTool({
  name: "confirm_onboarding_plan",
  title: "Confirm onboarding plan",
  description: "Set up every campaign of the drafted onboarding plan at once (phase review, not revising, in "
    + "read_onboarding_progress), paused and ready to resume once their tools are connected. Campaigns named in leaveOut "
    + "leave the plan for good. To start with one and keep the others as ideas, as the Console does, use set_up_campaign.",
  access: "write",
  destructive: true,
  input: {
    leaveOut: z.array(z.string()).max(100).default([])
      .describe("Ids of plan campaigns (from read_onboarding_progress campaignIds) to leave out; they are removed. Empty keeps them all."),
  },
  covers: ["page:app/onboarding/plan/page.tsx"],
  run: async (input, context) => {
    await requireLinkedProject(context.user.id);
    const leaveOut = [...new Set(input.leaveOut)];
    if (leaveOut.some((id) => !workspaceId.safeParse(id).success)) throw new McpToolError("Couldn’t confirm your plan. Reload and try again.");
    try {
      await confirmOnboarding(leaveOut);
    } catch (error) {
      actionFailure(error, "Couldn’t confirm your plan. Try again.", "Onboarding confirmation failed");
    }
    // The action revalidates nothing: Home renders fresh when the Console opens it.
    return { confirmed: true, next: "/home" };
  },
});

const readFirstCampaignTool = defineTool({
  name: "read_first_campaign",
  title: "Read first campaign setup",
  description: "Read the steps that follow a finished plan, as the Console's setup chat shows them: the campaign ideas still "
    + "open (OMA's suggestion first), and the campaign being set up with its short plan, its team, how far its setup is "
    + "(planning, blocked, installing, installed, failed) and whether it runs. Pick an idea with set_up_campaign.",
  access: "read",
  input: {},
  covers: ["page:app/onboarding/plan/page.tsx", "route:app/api/first-campaign/route.ts#GET"],
  run: async (_input, context) => {
    await requireLinkedProject(context.user.id);
    try {
      const read = await readFirstCampaign(context.user.id);
      if ("next" in read) return { next: read.next };
      const { ideas, campaign, revising } = read.screen;
      return { ideas: ideas.filter(({ picked }) => !picked), campaign: campaign ?? null, revising, next: "/onboarding/plan" };
    } catch (error) {
      actionFailure(error, "Couldn’t read the campaign setup. Try again.", "First campaign read failed");
    }
  },
});

const setUpCampaignTool = defineTool({
  name: "set_up_campaign",
  title: "Set up campaign",
  description: "Set up one campaign of the onboarding plan, as picking it in the Console does (campaignIds in "
    + "read_onboarding_progress, or ideas in read_first_campaign). OMA writes a plan of its own for it and installs it; it "
    + "isn't started. The first one confirms the plan, and the others stay in it as ideas to set up any time later. Call it "
    + "again for a campaign whose setup stopped. Then add instructions with save_campaign_instructions, connect its tools, "
    + "and start it with set_campaign_run_state.",
  access: "write",
  idempotent: true,
  input: { campaignId: workspaceId.describe("The campaign's id in the plan.") },
  covers: ["action:app/actions/first-campaign.ts#pickCampaignAction"],
  run: async ({ campaignId }, context) => {
    await requireLinkedProject(context.user.id);
    try {
      await pickFirstCampaign(context.user.id, campaignId, 0);
    } catch (error) {
      actionFailure(error, "Couldn’t start setting up this campaign. Try again.", "Campaign setup failed");
    }
    refreshConsole("/home", "/campaigns", "/onboarding/plan");
    return { settingUp: campaignId, next: "/onboarding/plan" };
  },
});

const readCampaignThinkingTool = defineTool({
  name: "read_campaign_setup_thinking",
  title: "Read campaign setup thinking",
  description: "Read what OMA thinks and looks at while it writes a picked campaign's plan, as the Console shows its owner "
    + "meanwhile: thoughts and tool steps, oldest first, with credentials left out. Pass the cursor of the answer before "
    + "as after to get only what is new.",
  access: "read",
  input: {
    campaignId: workspaceId.describe("The campaign being set up (campaign in read_first_campaign)."),
    after: thinkingCursor.optional().describe("The cursor of the answer before."),
  },
  covers: ["route:app/api/first-campaign/thinking/route.ts#GET"],
  run: async ({ campaignId, after }, context) => {
    await requireLinkedProject(context.user.id);
    try {
      return await readCampaignThinking(campaignId, after);
    } catch (error) {
      actionFailure(error, "Couldn’t read what OMA is thinking. Try again.", "Campaign thinking read failed");
    }
  },
});

const requestOnboardingPlanChanges = defineTool({
  name: "request_onboarding_plan_changes",
  title: "Request onboarding plan changes",
  description: "Ask oma-agent to revise the onboarding plan before a campaign is picked, such as dropping a channel or \"Add a "
    + "campaign: …\". Attach files saved with upload_onboarding_file. No campaign can be set up until the revision "
    + "finishes; guide a running one with steer_onboarding_plan_revision.",
  access: "write",
  input: {
    changes: z.string().max(4000).default("").describe("What to change, in the owner's words. May be empty when files are attached."),
    files: z.array(planFileInput).max(5).optional().describe("Files saved with upload_onboarding_file to send with the request."),
  },
  covers: ["page:app/onboarding/plan/page.tsx"],
  run: async (input, context) => {
    await requireLinkedProject(context.user.id);
    const files = planFiles(input.files ?? []);
    if (!files) throw new McpToolError("Couldn’t send your files. Attach them again.");
    const request = planRequest(input.changes.trim(), files);
    if ("error" in request) throw new McpToolError(request.error);
    try {
      await requestOnboardingChanges(request.text);
    } catch (error) {
      actionFailure(error, "Couldn’t send your changes. Try again.", "Plan change request failed");
    }
    return { sent: request.text };
  },
});

const steerOnboardingPlanRevision = defineTool({
  name: "steer_onboarding_plan_revision",
  title: "Steer onboarding plan revision",
  description: "Give the plan revision that is running (read_onboarding_progress shows revising: true) more guidance, so "
    + "it changes course without waiting for it to finish. Fails with idle: true when no revision is running.",
  access: "write",
  input: {
    text: z.string().max(4000).default("").describe("The guidance, in the owner's words. May be empty when files are attached."),
    files: z.array(planFileInput).max(5).optional().describe("Files saved with upload_onboarding_file to send with the guidance."),
  },
  covers: ["page:app/onboarding/plan/page.tsx"],
  run: async (input, context) => {
    await requireLinkedProject(context.user.id);
    const files = planFiles(input.files ?? []);
    if (!files) throw new McpToolError("Couldn’t send your files. Attach them again.");
    const request = planRequest(input.text, files);
    if ("error" in request) throw new McpToolError(files.length || input.text.trim() ? request.error : "Say how the revision should change.");
    try {
      await steerOnboardingChanges(request.text);
    } catch (error) {
      if (error instanceof WorkspaceRequestError) {
        // An agent from before steering has no such route.
        if (error.status === 404) throw new McpToolError("Update the Agent to guide a revision while it runs.", { status: 404 });
        throw new McpToolError(error.message, { status: error.status, idle: error.status === 409 });
      }
      actionFailure(error, "Couldn’t send your guidance. Try again.", "Plan steer failed");
    }
    return { ok: true };
  },
});

// --- Onboarding files ----------------------------------------------------------------------------------------------

const uploadOnboardingFile = defineTool({
  name: "upload_onboarding_file",
  title: "Upload onboarding file",
  description: `Save one file about the business (up to ${mcpFileBytes / (1024 * 1024)} MB, as base64) with the onboarding `
    + "files, where brand research reads it and Brand · Assets lists it. Pass the returned id, name, size and type to "
    + "start_project_setup, or the returned path to request_onboarding_plan_changes. For bigger files (up to 1 GB) use "
    + "start_onboarding_file_upload.",
  access: "write",
  input: {
    name: z.string().min(1).max(200).describe("The file name, such as brand-guide.pdf."),
    type: z.string().max(120).default("").describe("The file's media type, such as application/pdf."),
    contentBase64: z.base64().min(1).max(mcpFileBase64).describe(`The file's bytes as base64, up to ${mcpFileBytes / (1024 * 1024)} MB decoded.`),
  },
  covers: ["route:app/api/onboarding/files/route.ts#POST"],
  run: (input, context) => saveOnboardingFile(context.user.id, { name: input.name, type: input.type, content: input.contentBase64 }),
});

const startOnboardingFileUpload = defineTool({
  name: "start_onboarding_file_upload",
  title: "Start onboarding file upload",
  description: "Start saving an onboarding file too big for upload_onboarding_file (up to 1 GB), sent in parts. Returns the "
    + "upload id and how many bytes oma-agent holds; then send the parts in order with upload_onboarding_file_part.",
  access: "write",
  input: {
    name: z.string().min(1).max(200).describe("The file name."),
    type: z.string().max(120).default("").describe("The file's media type."),
    size: z.number().int().positive().describe("The whole file's size in bytes."),
  },
  covers: ["route:app/api/onboarding/files/uploads/route.ts#POST"],
  run: (input, context) => startOnboardingFile(context.user.id, { name: input.name, type: input.type, size: input.size }),
});

const uploadOnboardingFilePart = defineTool({
  name: "upload_onboarding_file_part",
  title: "Upload onboarding file part",
  description: `Send one part (up to ${mcpFileBytes / (1024 * 1024)} MB, as base64) of a file started with `
    + "start_onboarding_file_upload, at the offset oma-agent last reported as `received`. Each answer gives the new "
    + "`received`; the last also gives the saved file's id, name, size, type and path.",
  access: "write",
  idempotent: true,
  input: {
    id: z.string().regex(/^[a-f0-9]{16}$/).describe("The upload id start_onboarding_file_upload returned."),
    offset: z.number().int().nonnegative().describe("Where this part starts in the file: the last `received`."),
    contentBase64: z.base64().min(1).max(mcpFileBase64).describe("The part's bytes as base64."),
  },
  covers: ["route:app/api/onboarding/files/uploads/[id]/route.ts#PUT"],
  run: (input, context) => saveOnboardingFilePart(context.user.id, { id: input.id, offset: input.offset, content: input.contentBase64 }),
});

// --- The agent onboarding backup (`/onboarding-backup`) --------------------------------------------------------------

/** `withUser` in the backup's actions: the agent's message, or its fallback copy. */
async function legacyStep<T>(operation: () => T | Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AgentChatError) throw new McpToolError(error.message, { status: error.status });
    console.error("Onboarding request failed", error instanceof Error ? error.name : "Unknown error");
    throw new McpToolError("Couldn’t update your setup. Try again.");
  }
}

const readLegacyOnboardingTool = defineTool({
  name: "read_legacy_onboarding",
  title: "Read legacy onboarding conversation",
  description: "Read the agent onboarding backup (the earlier conversation-led setup at /onboarding-backup): the questions "
    + "and answers so far and its step (intro, running with a question, failed, ready, or closed). Most owners use "
    + "start_project_setup instead.",
  access: "read",
  input: {},
  covers: ["page:app/onboarding-backup/page.tsx"],
  run: async (_input, context) => {
    await requireAgentsReady(context.user.id);
    return readLegacyOnboarding(context.user.id);
  },
});

const startLegacyOnboarding = defineTool({
  name: "start_legacy_onboarding",
  title: "Start legacy onboarding conversation",
  description: "Start (or resume after a failure) the agent onboarding backup's conversation, where oma-agent asks setup "
    + "questions one at a time. Returns the conversation as read_legacy_onboarding does.",
  access: "write",
  input: {},
  covers: ["action:app/onboarding-backup/actions.ts#startSetup"],
  run: (_input, context) => legacyStep(() => beginOnboarding(context.user.id)),
});

const refreshLegacyOnboarding = defineTool({
  name: "refresh_legacy_onboarding",
  title: "Refresh legacy onboarding conversation",
  description: "Check the agent onboarding backup's run for its next question or result, as the backup screen polls.",
  access: "write",
  idempotent: true,
  input: {},
  covers: ["action:app/onboarding-backup/actions.ts#refreshSetup"],
  run: (_input, context) => legacyStep(() => refreshOnboarding(context.user.id)),
});

const answerLegacyOnboardingQuestion = defineTool({
  name: "answer_legacy_onboarding_question",
  title: "Answer legacy onboarding question",
  description: "Answer the agent onboarding backup's current question (step.question in read_legacy_onboarding). For a "
    + "multi-select question, pass the chosen choices as a JSON array string.",
  access: "write",
  input: {
    id: z.string().min(1).max(256).describe("The question's id (step.question.id)."),
    generation: z.number().int().nonnegative().describe("The question's generation (step.question.generation)."),
    answer: z.string().max(1000).describe("The answer, up to 1000 characters; a JSON array of choices for multi-select."),
  },
  covers: ["action:app/onboarding-backup/actions.ts#answerSetup"],
  run: (input, context) => legacyStep(() => submitOnboardingAnswer(context.user.id, input)),
});

const finishLegacyOnboarding = defineTool({
  name: "finish_legacy_onboarding",
  title: "Finish legacy onboarding conversation",
  description: "Close the agent onboarding backup once its step is ready, and open Campaigns.",
  access: "write",
  idempotent: true,
  input: {},
  covers: ["action:app/onboarding-backup/actions.ts#finishSetup"],
  run: async (_input, context) => {
    const persistCompletion = process.env.NODE_ENV !== "development";
    if (!completeOnboarding(context.user.id, persistCompletion)) {
      throw new McpToolError("Setup isn’t ready to finish yet. Check read_legacy_onboarding.", { next: "/onboarding-backup" });
    }
    refreshConsole("/onboarding-backup", "/campaigns");
    return { finished: true, next: "/campaigns" };
  },
});

const skipLegacyOnboarding = defineTool({
  name: "skip_legacy_onboarding",
  title: "Skip legacy onboarding conversation",
  description: "Skip the agent onboarding backup's conversation (its Skip setup button) and open Campaigns.",
  access: "write",
  idempotent: true,
  input: {},
  covers: ["action:app/onboarding-backup/actions.ts#skipSetup"],
  run: async (_input, context) => {
    skipOnboarding(context.user.id);
    refreshConsole("/campaigns");
    return { skipped: true, next: "/campaigns" };
  },
});

const signIn = "An MCP client is already signed in as the installation owner by its API key";

export const area: ToolArea = {
  tools: [
    readOnboardingStatus, readOnboardingProgressTool, readOnboardingReportTool, readOnboardingPostImage,
    startProjectSetup, retryProjectSetup, answerProjectSetupQuestion, skipProjectSetup,
    readFirstCampaignTool, setUpCampaignTool, readCampaignThinkingTool, confirmOnboardingPlan, requestOnboardingPlanChanges,
    steerOnboardingPlanRevision,
    uploadOnboardingFile, startOnboardingFileUpload, uploadOnboardingFilePart,
    readLegacyOnboardingTool, startLegacyOnboarding, refreshLegacyOnboarding, answerLegacyOnboardingQuestion,
    finishLegacyOnboarding, skipLegacyOnboarding,
  ] as ToolArea["tools"],
  excluded: {
    "action:app/actions/auth.ts#loginAction": `${signIn}; sign-in only sets the browser's session cookie.`,
    "action:app/actions/auth.ts#registerAction": "Registration creates the installation's account before any MCP key can exist; keys belong to that account.",
    "action:app/actions/auth.ts#logoutAction": "Signing out ends the owner's browser sessions; a key holder must not sign the owner out. Revoke the key in Console instead.",
    "page:app/login/page.tsx": `${signIn}; the sign-in form has nothing else on it.`,
    "page:app/register/page.tsx": "The registration form runs before the account and its MCP keys exist.",
    "page:app/page.tsx": "Only redirects to /home; it has no content or action of its own.",
    "action:app/actions/first-campaign.ts#finishStepAction": "Only turns the setup chat's page to the next step; set_up_campaign, save_campaign_instructions and set_campaign_run_state do the work.",
    "action:app/actions/first-campaign.ts#goBackAction": "Only turns the setup chat's page to the step before; what the owner wrote and connected stays.",
    "action:app/actions/leave-setup.ts#leaveSetup": "Only sets the browser-session cookie oma-setup-later, which the Console layout reads to open before the plan is confirmed; it changes no server state, and MCP tools don't go through that layout gate.",
    "action:app/onboarding-backup/actions.ts#resetDevelopmentSetup": "Development-only: it resets the backup conversation only when NODE_ENV is development and otherwise just reads it (read_legacy_onboarding).",
  },
};
