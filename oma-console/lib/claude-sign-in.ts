/** Request and response shapes for signing in with Claude. The agent keeps the token; Console only holds a reference to it. */

import { z } from "zod";

const sessionId = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
const claudeUrl = z.string().max(4096).regex(/^(?:https:\/\/(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)\/\S*)?$/);

export const claudeSignInRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start") }),
  z.strictObject({ action: z.literal("poll"), sessionId }),
  z.strictObject({ action: z.literal("submit"), sessionId, code: z.string().trim().min(1).max(512) }),
  z.strictObject({ action: z.literal("cancel"), sessionId }),
]);

export const claudeSignIn = z.object({
  sessionId,
  status: z.enum(["starting", "installing", "waiting", "finishing", "approved", "expired", "cancelled", "error"]),
  message: z.string().max(300),
  /** Finishes by itself, but only in a browser on the agent's own computer. */
  callbackUrl: claudeUrl,
  /** Works in any browser and ends with a code to paste. */
  codeUrl: claudeUrl,
});

export type ClaudeSignIn = z.infer<typeof claudeSignIn>;

/** What a form saves as its model key after a sign-in; the agent swaps in the token. */
export const claudeKeyReference = (session: string) => `claude-sign-in:${session}`;

/** Whether Console is open on the computer it runs on, where Claude can hand the sign-in straight back. */
export function onAgentComputer(hostname: string) {
  return /^(?:localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(hostname);
}

/** The page to open, once the agent has one that works from this browser. */
export function claudeSignInUrl(session: ClaudeSignIn, local: boolean) {
  return (local && session.callbackUrl) || session.codeUrl;
}
