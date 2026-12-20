/**
 * What a card on the calendar is: its status for the board and its filters, the colour and word of its campaign, where
 * it goes, and how it is named. Shared by the week board, its filters and the card's popover.
 */

import { campaignWord } from "@/app/onboarding/campaign-look";
import type { HarborTone } from "@/components/design-system";
import { campaignTone } from "@/lib/campaign-tone";
import { platformName } from "@/lib/platform-look";
import type { CalendarPublication } from "@/lib/server/agent-publications";

export { platformName, platformTile } from "@/lib/platform-look";

/**
 * The board's statuses: each draws its own card, and the sidebar filters by them with counts. Planning is a draft OMA
 * is still making: it has no destination or words to approve yet.
 */
export type BoardStatus = "blocker" | "approval" | "published" | "planning" | "scheduled";

export const boardStatusLabels: Record<BoardStatus, string> = {
  blocker: "Blocker", approval: "Needs approval", published: "Published", planning: "Planning", scheduled: "Scheduled",
};
/** Shown in the sidebar even at 0, as the design lists them; the others only when the week has some. */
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
/** "Instagram post", "Reddit reply", "Product Hunt launch". */
export function destinationLabel({ platform, kind }: Pick<CalendarPublication, "platform" | "kind">) {
  const where = platform ? platformName(platform) : "";
  const what = kindNames[kind];
  return where ? `${where} ${what}` : what[0].toUpperCase() + what.slice(1);
}

export const headline = (item: Pick<CalendarPublication, "title" | "excerpt" | "kind">) =>
  item.title || item.excerpt.split("\n")[0] || destinationLabel({ platform: "", kind: item.kind });
