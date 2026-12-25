/**
 * MCP tools for approvals, publications, blocked tasks, task runs, calendar, previews and drafts.
 *
 * Every write runs the same `lib/server` call as `updateCampaignPublicationAction` (one tool per operation) or the
 * task actions, with the key's owner as approver/author, and answers with the action's own message.
 */

import { z } from "zod";

import { loadApprovalQueue } from "@/app/(console)/(workspace)/approvals/load-queue";
import { queueRows, type Row } from "@/app/(console)/(workspace)/approvals/queue";
import { weekGrid, weekParam } from "@/app/(console)/(workspace)/calendar/calendar-range";
import { approvalPath, blockedTaskPath, previewPath } from "../../../console-links";
import { maintenanceBoard } from "../../../incidents";
import { skippedLine, skipReasonKeys } from "../../../skip-reasons";
import { groupTasks, maxTaskComment, selectTaskBoard, taskComment, taskStatusLabel } from "../../../tasks";
import { actInLiveBrowser, liveBrowserAction, readLiveBrowser } from "../../agent-live-browser";
import {
  addPlannedPost, answerCampaignPublication, answerListingAccount, approveCampaignPublication, changeCampaignPublicationSchedule,
  deleteCampaignPublication, dropCampaignPublication, editCampaignPublication, finishCampaignPersonStep, loadPublicationCalendar,
  markCampaignPublicationPosted, postCampaignPublicationNow, readCampaignPublication, readListingAccount,
  removePlannedPost, restoreCampaignPublication, retryCampaignPublication, skipCampaignPublication, unapproveCampaignPublication,
  updatePlannedPost,
  type CampaignPublication,
} from "../../agent-publications";
import { listWorkspacePublications, loadAgentWorkspace, publicationRevision, WorkspaceRequestError } from "../../agent-workspace";
import { loadAsset, loadAssetLibrary } from "../../asset-library";
import { readBlockedTask, type BlockedTask } from "../../blocked-tasks";
import { findPreview, loadPreviewPart, previewFileUrl, previewSandbox, previewToken, validPreviewName } from "../../previews";
import {
  answerWorkspaceTask, listWorkspaceTasks, operateWorkspaceTask, postTaskComment, readTaskRun, readTaskRuns, readWorkspaceTask,
  type TaskOperation,
} from "../../workspace-tasks";
import { defineTool, McpToolError, refreshConsole, withImages, type ToolArea, type ToolContext } from "../registry";
import { askOwner } from "./ask-owner";

// ---------------------------------------------------------------------------------------------------------------
// Shared inputs and helpers
// ---------------------------------------------------------------------------------------------------------------

const campaignId = z.string().min(1).max(64).describe("Campaign id, from list_approvals, read_publication_calendar or list_campaigns.");
const publicationIdInput = z.string().regex(/^[a-f0-9]{32}$/)
  .describe("Publication id (32 hex characters), from list_approvals, read_publication_calendar or list_saved_publications.");
const revisionInput = z.number().int().positive()
  .describe("The publication's `revision` as you last read it (list_approvals or read_publication). A stale revision is refused, so nobody else's change slips in.");
const scheduleVersionInput = z.number().int().nonnegative()
  .describe("The publication's `scheduleVersion` as you last read it (list_approvals or read_publication).");
const reviewedStatus = z.enum(["pending_approval", "approved"])
  .describe("The publication's current `status` as you read it.");
const boardInput = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).describe("Kanban board slug, from list_kanban_tasks or list_approvals (blocked tasks' `board`).");
const taskIdInput = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).describe("Kanban task id on that board, from list_kanban_tasks or list_approvals.");
const previewName = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const CONSOLE = (path: string) => {
  const origin = URL.parse(process.env.OMA_APP_URL ?? "")?.origin;
  return origin ? origin + path : undefined;
};

/** The account must have finished agent setup, as `requireAgentSetup` checks, without Console's redirect. */
async function ensureAgentSetup(context: ToolContext) {
  // Loaded on use: agent-setup is `server-only`, which plain Node scripts (the parity test) can't import.
  const { needsAgentSetup } = await import("../../agent-setup");
  if (needsAgentSetup(context.user.id)) {
    throw new McpToolError("Finish OMA's agent setup in Console first (Console opens it at /agent-setup).");
  }
}

function excerpt(text: string, limit: number) {
  return text.length > limit ? text.slice(0, limit) + "…" : text;
}

/** The ids and versions a follow-up write needs, from a publication an operation returned. */
function brief(value: unknown) {
  if (!value || typeof value !== "object") return undefined;
  const item = value as Record<string, unknown>;
  const pick = ["id", "revision", "status", "schedule_version", "scheduled_at", "task_id", "deleted", "remake"] as const;
  const out = Object.fromEntries(pick.filter((key) => item[key] !== undefined).map((key) => [key, item[key]]));
  return Object.keys(out).length ? out : undefined;
}

/** A publication for a list: everything the review card shows, with long words and media summarised. */
function summarisePublication(campaign: { id: string; name: string }, item: CampaignPublication) {
  const { content, target, ...rest } = item;
  return {
    campaignId: campaign.id, campaignName: campaign.name, ...rest,
    content: {
      ...(content.title && { title: content.title }), text: excerpt(content.text, 600), textLength: content.text.length,
      media: content.media.map(({ kind, alt, role, title }) => ({ kind, ...(alt && { alt }), ...(role && { role }), ...(title && { title }) })),
      ...(content.fields && { fields: content.fields }),
      ...(content.code && { code: content.code.map(({ label }) => ({ label })) }),
    },
    target: target ? { ...target, text: excerpt(target.text, 400),
      parent: target.parent ? { ...target.parent, text: excerpt(target.parent.text, 400) } : null } : null,
    consolePath: approvalPath(campaign.id, item.id),
  };
}

/** A blocked task for a list: what it asks and how to answer it, without its whole thread and previews. */
function summariseTask(task: BlockedTask) {
  const { comments, previews, body, reason, ...rest } = task as BlockedTask & { body?: string; comments?: unknown[] };
  return {
    ...rest, reason: excerpt(reason, 600), ...(body && { body: excerpt(body, 600) }),
    commentCount: Array.isArray(comments) ? comments.length : 0,
    ...(previews?.length && { previews: previews.length }),
    consolePath: blockedTaskPath(task.board, task.id),
  };
}

function rowOut(row: Row) {
  if (row.type === "task") return { type: "task" as const, task: summariseTask(row.task) };
  const { entry } = row;
  return { type: row.type, ...(row.type === "draft" && row.linked && { linked: true }),
    publication: summarisePublication({ id: entry.campaignId, name: entry.campaignName }, entry.publication) };
}

/** Runs one publication operation as `updateCampaignPublicationAction` does: its errors, its message, its refresh. */
async function publicationChange(context: ToolContext, run: () => Promise<Record<string, unknown>>, ...extra: string[]) {
  await ensureAgentSetup(context);
  try {
    return await run();
  } catch (error) {
    if (error instanceof McpToolError) throw error;
    if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, error.code ? { code: error.code } : undefined);
    throw new McpToolError("Couldn’t update the publication.");
  } finally {
    refreshConsole("/approvals", "/calendar", ["/campaigns/[id]", "page"], ...extra);
  }
}

const textMedia = /^(?:text\/|application\/(?:json|xml|javascript|x-yaml|yaml|ld\+json)|image\/svg\+xml)/;
const maxInlineBytes = 2 * 1024 * 1024;

/** A file for an MCP client: text as text; other files as base64 only when asked and small enough. */
function fileOut(content: Buffer, mediaType: string, includeBinary: boolean) {
  if (textMedia.test(mediaType)) {
    const text = content.toString("utf8");
    return { encoding: "utf8" as const, content: excerpt(text, 200_000), truncated: text.length > 200_000 };
  }
  if (!includeBinary) return { encoding: "none" as const, note: "Binary file. Call again with include_binary: true for base64 content (up to 2 MB)." };
  if (content.byteLength > maxInlineBytes) return { encoding: "none" as const, note: "Too large to return inline (over 2 MB)." };
  return { encoding: "base64" as const, content: content.toString("base64") };
}

// ---------------------------------------------------------------------------------------------------------------
// Approvals queue, publications and the calendar
// ---------------------------------------------------------------------------------------------------------------

const listApprovals = defineTool({
  name: "list_approvals",
  title: "List approvals",
  app: "publication",
  description: "What waits on the owner, as Console's Approvals page shows it, across every campaign. `toApprove`: drafts "
    + "that wait for a yes (and approved \"you post\" ones waiting for the owner to post), by when they go out. `needsYou`: "
    + "publications held on the owner (questions to answer, a directory password, a step in the publisher's browser, a "
    + "blocked delivery to retry or drop) and Kanban tasks blocked on an answer, oldest first. Each publication carries the "
    + "`id`, `revision`, `scheduleVersion`, `status` and (when blocked) `blocked.digest` the write tools need; each task its "
    + "`board`, `id` and `block.event` for answer_blocked_task. Text is shortened; read_publication gives one in full.",
  access: "read",
  input: {
    campaign: z.string().min(1).max(64).optional().describe("Only this campaign's queue (its id). Omit for every campaign."),
    before: z.number().int().positive().optional().describe("With `campaign`: an older page, from that campaign's `nextCursor`."),
    publication_id: publicationIdInput.optional().describe("With `campaign`: make sure this exact publication is included, whatever its status."),
  },
  covers: ["page:app/(console)/(workspace)/approvals/page.tsx", "page:app/(console)/(workspace)/approvals/[campaign]/page.tsx"],
  run: async (input) => {
    const { groups, blocked, appLogins, error } = await loadApprovalQueue({
      campaign: input.campaign, before: input.campaign ? input.before : undefined,
      publication: input.campaign ? input.publication_id : undefined,
    });
    const linked = input.campaign && input.publication_id ? { campaignId: input.campaign, publicationId: input.publication_id } : undefined;
    const { drafts, blockers } = queueRows(groups, blocked.items, linked);
    return {
      ...(error && { error }),
      toApprove: drafts.map(rowOut),
      needsYou: blockers.map(rowOut),
      campaigns: groups.map(({ id, name, items, skipped, nextCursor, error: problem }) => ({
        id, name, publications: items.length, ...(skipped && { unreadable: skipped }), ...(nextCursor && { nextCursor }),
        ...(problem && { error: problem }),
      })),
      ...(blocked.more && { moreBlockedTasks: blocked.more }),
      ...(blocked.error && { blockedTasksError: blocked.error }),
      ...(Object.keys(appLogins).length && { appLogins }),
    };
  },
});

const readPublication = defineTool({
  name: "read_publication",
  title: "Read publication",
  app: "publication",
  description: "One publication in full, as its approval link and its draft editor show it: the exact words, media, target, "
    + "account options, schedule, delivery state and what it waits on, plus the agent that wrote it. Returns `revision`, "
    + "`scheduleVersion`, `status` and `blocked.digest` for the write tools.",
  access: "read",
  input: { campaign_id: campaignId, publication_id: publicationIdInput },
  covers: [
    "page:app/(console)/(workspace)/approvals/[campaign]/[publication]/page.tsx",
    "page:app/(console)/(workspace)/campaigns/[id]/drafts/[publication]/page.tsx",
    "route:app/api/campaigns/[id]/publications/[publicationId]/route.ts#GET",
  ],
  run: async (input) => {
    const [item, { records }] = await Promise.all([
      readCampaignPublication(input.campaign_id, input.publication_id), loadAgentWorkspace(),
    ]);
    if (!item) throw new McpToolError("This publication was not found in the campaign.");
    const campaign = records?.campaigns.find(({ id }) => id === input.campaign_id);
    const writer = item.author || campaign?.orchestrator || "";
    const agent = records?.agents.find(({ id }) => id === writer);
    return {
      campaignId: input.campaign_id, ...(campaign && { campaignName: campaign.name }), ...item,
      writer: writer && { id: writer, name: writer === campaign?.orchestrator ? "Team lead" : agent?.name ?? writer },
      consolePath: approvalPath(input.campaign_id, item.id),
    };
  },
});

const readBlockedTaskTool = defineTool({
  name: "read_blocked_task",
  title: "Read blocked task",
  description: "One Kanban task that is blocked on the owner, as its Approvals card shows it: the question in plain words, "
    + "the options and form questions it offers, the open `block.event` an answer must match, its thread and linked "
    + "previews. Board and id come from list_approvals (`needsYou` tasks) or list_kanban_tasks.",
  access: "read",
  input: { board: boardInput, task_id: taskIdInput },
  covers: ["page:app/(console)/(workspace)/approvals/page.tsx"],
  run: async (input) => {
    const { records } = await loadAgentWorkspace();
    const task = await readBlockedTask(records?.campaigns ?? [], input.board, input.task_id);
    if (!task) throw new McpToolError("This task isn’t blocked on you anymore, or isn’t on this board.");
    return { ...task, consolePath: blockedTaskPath(task.board, task.id) };
  },
});

const listSavedPublications = defineTool({
  name: "list_saved_publications",
  title: "List saved publications",
  description: "A campaign's saved publications as oma-agent stores them (every status, newest first), one page at a time. "
    + "Use `next_cursor` as `before` for the next page. For the review view of a single one use read_publication.",
  access: "read",
  input: {
    campaign_id: campaignId,
    before: z.number().int().positive().optional().describe("The previous page's `next_cursor`, for older publications."),
  },
  covers: ["action:app/actions/workspace.ts#loadSavedCampaignPublications"],
  run: async (input) => {
    if (input.before !== undefined && !publicationRevision.safeParse(input.before).success) throw new McpToolError("Invalid publications page.");
    try {
      return await listWorkspacePublications(input.campaign_id, input.before);
    } catch (error) {
      if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, { status: error.status });
      throw error;
    }
  },
});

const readCalendar = defineTool({
  name: "read_publication_calendar",
  title: "Read publication calendar",
  app: "calendar",
  description: "Every campaign's saved publications by when each goes (or went) live, as Console's Calendar shows them, plus "
    + "open ones with no time yet (`basis`: scheduled, published, unscheduled or blocked). Give `start`/`end` (at most 62 "
    + "days apart) or a `week`; omit both for this week. Each item has the `campaignId`, `id`, `revision` and "
    + "`scheduleVersion` that schedule_publication and the other publication tools need. `planned` lists the posts "
    + "planned but not made yet (OMA starts each one's content at `planAt`): change them with update_planned_post and "
    + "remove_planned_post, and plan more with add_planned_post.",
  access: "read",
  input: {
    start: z.string().optional().describe("Range start, ISO-8601 with offset, e.g. 2026-12-21T00:00:00Z. Needs `end`."),
    end: z.string().optional().describe("Range end, ISO-8601 with offset, at most 62 days after `start`."),
    week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("A day (YYYY-MM-DD) whose Monday-first week to show, when no start/end are given."),
    campaign: z.string().min(1).max(64).optional().describe("Only this campaign's publications (its id)."),
  },
  covers: ["page:app/(console)/(workspace)/calendar/page.tsx", "route:app/api/workspace/calendar/route.ts#GET"],
  run: async (input) => {
    const range = input.start || input.end ? { start: input.start ?? "", end: input.end ?? "" }
      : (({ start, end }) => ({ start, end }))(weekGrid(weekParam(input.week, undefined, new Date().toISOString().slice(0, 10))));
    try {
      const calendar = await loadPublicationCalendar({ ...range, campaign: input.campaign });
      return { ...range, ...calendar };
    } catch (cause) {
      if (cause instanceof WorkspaceRequestError) {
        throw new McpToolError(cause.status === 404 && cause.message === "Unknown workspace request."
          ? "The publication calendar needs a newer oma-agent." : cause.message, { status: cause.status });
      }
      throw cause;
    }
  },
});

// ---------------------------------------------------------------------------------------------------------------
// Publication operations: one tool per operation of updateCampaignPublicationAction
// ---------------------------------------------------------------------------------------------------------------

const publicationAction = "action:app/actions/workspace.ts#updateCampaignPublicationAction";

const approvePublication = defineTool({
  name: "approve_publication",
  title: "Approve publication",
  description: "Approve a draft waiting for approval at the exact revision you reviewed; OMA's publisher then sends it to "
    + "the network at its release time (or at once when it has none). Pass `schedule_version` as read. When the draft's "
    + "`accountChoice` is \"choose\", pass `account_id` from its `accountOptions`. If oma-agent answers code "
    + "`schedule_expired`, pick a new time with schedule_publication or use post_publication_now. A draft with "
    + "`launchFilm` is a launch film: approve it only when the person has watched it and said they like it.",
  access: "write",
  destructive: true,
  openWorld: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    schedule_version: scheduleVersionInput.optional().describe("The publication's `scheduleVersion` as you last read it; pass it whenever the publication has a release time."),
    account_id: z.string().min(1).max(256).optional().describe("The account to post from, from the publication's `accountOptions[].id`."),
  },
  covers: [publicationAction, "action:app/actions/workspace.ts#approveSavedCampaignPublication"],
  run: (input, context) => publicationChange(context, async () => {
    const publication = await approveCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, schedule_version: input.schedule_version || undefined, approver: context.user.id,
      ...(input.account_id && { account_id: input.account_id }),
    });
    return { message: publication.task_id ? "Publisher task saved." : "Approved · waiting for publisher", publication: brief(publication) };
  }, "/campaigns/" + input.campaign_id),
});

const postPublicationNow = defineTool({
  name: "post_publication_now",
  title: "Post publication now",
  description: "Approve (if pending) and send a publication to its network right away instead of at its release time. Only "
    + "where the publication's `canPostNow` is true. Needs its `revision`, `scheduleVersion` and `status` as read.",
  access: "write",
  destructive: true,
  openWorld: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    schedule_version: scheduleVersionInput, status: reviewedStatus,
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const publication = await postCampaignPublicationNow(input.campaign_id, input.publication_id, {
      revision: input.revision, schedule_version: input.schedule_version, status: input.status, approver: context.user.id,
    });
    return { message: publication.task_id ? "Publisher task saved." : "Approved · waiting for publisher", publication: brief(publication) };
  }),
});

const editPublication = defineTool({
  name: "edit_publication",
  title: "Edit publication",
  description: "Change a draft's words (and title, where the platform has one) without approving it. Returns the new "
    + "`revision`, which approve_publication then needs. Text at most 40,000 characters, title at most 256.",
  access: "write",
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    text: z.string().min(1).max(40000).describe("The full new text of the post."),
    title: z.string().max(256).optional().describe("The new title, for platforms with titles (blog posts, launches)."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const edited = await editCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, text: input.text, ...(typeof input.title === "string" && { title: input.title }),
    });
    return { message: "Edit saved. Approve it when it reads right.", publication: brief(edited) };
  }),
});

const editAndApprovePublication = defineTool({
  name: "edit_and_approve_publication",
  title: "Edit and approve publication",
  description: "Save new words for a draft and approve exactly that edit in one step, as Console's \"Save and approve\" does; "
    + "the publisher then sends it to the network. Pass `account_id` when the draft's `accountChoice` is \"choose\".",
  access: "write",
  destructive: true,
  openWorld: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    text: z.string().min(1).max(40000).describe("The full new text of the post."),
    title: z.string().max(256).optional().describe("The new title, for platforms with titles."),
    account_id: z.string().min(1).max(256).optional().describe("The account to post from, from `accountOptions[].id`."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const edited = await editCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, text: input.text, ...(typeof input.title === "string" && { title: input.title }),
    });
    // The reviewer approves the words they just wrote: the edit's own revision, so nobody else's change slips in.
    const approved = await approveCampaignPublication(input.campaign_id, input.publication_id, {
      revision: edited.revision, schedule_version: edited.schedule_version || undefined, approver: context.user.id,
      ...(input.account_id && { account_id: input.account_id }),
    });
    return { message: approved.task_id ? "Edit saved and approved. Publisher task saved." : "Edit saved and approved.", publication: brief(approved) };
  }),
});

const schedulePublication = defineTool({
  name: "schedule_publication",
  title: "Schedule publication",
  description: "Move a publication's release time (a draft, one waiting for approval, or an approved one not yet going out; "
    + "only where `scheduleEditable` is true), or a planned post's time (status `planned`). Returns the new `schedule_version` for later calls.",
  access: "write",
  idempotent: false,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput, schedule_version: scheduleVersionInput,
    status: z.enum(["draft", "pending_approval", "approved", "planned"]).describe("The publication's current `status` as you "
      + "read it, or `planned` for an item of the calendar's `planned` list."),
    scheduled_at: z.string().describe("The new release time, ISO-8601 with offset, e.g. 2026-12-24T09:30:00+05:45."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    if (input.status === "planned") {
      const moved = await updatePlannedPost(input.campaign_id, input.publication_id, input.schedule_version, { go_live_at: input.scheduled_at });
      return { message: "Time saved. OMA plans it a day before it goes live.",
        publication: { id: moved.id, status: "planned", scheduled_at: moved.go_live_at, schedule_version: moved.version } };
    }
    const updated = await changeCampaignPublicationSchedule(input.campaign_id, input.publication_id, {
      revision: input.revision, schedule_version: input.schedule_version, status: input.status, scheduled_at: input.scheduled_at,
    });
    return { message: "Release time saved.", publication: brief(updated) };
  }),
});

const calendarPage = "page:app/(console)/(workspace)/calendar/page.tsx";
const plannedId = z.string().regex(/^[a-f0-9]{32}$/).describe("Planned post id: an `id` in read_publication_calendar's `planned` list.");
const plannedVersion = z.number().int().positive()
  .describe("Its `scheduleVersion` in that list, or the `version` the last change returned. A stale one is refused.");
const plannedPlatform = z.string().max(64).regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/).describe("The platform's id, such as linkedin, x or wordpress.");
const plannedTime = z.string().describe("When it goes live, on any future day: ISO-8601 with offset, e.g. 2026-12-24T09:30:00+05:45.");
const plannedAccount = z.object({ id: z.string().min(1).max(256), name: z.string().min(1).max(256).optional() });
const plannedTopic = z.string().min(1).max(200);
const plannedNote = z.string().min(1).max(1000);

const addPlannedPostTool = defineTool({
  name: "add_planned_post",
  title: "Add planned post",
  description: "Plan a post for a campaign: a place on the calendar with no content yet. OMA makes its content a day before it "
    + "goes live (at once when less is left; not while the campaign is paused or in Control mode), and the draft then follows "
    + "the campaign's approval mode. Leave `topic` out to let the campaign's team lead choose it. Returns the planned post's "
    + "`id`, `version` and `plan_at`.",
  access: "write",
  idempotent: false,
  input: {
    campaign_id: campaignId, go_live_at: plannedTime, platform: plannedPlatform,
    kind: z.enum(["post", "pull-request", "profile-update"]).optional().describe("Default `post`."),
    account: plannedAccount.optional().describe("The account it goes out from, by the `id` the campaign's publications use; omit to let the team lead choose."),
    topic: plannedTopic.optional().describe("What it is about."),
    note: plannedNote.optional().describe("Anything the team should know when making it."),
  },
  covers: [calendarPage],
  run: ({ campaign_id, ...fields }, context) => publicationChange(context, async () => (
    { message: "Post planned.", planned_post: await addPlannedPost(campaign_id, fields) })),
});

const updatePlannedPostTool = defineTool({
  name: "update_planned_post",
  title: "Update planned post",
  description: "Change a planned post's time, topic, note, platform or account; give only what changes. A new time also moves when "
    + "OMA makes its content. Once OMA is making it, only `go_live_at` can change: edit the draft with edit_publication when "
    + "it is ready.",
  access: "write",
  idempotent: false,
  input: {
    campaign_id: campaignId, planned_id: plannedId, version: plannedVersion,
    go_live_at: z.string().optional().describe("A new time, on any future day: ISO-8601 with offset, e.g. 2026-12-24T09:30:00+05:45."),
    platform: plannedPlatform.optional().describe("Another platform's id, such as linkedin, x or wordpress."),
    account: plannedAccount.nullable().optional().describe("The account it goes out from; null lets the team lead choose."),
    topic: plannedTopic.nullable().optional().describe("What it is about; null lets the team lead choose."),
    note: plannedNote.nullable().optional().describe("Anything the team should know when making it; null clears it."),
  },
  covers: [publicationAction],
  run: ({ campaign_id, planned_id, version, ...fields }, context) => publicationChange(context, async () => {
    if (Object.values(fields).every((value) => value === undefined)) throw new McpToolError("Give at least one field to change.");
    return { message: "Planned post saved.", planned_post: await updatePlannedPost(campaign_id, planned_id, version, fields) };
  }),
});

const removePlannedPostTool = defineTool({
  name: "remove_planned_post",
  title: "Remove planned post",
  description: "Take a planned post off the calendar, so it isn't made and the campaign's team doesn't plan it again. A post that "
    + "already has a draft is a publication: use skip_publication or delete_publication for it.",
  access: "write",
  destructive: true,
  input: {
    campaign_id: campaignId, planned_id: plannedId, version: plannedVersion,
    reason: z.string().max(250).optional().describe("Why, for the campaign's team."),
  },
  covers: [calendarPage],
  run: (input, context) => publicationChange(context, async () => {
    const removed = await removePlannedPost(input.campaign_id, input.planned_id, input.version, input.reason?.trim());
    return { message: "Planned post removed.", planned_post: { id: removed.id, removed: true } };
  }),
});

const skipPublication = defineTool({
  name: "skip_publication",
  title: "Skip publication",
  description: "Turn down a draft waiting for approval so it never goes out, optionally saying why so OMA's team learns, and "
    + "optionally asking the team to make a better one (`remake`, only with a reason). It can be put back with "
    + "restore_publication. For a launch film (`launchFilm`), a reason or a note has the film changed and asked about "
    + "again, each time; without one the launch goes on without a film.",
  access: "write",
  destructive: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    why: z.array(z.enum(skipReasonKeys)).max(skipReasonKeys.length).default([]).describe("Reasons, each at most once: " + skipReasonKeys.join(", ") + "."),
    note: z.string().max(500).optional().describe("The owner's own words on why, at most 500 characters."),
    remake: z.boolean().optional().describe("Have the team make a better one once (needs a reason or a note)."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const words = input.note?.trim() ?? "";
    const skipped = await skipCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, why: input.why, ...(words && { note: words }), ...(input.remake === true && { remake: true }),
    });
    return { message: skippedLine(input.why.length > 0 || Boolean(words), skipped.remake === true) };
  }),
});

const deletePublication = defineTool({
  name: "delete_publication",
  title: "Delete publication",
  description: "The reviewer's no: delete a publication so it never goes out (only before the publisher claims it). With a "
    + "`reason`, OMA learns from it. It can be put back from History with restore_publication.",
  access: "write",
  destructive: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    reason: z.string().max(200).optional().describe("Why, in at most 200 characters; OMA learns from it."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const reason = input.reason?.trim() ?? "";
    await deleteCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, ...(reason && { reason }),
    });
    return { message: reason ? "Skipped. OMA learns from the reason." : "It won’t go out. You can put it back from History." };
  }),
});

const restorePublication = defineTool({
  name: "restore_publication",
  title: "Restore publication",
  description: "Put back a publication the owner skipped, deleted or cancelled (from History); it waits for approval again.",
  access: "write",
  input: { campaign_id: campaignId, publication_id: publicationIdInput },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    await restoreCampaignPublication(input.campaign_id, input.publication_id, { approver: context.user.id });
    return { message: "Put back. It waits for your approval in Approvals." };
  }),
});

const markPublicationPosted = defineTool({
  name: "mark_publication_posted",
  title: "Mark publication posted",
  description: "For a \"you post\" publication (`delivery: \"person\"`): tell OMA the owner posted it themselves, with the "
    + "post's link when known so OMA tracks replies to it.",
  access: "write",
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    url: z.string().max(2048).optional().describe("Link to the live post (https://…), if known."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const url = input.url?.trim() ?? "";
    const posted = await markCampaignPublicationPosted(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, ...(url && { url }),
    });
    const result = (posted as { result?: unknown }).result;
    return { message: result && typeof result === "object" && "url" in result && (result as { url?: unknown }).url
      ? "Thanks. OMA tracks replies to your post." : "Thanks. OMA finds your post and tracks replies to it." };
  }),
});

const readListingAccountTool = defineTool({
  name: "read_listing_account",
  title: "Read listing account",
  description: "The sign-in OMA keeps for a directory listing (its email, who made it, whether it is signed in), and whether the "
    + "directory needs the owner's password (see answer_listing_account). The password is never returned over MCP: the owner sees "
    + "it on the listing in Console's Approvals.",
  access: "read",
  input: { campaign_id: campaignId, publication_id: publicationIdInput },
  covers: ["route:app/api/campaigns/[id]/publications/[publicationId]/account/route.ts#GET"],
  run: async (input) => {
    const { account, ...listing } = await readListingAccount(input.campaign_id, input.publication_id);
    return { ...listing, account: account && { ...account, password: "Shown only in Console (Approvals)." } };
  },
});

const answerListingAccountTool = defineTool({
  name: "answer_listing_account",
  title: "Answer listing account",
  app: "secret",
  description: "For a directory listing held on `needsPassword`: get the password of the owner's existing account there, or "
    + "set `reset: true` to let OMA reset it through the inbox. The listing is then queued again. The password is never taken here: without "
    + "`reset` the result has status needs_owner and a Console link where the owner enters it.",
  access: "write",
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    reset: z.boolean().optional().describe("true: OMA resets the password through the inbox instead of asking the owner for it."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    if (!input.reset) {
      const listing = await readListingAccount(input.campaign_id, input.publication_id);
      if (!listing.needs_password) throw new McpToolError("This listing isn't waiting for a password.", { status: 409 });
      const publication = await readCampaignPublication(input.campaign_id, input.publication_id);
      if (publication?.revision !== input.revision) throw new McpToolError("This publication changed. Read it again and retry.", { status: 409 });
      const title = publication.content.title;
      return askOwner(context, {
        title: "Add your directory password", refresh: ["/approvals", "/calendar", ["/campaigns/[id]", "page"]],
        fields: [{ name: "password", label: "Directory account password", maxLength: 256, destination: "OMA’s agents, to sign in to the directory",
          hint: (title ? `For the listing “${excerpt(title, 80)}”` : "For the listing") + (listing.account ? ` (${listing.account.email}).` : ".") }],
        save: async ({ password }) => {
          await answerListingAccount(input.campaign_id, input.publication_id, { revision: input.revision, approver: context.user.id, password });
        },
      });
    }
    const answered = await answerListingAccount(input.campaign_id, input.publication_id,
      { revision: input.revision, approver: context.user.id, reset: true });
    return { message: answered.task_id ? "Thanks. The listing is queued again." : "Saved · waiting for publisher" };
  }),
});

const answerPublicationQuestions = defineTool({
  name: "answer_publication_questions",
  title: "Answer publication questions",
  description: "For a listing held on `needsInput`: answer every question its form asks (keys are the exact questions from "
    + "`needsInput.questions`). The listing is then queued again.",
  access: "write",
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    answers: z.record(z.string().min(1).max(160), z.string().max(1000))
      .describe("Each question from `needsInput.questions` mapped to its answer (at most 1000 characters)."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const answers = Object.fromEntries(Object.entries(input.answers).map(([question, answer]) => [question, answer.trim()]));
    const answered = await answerCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, answers,
    });
    return { message: answered.task_id ? "Thanks. The listing is queued again." : "Saved · waiting for publisher" };
  }),
});

const finishPersonStep = defineTool({
  name: "finish_publication_person_step",
  title: "Finish person step",
  description: "Tell the publisher the step it asked a person to do in its browser (`personStep`, such as a CAPTCHA) is "
    + "done, so it carries on. Do the step first with read_publisher_browser and act_in_publisher_browser.",
  access: "write",
  input: { campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    await finishCampaignPersonStep(input.campaign_id, input.publication_id, { revision: input.revision, approver: context.user.id });
    return { message: "Thanks. The publisher is carrying on." };
  }),
});

const retryPublication = defineTool({
  name: "retry_publication",
  title: "Retry publication",
  description: "Send a blocked delivery's same approved copy again, now or at `scheduled_at`. Needs the `blocked.digest` "
    + "of the error you saw (from list_approvals or read_publication). When it stopped because OMA wasn't sure who sent a "
    + "directory's mail (`blocked.nextStep` is `sender_mismatch`), show the person `blocked.mail` and pass their answer as `mail`.",
  access: "write",
  openWorld: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    result_digest: z.string().regex(/^[a-f0-9]{64}$/).describe("The publication's `blocked.digest`: the error being retried."),
    scheduled_at: z.string().optional().describe("Send it at this time instead of now (ISO-8601 with offset)."),
    mail: z.enum(["open", "confirmed"]).optional().describe("The person's own answer about that mail, never your guess: "
      + "`open` (it is real, OMA may open it) or `confirmed` (they confirmed the account themselves). Not with `scheduled_at`."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    const at = input.scheduled_at || undefined;
    await retryCampaignPublication(input.campaign_id, input.publication_id, {
      revision: input.revision, approver: context.user.id, result_digest: input.result_digest, ...(at && { scheduled_at: at }),
      ...(input.mail && { mail: input.mail }),
    });
    return { message: at ? "It goes out again at the time you picked." : "Trying it again now." };
  }),
});

const dropPublication = defineTool({
  name: "drop_publication",
  title: "Drop publication",
  description: "Give up on a blocked delivery so it never goes out and the campaign can fill its place. Pass the "
    + "`blocked.digest` of the error you saw, or, for a delivery card that asks the owner a question (a blocked task with "
    + "this `publicationId`), that task's `block.event` (\"Don't publish it\").",
  access: "write",
  destructive: true,
  input: {
    campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput,
    result_digest: z.string().regex(/^[a-f0-9]{64}$/).optional().describe("The publication's `blocked.digest`."),
    block_event: z.number().int().nonnegative().optional().describe("The open question's `block.event` of its delivery card."),
  },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    if (input.block_event !== undefined) {
      await dropCampaignPublication(input.campaign_id, input.publication_id,
        { revision: input.revision, approver: context.user.id, block_event: input.block_event });
      return { message: "It won’t go out. History shows you stopped it." };
    }
    await dropCampaignPublication(input.campaign_id, input.publication_id,
      { revision: input.revision, approver: context.user.id, result_digest: input.result_digest });
    return { message: "Dropped. The campaign can fill its place." };
  }),
});

const unapprovePublication = defineTool({
  name: "unapprove_publication",
  title: "Undo approval",
  description: "Undo a person's approval while nothing has gone out yet; the publication waits for approval again. Refused "
    + "once it is going out, went out, or in a campaign that approves publications itself.",
  access: "write",
  input: { campaign_id: campaignId, publication_id: publicationIdInput, revision: revisionInput, schedule_version: scheduleVersionInput },
  covers: [publicationAction],
  run: (input, context) => publicationChange(context, async () => {
    await unapproveCampaignPublication(input.campaign_id, input.publication_id,
      { revision: input.revision, schedule_version: input.schedule_version, approver: context.user.id });
    return { message: "Approval undone. It waits for approval again." };
  }),
});

// ---------------------------------------------------------------------------------------------------------------
// The publisher's live browser (picture and input; the VNC screen relay is excluded)
// ---------------------------------------------------------------------------------------------------------------

const browserTarget = z.string().regex(/^(?:[a-f0-9]{32}|t_[0-9a-f]{8})$/)
  .describe("A publication id whose `personStep` is open, or a publisher task id (t_xxxxxxxx) from a blocked task's `browserStep`.");
const browserCovers = [
  "route:app/api/campaigns/[id]/publications/[publicationId]/browser/route.ts#GET",
  "route:app/api/campaigns/[id]/tasks/[taskId]/browser/route.ts#GET",
];

function pictureOut(picture: Awaited<ReturnType<typeof readLiveBrowser>>, includeImage: boolean) {
  const { image, ...rest } = picture;
  // The screenshot goes back as MCP image content so the client's model can see where to click.
  return includeImage ? withImages({ ...rest, image: "attached as an image" }, [image])
    : { ...rest, image: "omitted (pass include_image: true for the screenshot)" };
}

const readPublisherBrowser = defineTool({
  name: "read_publisher_browser",
  title: "Read publisher browser",
  description: "The publisher's open browser tab while it waits on a person's step (a CAPTCHA or sign-in): its page URL, the "
    + "reason, the picture size and, with include_image, a screenshot as a data: URL. Coordinates for "
    + "act_in_publisher_browser are in that picture's pixels.",
  access: "read",
  openWorld: true,
  input: {
    campaign_id: campaignId, target_id: browserTarget,
    include_image: z.boolean().default(false).describe("Include the screenshot (a large base64 data: URL)."),
  },
  covers: browserCovers,
  run: async (input) => pictureOut(await readLiveBrowser(input.campaign_id, input.target_id), input.include_image),
});

const actInPublisherBrowser = defineTool({
  name: "act_in_publisher_browser",
  title: "Act in publisher browser",
  description: "Click, drag, type, press a key or scroll in the publisher's open tab during a person's step, then get the new "
    + "picture back. Finish a publication's step with finish_publication_person_step.",
  access: "write",
  openWorld: true,
  input: {
    campaign_id: campaignId, target_id: browserTarget,
    action: liveBrowserAction.describe("One of {type:'click',x,y}, {type:'drag',x,y,toX,toY}, {type:'text',text}, "
      + "{type:'key',key:'Enter'|'Tab'|'Backspace'|'Escape'|'ArrowUp'|'ArrowDown'|'Space'}, {type:'scroll',dy}."),
    include_image: z.boolean().default(false).describe("Include the new screenshot (a large base64 data: URL)."),
  },
  covers: [
    "route:app/api/campaigns/[id]/publications/[publicationId]/browser/route.ts#POST",
    "route:app/api/campaigns/[id]/tasks/[taskId]/browser/route.ts#POST",
  ],
  run: async (input) => pictureOut(await actInLiveBrowser(input.campaign_id, input.target_id, input.action), input.include_image),
});

// ---------------------------------------------------------------------------------------------------------------
// Kanban tasks
// ---------------------------------------------------------------------------------------------------------------

const uncertainUpdate = "Couldn’t confirm the task update. Refresh the list before retrying.";

function refreshTasks() {
  refreshConsole("/approvals", "/campaigns", ["/campaigns/[id]", "page"]);
}

function taskFailure(error: unknown): never {
  throw new McpToolError(error instanceof WorkspaceRequestError && error.status < 500 ? error.message : uncertainUpdate);
}

const listKanbanTasks = defineTool({
  name: "list_kanban_tasks",
  title: "List Kanban tasks",
  app: "tasks",
  description: "Kanban tasks across every workspace board (or one board), grouped by status. Blocked tasks are answered with answer_blocked_task (see list_approvals). Use read_kanban_task for one task.",
  access: "read",
  input: { board: boardInput.optional().describe("Only this board's tasks (its slug). Omit for every board.") },
  covers: ["page:app/(console)/(workspace)/approvals/page.tsx"],
  run: async (input, context) => {
    // Exact Maintenance links work before campaign setup without opening other boards.
    if (input.board !== maintenanceBoard) await ensureAgentSetup(context);
    let boards;
    try {
      boards = await listWorkspaceTasks();
    } catch {
      throw new McpToolError("Couldn’t load Kanban tasks. Check that oma-agent is running, then try again.");
    }
    const filtered = input.board === undefined ? undefined : selectTaskBoard(boards, input.board);
    if (input.board !== undefined && !filtered) throw new McpToolError("This board was not found.");
    const visible = filtered ? [filtered] : boards;
    return {
      boards: boards.map(({ slug, name, unavailable, tasks }) => ({ slug, name, tasks: tasks.length, ...(unavailable && { unavailable }) })),
      groups: groupTasks(visible).map(({ status, rows }) => ({
        status, label: taskStatusLabel(status),
        tasks: rows.map(({ board, task }) => ({ board: board.slug, boardName: board.name, id: task.id, title: task.title,
          assignee: task.assignee, createdAt: task.createdAt, commentCount: task.commentCount,
          ...(task.summary && { summary: excerpt(task.summary, 300) }) })),
      })),
    };
  },
});

const readKanbanTask = defineTool({
  name: "read_kanban_task",
  title: "Read Kanban task",
  app: "tasks",
  description: "One Kanban task: description, latest update, why it is blocked, its comments and "
    + "its runs (newest first; read one with read_task_run).",
  access: "read",
  input: { board: boardInput, task_id: taskIdInput },
  covers: ["page:app/(console)/(workspace)/approvals/page.tsx"],
  run: async (input) => {
    const [detail, runs] = await Promise.all([
      readWorkspaceTask(input.board, input.task_id), readTaskRuns(input.board, input.task_id).catch(() => null),
    ]);
    return {
      ...detail, statusLabel: taskStatusLabel(detail.task.status),
      runs: runs ? runs.map(({ id, profile, status, outcome, startedAt, endedAt }) => ({ id, profile, status, outcome, startedAt, endedAt })) : null,
      ...(detail.task.status === "blocked" && { answerIn: blockedTaskPath(input.board, input.task_id) }),
    };
  },
});

const readTaskRunTool = defineTool({
  name: "read_task_run",
  title: "Read task run",
  description: "One run of a Kanban task with its thinking trace: what the agent thought, said, and which tools it called, "
    + "step by step. Run ids come from read_kanban_task's `runs`. Each step's text is shortened unless full_steps is true.",
  access: "read",
  input: {
    board: boardInput, task_id: taskIdInput,
    run: z.number().int().min(1).describe("The run's id, from read_kanban_task `runs[].id`."),
    full_steps: z.boolean().default(false).describe("Return each step's whole text (up to 8,000 characters each)."),
  },
  covers: ["page:app/(console)/(workspace)/approvals/page.tsx"],
  run: async (input) => {
    const run = await readTaskRun(input.board, input.task_id, input.run);
    return input.full_steps ? run : { ...run, steps: run.steps.map((step) => ({ ...step, text: excerpt(step.text, 1500) })) };
  },
});

const commentOnKanbanTask = defineTool({
  name: "comment_on_task",
  title: "Comment on task",
  description: "Post a comment on a Kanban task as the owner (1–4,000 characters); the task's agent reads it.",
  access: "write",
  input: {
    board: boardInput, task_id: taskIdInput,
    comment: z.string().max(maxTaskComment).describe("The comment, 1–4,000 characters."),
  },
  covers: ["action:app/actions/tasks.ts#commentOnTask"],
  run: async (input, context) => {
    const body = taskComment.safeParse(input.comment);
    if (!body.success) throw new McpToolError("Enter a comment of 1–4,000 characters.");
    try {
      await postTaskComment(input.board, input.task_id, body.data, context.user.email);
    } catch (error) {
      taskFailure(error);
    }
    refreshConsole("/approvals");
    return { message: "Comment posted." };
  },
});

const answerBlockedTaskTool = defineTool({
  name: "answer_blocked_task",
  title: "Answer blocked task",
  description: "Answer a Kanban task that is blocked on the owner, with one of its offered options (index into "
    + "`block.options`) or the owner's own instructions; the task then continues. `block_event` is the task's open "
    + "`block.event` from list_approvals or read_blocked_task, so a stale answer is refused.",
  access: "write",
  input: {
    board: boardInput, task_id: taskIdInput,
    block_event: z.number().int().describe("The task's open `block.event`."),
    option: z.number().int().min(0).max(4).optional().describe("Index of the chosen option in `block.options`."),
    instructions: z.string().max(maxTaskComment).optional().describe("The owner's own answer instead of an option, 1–4,000 characters."),
  },
  covers: ["action:app/actions/tasks.ts#answerBlockedTask"],
  run: async (input, context) => {
    const body = input.instructions?.trim() ?? "";
    const answer = input.option !== undefined && !body ? { option: input.option }
      : input.option === undefined && body && body.length <= maxTaskComment ? { body } : null;
    if (!answer) throw new McpToolError("Pick an answer, or write instructions of 1–4,000 characters.");
    let status: string;
    try {
      ({ status } = await answerWorkspaceTask(input.board, input.task_id, input.block_event, answer, context.user.email));
    } catch (error) {
      taskFailure(error);
    }
    refreshTasks();
    return { message: `Sent. The task continues${status ? ` (${taskStatusLabel(status)})` : ""}.`, status };
  },
});

const operated: Record<TaskOperation, string> = {
  stop: "Task stopped. It waits in Approvals until you tell it how to continue.", complete: "Task marked done.", archive: "Task archived.",
};

function taskOperationTool(action: TaskOperation, name: string, title: string, description: string, destructive = false) {
  return defineTool({
    name, title, description, access: "write", destructive, idempotent: true,
    input: { board: boardInput, task_id: taskIdInput },
    covers: ["action:app/actions/tasks.ts#operateTask"],
    run: async (input, context) => {
      let status: string;
      try {
        ({ status } = await operateWorkspaceTask(input.board, input.task_id, action, context.user.email));
      } catch (error) {
        taskFailure(error);
      }
      refreshTasks();
      return { message: operated[action], status };
    },
  });
}

const stopKanbanTask = taskOperationTool("stop", "stop_kanban_task", "Stop task",
  "Stop a running or queued Kanban task; it then waits in Approvals until the owner says how to continue.");
const completeKanbanTask = taskOperationTool("complete", "complete_kanban_task", "Mark task done", "Mark a Kanban task done.");
const archiveKanbanTask = taskOperationTool("archive", "archive_kanban_task", "Archive task",
  "Archive a Kanban task so it leaves the boards.", true);

// ---------------------------------------------------------------------------------------------------------------
// Assets (previews) and uploaded files
// ---------------------------------------------------------------------------------------------------------------

const assetCampaign = previewName.describe("The asset's campaign id, from list_asset_library.");
const assetName = previewName.describe("The asset's name, from list_asset_library.");

const listAssetLibrary = defineTool({
  name: "list_asset_library",
  title: "List asset library",
  app: "assets",
  description: "Everything agents made for the owner to review (pages, images, videos, documents), by campaign, newest "
    + "first, as each campaign's Assets tab in Console lists them, with signed links to view each (valid 12 hours, relative to "
    + "Console). Read one with read_library_asset.",
  access: "read",
  input: { campaign: previewName.optional().describe("Only this campaign's assets (its id).") },
  // A campaign's Assets tab lists what it made; the rail's library of every campaign's assets is gone.
  covers: ["page:app/(console)/(workspace)/campaigns/[id]/page.tsx"],
  run: async (input) => {
    const library = await loadAssetLibrary(input.campaign);
    if (library.error) throw new McpToolError(library.error);
    return { ...library, assets: library.assets.map((asset) => ({ ...asset, consolePath: previewPath(asset.campaign, asset.name) })) };
  },
});

const readLibraryAsset = defineTool({
  name: "read_library_asset",
  title: "Read library asset",
  description: "One asset at its newest version (or `version`): its type, files with signed links, the publications that use "
    + "it and their status, and its versions. Read a file's contents with read_preview_file.",
  access: "read",
  input: {
    campaign: assetCampaign, name: assetName,
    version: z.number().int().min(1).max(999999).optional().describe("A version number from `versions`; omit for the newest."),
  },
  covers: ["page:app/(console)/(workspace)/previews/[campaign]/[name]/page.tsx"],
  run: async (input) => {
    const asset = await loadAsset(input.campaign, input.name, input.version);
    if (!asset) throw new McpToolError("This asset was not found.");
    const file = (path: string) => previewFileUrl(input.campaign, input.name, asset.shown.version, path);
    return {
      ...asset,
      links: {
        entry: file(asset.entry.path), download: file(asset.main.path),
        ...(asset.video && { video: file(asset.video.path) }), ...(asset.thumbnail && { thumbnail: file(asset.thumbnail.path) }),
      },
      consolePath: previewPath(input.campaign, input.name, asset.shown.version),
    };
  },
});

const getAssetPreviewLink = defineTool({
  name: "get_asset_preview_link",
  title: "Get asset preview link",
  description: "A fresh signed link to view one asset version in a browser (valid 12 hours, no sign-in needed), as Console's "
    + "preview modal uses, with the asset's versions. `url` is absolute when OMA_APP_URL is set; `src` is relative to Console.",
  access: "read",
  input: {
    campaign: assetCampaign, name: assetName,
    version: z.number().int().min(1).optional().describe("A version number; omit for the newest."),
  },
  covers: ["route:app/api/previews/[campaign]/[name]/route.ts#GET"],
  run: async (input) => {
    if (!validPreviewName(input.campaign) || !validPreviewName(input.name)) throw new McpToolError("This preview was not found.");
    const preview = await findPreview(input.campaign, input.name);
    if (!preview) throw new McpToolError("This preview was not found.");
    const shown = preview.versions.find((item) => item.version === input.version) ?? preview.versions[0];
    const entry = shown.entry.split("/").map(encodeURIComponent).join("/");
    const src = `/preview-files/${previewToken(input.campaign, input.name, shown.version)}/${entry}`;
    return {
      campaign: input.campaign, name: input.name, title: shown.title, version: shown.version, latest: preview.versions[0].version,
      versions: preview.versions.map(({ version, createdAt }) => ({ version, createdAt })),
      src, ...(CONSOLE(src) && { url: CONSOLE(src) }), sandbox: previewSandbox,
    };
  },
});

const readPreviewFile = defineTool({
  name: "read_preview_file",
  title: "Read preview file",
  description: "The contents of one file of an asset version (its page's HTML, a script, an image…), as the signed preview "
    + "link serves it. Text comes back as text; other files as base64 only with include_binary. Omit `path` for the "
    + "version's entry file.",
  access: "read",
  input: {
    campaign: assetCampaign, name: assetName,
    version: z.number().int().min(1).optional().describe("A version number; omit for the newest."),
    path: z.string().max(512).optional().describe("File path inside the version, from read_library_asset; omit for the entry file."),
    include_binary: z.boolean().default(false).describe("Return non-text files as base64 (up to 2 MB)."),
  },
  covers: ["route:app/preview-files/[token]/[[...path]]/route.ts#GET"],
  run: async (input) => {
    const preview = await findPreview(input.campaign, input.name);
    if (!preview) throw new McpToolError("This preview is not available.");
    const shown = preview.versions.find((item) => item.version === input.version) ?? preview.versions[0];
    const path = input.path || shown.entry;
    // One part is more than this tool returns of any file.
    const file = await loadPreviewPart(input.campaign, input.name, shown.version, path);
    if (!file) throw new McpToolError("This preview file is not available.");
    return { campaign: input.campaign, name: input.name, version: shown.version, path, mediaType: file.mediaType,
      size: file.size, ...fileOut(Buffer.from(file.content), file.mediaType, input.include_binary) };
  },
});

const readUpload = defineTool({
  name: "read_upload",
  title: "Read uploaded file",
  description: "One file the owner gave at onboarding (shown on the Assets page): its name, type, size, and its contents "
    + "(text as text; other files as base64 only with include_binary). Upload ids are 16 hex characters from the "
    + "onboarding/uploads list.",
  access: "read",
  input: {
    upload_id: z.string().regex(/^[a-f0-9]{16}$/).describe("The upload's id (16 hex characters)."),
    include_binary: z.boolean().default(false).describe("Return non-text files as base64 (up to 2 MB)."),
  },
  covers: ["route:app/api/uploads/[id]/route.ts#GET"],
  run: async (input) => {
    // Loaded on use: uploads is `server-only`.
    const { loadUpload } = await import("../../uploads");
    const result = await loadUpload(input.upload_id);
    if (!result) throw new McpToolError("This file was not found.");
    const content = Buffer.from(result.content, "base64");
    return { id: input.upload_id, filename: result.filename, mediaType: result.mediaType, size: content.byteLength,
      ...fileOut(content, result.mediaType, input.include_binary) };
  },
});

export const area: ToolArea = {
  tools: [
    listApprovals, readPublication, readBlockedTaskTool, listSavedPublications, readCalendar,
    approvePublication, postPublicationNow, editPublication, editAndApprovePublication, schedulePublication,
    addPlannedPostTool, updatePlannedPostTool, removePlannedPostTool, skipPublication,
    deletePublication, restorePublication, markPublicationPosted, readListingAccountTool, answerListingAccountTool,
    answerPublicationQuestions, finishPersonStep, retryPublication, dropPublication, unapprovePublication,
    readPublisherBrowser, actInPublisherBrowser,
    listKanbanTasks, readKanbanTask, readTaskRunTool, commentOnKanbanTask, answerBlockedTaskTool,
    stopKanbanTask, completeKanbanTask, archiveKanbanTask,
    listAssetLibrary, readLibraryAsset, getAssetPreviewLink, readPreviewFile, readUpload,
  ] as ToolArea["tools"],
  excluded: {
    "action:app/actions/post-media.ts#postFilesAction":
      "Lists the campaign's pictures, videos and PDFs for the edit page's picker; list_asset_library and read_library_asset return the same files.",
    "action:app/actions/post-media.ts#addPostFileAction":
      "Keeps a file the owner chose in the browser as a campaign asset for the edit page; it needs that browser upload.",
    "action:app/actions/post-media.ts#linkPostFileAction":
      "Puts a picture the owner picked on the edit page online for a launch form, which takes only links; an agent publishes its own pictures.",
    "route:app/api/approvals/waiting/route.ts#GET":
      "Tells the rail whether to draw its red dot on Approvals; list_approvals returns the same rows with everything in them.",
    "route:app/api/campaigns/[id]/publications/[publicationId]/browser/screen/route.ts#GET":
      "Returns a loopback noVNC port and VNC password for Console's live screen relay; a remote MCP client can't reach it and should not get the VNC secret. read_publisher_browser and act_in_publisher_browser cover the same step.",
    "route:app/api/campaigns/[id]/tasks/[taskId]/browser/screen/route.ts#GET":
      "Returns a loopback noVNC port and VNC password for Console's live screen relay; a remote MCP client can't reach it and should not get the VNC secret. read_publisher_browser and act_in_publisher_browser cover the same step.",
  },
};
