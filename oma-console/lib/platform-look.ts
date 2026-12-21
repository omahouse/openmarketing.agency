/**
 * A publishing platform as the console shows it: its name ("LinkedIn", "Product Hunt") and its small square tile, as
 * the calendar's cards and the Campaigns page's channel rows draw them.
 */

import type { CalendarPublication } from "@/lib/server/agent-publications";

const platformNames: Record<string, string> = {
  x: "X", twitter: "X", linkedin: "LinkedIn", discord: "Discord", facebook: "Facebook", instagram: "Instagram", github: "GitHub",
  reddit: "Reddit", slack: "Slack", email: "Email", wordpress: "WordPress", ghost: "Ghost", listmonk: "Listmonk",
  "product-hunt": "Product Hunt", tiktok: "TikTok", youtube: "YouTube", webflow: "Webflow", threads: "Threads", bluesky: "Bluesky",
};
export const platformName = (platform: string) =>
  platformNames[platform] ?? (platform ? platform.replaceAll("-", " ") : "No destination");

/**
 * The platforms a campaign's posts went to that its card doesn't already show as one of its tools. Each once, X under
 * one name.
 */
export function campaignChannels(tools: string[], published: string[]) {
  const key = (platform: string) => platform.toLowerCase() === "twitter" ? "x" : platform.toLowerCase();
  const own = new Set(tools.map(key));
  return [...new Set(published.filter(Boolean).map(key))].filter((platform) => !own.has(platform));
}

/** The platform's tile; pages and listings without a known network show the web tile. */
const tiles: Record<string, string> = {
  x: "x", twitter: "x", linkedin: "linkedin", instagram: "instagram", tiktok: "tiktok", email: "email", listmonk: "email",
};
export function platformTile({ platform, kind }: Pick<CalendarPublication, "platform" | "kind">) {
  const tile = tiles[platform.toLowerCase()] ?? (kind === "pull-request" ? "docs" : "web");
  return `/design-system/calendar/${tile}.svg`;
}
