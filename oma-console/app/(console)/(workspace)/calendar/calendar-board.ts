/**
 * What a card on the calendar is: its status for the board and its filters, the colour and word of its campaign, where
 * it goes, how it is named, and which part of its day it sits in. Shared by the week and month boards, the filters, the
 * panel and the card's popover.
 */

import { campaignWord } from "@/app/onboarding/campaign-look";
import type { HarborTone } from "@/components/design-system";
import { campaignTone } from "@/lib/campaign-tone";
import { platformName, platformTile } from "@/lib/platform-look";
import type { CalendarPublication } from "@/lib/server/agent-publications";

export { platformName, platformTile } from "@/lib/platform-look";

/**
 * The board's statuses: each draws its own card, and the sidebar filters by them with counts. Planning is a draft OMA
 * is still making: it has no destination or words to approve yet.
 */
export type BoardStatus = "blocker" | "approval" | "published" | "planning" | "scheduled";

export const boardStatusLabels: Record<BoardStatus, string> = {
  blocker: "Blocked", approval: "Needs approval", published: "Published", planning: "Being planned", scheduled: "Scheduled",
};
/** Shown in the sidebar even at 0, as the design lists them; the others only when what is shown has some. */
export const alwaysListed: BoardStatus[] = ["blocker", "approval", "published", "planning"];

export function boardStatus(item: Pick<CalendarPublication, "status" | "basis" | "deliveryState">): BoardStatus {
  if (item.basis === "blocked" || item.deliveryState === "blocked" || item.status === "failed") return "blocker";
  if (item.status === "pending_approval") return "approval";
  if (item.status === "published") return "published";
  if (item.status === "draft") return "planning";
  return "scheduled";
}

export type CampaignLook = { word: string; tone: HarborTone };
export function campaignLook(campaign: { id: string; name: string; description?: string }): CampaignLook {
  return { word: campaignWord(campaign.name, campaign.description), tone: campaignTone(campaign) };
}

const kindNames: Record<CalendarPublication["kind"], string> = {
  post: "post", reply: "reply", "directory-listing": "directory listing", "product-launch": "launch",
  "pull-request": "pull request", "profile-update": "profile update",
};
/** Where "post" would only blur what goes out there. */
const postNames: Record<string, string> = {
  email: "Email", listmonk: "Email", tiktok: "TikTok video", youtube: "YouTube video", wordpress: "Web page", ghost: "Web page", webflow: "Web page",
};
/** "Instagram post", "TikTok video", "Reddit reply", "Product Hunt launch". */
export function destinationLabel({ platform, kind }: Pick<CalendarPublication, "platform" | "kind">) {
  if (kind === "post" && postNames[platform]) return postNames[platform];
  const where = platform ? platformName(platform) : "";
  const what = kindNames[kind];
  return where ? `${where} ${what}` : what[0].toUpperCase() + what.slice(1);
}

export const headline = (item: Pick<CalendarPublication, "title" | "excerpt" | "kind">) =>
  item.title || item.excerpt.split("\n")[0] || destinationLabel({ platform: "", kind: item.kind });

/** What a card is called: its own title or first words, or only what it will be while OMA still plans it. A docs
 * campaign's pages go out as pull requests. */
export function cardTitle(item: CalendarPublication, look?: CampaignLook) {
  if (boardStatus(item) !== "planning") return headline(item);
  return item.kind === "pull-request" && look?.word === "Docs" ? "Docs page" : destinationLabel(item);
}

/** The card's tile. A page an AI-search campaign writes shows the spark, since assistants are who it is written for. */
export function cardTile(item: Pick<CalendarPublication, "platform" | "kind">, look?: CampaignLook) {
  const tile = platformTile(item);
  return look?.word === "AEO" && tile.endsWith("/web.svg") ? "/design-system/calendar/ai.svg" : tile;
}

/** When a card sits on the board: its own time. One that stopped waits on its owner rather than on a day, so it has
 * none, and stays on the day it was meant for. */
export const boardTime = (item: Pick<CalendarPublication, "at" | "basis" | "scheduledAt">) =>
  item.at ?? (item.basis === "blocked" ? item.scheduledAt : null);

/** A card on its day, at its minute, in the reader's own time zone. */
export type Placed = { item: CalendarPublication; at: Date; day: string; minutes: number; status: BoardStatus };

/** Every card that falls on one of the days shown. `day` writes an instant as `YYYY-MM-DD` and `clock` as `HH:MM`, both in the reader's zone. */
export function placeCards(items: CalendarPublication[], days: string[], { day, clock }: { day: Intl.DateTimeFormat; clock: Intl.DateTimeFormat }) {
  const shown = new Set(days);
  return items.flatMap((item): Placed[] => {
    const time = boardTime(item);
    if (!time) return [];
    const at = new Date(time);
    const on = day.format(at);
    if (!shown.has(on)) return [];
    const [hour, minute] = clock.format(at).split(":").map(Number);
    return [{ item, at, day: on, minutes: hour * 60 + minute, status: boardStatus(item) }];
  });
}

/** The three parts of a day the week board is laid out in. */
export const dayParts = ["morning", "afternoon", "evening"] as const;
export type DayPart = (typeof dayParts)[number];
const [dawn, noon, evening] = [6 * 60, 12 * 60, 17 * 60];
export const dayPart = (minutes: number): DayPart => minutes < noon ? "morning" : minutes < evening ? "afternoon" : "evening";
/** In the small hours, before the morning the board names. */
export const smallHours = (minutes: number) => minutes < dawn;

/**
 * A part's name and its hours, on two lines. The evening runs to 6 AM, unless something shown falls in the small hours:
 * that stays at the top of its own day, so the morning then starts at midnight and the evening ends there.
 */
export function partLabel(part: DayPart, early: boolean): { name: string; from: string; to: string } {
  if (part === "morning") return { name: "Morning", from: early ? "12 AM–" : "6 AM–", to: "12 PM" };
  if (part === "afternoon") return { name: "Afternoon", from: "12–", to: "5 PM" };
  return { name: "Evening", from: "5 PM–", to: early ? "12 AM" : "6 AM" };
}

/** What goes out in the same minute of a day: one card, or several that share a stack. */
export type Slot = { key: string; minutes: number; cards: Placed[] };

/** A day's cards in time order, the ones that share a minute together. In a stack, one that waits on the owner comes first. */
export function daySlots(cards: Placed[]): Slot[] {
  const slots = new Map<number, Placed[]>();
  for (const card of cards) slots.set(card.minutes, [...slots.get(card.minutes) ?? [], card]);
  return [...slots].sort(([a], [b]) => a - b).map(([minutes, together]) => ({
    key: `${together[0].day}/${minutes}`, minutes,
    cards: [...together.filter(({ status }) => status === "blocker"), ...together.filter(({ status }) => status !== "blocker")],
  }));
}

/** What a day's header says: Planning while OMA still has something on it to make, Ready once all of it is made. */
export function dayTag(cards: Pick<Placed, "status">[]) {
  if (!cards.length) return null;
  return cards.some(({ status }) => status === "planning") ? "planning" as const : "ready" as const;
}

const [one, many]: Record<BoardStatus, string>[] = [
  { blocker: "blocked", approval: "needs approval", scheduled: "scheduled", published: "published", planning: "being planned" },
  { blocker: "blocked", approval: "need approval", scheduled: "scheduled", published: "published", planning: "being planned" },
];
/** A day in a line: "4 plans · all being planned", or what matters most of it first, "5 plans · 1 blocked · 2 need approval". */
export function dayLine(cards: Pick<Placed, "status">[]) {
  const total = `${cards.length} plan${cards.length === 1 ? "" : "s"}`;
  const counts = (Object.keys(one) as BoardStatus[]).flatMap((status) => {
    const count = cards.filter((card) => card.status === status).length;
    return count ? [{ status, count }] : [];
  });
  if (counts.length === 1) return `${total} · ${cards.length === 1 ? one[counts[0].status] : `all ${many[counts[0].status]}`}`;
  return [total, ...counts.slice(0, 2).map(({ status, count }) => `${count} ${(count === 1 ? one : many)[status]}`)].join(" · ");
}

/** What shares a time, in a line: "3 posts go out together". One is left when the others were moved from the panel. */
export function togetherLine(cards: Pick<Placed, "status">[]) {
  const out = cards.every(({ status }) => status === "published");
  if (cards.length === 1) return `1 post ${out ? "went" : "goes"} out`;
  return `${cards.length} posts ${out ? "went" : "go"} out together`;
}
