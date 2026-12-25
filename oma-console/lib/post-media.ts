/**
 * What a post's pictures, videos and files may be on its platform, and the changes its edit page makes to them. The agent
 * checks the platform's rules when the post is saved (`platform-rules.json`); these keep the page from offering what it
 * would refuse, or what the platform itself takes only on its own, such as a video beside pictures on X.
 */

import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";

export type PostMedia = CampaignPublication["content"]["media"][number];
export type MediaKind = PostMedia["kind"];
/** A file of one of the campaign's assets. */
export type FileRef = { name: string; version: number; file: string };
/** A file the picker offers. `used` names the platform of another post that carries it. */
export type PostFile = FileRef & { kind: MediaKind; title: string; url: string; used?: string };
/** A file that is online already, which the platform fetches itself. */
export type LinkedFile = { kind: MediaKind; url: string };

/** `alone`: a video or a document is the post's only item. `cover`: the post's one video takes a picture of its own.
 * `link`: the platform takes nothing but a link to a file on the brand's own site. */
export type MediaRule = { kinds: MediaKind[]; max: number; alone?: true; cover?: true; link?: true };

const seen: MediaKind[] = ["image", "video"];
const any: MediaKind[] = ["image", "video", "document"];
const page: MediaRule = { kinds: ["image"], max: 1 };
const four: MediaRule = { kinds: seen, max: 4, alone: true };
export const mediaRules: Record<string, MediaRule> = {
  instagram: { kinds: seen, max: 10, cover: true }, threads: { kinds: seen, max: 20 }, facebook: { kinds: seen, max: 10, alone: true },
  x: four, twitter: four, bluesky: four, mastodon: four, linkedin: { kinds: any, max: 20, alone: true },
  tiktok: { kinds: seen, max: 20, alone: true, link: true }, youtube: { kinds: ["video"], max: 1, cover: true },
  pinterest: { kinds: seen, max: 5, alone: true }, reddit: { kinds: seen, max: 20, alone: true },
  discord: { kinds: any, max: 10 }, slack: { kinds: any, max: 10 }, telegram: { kinds: any, max: 10 }, whatsapp: { kinds: any, max: 1 },
  "google-business-profile": page, wordpress: page, ghost: page, webflow: page,
};

/** The post's own items: a cover belongs to its video, and the page pictures to their document. */
export const ownMedia = (media: PostMedia[]) => media.filter(({ role }) => role !== "cover" && role !== "page");
export const coverOf = (media: PostMedia[]) => media.find(({ role }) => role === "cover");

/** What this draft may carry; none where its pictures aren't its own to change (an email's body, a listing, a profile). */
export function mediaRule({ kind, platform, content }: Pick<CampaignPublication, "kind" | "platform" | "content">): MediaRule | undefined {
  if (kind === "post") return mediaRules[platform];
  // An answer keeps to what it has: a picture in it can be changed or taken out.
  const count = kind === "reply" ? ownMedia(content.media).length : 0;
  return count ? { kinds: seen, max: count } : undefined;
}

/** The kinds that fit in place of `replaced`, or as one more without it; none when there is no room. */
export function mediaRoom(rule: MediaRule | undefined, media: PostMedia[], replaced?: string): MediaKind[] {
  const others = ownMedia(media).filter(({ assetId }) => assetId !== replaced);
  if (!rule || others.length >= rule.max) return [];
  if (!rule.alone || !others.length) return rule.kinds;
  return others.every(({ kind }) => kind === "image") ? ["image"] : [];
}

const one: Record<MediaKind, string> = { image: "picture", video: "video", document: "PDF" };
export const mediaNoun = (kind: MediaKind) => kind === "document" ? "document" : one[kind];
/** "a picture or video": what a button adds. */
export const kindsLine = (kinds: MediaKind[]) => `a ${kinds.map((kind) => one[kind]).join(", ").replace(/, (?=[^,]*$)/, " or ")}`;

/** "X takes up to 4 pictures, or one video." */
export function ruleLine(platform: string, { kinds, max, alone }: MediaRule) {
  const many = (kind: MediaKind) => `${one[kind]}s`;
  const what = max === 1 ? `one ${kinds.map((kind) => one[kind]).join(" or ")}`
    : alone ? [`up to ${max} pictures`, ...kinds.filter((kind) => kind !== "image").map((kind) => `one ${one[kind]}`)].join(", or ")
      : `up to ${max} ${kinds.map(many).join(", ").replace(/, (?=[^,]*$)/, " and ")}`;
  return `${platformName(platform)} takes ${what}.`;
}

const added = "new:";
export const refKey = ({ name, version, file }: FileRef) => `${name}/${version}/${file}`;
const itemOf = (file: PostFile | LinkedFile, role?: "cover"): PostMedia => {
  const { kind, url } = file;
  if (!("file" in file)) return { assetId: added + url, kind, url, alt: "" };
  return { assetId: added + refKey(file), kind, url, alt: "", preview: { name: file.name, version: file.version, file: file.file }, ...(role && { role }),
    ...(kind === "document" && { title: file.file.replace(/^.*\//, "").replace(/\.[^.]*$/, "") }) };
};

/** A pasted link as the file it names, a video unless its ending is a picture's; nothing when it isn't a full https link. */
export function linkedFile(typed: string, kinds: MediaKind[]): LinkedFile | undefined {
  const url = URL.parse(typed.trim());
  if (url?.protocol !== "https:" || url.pathname.length < 2) return undefined;
  const kind = /\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname) ? "image" : "video";
  return kinds.includes(kind) ? { kind, url: url.href } : undefined;
}

/** What goes with an item when it goes: a video's cover, or a document's pages. */
function without(media: PostMedia[], assetId: string) {
  const gone = media.find((item) => item.assetId === assetId)?.kind;
  return media.filter((item) => item.assetId !== assetId && !(gone === "video" && item.role === "cover") && !(gone === "document" && item.role === "page"));
}
export const removeMedia = without;

export function addMedia(media: PostMedia[], file: PostFile | LinkedFile) {
  const own = ownMedia(media);
  return [...own, itemOf(file), ...media.filter((item) => !own.includes(item))];
}

export function replaceMedia(media: PostMedia[], assetId: string, file: PostFile | LinkedFile) {
  const at = ownMedia(media).findIndex((item) => item.assetId === assetId);
  const left = without(media, assetId);
  return at < 0 ? media : [...ownMedia(left).slice(0, at), itemOf(file), ...ownMedia(left).slice(at), ...left.filter(({ role }) => role === "cover" || role === "page")];
}

/** One step earlier (`by` -1) or later (1) among the post's own items. */
export function moveMedia(media: PostMedia[], assetId: string, by: -1 | 1) {
  const own = ownMedia(media);
  const at = own.findIndex((item) => item.assetId === assetId);
  if (at < 0 || !own[at + by]) return media;
  [own[at], own[at + by]] = [own[at + by], own[at]];
  return [...own, ...media.filter((item) => !own.includes(item))];
}

export const setCover = (media: PostMedia[], file?: PostFile) => [...media.filter(({ role }) => role !== "cover"), ...(file ? [itemOf(file, "cover")] : [])];

export const sameMedia = (left: PostMedia[], right: PostMedia[]) => left.length === right.length && left.every(({ assetId }, index) => assetId === right[index].assetId);

/** The list the agent saves: the items the post had by their IDs, and each new file by where it is kept. */
export const mediaToSave = (media: PostMedia[]) => media.filter(({ role }) => role !== "page").map(({ assetId, kind, url, preview, role }) =>
  !assetId.startsWith(added) ? { asset_id: assetId } : preview ? { preview, ...(role === "cover" && { role }) } : { url, kind });
