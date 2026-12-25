/** The campaign's pictures, videos and PDFs a post can carry, and a file from the owner's computer added to them. */

import { z } from "zod";

import { refKey, type FileRef, type MediaKind, type PostFile } from "@/lib/post-media";
import { platformName } from "@/lib/publication-labels";
import { listCampaignPublications } from "./agent-publications";
import { workspaceId, workspaceRequest, WorkspaceRequestError } from "./agent-workspace";
import { listPreviews, previewFileUrl, readAssetVersion } from "./previews";

const kinds: [RegExp, MediaKind][] = [[/\.(?:png|jpe?g|gif|webp)$/i, "image"], [/\.(?:mp4|m4v|mov|webm)$/i, "video"], [/\.pdf$/i, "document"]];
const kindOf = (path: string) => kinds.find(([pattern]) => pattern.test(path))?.[1];

function campaignPath(campaign: string) {
  if (!workspaceId.safeParse(campaign).success) throw new WorkspaceRequestError(404, "Campaign not found.");
  return `/workspace/campaigns/${campaign}/files`;
}

/** Every such file in the newest version of each of the campaign's assets, newest asset first. `post` is the draft being
 * edited: a file only it uses isn't marked as used. */
export async function listPostFiles(campaign: string, post: string): Promise<PostFile[]> {
  campaignPath(campaign);
  const previews = await listPreviews(campaign);
  const [publications, files] = await Promise.all([
    listCampaignPublications(campaign, undefined, 50).then((list) => list.publications, () => []),
    // An asset the agent can't read just isn't offered.
    Promise.all(previews.map(({ name, versions: [{ version }] }) => readAssetVersion(campaign, name, version).then((found) => found?.files ?? [], () => []))),
  ]);
  const used = new Map(publications.filter(({ id, status }) => id !== post && status !== "failed").flatMap(({ platform, content }) =>
    content.media.flatMap(({ preview }) => preview ? [[refKey(preview), platformName(platform)] as const] : [])));
  return previews.flatMap(({ name, title, versions: [{ version }] }, index) => files[index].flatMap(({ path }) => {
    const kind = kindOf(path);
    const where = { name, version, file: path };
    const by = used.get(refKey(where));
    return kind ? [{ ...where, kind, title, url: previewFileUrl(campaign, name, version, path), ...(by && { used: by }) }] : [];
  }));
}

const kept = z.object({ name: z.string().min(1), version: z.number().int().positive(), file: z.string().min(1), title: z.string(),
  kind: z.enum(["image", "video", "document"]) });

/** Keeps a file the owner just uploaded as an asset of the campaign. */
export async function addPostFile(campaign: string, upload: string): Promise<PostFile> {
  const saved = kept.safeParse(await workspaceRequest(campaignPath(campaign), { upload }, "POST"));
  if (!saved.success) throw new WorkspaceRequestError(502, "The agent workspace returned an invalid file.");
  const { name, version, file, title, kind } = saved.data;
  return { name, version, file, title, kind, url: previewFileUrl(campaign, name, version, file) };
}

/** A lasting public link to one of the campaign's pictures, for a launch or listing form that takes only links. */
export async function linkPostFile(campaign: string, { name, version, file }: FileRef) {
  const linked = z.object({ url: z.url({ protocol: /^https$/ }) }).safeParse(
    await workspaceRequest(`${campaignPath(campaign)}/link`, { name, version, file }, "POST"));
  if (!linked.success) throw new WorkspaceRequestError(502, "The agent workspace returned an invalid link.");
  return linked.data.url;
}
