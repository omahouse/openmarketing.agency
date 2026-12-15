/**
 * Files sent with a change to the onboarding plan. The browser saves each one with the onboarding files first (so it
 * also shows on Brand · Assets), then the request names the saved paths after the person's words, as a chat message
 * does, for the revision to open.
 */

import { z } from "zod";

import { maxAttachments, withAttachments, type ChatAttachment } from "./chat-attachments";

/** The changes oma-agent takes at once, files included (`REQUEST_LIMIT` in the agent's onboarding module). */
export const planRequestLimit = 4000;

const line = /^[^\r\n]*$/;
// Where the agent saves an onboarding upload: <home>/oma/uploads/onboarding/<id>/<name>.
const savedPath = /^\/[^\r\n]*\/oma\/uploads\/onboarding\/[a-f0-9]{16}\/[^/\r\n]+$/;
const savedFile = z.object({
  name: z.string().min(1).max(255).regex(line),
  type: z.string().max(120).regex(line),
  size: z.number().int().positive(),
  path: z.string().max(1024).regex(savedPath),
});
const savedFiles = z.array(savedFile).max(maxAttachments);

/** The files a request names, as the agent workspace saved them: a list or its JSON. Undefined when it isn't one. */
export function planFiles(value: unknown): ChatAttachment[] | undefined {
  if (value === null || value === undefined || value === "") return [];
  let raw = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  const parsed = savedFiles.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** The change as oma-agent receives it: the words, then the attached files; or why it can't be sent. */
export function planRequest(text: string, files: ChatAttachment[]): { text: string } | { error: string } {
  const words = text.trim();
  if (!words && !files.length) return { error: "Say what you’d like to change." };
  const request = withAttachments(words, files);
  if (request.length <= planRequestLimit) return { text: request };
  return { error: files.length ? "That’s too long with these files. Shorten your message or attach fewer files."
    : `Keep it under ${planRequestLimit.toLocaleString("en")} characters.` };
}
