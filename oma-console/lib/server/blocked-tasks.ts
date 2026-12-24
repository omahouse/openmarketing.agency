/**
 * Every board's blocked tasks for Approvals, each with what it offers to answer and its campaign. The card leads with
 * plain words, the agent's summary of its question or why OMA stopped it, as the campaign's Overview does.
 */

import { withFileAsk, type BlockQuestion } from "@/lib/block-questions";
import { blockedReason, type TaskBoard, type TaskThread } from "../tasks";
import { readBrowserStep, type BrowserStep } from "./agent-live-browser";
import { readCampaignPublication } from "./agent-publications";
import type { DeliveryCard } from "../campaign-overview";
import { appLoginAsk, appLoginCheckTitle, appLoginProblem } from "../campaign-tools-view";
import type { CampaignAppLogin } from "./agent-workspace";
import { blockerText, campaignBoard, namedCard, taskThread } from "./campaign-blockers";
import { readTaskPreviews, type TaskPreview } from "./task-previews";
import { listWorkspaceTasks, readWorkspaceTask } from "./workspace-tasks";

/** At most this many are read in full; the rest are counted. */
const shown = 20;

export type BlockedTask = {
  board: string;
  boardName: string;
  id: string;
  title: string;
  assignee: string;
  /** The campaign whose board the task is on, when one is. */
  campaign?: { id: string; name: string };
  /** What the reviewer reads first: the agent's plain words for its question, or why OMA stopped the task. */
  summary: string;
  /** OMA stopped the task after failed runs: nobody asked a question, so the reviewer tries again or closes it. */
  stopped: boolean;
  /** Why it stopped in the agent's or the worker's own words, for the technical details. */
  reason: string;
  /** The question or step in the agent's own words, when it says more than the summary: a person step's instructions. */
  details?: string;
  /** Campaign previews the task links, read whole: a profile kit's fields and pictures, or another preview's files. */
  previews?: TaskPreview[];
  /** The open blocker an answer must still match, and when it started; absent when the task's detail couldn't be read. */
  block?: { event: number; options: string[]; questions?: BlockQuestion[]; at?: number | null; tools?: { id: string; name: string }[];
    appLogin?: boolean };
  /** The test account it waits for, missing or refused by the product: the card shows the form that saves one. */
  appLogin?: CampaignAppLogin;
  /** One step a campaign publisher's card asks in its real browser (a CAPTCHA), done right in Approvals. */
  browserStep?: BrowserStep;
  /** A publisher's delivery card that holds its claim: the owner can always choose not to publish it. */
  delivery?: DeliveryCard;
  /** A delivery card: the publication it delivers, so Approvals lists a problem the publication shows only once. */
  publicationId?: string;
  createdAt: number | null;
} & TaskThread;

export type BlockedTasks = { items: BlockedTask[]; more: number; error?: string };

const squash = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

type Campaigns = { id: string; name: string; board: string; appLogin?: CampaignAppLogin | null }[];
type Owner = { id: string; name: string; appLogin?: CampaignAppLogin | null };

/** Which campaign owns each board, by the board's key. */
function owners(boards: TaskBoard[], campaigns: Campaigns) {
  const owner = new Map<string, Owner>();
  for (const campaign of campaigns) {
    const found = campaignBoard(boards, campaign);
    if (found && !owner.has(found.slug)) owner.set(found.slug, campaign);
  }
  return owner;
}

/** One blocked task as the card shows it: its plain words, its answers, and the previews it links. */
async function blockedTask(board: TaskBoard, task: TaskBoard["tasks"][number], campaign: Owner | undefined,
  read: typeof readWorkspaceTask, previews: typeof readTaskPreviews, browser: typeof readBrowserStep,
  publication: typeof readCampaignPublication): Promise<BlockedTask> {
  const [detail, named] = await Promise.all([read(board.slug, task.id).catch(() => undefined),
    namedCard(campaign?.id, task.title, publication)]);
  // A campaign publisher's card can wait on one step in its browser (a CAPTCHA while signing up to read a form).
  const browserStep = campaign && task.assignee?.endsWith("__publisher")
    ? await browser(campaign.id, task.id).catch(() => null) : null;
  const reason = (detail && blockedReason({ blockReason: detail.blockReason, failure: task.failure }))
    || detail?.userSummary?.trim() || blockedReason({ blockReason: "", failure: task.failure });
  const text = blockerText(detail, reason, task.failure);
  // OMA's own check of a saved account keeps its words, which say what the product showed, and its own form.
  const login = !text.stopped && detail?.block?.appLogin && task.title !== appLoginCheckTitle && appLoginProblem(campaign?.appLogin ?? undefined)
    ? campaign?.appLogin : undefined;
  // With the form on the card, an agent's steps to the page that has it only send the person away.
  if (login) text.summary = appLoginAsk(login);
  // A person step's instructions are the agent's reason, which the card otherwise folds into its technical details.
  const details = !text.stopped && !login && reason && squash(reason) !== squash(text.summary) ? reason : undefined;
  const linked = detail ? await previews([detail.blockReason, ...detail.comments.map(({ body }) => body), detail.body])
    .catch(() => []) : [];
  // A question that asks for pictures, videos or files in words gets a place to upload them, as a `files` question does.
  const questions = detail?.block && !text.stopped && !detail.block.tools?.length
    ? withFileAsk(detail.block.questions, [task.title, text.summary, details]) : detail?.block?.questions;
  const block = detail?.block && { ...detail.block, ...(questions && { questions }) };
  return {
    board: board.slug, boardName: board.name, id: task.id, ...named, assignee: task.assignee,
    createdAt: task.createdAt, ...text, ...taskThread(detail), ...(details && { details }), ...(linked.length && { previews: linked }),
    ...(campaign && { campaign: { id: campaign.id, name: campaign.name } }), ...(block && { block }), ...(browserStep && { browserStep }),
    ...(login && { appLogin: login }),
  };
}

/** One task, as Approvals shows it, while it is still blocked; null once it isn't, or when it isn't on the board. */
export async function readBlockedTask(campaigns: Campaigns, boardKey: string, id: string, load = listWorkspaceTasks,
  read = readWorkspaceTask, previews = readTaskPreviews, browser = readBrowserStep,
  publication = readCampaignPublication): Promise<BlockedTask | null> {
  const boards = await load();
  const board = boards.find(({ slug }) => slug === boardKey);
  const task = board?.tasks.find((item) => item.id === id && item.status === "blocked");
  return board && task ? blockedTask(board, task, owners(boards, campaigns).get(board.slug), read, previews, browser, publication) : null;
}

/** At most this many of one campaign's tasks are read in full on its Overview; the rest are counted. */
const shownOnCampaign = 8;

/**
 * One campaign's blocked tasks, read as Approvals reads them (files, kits, quick replies and all), so its Overview
 * draws the same cards.
 */
export async function readCampaignTasks(campaign: Campaigns[number], load = listWorkspaceTasks,
  read = readWorkspaceTask, previews = readTaskPreviews, browser = readBrowserStep,
  publication = readCampaignPublication): Promise<BlockedTasks> {
  try {
    const board = campaignBoard(await load(), campaign);
    if (!board) return { items: [], more: 0 };
    if (board.unavailable) return { items: [], more: 0, error: "Couldn’t read the campaign’s board, so some tasks that need you may be missing." };
    const blocked = board.tasks.filter(({ status }) => status === "blocked").sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0));
    const items = await Promise.all(blocked.slice(0, shownOnCampaign).map((task) =>
      blockedTask(board, task, campaign, read, previews, browser, publication)));
    return { items, more: Math.max(0, blocked.length - shownOnCampaign) };
  } catch {
    return { items: [], more: 0, error: "Couldn’t load the tasks that need you. Refresh to try again." };
  }
}

export async function readBlockedTasks(campaigns: Campaigns, load = listWorkspaceTasks,
  read = readWorkspaceTask, previews = readTaskPreviews, browser = readBrowserStep,
  publication = readCampaignPublication): Promise<BlockedTasks> {
  let boards: TaskBoard[];
  try {
    boards = await load();
  } catch {
    return { items: [], more: 0, error: "Couldn’t load the tasks that need you. Refresh to try again." };
  }
  const owner = owners(boards, campaigns);
  const blocked = boards.flatMap((board) => board.tasks.filter(({ status }) => status === "blocked").map((task) => ({ board, task })))
    .sort((a, b) => (a.task.createdAt ?? 0) - (b.task.createdAt ?? 0));
  const items = await Promise.all(blocked.slice(0, shown).map(({ board, task }) =>
    blockedTask(board, task, owner.get(board.slug), read, previews, browser, publication)));
  const unread = boards.filter(({ unavailable }) => unavailable).map(({ name }) => name);
  return {
    items, more: Math.max(0, blocked.length - shown),
    ...(unread.length && { error: `Couldn’t read ${unread.join(", ")}, so some tasks that need you may be missing.` }),
  };
}
