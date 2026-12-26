/**
 * The campaign previews a blocked task links, read so the card can show them whole: a kit laid out per item (a
 * profile kit per platform, or a kit that names itself, such as reply notes per comment with a link to it) with each
 * field to copy and each picture to download, or another preview's pictures and files. A person step is finished
 * work, so the reviewer should never have to go looking for it.
 */

import { z } from "zod";

import { imageFile } from "@/lib/asset-library";
import { previewPath } from "@/lib/console-links";
import { platformSlug } from "@/lib/publication-labels";
import { WorkspaceRequestError } from "./agent-workspace";
import { listPreviews, loadPreviewPart, previewFileUrl, readAssetVersion } from "./previews";

const slug = "[a-z0-9]+(?:-[a-z0-9]+)*";
// A Console link (/previews/<campaign>/<name>?version=3) or a workspace path (oma/previews/<campaign>/<name>/v3).
const previewLink = new RegExp(`/previews/(${slug})/(${slug})(?:/v(\\d{1,6})|\\?version=(\\d{1,6}))?`, "g");
/** A card names a few previews at most; more would bury its question. */
const maxPreviews = 3;
const maxPictures = 12;

const kitFile = "kit.json";
const httpsLink = z.string().trim().max(500).regex(/^https:\/\/[^\s]+$/);
const kit = z.object({
  /** What the kit is, such as "Reply notes"; a kit without one is a profile kit. */
  title: z.string().trim().min(1).max(60).optional(),
  platforms: z.array(z.object({
    platform: z.string().trim().min(1).max(40),
    account: z.string().trim().max(120).optional(),
    where: z.string().trim().max(300).optional(),
    /** The exact place to act on, such as the comment to reply under. */
    url: httpsLink.optional().catch(undefined),
    fields: z.record(z.string().trim().min(1).max(60), z.string().max(2000))
      .refine((fields) => Object.keys(fields).length <= 20, "At most 20 fields."),
    avatar: z.string().max(512).optional(),
    banner: z.string().max(512).optional(),
  })).min(1).max(20),
});

export type PreviewFile = { name: string; url: string };
export type KitPlatform = {
  platform: string; account: string; where: string; url?: string;
  fields: { label: string; value: string }[];
  avatar?: PreviewFile; banner?: PreviewFile;
};
export type TaskPreview = {
  campaign: string; name: string; title: string; version: number;
  /** The asset's own page in the Console. */
  open: string;
  pictures: PreviewFile[];
  /** Everything else worth downloading; the page itself and its records stay on the asset page. */
  files: PreviewFile[];
  kit?: KitPlatform[];
  /** The kit's heading: "Profile kit" unless the kit names itself. */
  kitTitle?: string;
};

type Ref = { campaign: string; name: string; version?: number };

/** Every distinct preview a task's words link to, in the order they appear. */
export function previewLinks(texts: (string | null | undefined)[]): Ref[] {
  const found = new Map<string, Ref>();
  for (const text of texts) {
    for (const match of (text ?? "").matchAll(previewLink)) {
      const [, campaign, name, folder, query] = match;
      const version = Number(folder ?? query) || undefined;
      const key = `${campaign}/${name}`;
      // A versioned link wins over a bare one to the same preview.
      if (!found.has(key) || (version && !found.get(key)!.version)) found.set(key, { campaign, name, version });
    }
  }
  return [...found.values()].slice(0, maxPreviews);
}

const fileName = (path: string) => path.split("/").at(-1) ?? path;

/** One kit's items, with picture paths that aren't in the preview left out, and its own heading if it has one. */
function readKit(content: Buffer, paths: Set<string>, link: (path: string) => string):
  { title?: string; items: KitPlatform[] } | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.toString("utf8"));
  } catch {
    return undefined;
  }
  const result = kit.safeParse(parsed);
  if (!result.success) return undefined;
  const picture = (path?: string) => path && paths.has(path) ? { name: fileName(path), url: link(path) } : undefined;
  const items = result.data.platforms.map((item) => {
    const avatar = picture(item.avatar);
    const banner = picture(item.banner);
    return {
      platform: platformSlug(item.platform), account: item.account ?? "", where: item.where ?? "", ...(item.url && { url: item.url }),
      fields: Object.entries(item.fields).filter(([, value]) => value.trim()).map(([label, value]) => ({ label, value: value.trim() })),
      ...(avatar && { avatar }), ...(banner && { banner }),
    };
  });
  return { ...(result.data.title && { title: result.data.title }), items };
}

async function readPreview({ campaign, name, version }: Ref): Promise<TaskPreview | undefined> {
  const preview = (await listPreviews(campaign)).find((item) => item.name === name);
  const shown = preview?.versions.find((item) => item.version === version) ?? preview?.versions[0];
  if (!preview || !shown) return undefined;
  const detail = await readAssetVersion(campaign, name, shown.version);
  if (!detail) return undefined;
  const link = (path: string) => previewFileUrl(campaign, name, shown.version, path);
  const paths = new Set(detail.files.map((file) => file.path));
  const kitContent = paths.has(kitFile) ? await loadPreviewPart(campaign, name, shown.version, kitFile) : undefined;
  const read = kitContent && readKit(Buffer.from(kitContent.content), paths, link);
  const platforms = read?.items;
  const inKit = new Set(platforms?.flatMap((item) => [item.avatar?.url, item.banner?.url]).filter(Boolean));
  const pictures = detail.files.filter((file) => imageFile.test(file.path)).map((file) => ({ name: fileName(file.path), url: link(file.path) }))
    .filter((file) => !inKit.has(file.url)).slice(0, maxPictures);
  const files = detail.files.filter((file) => !imageFile.test(file.path) && file.path !== shown.entry && !/\.(?:json|css|js|woff2?|ttf|otf)$/i.test(file.path))
    .map((file) => ({ name: fileName(file.path), url: link(file.path) })).slice(0, maxPictures);
  return {
    campaign, name, title: shown.title || preview.title, version: shown.version,
    open: previewPath(campaign, name, shown.version), pictures, files,
    ...(platforms && { kit: platforms }), ...(read?.title && { kitTitle: read.title }),
  };
}

/** The previews a task links, read for its card; a preview that is gone or unreadable is left out. */
export async function readTaskPreviews(texts: (string | null | undefined)[]): Promise<TaskPreview[]> {
  const read = await Promise.all(previewLinks(texts).map((ref) => readPreview(ref).catch((error: unknown) => {
    if (error instanceof WorkspaceRequestError) return undefined;
    throw error;
  })));
  return read.filter((item): item is TaskPreview => Boolean(item));
}
