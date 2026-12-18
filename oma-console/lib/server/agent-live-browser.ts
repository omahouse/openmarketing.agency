/** Shows the publisher's open browser tab to a person and passes their clicks and typing to it. */

import { z } from "zod";
import { publicationId, workspaceId, workspaceRequest, WorkspaceRequestError } from "./agent-workspace";

const picture = z.object({
  // Camofox screenshots arrive as PNG, the other browser backend's as JPEG.
  image: z.string().regex(/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/),
  width: z.number().positive(), height: z.number().positive(), url: z.string(), reason: z.string(),
});
export type LiveBrowserPicture = z.infer<typeof picture>;

export const liveBrowserAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("click"), x: z.number().min(0).max(10_000), y: z.number().min(0).max(10_000) }).strict(),
  z.object({ type: z.literal("drag"), x: z.number().min(0).max(10_000), y: z.number().min(0).max(10_000),
    toX: z.number().min(0).max(10_000), toY: z.number().min(0).max(10_000) }).strict(),
  z.object({ type: z.literal("text"), text: z.string().min(1).max(500) }).strict(),
  z.object({ type: z.literal("key"), key: z.enum(["Enter", "Tab", "Backspace", "Escape", "ArrowUp", "ArrowDown", "Space"]) }).strict(),
  z.object({ type: z.literal("scroll"), dy: z.number().int().min(-5_000).max(5_000) }).strict(),
]);
export type LiveBrowserAction = z.infer<typeof liveBrowserAction>;

/** A publisher card that asks a person for a step in its browser before it has a listing (signing up to read a form). */
export const taskId = z.string().regex(/^t_[0-9a-f]{8}$/);

/** The publisher's browser for a listing (its publication id) or for a card with no listing yet (its task id). */
function browserPath(campaignId: string, id: string) {
  if (!workspaceId.safeParse(campaignId).success) throw new WorkspaceRequestError(404, "Publication not found.");
  if (taskId.safeParse(id).success) return `/workspace/campaigns/${campaignId}/tasks/${id}/browser`;
  if (!publicationId.safeParse(id).success) throw new WorkspaceRequestError(404, "Publication not found.");
  return `/workspace/campaigns/${campaignId}/publications/${id}/browser`;
}

const browserStep = z.object({ url: z.string(), reason: z.string(), asked_at: z.string() });
export type BrowserStep = { url: string; reason: string; askedAt: string };

/** The step a blocked publisher card asks in its browser, or null when it asks none. */
export async function readBrowserStep(campaignId: string, task: string): Promise<BrowserStep | null> {
  if (!workspaceId.safeParse(campaignId).success || !taskId.safeParse(task).success) return null;
  try {
    const step = browserStep.safeParse(await workspaceRequest(`/workspace/campaigns/${campaignId}/tasks/${task}/browser-step`));
    return step.success ? { url: step.data.url, reason: step.data.reason, askedAt: step.data.asked_at } : null;
  } catch (error) {
    if (error instanceof WorkspaceRequestError && error.status === 404) return null;
    throw error;
  }
}

function checked(value: unknown) {
  const result = picture.safeParse(value);
  if (!result.success) throw new WorkspaceRequestError(502, "The agent workspace returned an invalid browser picture.");
  return result.data;
}

export async function readLiveBrowser(campaignId: string, id: string) {
  return checked(await workspaceRequest(browserPath(campaignId, id)));
}

export async function actInLiveBrowser(campaignId: string, id: string, input: unknown) {
  const action = liveBrowserAction.safeParse(input);
  if (!action.success) throw new WorkspaceRequestError(422, "Send a click, drag, text, key or scroll.");
  return checked(await workspaceRequest(browserPath(campaignId, id), action.data, "POST"));
}

// Where the real screen of the publisher's browser is (a loopback noVNC port and its VNC password), for the Console's
// screen relay and the person's viewer. Only while the publication waits on a person's step.
const screen = z.object({
  port: z.number().int().min(1).max(65_535), password: z.string().regex(/^[0-9a-f]{8}$/), url: z.string(), reason: z.string(),
});
export type LiveBrowserScreen = z.infer<typeof screen>;

export async function readLiveScreen(campaignId: string, id: string) {
  const result = screen.safeParse(await workspaceRequest(`${browserPath(campaignId, id)}/screen`));
  if (!result.success) throw new WorkspaceRequestError(502, "The agent workspace returned an invalid browser screen.");
  return result.data;
}
