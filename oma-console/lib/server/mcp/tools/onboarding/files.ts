/**
 * Onboarding files for MCP clients: the same agent workspace requests `lib/server/uploads.ts` makes for
 * `/api/onboarding/files` and its parts routes, with the file as base64 instead of a multipart or binary body.
 * `uploads.ts` reads the browser session (`getSessionUser`), so its session check is replaced here by the key's owner;
 * the size limits, agent paths and reply checks are the same.
 */

import { z } from "zod";

import { maxAttachmentBytes, maxKeptFileBytes, uploadChunkBytes } from "@/lib/chat-attachments";
import { workspaceRequest, WorkspaceRequestError, workspaceUpload } from "../../../agent-workspace";
import { McpToolError } from "../../registry";
import { agentSetupNeeded } from "./setup";

/**
 * The most file bytes one MCP call carries. Base64 grows a file by a third, and the Console's proxy hands on only the
 * first 10 MB of a request body, so 6 MB (8 MB as base64) stays within it.
 */
export const mcpFileBytes = 6 * 1024 * 1024;
/** The base64 length of `mcpFileBytes`. */
export const mcpFileBase64 = Math.ceil(mcpFileBytes / 3) * 4;

const area = "/workspace/onboarding/files";
const uploadId = z.string().regex(/^[a-f0-9]{16}$/);
const saved = z.object({
  id: uploadId, path: z.string().min(1), name: z.string().min(1), size: z.number().int().positive(), type: z.string(),
});
const received = z.number().int().nonnegative();
const started = z.object({ id: uploadId, received });
const partSaved = z.union([saved.extend({ received }), started]);
const unconfirmed = "oma-agent didn’t confirm the saved file. Update oma-agent and try again.";
const notAttached = "Couldn’t attach this file. Try again.";

async function requireUploads(userId: string) {
  if (await agentSetupNeeded(userId)) throw new McpToolError("Connect oma-agent before attaching files.", { status: 409 });
}

function agentRefusal(error: unknown): never {
  if (error instanceof WorkspaceRequestError) throw new McpToolError(error.message, { status: error.status });
  throw error;
}

function decode(content: string) {
  const bytes = Buffer.from(content, "base64");
  if (!bytes.byteLength) throw new McpToolError("That file is empty.", { status: 422 });
  return bytes;
}

/** One file in one request, as `uploadFromRequest(request, "onboarding")` saves it. */
export async function saveOnboardingFile(userId: string, file: { name: string; type: string; content: string }) {
  await requireUploads(userId);
  const bytes = decode(file.content);
  if (bytes.byteLength > maxAttachmentBytes) {
    throw new McpToolError(`Attach files up to ${maxAttachmentBytes / (1024 * 1024)} MB.`, { status: 413 });
  }
  if (bytes.byteLength > mcpFileBytes) {
    throw new McpToolError(`Send files over ${mcpFileBytes / (1024 * 1024)} MB in parts with start_onboarding_file_upload.`, { status: 413 });
  }
  try {
    const result = saved.safeParse(await workspaceRequest(area, { name: file.name, type: file.type, content: bytes.toString("base64") }, "POST"));
    if (!result.success) throw new McpToolError(unconfirmed, { status: 502 });
    return result.data;
  } catch (error) {
    return agentRefusal(error);
  }
}

/** Opens a file sent in parts, as `startUpload(request, "onboarding")` does. */
export async function startOnboardingFile(userId: string, file: { name: string; type: string; size: number }) {
  await requireUploads(userId);
  if (file.size > maxKeptFileBytes) throw new McpToolError("Upload files up to 1 GB each.", { status: 413 });
  try {
    const result = started.safeParse(await workspaceRequest(area + "/uploads", file, "POST"));
    if (!result.success) throw new McpToolError(unconfirmed, { status: 502 });
    return result.data;
  } catch (error) {
    if (error instanceof WorkspaceRequestError && error.status === 404) {
      throw new McpToolError("Update oma-agent to attach files over 8 MB.", { status: 404 });
    }
    return agentRefusal(error);
  }
}

/** Saves one part at `offset`, as `saveUploadPart(request, id, "onboarding")` does. */
export async function saveOnboardingFilePart(userId: string, part: { id: string; offset: number; content: string }) {
  await requireUploads(userId);
  if (!uploadId.safeParse(part.id).success) {
    throw new McpToolError("This upload is no longer available. Attach the file again.", { status: 404 });
  }
  if (!Number.isSafeInteger(part.offset) || part.offset < 0) throw new McpToolError(notAttached, { status: 422 });
  const bytes = decode(part.content);
  if (bytes.byteLength > uploadChunkBytes || bytes.byteLength > mcpFileBytes) throw new McpToolError(notAttached, { status: 413 });
  try {
    const result = partSaved.safeParse(await workspaceUpload(`${area}/uploads/${part.id}?offset=${part.offset}`, new Uint8Array(bytes)));
    if (!result.success || result.data.id !== part.id) throw new McpToolError(unconfirmed, { status: 502 });
    return result.data;
  } catch (error) {
    return agentRefusal(error);
  }
}
