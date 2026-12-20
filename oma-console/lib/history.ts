/**
 * History: who did what in the campaigns, newest first. The agent lists the events; this turns each into one plain
 * sentence ("You approved the X post …"), groups them by day and picks the one thing a row offers.
 */

import { z } from "zod";

import { deliveryCardPublication, taskTitle } from "./campaign-overview";
import { platformName, sentListing } from "./publication-labels";
import { publicationNoteField, publishedNote } from "./publication-note";

export const historyEvents = ["approved", "posted", "opened_pull_request", "failed", "dropped", "rejected", "cancelled",
  "skipped", "restored", "answered", "resolved", "finished"] as const;
export type HistoryEvent = typeof historyEvents[number];

const publication = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/), revision: z.number().int().positive(),
  status: z.enum(["draft", "pending_approval", "approved", "publishing", "published", "failed", "stopped", "restored"]),
  kind: z.string().max(64).nullish(), platform: z.string().max(100).nullish(),
  account: z.object({ id: z.string().optional(), name: z.string().optional(), handle: z.string().optional() }).nullish(),
  title: z.string().nullish(), excerpt: z.string().nullish(), url: z.string().nullish(),
  schedule_version: z.number().int().nonnegative().optional(),
  // A directory listing that went out: only sent until a check finds it live on the directory.
  listing_state: z.enum(["sent", "live"]).nullish(),
}).transform((value) => ({
  id: value.id, revision: value.revision, status: value.status, kind: value.kind ?? "post", platform: value.platform ?? "",
  account: value.account?.name || value.account?.handle || value.account?.id || "", title: value.title ?? "",
  excerpt: value.excerpt ?? "", url: /^https:\/\//.test(value.url ?? "") ? value.url! : "",
  scheduleVersion: value.schedule_version ?? 0,
  ...(value.listing_state && { listingState: value.listing_state }),
}));

const task = z.object({
  board: z.string().min(1).max(64), id: z.string().min(1).max(64), title: z.string().max(500),
  summary: z.string().max(2000).nullish(), role: z.string().max(64).nullish(), asked_by_person: z.boolean(),
}).transform((value) => ({ board: value.board, id: value.id, title: value.title, summary: value.summary ?? "",
  role: value.role ?? "", askedByPerson: value.asked_by_person }));

/** The draft the team made again after the owner skipped one and asked for a better one, and where it stands now
 * (`stopped` when the owner skipped it too). */
const remake = z.object({ id: z.string().regex(/^[a-f0-9]{32}$/), status: z.string().max(32) });

export const historyItem = z.object({
  key: z.string().min(1).max(220), at: z.string().datetime({ offset: true }), event: z.enum(historyEvents),
  actor: z.enum(["person", "oma"]), by: z.string().max(200).nullish(),
  campaign_id: z.string().min(1).max(64), campaign_name: z.string().max(200),
  publication: publication.nullish(), task: task.nullish(), reason: z.string().max(2000).nullish(),
  remade_as: remake.nullish(),
  // On what went out: the publisher's sentence for the owner when it went out in another form than approved.
  note: publicationNoteField,
}).transform((value) => ({
  key: value.key, at: value.at, event: value.event, actor: value.actor, by: value.by ?? "",
  campaignId: value.campaign_id, campaignName: value.campaign_name || value.campaign_id,
  publication: value.publication ?? undefined, task: value.task ?? undefined, reason: value.reason ?? "",
  ...(value.remade_as && { remadeAs: value.remade_as }),
  ...publishedNote(value.event === "posted" || value.event === "opened_pull_request", value.note),
}));
export type HistoryItem = z.output<typeof historyItem>;
export type HistoryPage = { items: HistoryItem[]; nextBefore: string | null; unavailable: string[]; skipped: number };

/** The person looking at History: a row by them says "You". */
export type Viewer = { id: string; email: string };

const kindWords: Record<string, string> = {
  post: "post", reply: "reply", "directory-listing": "directory listing", "product-launch": "launch",
  "pull-request": "pull request", "profile-update": "profile update",
};
const roleWords = (role: string) => role ? role.charAt(0).toUpperCase() + role.slice(1).replaceAll(/[-_]/g, " ") : "";

/** Who did it, as the row starts: "You", a teammate's email, "OMA" or OMA's agent ("Writer"). */
export function historyWho(item: HistoryItem, viewer: Viewer) {
  if (item.actor === "oma") return item.task?.role && item.event === "finished" ? roleWords(item.task.role) : "OMA";
  if (item.by && (item.by === viewer.id || item.by.toLowerCase() === viewer.email.toLowerCase())) return "You";
  return item.by.includes("@") ? item.by : "Someone on your team";
}

const verbs: Record<HistoryEvent, string> = {
  approved: "approved", posted: "posted", opened_pull_request: "opened", failed: "couldn’t post",
  dropped: "chose not to publish", rejected: "rejected", cancelled: "cancelled", skipped: "skipped",
  restored: "put back", answered: "answered", resolved: "closed", finished: "finished",
};

/** The posts the loaded rows are about, by campaign and ID, so a publisher's card can be named for its post. */
export type HistoryPosts = Map<string, NonNullable<HistoryItem["publication"]>>;
export function historyPosts(items: HistoryItem[]): HistoryPosts {
  return new Map(items.flatMap((item) => item.publication ? [[`${item.campaignId}:${item.publication.id}`, item.publication]] : []));
}

/**
 * What it was done to, in a few words: "the X post “New colours.”" or the task's title. A publisher's delivery card is
 * named for its post when a loaded row is about it ("the card for the WordPress post “…”"), else for its step; never
 * by its ID.
 */
export function historyWhat(item: HistoryItem, posts?: HistoryPosts): string {
  if (item.task) {
    const id = deliveryCardPublication(item.task.title);
    if (!id) return item.task.title;
    const post = posts?.get(`${item.campaignId}:${id}`);
    return post ? `the card for ${historyWhat({ ...item, task: undefined, publication: post })}` : taskTitle(item.task.title);
  }
  const post = item.publication;
  if (!post) return "";
  const words = post.title || post.excerpt.split("\n").find((line) => line.trim()) || "";
  const short = words.length > 90 ? words.slice(0, 89).trimEnd() + "…" : words;
  const where = `${post.platform ? platformName(post.platform) + " " : ""}${kindWords[post.kind] ?? "post"}`;
  return short ? `the ${where} “${short}”` : `the ${where}`;
}

/** A directory listing OMA sent that its directory may still review: no check has found it live yet. */
const sentOnly = (item: HistoryItem) => item.event === "posted" && Boolean(item.publication && sentListing(item.publication));

/** The row as one sentence, with the detail under it (a reason, an answer, a summary) kept apart. */
export function historySentence(item: HistoryItem, viewer: Viewer, posts?: HistoryPosts) {
  const who = historyWho(item, viewer);
  const automatic = item.event === "approved" && item.actor === "oma";
  const verb = automatic ? "approved" : sentOnly(item) ? "sent" : verbs[item.event];
  const tail = automatic ? " by itself, as the campaign’s settings say" : item.event === "resolved" ? " by itself" : "";
  return `${who} ${verb} ${historyWhat(item, posts)}${tail}`.trim();
}

export function historyDetail(item: HistoryItem) {
  if (sentOnly(item)) return `Waiting for ${platformName(item.publication!.platform)}’s review.`;
  if (item.event === "finished") return item.task?.askedByPerson ? "You asked for this." : item.task?.summary ?? "";
  if (item.event === "answered") return item.reason.replace(/^Chose: /, "");
  if (["rejected", "cancelled", "skipped", "failed", "dropped", "resolved"].includes(item.event)) return item.reason;
  return "";
}

/** What a skipped row says of the better one OMA made from it: a link to it while it is in the campaign, or that the
 * owner skipped that one too. Never its ID. */
export function historyRemake(item: HistoryItem, approval: (campaign: string, id: string) => string) {
  const made = item.event === "skipped" ? item.remadeAs : undefined;
  if (!made) return null;
  if (made.status === "stopped") return { line: "OMA made a new one, and you skipped that too." };
  return { line: "OMA made a new one.", link: { label: "See it", href: approval(item.campaignId, made.id) } };
}

export type HistoryAction = { kind: "cancel" | "restore" | "review"; label: string } | { kind: "view" | "open"; label: string; href: string };

/** The one thing a row offers, for what it is about as it stands now. Only a post's newest row offers it. */
export function historyAction(item: HistoryItem, links: { approval: (campaign: string, id: string) => string;
  task: (board: string, id: string) => string }): HistoryAction | null {
  const post = item.publication;
  if (post) {
    if (post.status === "stopped") return { kind: "restore", label: "Put back" };
    if (post.status === "approved") return { kind: "cancel", label: "Cancel" };
    if (post.status === "pending_approval") return { kind: "review", label: "Review" };
    if (post.status === "published" && post.url) {
      return { kind: "view", label: sentListing(post) ? "See what OMA sent" : "View live", href: post.url };
    }
    if (post.status === "failed") return { kind: "open", label: "Open", href: links.approval(item.campaignId, post.id) };
    return null;
  }
  return item.task ? { kind: "open", label: "Open", href: links.task(item.task.board, item.task.id) } : null;
}

export type HistoryFilter = { who: "all" | "you" | "oma"; type: "all" | "posts" | "tasks" };

export function filterHistory(items: HistoryItem[], filter: HistoryFilter, viewer: Viewer) {
  return items.filter((item) => (filter.who === "all" || (filter.who === "you") === (historyWho(item, viewer) === "You"))
    && (filter.type === "all" || (filter.type === "posts") === Boolean(item.publication)));
}

const dayKey = (date: Date, zone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric",
  month: "2-digit", day: "2-digit" }).format(date);

/** Rows by day in the viewer's time zone, newest first: "Today", "Yesterday", then "Mon, 16 Dec". Each post offers its
 * action only on its newest row, so a cancelled post doesn't also show Cancel on its approval. */
export function historyDays(items: HistoryItem[], now: Date, zone: string) {
  const today = dayKey(now, zone);
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000), zone);
  const days: { key: string; label: string; rows: { item: HistoryItem; acts: boolean }[] }[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const date = new Date(item.at);
    const key = dayKey(date, zone);
    const label = key === today ? "Today" : key === yesterday ? "Yesterday" : new Intl.DateTimeFormat("en-GB", {
      timeZone: zone, weekday: "short", day: "numeric", month: "short",
      ...(key.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) }).format(date);
    if (days.at(-1)?.key !== key) days.push({ key, label, rows: [] });
    const subject = item.publication ? `p:${item.campaignId}:${item.publication.id}` : `t:${item.task?.board}:${item.task?.id}`;
    days.at(-1)!.rows.push({ item, acts: !seen.has(subject) });
    seen.add(subject);
  }
  return days;
}
