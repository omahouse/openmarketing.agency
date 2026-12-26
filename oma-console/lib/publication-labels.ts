/** How the console names each publishing platform and directory. */

export const platformLabels: Record<string, string> = {
  x: "X", twitter: "X", linkedin: "LinkedIn", discord: "Discord", facebook: "Facebook",
  instagram: "Instagram", reddit: "Reddit", slack: "Slack", email: "Email", wordpress: "WordPress", ghost: "Ghost",
  github: "GitHub", youtube: "YouTube", tiktok: "TikTok", threads: "Threads", bluesky: "Bluesky", mastodon: "Mastodon",
  pinterest: "Pinterest", telegram: "Telegram", whatsapp: "WhatsApp", "hacker-news": "Hacker News", hackernews: "Hacker News",
  hn: "Hacker News", "google-business-profile": "Google Business Profile",
  "toolfound-mcp": "Toolfound", azn8: "AZN8", "another-directory": "Another Directory",
  curlship: "CurlShip", nowfound: "NowFound", "awesome-tools": "Awesome Tools", "saas-page": "SaaS Page",
  "product-hunt": "Product Hunt", tinylaunch: "TinyLaunch", launchonit: "LaunchOnIt", devhunt: "DevHunt",
  fazier: "Fazier", peerlist: "Peerlist Launchpad",
  "shapeless-directory": "Shapeless Directory",
  feedmystartup: "FeedMyStartup",
  indielineup: "IndieLineup", theaitoolsdir: "TheAIToolsDir", thedevtoolsdir: "TheDevToolsDir",
};

const lettersOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");
const slugs = new Map<string, string>();
for (const [slug, label] of Object.entries(platformLabels)) {
  for (const name of [slug, label]) if (!slugs.has(lettersOf(name))) slugs.set(lettersOf(name), slug);
}

/**
 * The slug of a platform however it was written: "producthunt", "product_hunt" and "Product Hunt" are all `product-hunt`.
 * One the console doesn't know stays as it is.
 */
export const platformSlug = (platform: string) => slugs.get(lettersOf(platform)) ?? platform;

/** Endings that make a slug a web address: "aitoolscapital-com" is the directory at aitoolscapital.com. */
const domainEndings = new Set(["com", "io", "ai", "co", "net", "org", "app", "dev", "so", "xyz", "me", "tools", "tech", "site", "cc", "fm"]);

/**
 * A platform's name, such as "Product Hunt" for `product-hunt`. A directory known by its address reads as that address,
 * "aitoolscapital-com" → "aitoolscapital.com"; any other unknown one is title-cased, "indie-hackers" → "Indie Hackers".
 */
export const platformName = (platform: string) => {
  if (platformLabels[platform]) return platformLabels[platform];
  const words = platform.split(/[-_]+/).filter(Boolean);
  if (words.length > 1 && domainEndings.has(words[words.length - 1].toLowerCase())) {
    return `${words.slice(0, -1).join("-")}.${words[words.length - 1]}`.toLowerCase();
  }
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
};

/**
 * A directory listing OMA sent that no check has found live yet. Most directories review a new listing before it shows,
 * so it was sent, not published.
 */
export const sentListing = (item: { status: string; listingState?: "sent" | "live" }) =>
  item.status === "published" && item.listingState === "sent";

/** What a sent listing says while its directory reviews it, such as "Sent to Verified Tools · waiting for its review". */
export const sentListingLine = (directory: string) => `Sent to ${directory} · waiting for its review`;
