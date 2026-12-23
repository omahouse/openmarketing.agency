/**
 * Static previews that agents publish for review, such as newsletter templates and landing pages.
 *
 * Files are served from `/preview-files/<token>/…` with a CSP sandbox that gives every preview an origin of its own:
 * scripts run, but they can't read the Console's cookies, storage or pages. Sandboxed requests carry no session
 * cookie, so a short-lived signed token in the path stands in for it; only a signed-in owner can mint one.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { workspaceRequest, WorkspaceRequestError } from "./agent-workspace";
import { loadSettings } from "./settings";

const slug = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const version = z.object({
  version: z.number().int().positive(), title: z.string().max(200), entry: z.string().max(512),
  createdAt: z.string().max(64), files: z.number().int().nonnegative(),
});
const preview = z.object({ campaign: slug, name: slug, title: z.string().max(200), versions: z.array(version).min(1) });
const listResponse = z.object({ previews: z.array(preview) });
const fileResponse = z.object({ mediaType: z.string().max(200), size: z.number().int().nonnegative(), content: z.base64() });

export type Preview = z.infer<typeof preview>;
export type PreviewVersion = z.infer<typeof version>;

/** The sandbox shared by the file responses and the Console's iframe: scripts yes, the Console's origin no. */
export const previewSandbox = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";

/**
 * Headers on every preview file. A sandboxed page has an opaque origin ("null"), which is never same-site, so its
 * images, videos and fonts load only when the files allow any origin. The signed path is the only credential and no
 * cookie rides on these requests, so allowing every origin exposes nothing that the link itself doesn't.
 */
export const previewFileHeaders = {
  "Cache-Control": "private, max-age=300",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": `sandbox ${previewSandbox}`,
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
} as const;

/** The most of a file one request to the agent carries (the agent's `PART_SIZE`). */
export const previewPartBytes = 4 * 1024 * 1024;

type PreviewPart = { mediaType: string; size: number; content: Uint8Array<ArrayBuffer> };
/** Reads up to `length` bytes of one file from `offset`; undefined when the file is gone. */
export type ReadPreviewPart = (offset: number, length: number) => Promise<PreviewPart | undefined>;

/** The bytes from `start` up to `end`, asked for part by part as the browser takes them, so no large file is held whole. */
function previewBody(read: ReadPreviewPart, first: Uint8Array<ArrayBuffer>, start: number, end: number) {
  let offset = start;
  let next: Uint8Array<ArrayBuffer> | undefined = first;
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      const part = next ?? (await read(offset, Math.min(end - offset, previewPartBytes)))?.content;
      next = undefined;
      if (!part?.byteLength) throw new Error("The preview file ended early.");
      offset += part.byteLength;
      controller.enqueue(part);
      if (offset >= end) controller.close();
    },
  }, { highWaterMark: 0 });
}

/** One preview file as a response, honouring a single `Range: bytes=…` request so video and audio can play and seek. */
export async function previewFileResponse(read: ReadPreviewPart, range?: string | null): Promise<Response | undefined> {
  const match = range?.trim().match(/^bytes=(\d*)-(\d*)$/);
  const wanted = match && (match[1] || match[2]) ? match : undefined;
  let start = wanted?.[1] ? Number(wanted[1]) : 0;
  // `bytes=-N` counts from the end, so the size comes first.
  if (wanted && !wanted[1]) {
    const probe = await read(0, 1);
    if (!probe) return;
    start = Math.max(probe.size - Number(wanted[2]), 0);
  }
  const last = wanted?.[1] && wanted[2] ? Number(wanted[2]) : Infinity;
  const first = await read(start, Math.min(Math.max(last - start + 1, 1), previewPartBytes));
  if (!first) return;
  const { size, mediaType, content } = first;
  const headers = { ...previewFileHeaders, "Content-Type": mediaType, "Accept-Ranges": "bytes" };
  const end = Math.min(last + 1, size);
  if (wanted && (start >= size || end <= start)) {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  const body = content.byteLength >= end - start ? content : previewBody(read, content, start, end);
  return new Response(body, {
    status: wanted ? 206 : 200,
    headers: { ...headers, "Content-Length": String(end - start), ...(wanted && { "Content-Range": `bytes ${start}-${end - 1}/${size}` }) },
  });
}

const tokenLifetimeSeconds = 12 * 60 * 60;

export const validPreviewName = (value: unknown): value is string => slug.safeParse(value).success;

export async function listPreviews(campaign?: string): Promise<Preview[]> {
  if (campaign !== undefined && !validPreviewName(campaign)) return [];
  const parsed = listResponse.safeParse(await workspaceRequest(
    "/workspace/previews" + (campaign ? "?" + new URLSearchParams({ campaign }) : "")));
  if (!parsed.success) throw new WorkspaceRequestError(502, "The agent workspace returned invalid previews.");
  return parsed.data.previews;
}

export async function findPreview(campaign: string, name: string): Promise<Preview | undefined> {
  if (!validPreviewName(campaign) || !validPreviewName(name)) return;
  return (await listPreviews(campaign)).find((item) => item.name === name);
}

/** Up to `previewPartBytes` of one file of a version; undefined when the file isn't there. */
export async function loadPreviewPart(
  campaign: string, name: string, versionNumber: number, path: string, offset = 0, length = previewPartBytes,
): Promise<PreviewPart | undefined> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  try {
    const parsed = fileResponse.safeParse(await workspaceRequest(
      `/workspace/previews/${campaign}/${name}/${versionNumber}/files/${encoded}?offset=${offset}&length=${length}`));
    if (!parsed.success) throw new WorkspaceRequestError(502, "The agent workspace returned an invalid preview file.");
    return { ...parsed.data, content: new Uint8Array(Buffer.from(parsed.data.content, "base64")) };
  } catch (error) {
    if (error instanceof WorkspaceRequestError && error.status === 404) return;
    throw error;
  }
}

function sign(payload: string) {
  return createHmac("sha256", loadSettings().secretKey).update("oma:preview\0" + payload).digest("base64url");
}

/** A link prefix for one preview version that works without the session cookie, until it expires. */
export function previewToken(campaign: string, name: string, versionNumber: number, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify([campaign, name, versionNumber, Math.floor(now / 1000) + tokenLifetimeSeconds]))
    .toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** A signed link to one file of a preview version, for a frame, a picture or a download. */
export function previewFileUrl(campaign: string, name: string, versionNumber: number, path: string) {
  return `/preview-files/${previewToken(campaign, name, versionNumber)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

const tokenPayload = z.tuple([slug, slug, z.number().int().positive(), z.number().int()]);

export function readPreviewToken(token: string, now = Date.now()) {
  const [payload, proof, ...rest] = token.split(".");
  if (!payload || !proof || rest.length || payload.length > 400) return;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(proof);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return;
  let decoded: unknown;
  try { decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); } catch { return; }
  const parsed = tokenPayload.safeParse(decoded);
  if (!parsed.success) return;
  const [campaign, name, versionNumber, expires] = parsed.data;
  if (expires * 1000 < now) return;
  return { campaign, name, version: versionNumber };
}

const versionDetail = z.object({
  campaign: slug, name: slug, version: z.number().int().positive(), title: z.string().max(200), entry: z.string().max(512),
  createdAt: z.string().max(64), editedBy: z.string().max(254), basedOn: z.number().int().positive().nullable().optional(),
  files: z.array(z.object({ path: z.string().max(512), size: z.number().int().nonnegative(), editable: z.boolean() })).max(500),
});
export type AssetVersion = z.infer<typeof versionDetail>;

/** One version of a generated asset with its files, each marked editable or not. */
export async function readAssetVersion(campaign: string, name: string, versionNumber: number) {
  if (!validPreviewName(campaign) || !validPreviewName(name) || !Number.isInteger(versionNumber) || versionNumber < 1) return;
  try {
    return versionDetail.parse(await workspaceRequest(`/workspace/previews/${campaign}/${name}/${versionNumber}`));
  } catch (error) {
    if (error instanceof WorkspaceRequestError && error.status === 404) return;
    throw error;
  }
}

/** Deletes one version, or the whole asset without a version; returns the versions left. */
export async function deleteAsset(campaign: string, name: string, versionNumber?: number) {
  const body: Record<string, unknown> = { action: "delete" };
  if (versionNumber !== undefined) body.version = versionNumber;
  return z.object({ versions: z.array(z.number().int().positive()) })
    .parse(await workspaceRequest(`/workspace/previews/${campaign}/${name}`, body, "POST")).versions;
}
