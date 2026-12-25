/** Chat-area MCP tools for the pages around the chat: Home, History, agent activity and chat file attachments. */

import { z } from "zod";

import { campaignLines, mostActive, type OverviewCampaign } from "../../../chat-overview";
import { chatFileLimit, isVideoFile, maxAttachmentBytes, maxChatFileBytes, uploadChunkBytes } from "../../../chat-attachments";
import { approvalLevel, approvalModes, approvalOptions, campaignsUnderway, rulesLine, sessionDone, sharedApprovalLevel, tips,
  type ApprovalLevel, type TipName } from "../../../first-session";
import { agentRole } from "../../../onboarding-progress";
import { readDashboardAgentActivity } from "../../agent-activity";
import { loadPublicationCalendar } from "../../agent-publications";
import { loadAgentWorkspace, saveCampaignMode, workspaceId, workspaceRequest, WorkspaceRequestError, workspaceUpload,
  type AgentWorkspace, type SavedCampaign } from "../../agent-workspace";
import { readCampaignProgress } from "../../campaign-progress";
import { firstSessionOver, markSessionDone, readFirstSession } from "../../first-session";
import { readHistory } from "../../history";
import { readOnboarding } from "../../onboarding-progress";
import { readProjectSetup } from "../../project-setup";
import { setUserMark } from "../../user-marks";
import { defineTool, McpToolError, refreshConsole, type ConsoleTool } from "../registry";
import { ensureAgentSetup } from "./chat-shared";

const day = 24 * 60 * 60 * 1000;

/** Home's column: each installed campaign's line, as `campaign-column.tsx` builds it. */
async function campaignColumn() {
  const { records } = await loadAgentWorkspace();
  const saved = (records?.campaigns ?? []).filter(({ installationState }) => installationState === "installed");
  if (!records || !saved.length) return [];
  const now = Date.now();
  const [calendar, boards] = await Promise.all([
    loadPublicationCalendar({ start: new Date(now - 7 * day).toISOString(), end: new Date(now + 14 * day).toISOString() })
      .catch(() => ({ publications: [] })),
    Promise.all(saved.map((campaign) => readCampaignProgress(campaign.id).then(
      ({ board }) => board.state === "ready" ? board.tasks.map(({ title, status }) => ({ title, status })) : null,
      () => null,
    ))),
  ]);
  const agentIds = (workspace: AgentWorkspace, campaign: SavedCampaign) => [...new Set([
    ...campaign.agentIds, ...workspace.agents.filter((agent) => agent.campaignId === campaign.id).map((agent) => agent.id),
  ])];
  const campaigns: OverviewCampaign[] = saved.map((campaign, index) => {
    const ids = agentIds(records, campaign);
    return {
      id: campaign.id, name: campaign.name, description: campaign.description,
      running: campaign.lifecycleState === "resumed" || !campaign.lifecycleState,
      team: [...ids.filter((id) => id === campaign.orchestrator).map(() => "lead"), ...ids.filter((id) => id !== campaign.orchestrator).map(agentRole)],
      tasks: boards[index],
    };
  });
  const publications = calendar.publications.map(({ campaignId, status, kind, platform, at, deliveryState }) => ({
    campaignId, status, kind, platform, at, deliveryState,
  }));
  return campaignLines(campaigns, publications, now);
}

const readHome = defineTool({
  name: "read_home",
  title: "Read Home",
  description: "What Console's Home shows beside the workspace chat: while the first session runs, its state (plan, "
    + "checklist, ground rules, closed tips); afterwards what each campaign is doing and the most active one. mode is "
    + "\"session\", \"chat\" (setup was skipped or is over) or \"onboarding\" (no confirmed plan yet: use the onboarding "
    + "tools). Chat with OMA itself through send_chat_message and read_chat_messages.",
  access: "read",
  input: {},
  covers: ["page:app/(console)/(workspace)/home/page.tsx"],
  run: async (_input, context) => {
    const userId = context.user.id;
    ensureAgentSetup(userId);
    // As `home-read.ts`: someone who skipped setup has only the chat.
    let mode: "session" | "chat" | "onboarding" = "chat";
    let session: Awaited<ReturnType<typeof readFirstSession>> | null = null;
    let error: string | undefined;
    if (readProjectSetup(userId)?.setup.status !== "skipped") {
      try {
        // The refresh can save a tool connection, which releases drafts that waited for it: never for a read-only key.
        const refresh = context.principal.scopes.includes("oma:write");
        session = markSessionDone(userId, await readFirstSession(userId, { refresh }));
        mode = session.confirmed ? "session" : "onboarding";
      } catch (problem) {
        if (!(problem instanceof WorkspaceRequestError)) throw problem;
        if (firstSessionOver(userId)) mode = "chat";
        else { mode = "session"; error = problem.message; }
      }
    }
    if (mode === "onboarding") {
      return { mode, session, note: "The plan isn’t confirmed yet. Follow onboarding with the onboarding tools." };
    }
    const setUp = mode !== "session" || (session !== null && (sessionDone(session) || campaignsUnderway(session)));
    const campaigns = setUp ? await campaignColumn() : undefined;
    return {
      mode, ...(session && { session }), ...(error && { error }),
      column: setUp ? "campaigns" : "first-session",
      ...(campaigns && { campaigns, most_active: mostActive(campaigns) ?? null }),
      approval_levels: approvalOptions,
    };
  },
});

const levels = Object.keys(approvalModes) as [ApprovalLevel, ...ApprovalLevel[]];

const saveGroundRules = defineTool({
  name: "save_ground_rules",
  title: "Save ground rules",
  description: "Save Home's ground rules: what needs the owner's OK on every campaign of the plan. approvals: \"all\" "
    + "(nothing goes out until approved), \"big\" (replies go out on their own; posts, emails and pages wait) or \"none\" "
    + "(agents post on their own). Each campaign re-checks its own revision. Omit approvals to confirm the rules as they are.",
  access: "write",
  idempotent: true,
  input: { approvals: z.enum(levels).optional().describe("all, big or none. Omit to keep each campaign's current rules.") },
  covers: ["action:app/actions/home.ts#saveGroundRules"],
  run: async (input, context) => {
    const userId = context.user.id;
    ensureAgentSetup(userId);
    const level = input.approvals ?? null;
    let onboarding: Awaited<ReturnType<typeof readOnboarding>>;
    try {
      onboarding = await readOnboarding(userId);
    } catch {
      throw new McpToolError("Couldn’t reach your workspace. Try again.");
    }
    const plan = new Set(onboarding.progress.campaignIds);
    const campaigns = onboarding.records.campaigns.filter(({ id }) => !plan.size || plan.has(id));
    const problems: string[] = [];
    if (level) {
      const { mode, replies } = approvalModes[level];
      for (const campaign of campaigns) {
        const configuration = campaign.configuration;
        if (!configuration) {
          problems.push(`${campaign.name} isn’t set up yet, so its rules can’t change until it is.`);
          continue;
        }
        if (approvalLevel({ mode: configuration.mode ?? "approve", replies: configuration.replies ?? "approve" }) === level) continue;
        // As `saveCampaignModeAction` with an unchanged CAPTCHA choice and no badge choice.
        try {
          await saveCampaignMode(campaign.id, { revision: configuration.revision ?? "", mode, ...(mode === "approve" && { replies: replies === "auto" ? "auto" : "approve" }) });
        } catch (error) {
          problems.push(`${campaign.name}: ${error instanceof WorkspaceRequestError ? error.message : "Couldn’t save the campaign mode."}`);
        } finally {
          if (workspaceId.safeParse(campaign.id).success) refreshConsole("/campaigns/" + campaign.id, "/campaigns");
        }
      }
    }
    refreshConsole("/home");
    if (problems.length) throw new McpToolError(problems.join(" "));
    setUserMark(userId, "rules", "saved");
    const kept = campaigns.flatMap(({ configuration }) => configuration
      ? [{ mode: configuration.mode ?? "approve", replies: configuration.replies ?? "approve" }] : []);
    return { saved: rulesLine(level ?? sharedApprovalLevel(kept)) };
  },
});

const tipNames = Object.keys(tips) as [TipName, ...TipName[]];

const closeTip = defineTool({
  name: "close_tip",
  title: "Close tip",
  description: "Close one of the tips Home's chat shows, so it doesn't show again. Tips: " + tipNames.join(", ") + ".",
  access: "write",
  idempotent: true,
  input: { tip: z.enum(tipNames).describe("The tip to close.") },
  covers: ["action:app/actions/home.ts#closeTip"],
  run: async (input, context) => {
    setUserMark(context.user.id, `tip:${input.tip}`);
    return { closed: input.tip };
  },
});

const readHistoryTool = defineTool({
  name: "read_history",
  title: "Read History",
  description: "History: who did what in the campaigns (publications and tasks), newest first, one page at a time. Pass "
    + "campaign to filter to one campaign (ids are listed in the result's `campaigns`), and `nextBefore` from a page as "
    + "before for the next, older page; nextBefore null means there is no more.",
  access: "read",
  input: {
    campaign: workspaceId.optional().describe("Only this campaign's history (an id from `campaigns`)."),
    before: z.string().max(260).optional().describe("`nextBefore` of the previous page, to read older rows."),
  },
  covers: ["page:app/(console)/(workspace)/history/page.tsx", "action:app/actions/history.ts#loadMoreHistoryAction"],
  run: async (input, context) => {
    ensureAgentSetup(context.user.id);
    const { records } = await loadAgentWorkspace();
    const campaigns = (records?.campaigns ?? []).map(({ id, name }) => ({ id, name }));
    const page = await readHistory({ ...(input.before && { before: input.before }), ...(input.campaign && { campaign: input.campaign }) });
    return { campaigns, ...(input.campaign && { campaign: input.campaign }), ...page };
  },
});

const readAgentActivity = defineTool({
  name: "read_agent_activity",
  title: "Read agent activity",
  description: "How busy OMA's agent is right now (active runs and agents on the gateway) and the progress of the project "
    + "setup run the owner started at onboarding, as Console's activity indicator shows.",
  access: "read",
  input: {},
  covers: ["route:app/api/agent/activity/route.ts#GET"],
  run: (_input, context) => readDashboardAgentActivity(context.user.id),
});

/* Chat attachments, as `lib/server/uploads.ts` saves them for the chat composer. */

const chatFiles = "/workspace/chat-files";
const uploadId = z.string().regex(/^[a-f0-9]{16}$/);
const saved = z.object({ id: uploadId.optional(), path: z.string().min(1), name: z.string().min(1), size: z.number().int().positive(), type: z.string() });
const received = z.number().int().nonnegative();
const started = z.object({ id: uploadId, received });
const partSaved = z.union([saved.extend({ id: uploadId, received }), started]);
const unconfirmed = "oma-agent didn’t confirm the saved file. Update oma-agent and try again.";
const notAttached = "Couldn’t attach this file. Try again.";
const base64 = z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/, "Send the file's bytes as standard base64.");

function decode(content: string) {
  const bytes = Buffer.from(content, "base64");
  if (!bytes.byteLength) throw new McpToolError("That file is empty.");
  return bytes;
}

function attachBlocked(userId: string) {
  ensureAgentSetup(userId, "Connect oma-agent before attaching files.");
}

function agentRefusal(error: unknown): never {
  if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, { status: error.status });
  throw error;
}

const fileName = z.string().trim().min(1).max(255).describe("The file's name, with its extension (for example brief.pdf).");
const fileType = z.string().max(255).optional().describe("The file's media type, for example application/pdf. Omit when unknown.");

const attachChatFile = defineTool({
  name: "attach_chat_file",
  title: "Attach file to chat",
  description: `Save one file (up to ${maxAttachmentBytes / (1024 * 1024)} MB) in the agent workspace for a chat message, as `
    + "attaching in Console's chat composer does. Send its bytes base64-encoded; keep a call under about 6 MB of file so the "
    + "request stays within Console's 10 MB body limit. Pass the returned {name, type, size, path} in send_chat_message "
    + "attachments. For bigger files use start_chat_file_upload and upload_chat_file_part.",
  access: "write",
  input: { name: fileName, type: fileType, content_base64: base64.describe("The file's bytes, base64-encoded.") },
  covers: ["route:app/api/chat/files/route.ts#POST"],
  run: async (input, context) => {
    attachBlocked(context.user.id);
    const bytes = decode(input.content_base64);
    if (bytes.byteLength > maxAttachmentBytes) {
      throw new McpToolError(`Attach files up to ${maxAttachmentBytes / (1024 * 1024)} MB. Use start_chat_file_upload for bigger files.`);
    }
    try {
      const result = saved.safeParse(await workspaceRequest(chatFiles, { name: input.name, type: input.type ?? "", content: bytes.toString("base64") }, "POST"));
      if (!result.success) throw new McpToolError(unconfirmed);
      return result.data;
    } catch (error) {
      return agentRefusal(error);
    }
  },
});

const startChatFileUpload = defineTool({
  name: "start_chat_file_upload",
  title: "Start chat file upload",
  description: `Start a chat file too big for attach_chat_file (videos up to 1 GB, other files up to ${maxChatFileBytes / 1024 ** 2} MB). `
    + "Returns an upload id and how many bytes the agent holds (received). Then send the bytes in order with "
    + "upload_chat_file_part; the last part's answer has the saved file's path for send_chat_message attachments.",
  access: "write",
  input: { name: fileName, type: fileType, size: z.number().int().positive().describe("The whole file's size in bytes.") },
  covers: ["route:app/api/chat/files/uploads/route.ts#POST"],
  run: async (input, context) => {
    attachBlocked(context.user.id);
    const file = { name: input.name, type: input.type ?? "", size: input.size };
    if (file.size > chatFileLimit(file)) {
      throw new McpToolError(isVideoFile(file) ? "Attach videos up to 1 GB." : "Attach files up to 100 MB, or videos up to 1 GB.");
    }
    try {
      const result = started.safeParse(await workspaceRequest(chatFiles + "/uploads", file, "POST"));
      if (!result.success) throw new McpToolError(unconfirmed);
      return { ...result.data, max_part_bytes: uploadChunkBytes };
    } catch (error) {
      if (error instanceof WorkspaceRequestError && error.status === 404) throw new McpToolError("Update oma-agent to attach files over 8 MB.");
      return agentRefusal(error);
    }
  },
});

const uploadChatFilePart = defineTool({
  name: "upload_chat_file_part",
  title: "Upload chat file part",
  description: "Send the next part of a file started with start_chat_file_upload. offset is the `received` byte count the "
    + `previous answer gave (0 first). Each part is at most ${uploadChunkBytes / (1024 * 1024)} MB; keep parts under about 6 MB `
    + "so the base64 request stays within Console's 10 MB body limit. When the agent holds the whole file the answer has its "
    + "path; pass {name, type, size, path} in send_chat_message attachments.",
  access: "write",
  input: {
    upload_id: uploadId.describe("`id` from start_chat_file_upload."),
    offset: z.number().int().nonnegative().describe("Where this part starts: `received` from the previous answer."),
    content_base64: base64.describe("This part's bytes, base64-encoded."),
  },
  covers: ["route:app/api/chat/files/uploads/[id]/route.ts#PUT"],
  run: async (input, context) => {
    attachBlocked(context.user.id);
    const part = decode(input.content_base64);
    if (part.byteLength > uploadChunkBytes) throw new McpToolError(notAttached + ` Send parts up to ${uploadChunkBytes / (1024 * 1024)} MB.`);
    try {
      const result = partSaved.safeParse(await workspaceUpload(`${chatFiles}/uploads/${input.upload_id}?offset=${input.offset}`, new Uint8Array(part)));
      if (!result.success || result.data.id !== input.upload_id) throw new McpToolError(unconfirmed);
      return { ...result.data, done: "path" in result.data };
    } catch (error) {
      return agentRefusal(error);
    }
  },
});

export const pageTools: ConsoleTool[] = [
  readHome, saveGroundRules, closeTip, readHistoryTool, readAgentActivity, attachChatFile, startChatFileUpload, uploadChatFilePart,
] as ConsoleTool[];
