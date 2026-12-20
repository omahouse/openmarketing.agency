/** The tasks on a campaign's board that stopped and wait for someone, each with the reason its agent gave. */

import { deliveryCardPublication, isPlain, isRunFailure, taskTitle, type CampaignBlocker, type DeliveryCard } from "../campaign-overview";
import { clip } from "../onboarding-findings";
import { blockedReason, type TaskBoard, type TaskDetail, type TaskThread } from "../tasks";
import { readCampaignPublication } from "./agent-publications";
import { listWorkspaceTasks, readWorkspaceTask } from "./workspace-tasks";

/** At most this many are read in full; the rest are counted and open from Tasks. */
const shown = 8;

export type CampaignBlockers = { items: CampaignBlocker[]; more: number; error?: string };

/**
 * The campaign's board. A campaign saves its board by name, such as "Social & Community", the way the agent matches
 * it; the board's own key is `campaign-<id>`. The name decides when exactly one board has it, else the key.
 */
export function campaignBoard(boards: TaskBoard[], campaign: { id: string; board: string }) {
  const name = campaign.board.trim();
  const named = name ? boards.filter((board) => board.name === name || board.slug === name) : [];
  return named.length === 1 ? named[0] : boards.find((board) => board.slug === `campaign-${campaign.id}`);
}

function firstParagraph(body: string | undefined) {
  return body?.trim().split(/\n\s*\n/)[0]?.trim() ?? "";
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim();

/** Why OMA stopped a task that has no stop summary of its own, from its last run's error. */
function stoppedSummary(reason: string) {
  return /exited with code 1(?:30|43)\b|interrupted/i.test(reason)
    ? "Its run was stopped before it finished, for example by a restart, so OMA paused the task."
    : "Its runs kept failing, so OMA paused the task.";
}

/**
 * What a blocked task shows the reviewer. The plain words come first: the agent's summary of its question, or why
 * OMA stopped it. Worker errors, task ids and timestamps go to the technical details, never to the card's text; the
 * task's description and its comments are in the card's thread.
 */
export function blockerText(detail: TaskDetail | undefined, reason: string, failure = "") {
  const stopped = Boolean(detail?.stopSummary?.trim()) || (!detail?.block?.options.length && isRunFailure(reason));
  // A stopped task's question, if any, is an old one that was answered: its last error says why it stopped.
  const error = stopped ? failure.trim() || reason : reason;
  const comments = detail?.comments ?? [];
  // kanban_block saves the question as a comment, with the agent's plain summary of it.
  const asked = stopped ? undefined : comments.findLast(({ body }) => squash(body).startsWith(squash(reason).slice(0, 200)));
  const summary = stopped ? detail?.stopSummary?.trim() || stoppedSummary(error)
    : [asked?.userSummary, reason, detail?.userSummary].map((text) => text?.trim() ?? "").find(isPlain)
      ?? "The agent needs an answer before it can continue.";
  return { reason: error, summary, stopped };
}

/** The newest comments a card carries; the older ones are counted, and open from the task. */
const threadComments = 12;
/** Caps on each text a card carries, so a long thread stays a small page; the task shows them whole. */
const threadLimits = { body: 4000, summary: 600, comment: 1500 };

/**
 * The task as written and its comments, oldest first, for the card's thread. A card keeps the newest comments and
 * counts the rest with the ones Kanban already left out, so nothing goes missing without a note.
 */
export function taskThread(detail: TaskDetail | undefined): TaskThread {
  if (!detail) return { comments: [], commentsOmitted: 0 };
  const kept = detail.comments.slice(-threadComments);
  // A summary that only repeats the text, or text that only repeats the summary, shows once: compared before the caps.
  const pair = (text: string, summary: string | null | undefined) => {
    const plain = summary?.trim() ?? "";
    const full = text.trim() === plain ? "" : text.trim();
    return { full: clip(full, threadLimits.comment), plain: plain ? clip(plain, threadLimits.summary) : undefined };
  };
  const task = pair(detail.body, detail.userSummary);
  const body = task.full && clip(detail.body.trim(), threadLimits.body);
  return {
    ...(body && { body }), ...(task.plain && { bodySummary: task.plain }),
    comments: kept.map((comment) => {
      const { full, plain } = pair(comment.body, comment.userSummary);
      return { ...comment, body: full, userSummary: plain ?? null };
    }),
    commentsOmitted: detail.commentsOmitted + detail.comments.length - kept.length,
  };
}

/**
 * A task as a person reads it: a delivery card is named for its post, read from the campaign, and while its publisher
 * holds the claim it carries the publication, so the owner can choose not to publish it. Other titles stay.
 */
export async function namedCard(campaignId: string | undefined, title: string, publication = readCampaignPublication):
  Promise<{ title: string; delivery?: DeliveryCard; publicationId?: string }> {
  const id = deliveryCardPublication(title);
  const item = id && campaignId ? await publication(campaignId, id).catch(() => null) : null;
  return { title: taskTitle(title || "Untitled task", item), ...(id && { publicationId: id }),
    ...(item && campaignId && item.status === "publishing" && { delivery: { campaignId, id: item.id, revision: item.revision } }) };
}

export async function readCampaignBlockers(campaign: { id: string; board: string }, load = listWorkspaceTasks,
  read = readWorkspaceTask, publication = readCampaignPublication): Promise<CampaignBlockers> {
  try {
    const found = campaignBoard(await load(), campaign);
    if (!found) return { items: [], more: 0 };
    if (found.unavailable) return { items: [], more: 0, error: "Couldn’t read the campaign’s board, so some tasks that need you may be missing." };
    const blocked = found.tasks.filter(({ status }) => status === "blocked");
    const items = await Promise.all(blocked.slice(0, shown).map(async (task) => {
      const [detail, named] = await Promise.all([read(found.slug, task.id).catch(() => undefined),
        namedCard(campaign.id, task.title, publication)]);
      const reason = (detail && blockedReason({ blockReason: detail.blockReason, failure: task.failure }))
        || detail?.userSummary?.trim() || firstParagraph(detail?.body) || blockedReason({ blockReason: "", failure: task.failure });
      return { board: found.slug, id: task.id, ...named, assignee: task.assignee,
        ...blockerText(detail, reason, task.failure), ...taskThread(detail), ...(detail?.block && { block: detail.block }) };
    }));
    return { items, more: Math.max(0, blocked.length - shown) };
  } catch {
    return { items: [], more: 0, error: "Couldn’t load the tasks that need you. Refresh to try again." };
  }
}
