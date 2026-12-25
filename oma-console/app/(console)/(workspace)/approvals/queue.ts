/**
 * What Approvals lists and in what order. "To approve" holds the drafts that wait for the reviewer's yes, by when
 * they go out. "Needs you" holds what the agents can't finish without the reviewer, oldest first: tasks that stopped
 * for an answer, and publications that need a password, questions answered, a step in the publisher's browser, or a
 * look at why they didn't go out.
 */

import { livePageEdit } from "@/lib/page-edit";
import { goesOutAt, hasReleaseTime, missedTime, shortWhen, wasDueAt } from "@/lib/campaign-overview";
import {
  answersSomeone, draftChannel, draftPlace, draftShape, draftSummary, personName, sendVerb, shapeWord,
} from "@/lib/draft-identity";
import { asksAboutMail, mailTitle, mailWords } from "@/lib/directory-mail";
import { filmApproved, filmConnect, filmWhen, filmYes, isLaunchFilm } from "@/lib/launch-film";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication, CampaignPublicationGroup } from "@/lib/server/agent-publications";
import type { BlockedTask } from "@/lib/server/blocked-tasks";
import { readyToPost, youPostApproved } from "@/lib/you-post";

export { readyToPost };

export type Entry = { campaignId: string; campaignName: string; publication: CampaignPublication };
export type Tab = "approve" | "blockers";

/**
 * One row of the list. A draft waits for approval; an issue is a publication held on the reviewer; a task stopped
 * until someone answers it. A linked draft is open because its own link named it, whatever its status.
 */
export type Row =
  | { type: "draft"; key: string; campaignId: string; entry: Entry; linked?: true }
  | { type: "issue"; key: string; campaignId: string; entry: Entry }
  | { type: "task"; key: string; campaignId?: string; task: BlockedTask };

const submissions = new Set(["directory-listing", "product-launch"]);
export const isSubmission = ({ kind }: Pick<CampaignPublication, "kind">) => submissions.has(kind);

export const entryKey = (campaignId: string, publicationId: string) => `${campaignId}/${publicationId}`;
export const taskKey = ({ board, id }: { board: string; id: string }) => `task:${board}/${id}`;

/** Held on the reviewer for something other than a yes: it can't go further until they act. A blocked delivery waits
 * for them to try it again or drop it. */
export function heldOnReviewer(item: CampaignPublication) {
  if (item.skipped || item.alreadyListed) return false;
  return Boolean(item.needsInput || item.needsPassword || item.personStep || item.blocked)
    || (item.status === "failed" && Boolean(item.deliveryIssue) && !item.deliveryIssue?.dropped);
}

/** Whether a person can still undo its approval: a person approved it, OMA sends it, and it isn't going out yet
 * (oma-agent checks again and refuses once its card runs). */
export function canUnapprove(item: { status: string; human: boolean; delivery?: string; deliveryState?: string }) {
  return item.status === "approved" && item.human && item.delivery !== "person" && item.deliveryState !== "going_out";
}

/** The form fields an undo sends: the exact revision and release-time version, so a stale click is refused. */
export function unapproveFields(revision: number, scheduleVersion: number) {
  return { operation: "unapprove", revision: String(revision), schedule_version: String(scheduleVersion) };
}

/** How long after its release time a draft can still be approved as it is; then the reviewer picks a new time or
 * posts it now (oma-agent refuses the approval with `schedule_expired`). */
export const scheduleGraceMs = 15 * 60_000;

/** Whether approving this draft as it is would be refused because its release time expired. */
export function scheduleExpired(item: CampaignPublication, now: number) {
  const at = time(item.scheduledAt);
  return item.status === "pending_approval" && item.delivery !== "person" && hasReleaseTime(item) && at !== null
    && at < now - scheduleGraceMs;
}

/** In "To approve": drafts that wait for a yes, and approved "you post" ones that wait for the owner to post them. */
export const toApprove = (item: CampaignPublication) =>
  (item.status === "pending_approval" && !heldOnReviewer(item)) || readyToPost(item);

const time = (value: string | null | undefined) => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? at : null;
};

/** When it goes out, or for one the owner posts, the time it is worth posting by. The launch film goes out on their yes. */
const dueAt = (item: CampaignPublication) => item.delivery === "person" ? item.postBy ?? item.scheduledAt
  : isLaunchFilm(item) ? null : item.scheduledAt;

/** Drafts that go out as soon as they're approved come first, oldest first; then the rest by when they go out. */
function byGoingOut(a: Entry, b: Entry) {
  const [first, second] = [time(dueAt(a.publication)), time(dueAt(b.publication))];
  if (first === null || second === null) {
    if (first !== second) return first === null ? -1 : 1;
    return (time(a.publication.createdAt) ?? 0) - (time(b.publication.createdAt) ?? 0);
  }
  return first - second;
}

/** When a row started waiting on the reviewer, in milliseconds. */
export function waitingSince(row: Row) {
  if (row.type === "task") return (row.task.block?.at ?? row.task.createdAt ?? 0) * 1000;
  const { publication } = row.entry;
  return time(publication.personStep?.askedAt) ?? time(publication.createdAt) ?? 0;
}

/** Every row of both tabs, across all campaigns. */
/**
 * The row the open window shows. A card whose closed page OMA opens again leaves the list until OMA asks again: its
 * window stays (`waits`) instead of closing on the person, and shows the card as soon as it is back.
 */
export function openRow(rows: Row[], key: string | undefined, reopening: Row | undefined): { row?: Row; waits: boolean } {
  const row = key ? rows.find((item) => item.key === key) : undefined;
  const waits = !row && !!key && reopening?.key === key;
  return { row: waits ? reopening : row, waits };
}

export function queueRows(groups: CampaignPublicationGroup[], tasks: BlockedTask[], linked?: { campaignId: string; publicationId: string }) {
  const entries: Entry[] = groups.flatMap((group) => group.items.map((publication) => ({ campaignId: group.id, campaignName: group.name, publication })));
  // A blocked delivery's card is blocked too; the publication row is the one the reviewer acts on. The card is found by
  // the publication's own task, or by the publication its title names when another card delivers it.
  const blockedCards = new Set(entries.filter(({ publication }) => publication.blocked && publication.taskId)
    .map(({ campaignId, publication }) => `campaign-${campaignId}/${publication.taskId}`));
  const heldPublications = new Set(entries.filter(({ publication }) => heldOnReviewer(publication))
    .map(({ campaignId, publication }) => entryKey(campaignId, publication.id)));
  const shownElsewhere = (task: BlockedTask) => blockedCards.has(`${task.board}/${task.id}`)
    || Boolean(task.publicationId && task.campaign && heldPublications.has(entryKey(task.campaign.id, task.publicationId)));
  const drafts: Row[] = entries.filter(({ publication }) => toApprove(publication)).sort(byGoingOut)
    .map((entry) => ({ type: "draft", key: entryKey(entry.campaignId, entry.publication.id), campaignId: entry.campaignId, entry }));
  const blockers: Row[] = [
    ...entries.filter(({ publication }) => heldOnReviewer(publication))
      .map((entry): Row => ({ type: "issue", key: entryKey(entry.campaignId, entry.publication.id), campaignId: entry.campaignId, entry })),
    ...tasks.filter((task) => !shownElsewhere(task))
      .map((task): Row => ({ type: "task", key: taskKey(task), campaignId: task.campaign?.id, task })),
  ].sort((a, b) => waitingSince(a) - waitingSince(b));
  // A link to a draft that waits on nobody (it went out, or is scheduled) still opens it, at the top of "To approve".
  const named = linked && entries.find(({ campaignId, publication }) => campaignId === linked.campaignId && publication.id === linked.publicationId);
  if (named && !toApprove(named.publication) && !heldOnReviewer(named.publication)) {
    drafts.unshift({ type: "draft", key: entryKey(named.campaignId, named.publication.id), campaignId: named.campaignId, entry: named, linked: true });
  }
  return { entries, drafts, blockers };
}

/** The channel a row is filtered under; a task is on none, so only "All" shows it. */
export const rowChannel = (row: Row) => row.type === "task" ? "none" : draftChannel(row.entry.publication);

const channelNames: Record<string, string> = { email: "Email", web: "Website", directories: "Directories" };
export const channelName = (channel: string) => channelNames[channel] ?? platformName(channel);

/** The page's one line: "3 drafts to approve, 2 to post yourself and 1 thing that needs you. Nothing goes out without you." */
export function headLine(drafts: number, blockers: number, toPost = 0) {
  if (!drafts && !blockers && !toPost) return "Nothing waiting for you.";
  const parts = [drafts && `${drafts} ${drafts === 1 ? "draft" : "drafts"} to approve`, toPost && `${toPost} to post yourself`,
    blockers && `${blockers} ${blockers === 1 ? "thing that needs you" : "things that need you"}`].filter(Boolean);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return `${list}. Nothing goes out without you.`;
}

/** "5 minutes", "3 hours", "2 days". */
export function spelledWait(since: number, now: number) {
  const minutes = Math.max(1, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** "5 min", "3 h", "2 d". */
function shortWait(since: number, now: number) {
  const minutes = Math.max(1, Math.floor((now - since) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}

/** What the list says a publication is about, in one line. */
export function issueTitle(item: CampaignPublication) {
  const name = isSubmission(item) ? platformName(item.platform) : draftPlace(item);
  if (item.needsPassword) return `${name} needs its password`;
  if (item.needsInput) return `${name} has questions about your brand`;
  if (item.personStep) return `${name} needs you in the publisher’s browser`;
  if (item.blocked && asksAboutMail(item.blocked)) return mailTitle(item.platform, item.blocked);
  if (item.blocked?.nextStep === "add_badge") return `Add the ${name} badge to your site`;
  if (item.blocked) return isSubmission(item) ? `Couldn’t list on ${name} yet` : `The ${draftShape(item) === "post" ? "post" : "draft"} for ${name} is blocked`;
  return isSubmission(item) ? `Couldn’t list on ${name}` : `The ${draftShape(item) === "post" ? "post" : "draft"} for ${name} didn’t go out`;
}

/** A row's two times: short beside it in the list, and in words beside who wrote or asked it. */
export function rowTimes(row: Row, now: number): { short: string; long: string } {
  if (row.type === "task") {
    const since = waitingSince(row);
    const { stopped } = row.task;
    if (!since) return { short: "", long: stopped ? "paused" : "stuck" };
    return { short: shortWait(since, now), long: `${stopped ? "paused" : "stuck"} for ${spelledWait(since, now)}` };
  }
  const item = row.entry.publication;
  // One the owner posts: how long it is still worth posting.
  const by = item.delivery === "person" && row.type === "draft" ? time(item.postBy) : null;
  if (by !== null) {
    if (by <= now) return { short: "late", long: "its thread may have gone cold" };
    return { short: `${shortWait(now, by)} left`, long: `post it ${goesOutAt(new Date(by), new Date(now))} at the latest` };
  }
  if (row.type === "issue") {
    const since = waitingSince(row);
    return since ? { short: shortWait(since, now), long: `waiting for ${spelledWait(since, now)}` } : { short: "", long: "waiting" };
  }
  // One the owner posts has no time OMA sends it at, and the launch film goes out whenever they say yes.
  const at = item.delivery === "person" || isLaunchFilm(item) ? null : time(item.scheduledAt);
  if (at !== null && at > now && toApprove(item)) {
    const shape = draftShape(item);
    const verb = livePageEdit(item) ? "changes the page"
      : shape === "newsletter" ? "goes to subscribers" : shape === "video" || shape === "article" ? "goes live" : "goes out";
    return { short: shortWhen(new Date(at), new Date(now)), long: `${verb} ${goesOutAt(new Date(at), new Date(now))}` };
  }
  // Its time passed while it waited: it goes out the moment it's approved, unless the reviewer picks a new time.
  if (at !== null && toApprove(item) && missedTime(item, now) !== null) {
    return { short: `${shortWait(at, now)} late`, long: `was due ${spelledWait(at, now)} ago` };
  }
  const posted = answersSomeone(draftShape(item)) ? time(item.target?.postedAt) : null;
  if (posted !== null) {
    const them = item.target ? personName(item.platform, item.target) : "";
    const did = draftShape(item) === "reply" && item.answers === "comment" ? "commented" : item.answers === "review" ? "left the review" : "posted";
    return { short: shortWait(posted, now), long: `${them || "They"} ${did} ${spelledWait(posted, now)} ago` };
  }
  const drafted = time(item.createdAt);
  return drafted !== null ? { short: shortWait(drafted, now), long: `drafted ${spelledWait(drafted, now)} ago` } : { short: "", long: "" };
}

/** The list's second line for a row. */
export function rowSummary(row: Row) {
  if (row.type === "task") return row.task.title;
  if (row.type === "issue") return issueTitle(row.entry.publication);
  const item = row.entry.publication;
  const summary = isSubmission(item) ? (item.content.title || draftSummary(item)) : draftSummary(item);
  // Back from its platform, which told OMA to wait: the card says what the platform said.
  return item.platformWait && item.status === "pending_approval" ? `Not posted yet · ${summary}` : summary;
}

/** What the Approve button says: what happens, and when. A time that has passed doesn't wait, so it says "now". */
export function approveLabel(item: CampaignPublication, now: number) {
  if (item.kind === "profile-update") return "I’ll update it";
  if (item.delivery === "person") return "Approve";
  if (isLaunchFilm(item)) return filmYes;
  const shape = draftShape(item);
  if (shape === "listing" || shape === "launch") return "Approve and submit";
  if (shape === "pull-request") return "Approve and open it";
  const at = time(item.scheduledAt);
  if (at === null) return "Approve";
  return `Approve and ${sendVerb(shape)} ${at <= now ? "now" : shortWhen(new Date(at), new Date(now))}`;
}

/**
 * What a draft whose time has passed says above its buttons, or "" while its time is ahead: when it was due, and the
 * two ways on. Sending it now can make two of a kind in one day, so it also names another of the campaign's that went
 * out today or is set for later today: "It was due yesterday at 8:30 PM. Send it now, or pick a new time. Another
 * newsletter from this campaign is set for today at 8:30 PM."
 */
export function missedTimeLine(item: CampaignPublication, others: CampaignPublication[], now: number) {
  const at = missedTime(item, now);
  if (at === null) return "";
  const shape = draftShape(item);
  const verb = sendVerb(shape);
  const line = `It was due ${wasDueAt(new Date(at), new Date(now))}. ${verb[0].toUpperCase()}${verb.slice(1)} it now, or pick a new time.`;
  // Replies answer someone, so several in a day are normal.
  if (answersSomeone(shape)) return line;
  const today = new Date(now).toDateString();
  const onToday = (when: number | null): when is number => when !== null && new Date(when).toDateString() === today;
  const alike = others.filter((other) => other.id !== item.id && draftShape(other) === shape && draftChannel(other) === draftChannel(item));
  const went = alike.map((other) => other.status === "published" ? time(other.result?.publishedAt) : null).filter(onToday);
  const set = alike.map((other) => other.status === "approved" || other.status === "pending_approval" ? time(other.scheduledAt) : null)
    .filter((when): when is number => onToday(when) && when > now);
  const another = `Another ${shapeWord(item)} from this campaign`;
  if (went.length) return `${line} ${another} went out today ${goesOutAt(new Date(Math.min(...went)), new Date(now))}.`;
  if (set.length) return `${line} ${another} is set for today ${goesOutAt(new Date(Math.min(...set)), new Date(now))}.`;
  return line;
}

/** A passed time's own time of day, on the first day it is still ahead: where picking a new time starts. */
export function sameTimeAhead(at: Date, now: number) {
  const next = new Date(at);
  while (next.getTime() <= now) next.setDate(next.getDate() + 1);
  return next;
}

/** What the page says once a draft is approved. */
export function approvedLine(item: CampaignPublication, now: number) {
  if (item.delivery === "person") return youPostApproved;
  if (isLaunchFilm(item)) return filmApproved;
  const shape = draftShape(item);
  const at = time(item.scheduledAt);
  if (at !== null && at > now) return `Approved. It goes out ${goesOutAt(new Date(at), new Date(now))}.`;
  if (shape === "listing" || shape === "launch") return "Approved. The publisher submits it in a few minutes.";
  if (shape === "pull-request") return "Approved. The publisher opens the pull request in a few minutes.";
  return `Approved. The publisher ${shape === "newsletter" ? "sends" : "posts"} it in a few minutes.`;
}

/*
 * The board: Approvals as cards. Posts are drawn the way their platform shows them, under "All", "Needs approval" and
 * "Waiting for you"; replies are rows of the comment and OMA's answer, on their own tab.
 */

/** Whether a row is a reply to someone (a comment, a reply, a message), which the Replies tab lists. */
export const isReplyRow = (row: Row) => row.type === "draft" && answersSomeone(draftShape(row.entry.publication));

/** Whether a reply opens in the reply drawer: one OMA sends, waiting for a yes it can take as it is. One the owner posts
 * themselves, or one with a question left, opens its full review. */
export const opensAsReply = (row: Row, now: number) => row.type === "draft" && isReplyRow(row) && !row.linked
  && row.entry.publication.delivery !== "person" && approvesOnCard(row.entry.publication, now);

/** A card's state: waits for a yes, can't go further until the reviewer acts, or is approved and waits for them to post it. */
export type CardState = "approval" | "blocked" | "ready" | "linked";

export function cardState(row: Row): CardState {
  if (row.type !== "draft") return "blocked";
  if (row.linked) return "linked";
  const item = row.entry.publication;
  if (readyToPost(item)) return "ready";
  // A draft whose platform isn't connected can't be approved until it is.
  return item.needsConnection ? "blocked" : "approval";
}

/** The posts of each tab, in the queue's own order: the drafts first, by when they go out, then what is blocked. */
export function boardTabs(drafts: Row[], blockers: Row[]) {
  const posts = drafts.filter((row) => !isReplyRow(row));
  const approval = posts.filter((row) => cardState(row) !== "blocked");
  const blocked = [...posts.filter((row) => cardState(row) === "blocked"), ...blockers];
  return { all: [...approval, ...blocked], approval, blocked, replies: drafts.filter(isReplyRow) };
}

/** Whether Approve on the card can send it as it is. Anything with a question left, such as a passed time, an account to
 * choose or a platform to connect, opens its review instead. */
export function approvesOnCard(item: CampaignPublication, now: number) {
  return item.status === "pending_approval" && !heldOnReviewer(item) && !item.needsConnection && item.accountChoice !== "choose"
    && Boolean(item.content.text.trim() || item.content.media.length) && missedTime(item, now) === null && !scheduleExpired(item, now);
}

/** Whether "Approve all" takes it along. The launch film waits for its own yes: do they like it? */
export const approvesWithAll = (item: CampaignPublication, now: number) => approvesOnCard(item, now) && !isLaunchFilm(item);

const dayTime = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** A card's footer: "Goes live Tue 10:00", "Was due Mon 13:00", "Post it by Wed 09:00", or how long a task has waited. */
export function cardWhen(row: Row, now: number, format: (at: Date) => string = (at) => dayTime.format(at).replace(",", "")) {
  if (row.type === "task") {
    const since = waitingSince(row);
    return since ? `Waiting ${spelledWait(since, now)}` : "";
  }
  return publicationWhen(row.entry.publication, now, row.type === "issue", format);
}

/** When a draft goes out, as its card and its editor say it; `issue` for one that is blocked on a delivery problem. */
export function publicationWhen(item: CampaignPublication, now: number, issue = false,
  format: (at: Date) => string = (at) => dayTime.format(at).replace(",", "")) {
  const by = item.delivery === "person" ? time(item.postBy) : null;
  if (by !== null && !issue) return by > now ? `Post it by ${format(new Date(by))}` : "Its thread may have gone cold";
  if (isLaunchFilm(item) && item.status === "pending_approval" && !issue) return filmWhen;
  const at = item.delivery === "person" ? null : time(item.scheduledAt);
  const shape = draftShape(item);
  if (at === null) return item.status === "pending_approval" ? `${shape === "newsletter" || shape === "listing" ? "Sends" : "Goes out"} when you approve it` : "";
  if (at <= now && (issue || item.status === "pending_approval")) return `Was due ${format(new Date(at))}`;
  return `${livePageEdit(item) ? "Changes the page" : shape === "newsletter" ? "Sends" : "Goes live"} ${format(new Date(at))}`;
}

/** Markdown as plain words, for a card's one line: links keep their words, and marks go. */
export const plainWords = (text: string) => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|\*|_|`)(.+?)\1/g, "$2")
  .replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();

/** What a waiting card says under its title: why it can't go on without the reviewer, as OMA or the platform put it. */
export function blockedLine(row: Row) {
  if (row.type === "task") return plainWords(row.task.summary || row.task.reason || row.task.title);
  const item = row.entry.publication;
  if (row.type === "draft" && item.needsConnection) {
    if (isLaunchFilm(item)) return filmConnect;
    return `OMA can’t publish this yet. Connect ${platformName(item.needsConnection.platform)} so it can go out.`;
  }
  if (item.blocked && asksAboutMail(item.blocked)) return mailWords(item.blocked);
  return plainWords(item.blockedReason || item.deliveryIssue?.error || issueTitle(item));
}

/** The button on a card that waits for the reviewer, named for what fixes it. A task answered right on its card has
 * none: the answer box is the action. */
export function fixLabel(row: Row) {
  if (row.type === "task") {
    const { task } = row;
    if (task.block?.tools?.length && !task.stopped) return "Connect";
    if (task.browserStep) return "Open browser";
    return task.stopped ? "See why" : "Open";
  }
  const item = row.entry.publication;
  if (item.needsConnection) return "Connect";
  if (item.needsPassword) return "Add password";
  if (item.needsInput) return "Answer";
  if (item.personStep) return "Open browser";
  return item.blocked ? "See why" : "See what happened";
}

/** Replies to the same post, kept together once a post draws this many. */
export const busyPost = 3;

export type ReplyItem = { type: "row"; row: Row } | { type: "post"; key: string; title: string; platform: string; rows: Row[] };

/** The post a reply answers under, when it answers a comment there: its link, or its title. */
function postOf(row: Row) {
  if (row.type !== "draft") return null;
  const parent = row.entry.publication.target?.parent;
  const key = parent?.url || parent?.providerId || "";
  return parent && key ? { key: `${row.entry.campaignId}:${key}`, title: parent.title || parent.text.split("\n")[0] || "A post" } : null;
}

/** Replies in order, with a busy post's replies folded into one row that names it, where the first of them was. */
export function replyItems(rows: Row[]): ReplyItem[] {
  const counts = new Map<string, number>();
  for (const row of rows) { const post = postOf(row); if (post) counts.set(post.key, (counts.get(post.key) ?? 0) + 1); }
  const items: ReplyItem[] = [];
  const posts = new Map<string, Extract<ReplyItem, { type: "post" }>>();
  for (const row of rows) {
    const post = postOf(row);
    if (!post || (counts.get(post.key) ?? 0) < busyPost) { items.push({ type: "row", row }); continue; }
    const known = posts.get(post.key);
    if (known) { known.rows.push(row); continue; }
    const item = { type: "post" as const, key: post.key, title: post.title, platform: row.type === "draft" ? row.entry.publication.platform : "", rows: [row] };
    posts.set(post.key, item);
    items.push(item);
  }
  return items;
}

/** What a card or row is searched by: its words, where it goes, its campaign, who it answers. */
export function rowText(row: Row) {
  if (row.type === "task") return [row.task.title, row.task.summary, row.task.campaign?.name ?? row.task.boardName].join(" ").toLowerCase();
  const item = row.entry.publication;
  return [item.outcome, item.content.title, item.content.text, row.entry.campaignName, platformName(item.platform), draftPlace(item),
    item.target?.text, item.target ? personName(item.platform, item.target) : "", item.target?.parent?.title].join(" ").toLowerCase();
}
