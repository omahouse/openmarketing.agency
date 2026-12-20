/**
 * What a campaign's Overview shows, worked out from its publications and activity: the drafts waiting for the
 * reviewer, the brand details its directory listings asked for, and the agents' recent work as a timeline.
 */

import type { BlockQuestion } from "./block-questions";
import { answersSomeone, draftHeadline, draftPlace, draftShape } from "./draft-identity";
import { agentRole } from "./onboarding-progress";
import { platformName, sentListing, sentListingLine } from "./publication-labels";
import type { CampaignPublication } from "./server/agent-publications";
import type { TeamStateItem } from "./server/agent-workspace";
import type { CampaignActivityEntry } from "./server/campaign-activity";
import type { TaskThread } from "./tasks";
import { personPosts, readyToPost, youPostApproved } from "./you-post";

const submissions = new Set(["directory-listing", "product-launch"]);

/** Drafts the reviewer still has to approve, oldest first so the queue is worked in order. */
export function waitingForYou(publications: CampaignPublication[]) {
  return publications.filter(({ status, kind }) => status === "pending_approval" && !submissions.has(kind)).reverse();
}

/** A waiting draft's tab label and card title, such as "r/selfhosted" and "Reply in r/selfhosted". */
export function draftLabels(publication: CampaignPublication) {
  const title = draftHeadline(publication);
  const shape = draftShape(publication);
  if (answersSomeone(shape)) return { tab: draftPlace(publication), title };
  // "Update your LinkedIn profile" is too long for a tab, and the platform name alone reads like a post.
  if (shape === "profile") return { tab: "Profile update", title };
  return { tab: title.length <= 24 ? title : platformName(publication.platform), title };
}

/** OMA names a publisher's delivery card with its publication's ID, such as "Publish publication 05ace51f…". */
const deliveryCard = /^(Publish publication|Submit directory listing|Launch product|Open pull request) ([0-9a-f]{32})$/;
const deliverySteps: Record<string, string> = {
  "Publish publication": "Publish an approved post", "Submit directory listing": "Submit an approved listing",
  "Launch product": "Launch the approved product", "Open pull request": "Open the approved pull request",
};

/** The ID of the publication a delivery card is for, from the card's title; undefined for any other task. */
export function deliveryCardPublication(title: string) {
  return deliveryCard.exec(title.trim())?.[2];
}

/**
 * A task's title as a person reads it. A delivery card is named for its post, such as "Canva Alternative: 7 Tools", or
 * for its step when the post can't be read; IDs stay in the technical details. Other titles stay as the agent wrote them.
 */
export function taskTitle(title: string, publication?: CampaignPublication | null) {
  const card = deliveryCard.exec(title.trim());
  if (!card) return title;
  return publication ? draftHeadline(publication) : deliverySteps[card[1]];
}

export type ListingAsk = {
  /** Every question the listings asked, once each, in the order they first came up. */
  questions: string[];
  /** Each listing waiting on answers, with its directory and the questions it asked. */
  listings: { id: string; revision: number; platform: string; questions: string[] }[];
  /** Every directory the campaign is listing on, with where it stands; sent: it waits for the directory's review. */
  directories: { id: string; name: string; state: "done" | "sent" | "you" | "queued" | "failed" }[];
  message: string;
};

/** The brand details directory listings asked for, or undefined when none is waiting on an answer. */
export function listingAsk(publications: CampaignPublication[]): ListingAsk | undefined {
  const asking = publications.filter((item) => item.needsInput && submissions.has(item.kind));
  if (!asking.length) return undefined;
  const questions = [...new Set(asking.flatMap(({ needsInput }) => needsInput!.questions))];
  const directories = publications.filter(({ kind }) => submissions.has(kind)).map((item) => ({
    id: item.id,
    name: platformName(item.platform),
    state: sentListing(item) ? "sent" as const : item.status === "published" || item.alreadyListed ? "done" as const
      : item.needsInput || item.needsPassword || item.personStep || item.blocked || item.status === "pending_approval" ? "you" as const
        : item.status === "failed" && !item.skipped ? "failed" as const : "queued" as const,
  }));
  return {
    questions,
    listings: asking.map(({ id, revision, platform, needsInput }) => ({ id, revision, platform, questions: needsInput!.questions })),
    directories,
    message: asking[0].needsInput!.message,
  };
}

/** The publication a blocked delivery card is for, while its publisher holds the claim: the owner can drop it. */
export type DeliveryCard = { campaignId: string; id: string; revision: number };

/** What the owner confirms before dropping a delivery card that asks them. */
export const dontPublishQuestion = "Don’t publish this? It won’t go out, the card closes, and History shows you stopped it.";

/** The form fields that drop a delivery card that asks the owner: its revision and the open question they saw, so a
 * stale click is refused. */
export function dontPublishFields(delivery: DeliveryCard, blockEvent: number) {
  return { operation: "drop", revision: String(delivery.revision), block_event: String(blockEvent) };
}

/** A task on the campaign's board that stopped until someone answers it. */
export type CampaignBlocker = {
  board: string;
  id: string;
  title: string;
  /** The agent the task is assigned to, such as "demo__publisher". */
  assignee: string;
  /** What the reviewer reads first: the agent's plain words for its question, or why OMA stopped the task. */
  summary: string;
  /** OMA stopped the task after failed runs: nobody asked a question, so the reviewer tries again or closes it. */
  stopped: boolean;
  /** Why it stopped in the agent's or the worker's own words, for the technical details. */
  reason: string;
  /** The open blocker an answer must match, when it started and the answers its agent offered; absent when it couldn't be read. */
  block?: { event: number; options: string[]; questions?: BlockQuestion[]; at?: number | null };
  /** A publisher's delivery card that holds its claim: the owner can always choose not to publish it. */
  delivery?: DeliveryCard;
  /** A delivery card: the publication it delivers, so a problem the publication's own row shows is listed once. */
  publicationId?: string;
} & TaskThread;

/** A blocked delivery card whose publication is already listed as stuck is one problem, not two: the publication's
 * row, where the owner tries it again or drops it, stands for both. */
export function unseenBlockers<T extends { publicationId?: string }>(blockers: readonly T[],
  issues: readonly Pick<PublicationIssue, "id" | "stuck">[]): T[] {
  const shown = new Set(issues.filter(({ stuck }) => stuck).map(({ id }) => id));
  return blockers.filter(({ publicationId }) => !publicationId || !shown.has(publicationId));
}

/** A publication that can't go further without the reviewer, other than a post or reply to approve. */
export type PublicationIssue = {
  id: string;
  platform: string;
  title: string;
  detail: string;
  /** What the reviewer does about it on the publication's own page. */
  action: string;
  /** It stopped until the reviewer acts, as a password or a failure does; a listing to check only waits its turn. */
  stuck: boolean;
};

/** Publications held on the reviewer: a listing to approve, a password, a step in the publisher's browser or a
 * failed delivery. Listings waiting on brand details are left out; the Overview asks for those itself. */
export function publicationIssues(publications: CampaignPublication[]): PublicationIssue[] {
  return publications.flatMap((item): PublicationIssue[] => {
    const listing = submissions.has(item.kind);
    const name = listing ? platformName(item.platform) : draftLabels(item).title;
    const base = { id: item.id, platform: item.platform, stuck: true };
    if (item.needsInput || item.skipped || item.alreadyListed) return [];
    if (item.needsPassword) {
      return [{ ...base, title: `${name} needs its password`, detail: item.needsPassword.message, action: "Add password" }];
    }
    if (item.personStep) {
      return [{ ...base, title: `${name} needs you in the publisher’s browser`, detail: item.personStep.reason, action: "Open browser" }];
    }
    if (readyToPost(item)) {
      return [{ ...base, title: `${name} is ready for you to post`, detail: youPostApproved, action: "Post it yourself", stuck: false }];
    }
    if (listing && item.status === "pending_approval") {
      const what = item.kind === "product-launch" ? "launch" : "listing";
      return [{ ...base, title: `The ${name} ${what} is ready for approval`,
        detail: `Check it before Publisher submits it.`, action: "Review", stuck: false }];
    }
    // Mail that names the directory came from another sender: OMA didn't open it, and the owner decides.
    if (item.blocked?.nextStep === "sender_mismatch") {
      return [{ ...base, title: `Is this mail really from ${name}?`, detail: item.blocked.error, action: "Check the mail" }];
    }
    // The owner adds this directory's badge to their site; the code is on the card.
    if (item.blocked?.nextStep === "add_badge") {
      return [{ ...base, title: `Add the ${name} badge to your site`, detail: "OMA lists it once the badge is on your site.",
        action: "Get the code" }];
    }
    // The publisher couldn't finish it: the owner tries it again, now or later, or drops it.
    if (item.blocked) {
      return [{ ...base, title: listing ? `Couldn’t list on ${name} yet` : `${name} is blocked`,
        detail: item.blocked.error, action: "Try again or drop it" }];
    }
    if (item.status === "failed" && item.deliveryIssue && !item.deliveryIssue.dropped) {
      return [{ ...base, title: listing ? `Couldn’t list on ${name}` : `${name} didn’t go out`,
        detail: item.deliveryIssue.error, action: "See why" }];
    }
    return [];
  }).reverse();
}

export type ActivityRow = {
  entry: CampaignActivityEntry;
  /** The agent's role, which picks its face. */
  role: string;
  who: string;
  /** "Now" while the session is still open; otherwise its time of day. */
  time: string;
  live: boolean;
  stuck: boolean;
  what: string;
};

export type ActivityDay = { label: string; rows: ActivityRow[] };

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" });
const stuckReasons = /error|fail|timeout|timed out|crash|killed|interrupt/i;
/** The work a person follows: an agent's own sessions, its Kanban tasks and its scheduled runs. */
const workCategories = new Set(["agent", "worker", "cron"]);
/** What an untitled session was doing, in words, while it runs and once it's done. */
const untitled: Record<string, [string, string]> = {
  agent: ["Working on the campaign", "Worked on the campaign"],
  worker: ["Working on a task", "Worked on a task"],
  cron: ["Running a scheduled check", "Ran a scheduled check"],
};
const fileName = /^[\w.-]+\.(?:log|md|json|txt|ya?ml|py|ts|sh)(?:\.\d+)?$/i;

/**
 * Whether an activity entry is work a person would follow. Log files, campaign chats (they're the chat panel) and
 * sessions an agent handed off to a helper (they show inside the session that started them) are left out.
 */
export function isWork(entry: CampaignActivityEntry) {
  return entry.kind === "session" && workCategories.has(entry.category) && !fileName.test(entry.title.trim());
}

/**
 * A session's title as a person reads it. A scheduled command such as "oma:campaign-review · Dec 09 11:39" becomes
 * "Campaign review" (the time is beside it already), and task IDs drop out: "Follow up on completed task t_6e20d499"
 * reads "Follow up on completed task".
 */
export function activityText(entry: CampaignActivityEntry, live: boolean) {
  const title = entry.title.trim().replace(/\s+/g, " ").replace(/ · [A-Z][a-z]{2} \d{1,2} \d{1,2}:\d{2}$/, "")
    .replace(/\s*\bt_[0-9a-f]{6,}\b/g, "").trim();
  const words = commandWords(title);
  if (words) return words;
  const [running, done] = untitled[entry.category] ?? untitled.agent;
  return live ? running : done;
}

/**
 * A command or job name as words: "oma:campaign-review" and "performance-review" read "Campaign review" and
 * "Performance review". Other text keeps its words, with its first letter raised.
 */
function commandWords(title: string) {
  const command = /^\/?[a-z0-9_-]+(?::[a-z0-9_-]+)+$/i.test(title) || /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(title);
  const words = command ? title.split(":").at(-1)!.replace(/[-_]+/g, " ") : title;
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

/** The agents' work as a timeline grouped by day, newest first. */
export function activityDays(entries: CampaignActivityEntry[], agents: Record<string, string>, now = new Date()): ActivityDay[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const days = new Map<string, ActivityRow[]>();
  const sorted = entries.filter(isWork).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  for (const entry of sorted) {
    const at = entry.at === null ? null : new Date(entry.at * 1000);
    const start = at && new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
    const label = start === null ? "Earlier" : start === today ? "Today" : start === today - 86_400_000 ? "Yesterday" : day.format(at!);
    // A session without an end is running only while it's still active; one silent for half an hour has stopped.
    const live = !entry.status && at !== null && now.getTime() - at.getTime() < 30 * 60_000;
    const role = entry.profile && entry.profile !== "default" ? agentRole(entry.profile) : "Team lead";
    const row: ActivityRow = {
      entry, role, who: (entry.profile && agents[entry.profile]) || role,
      time: live ? "Now" : at ? clock.format(at) : "",
      live, stuck: stuckReasons.test(entry.status),
      what: activityText(entry, live),
    };
    days.set(label, [...(days.get(label) ?? []), row]);
  }
  return [...days].map(([label, rows]) => ({ label, rows }));
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

/** How many calendar days `at` is after `now`: 0 today, 1 tomorrow, -1 yesterday. */
function daysFrom(at: Date, now: Date) {
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((start(at) - start(now)) / 86_400_000);
}

const validDate = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

/** A time beside an item in a list: the time today, "Tomorrow 9:00 AM", "Fri 9:00 AM" within the week, "Dec 18" later. */
export function shortWhen(at: Date, now = new Date()) {
  const days = daysFrom(at, now);
  if (days === 0) return clock.format(at);
  if (days === 1) return `Tomorrow ${clock.format(at)}`;
  if (days > 1 && days < 7) return `${weekday.format(at)} ${clock.format(at)}`;
  return monthDay.format(at);
}

/** When a draft goes out, as words after "goes out": "at 1:00 PM", "tomorrow at 9:00 AM", "on Fri at 9:00 AM". */
export function goesOutAt(at: Date, now = new Date()) {
  const days = daysFrom(at, now);
  const time = clock.format(at);
  if (days === 0) return `at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  return `on ${days > 1 && days < 7 ? weekday.format(at) : monthDay.format(at)} at ${time}`;
}

/** When a time that has passed was, as words after "was due": "today at 9:00 AM", "yesterday at 8:30 PM", "on Dec 9 at 8:30 PM". */
export function wasDueAt(at: Date, now = new Date()) {
  const days = daysFrom(at, now);
  const time = clock.format(at);
  if (days === 0) return `today at ${time}`;
  if (days === -1) return `yesterday at ${time}`;
  return `on ${monthDay.format(at)} at ${time}`;
}

/** A pull request, a directory listing or a launch has no release time to miss: approved after its time, it goes out
 * at once, and oma-agent approves it as it is (`_NO_RELEASE_TIME`). Any other draft's time can pass while it waits. */
export function hasReleaseTime(item: Parameters<typeof draftShape>[0]) {
  const shape = draftShape(item);
  return shape !== "listing" && shape !== "launch" && shape !== "pull-request";
}

/**
 * When a draft still waiting for approval was due to go out, once that time has passed; otherwise null. Approving it
 * then sends it at once, so the reviewer hears that first and can pick a new time instead.
 */
export function missedTime(item: CampaignPublication, now: number) {
  const at = validDate(item.scheduledAt)?.getTime() ?? null;
  // One the owner posts is never sent by OMA, so it has no time to miss.
  if (item.status !== "pending_approval" || at === null || at > now || personPosts(item)) return null;
  return hasReleaseTime(item) ? at : null;
}

export type WentOut = {
  id: string; platform: string; title: string; time: string; url: string;
  /** OMA's note, when it went out in another form than approved. */
  note?: string;
};

/** What went out today, in the order it went out, with the link to it where the platform gave one. */
export function wentOutToday(publications: CampaignPublication[], now = new Date()): WentOut[] {
  return publications.flatMap((item) => {
    const at = item.status === "published" ? validDate(item.result?.publishedAt) : null;
    if (!at || daysFrom(at, now) !== 0) return [];
    const name = platformName(item.platform);
    // A listing sent through the directory's form waits for its review until a check finds it live.
    const title = item.kind === "directory-listing" ? (sentListing(item) ? sentListingLine(name) : `Listed on ${name}`)
      : item.kind === "product-launch" ? `Launched on ${name}` : draftLabels(item).title;
    return [{ at, item: { id: item.id, platform: item.platform, title, time: clock.format(at), url: item.result?.url ?? "",
      ...(item.result?.note && { note: item.result.note }) } }];
  }).sort((a, b) => a.at.getTime() - b.at.getTime()).map(({ item }) => item);
}

/** A scheduled run of one of the campaign's agents, as the progress snapshot gives it. */
export type ScheduledRun = { id: string; agent: string; name: string; state: string; nextRun: string };
export type Upcoming = { key: string; what: string; when: string; at: number; platform?: string; role?: string; who?: string };

/**
 * What happens next without the reviewer, soonest first: approved posts waiting for their time, then the agents'
 * scheduled runs. A paused campaign's runs have no next time, so they drop out.
 */
export function comingUp(publications: CampaignPublication[], runs: ScheduledRun[], agents: Record<string, string>,
  now = new Date(), limit = 4): Upcoming[] {
  const posts = publications.flatMap((item) => {
    const at = item.status === "approved" && !item.scheduledHold && !personPosts(item) ? validDate(item.scheduledAt) : null;
    return at && at > now ? [{ at, key: `post:${item.id}`, platform: item.platform, what: `${draftLabels(item).title} goes out` }] : [];
  });
  const scheduled = runs.flatMap((run) => {
    const at = run.state === "paused" ? null : validDate(run.nextRun);
    if (!at || at <= now) return [];
    const role = agentRole(run.agent);
    return [{ at, key: `run:${run.id}`, role, who: agents[run.agent] || role, what: commandWords(run.name.trim()) }];
  });
  return [...posts, ...scheduled].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, limit)
    .map(({ at, ...item }) => ({ ...item, at: at.getTime(), when: shortWhen(at, now) }));
}

/**
 * Whether the campaign has only just started: it runs, nothing was drafted or published yet, and every piece of the
 * agents' work it has is from the last day. Undefined until the activity is read.
 */
export function justStarted(running: boolean, publications: CampaignPublication[],
  activity: { entries: CampaignActivityEntry[]; nextOffset: number | null } | undefined, now = new Date()) {
  if (!running || publications.length) return false;
  if (!activity) return undefined;
  const dayAgo = now.getTime() / 1000 - 86_400;
  return activity.nextOffset === null && activity.entries.filter(isWork).every(({ at }) => at !== null && at >= dayAgo);
}

/** A worker's exit or crash record, such as "pid 32586 exited with code 130 …", rather than words for a person. */
export function isRunFailure(text: string) {
  return /^(?:pid \d+ (?:killed|not alive)|stale_lock=)|\bexited with code -?\d+|Worker's last output:|Traceback \(most recent call last\)/i.test(text.trim());
}

/** oma-agent's record of a run the model provider refused for the account's spending or credit limit. */
const modelBudgetRun = /^pid \d+ stopped: the model provider account reached its spending or credit limit\b/i;

/**
 * A task's latest failure as the person reads it: a run held back by the model account's spending limit says so in
 * plain words, as nothing about the task went wrong; any other text stays as it was.
 */
export function plainFailure(text: string) {
  return modelBudgetRun.test(text.trim())
    ? "Paused: your AI model account reached its spending limit. OMA tries again by itself."
    : text;
}

/**
 * The failure line on a task's row, or "" for none. A task that only waits to try again (the AI service was busy, or
 * the model account reached its spending limit) says so in OMA's words, and says nothing once it runs again.
 */
export function taskFailureLine(task: { failure: string; waiting?: boolean; status: string }) {
  const plain = plainFailure(task.failure);
  const waits = Boolean(task.waiting) || plain !== task.failure;
  if (!task.failure || (waits && task.status === "running")) return "";
  if (task.waiting) return task.failure;
  return plain === task.failure ? "Latest failure · " + task.failure : plain;
}

/** Words a person can read as they are: no task ids, machine timestamps or exit records. */
export function isPlain(text: string) {
  return Boolean(text.trim()) && !/\bt_[0-9a-f]{6,}\b|\b\d{4}-\d\d-\d\dT\d\d:\d\d|\bpid \d+\b|exited with code/i.test(text);
}

/** How long something has waited, from its start in seconds: "5 min", "3 h", "2 days". */
export function waitedFor(since: number, now = new Date()) {
  const minutes = Math.max(1, Math.floor((now.getTime() / 1000 - since) / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** Where a publication on the team's Done, Doing or Next goes out: "X @acme"; null for cards and jobs. */
export function teamStateWhere(item: Pick<TeamStateItem, "source" | "platform" | "account">) {
  if (item.source !== "publication" || !item.platform) return null;
  return item.account ? `${platformName(item.platform)} ${item.account}` : platformName(item.platform);
}

const stateWords: Record<string, string> = {
  blocked: "Blocked", held: "Held", publishing: "Going out", running: "Running", ready: "Ready", todo: "To do",
};

/**
 * The parts of an item's line on the team's Done, Doing or Next: the words before its time, the time, and the words
 * after it. A page shows the time in the reader's own time zone, so it stays apart from the words.
 */
export function teamStateParts(item: TeamStateItem) {
  const before = [stateWords[item.status] ?? null, teamStateWhere(item)].filter((part): part is string => Boolean(part));
  return { before, at: validDate(item.at), after: item.reason ? [item.reason] : [] };
}

/** What a person reads beside an item on the team's Done, Doing or Next, after its role: where, when and how it stands. */
export function teamStateDetails(item: TeamStateItem, now = new Date()) {
  const { before, at, after } = teamStateParts(item);
  return [...before, ...(at ? [shortWhen(at, now)] : []), ...after];
}
