/** How a drafted campaign looks on the onboarding screens: its colour, its object, and a short word for its tile. */

import type { HarborTone, ObjectName } from "@/components/design-system";

const looks: { tone: HarborTone; object: ObjectName }[] = [
  { tone: "peach", object: "boat" }, { tone: "lilac", object: "wheel" }, { tone: "sky", object: "posts" },
  { tone: "lemon", object: "lighthouse" }, { tone: "mint", object: "beacon" },
];

/** Campaigns take the looks in turn, so neighbours never match. */
export function campaignLook(index: number) {
  return looks[index % looks.length];
}

/** A saved campaign's colour, from its place in the workspace's list: its dashboard card and page share it. */
const savedTones: HarborTone[] = ["lilac", "sky", "lemon", "peach", "mint"];
export function campaignTone(index: number) {
  return savedTones[Math.max(0, index) % savedTones.length];
}

// The first pattern that matches a campaign's name gives its word. Order matters: "AI search" is AEO, not SEO.
const words: [RegExp, string][] = [
  [/\bai\b.*(search|answer|citation)|\b[ag]eo\b|citation|llm/i, "AEO"],
  [/technical|site health|crawl|index/i, "Tech SEO"],
  [/\babm\b|named account/i, "ABM"],
  [/\bvs\b|comparison pages?|alternatives to/i, "VS"],
  [/tutorial|\bdocs\b|developer/i, "Docs"],
  [/\bpr\b|authority|backlink|outreach|press/i, "PR"],
  [/social|community|founder posts/i, "Social"],
  [/launch|release/i, "Launch"],
  [/recruit|hiring|talent/i, "Recruit"],
  [/email|newsletter|nurture/i, "Email"],
  [/director|listing/i, "Listings"],
  [/discord/i, "Discord"],
  [/\bseo\b|search|content|commercial page/i, "SEO"],
  [/\bads?\b|paid|ppc/i, "Ads"],
  [/video|youtube/i, "Video"],
];

/** The colour a known word takes on a campaign idea's band, so each kind of campaign keeps its own colour. */
const wordTones: Record<string, HarborTone> = {
  SEO: "mint", AEO: "sky", Social: "lemon", ABM: "peach", Docs: "lilac", Launch: "coral", Email: "pink", VS: "beige",
  Listings: "sky",
};
export function campaignWordTone(word: string): HarborTone | undefined {
  return wordTones[word];
}

/**
 * "AI Search & Citations" → "AEO". A name no pattern knows is tried against its description, such as a newsletter's,
 * and then gives its longest word, such as "Partnerships", whole up to 12 letters (the band shrinks long words to fit).
 */
export function campaignWord(name: string, description = "") {
  const known = words.find(([pattern]) => pattern.test(name)) ?? words.find(([pattern]) => pattern.test(description));
  if (known) return known[1];
  const longest = name.split(/[^A-Za-z]+/).filter((word) => word.length > 2).sort((a, b) => b.length - a.length)[0];
  return longest ? (longest[0].toUpperCase() + longest.slice(1).toLowerCase()).slice(0, 12) : "Plan";
}

const counts = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

/** What kind of campaign a word names, for the line above its name: "Social" → "Social & community". */
const kinds: Record<string, string> = {
  SEO: "Search & content", AEO: "AI search", "Tech SEO": "Technical SEO", ABM: "Account-based", VS: "Comparison pages",
  Docs: "Docs & tutorials", PR: "PR & outreach", Social: "Social & community", Launch: "Launch", Recruit: "Recruiting",
  Email: "Email", Listings: "Directory listings", Discord: "Discord community", Ads: "Paid ads", Video: "Video",
};
export function campaignKind(word: string): string | undefined {
  return kinds[word];
}

/** "Five campaigns", "One campaign", "12 campaigns". */
export function campaignCount(count: number) {
  return `${counts[count] ?? count} ${count === 1 ? "campaign" : "campaigns"}`;
}
