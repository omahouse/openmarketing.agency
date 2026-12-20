/**
 * What Home shows, read once per request for both of its parts: the page (the column on the left) and the chat slot
 * beside it. Right after the plan is confirmed Home is the first session with the team lead; once that's done, and
 * for someone who skipped setup, Home is the chat.
 */

import { cache } from "react";

import type { FirstSessionState } from "@/lib/first-session";
import { sessionDone } from "@/lib/first-session";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { firstSessionOver, markSessionDone, readFirstSession } from "@/lib/server/first-session";
import { readProjectSetup } from "@/lib/server/project-setup";

export type HomeRead =
  /** The first session runs, or its read failed before it was ever done: the team lead's thread. */
  | { mode: "session"; session: FirstSessionState | null; error?: string }
  /** The chat, with the column of what each campaign is doing. */
  | { mode: "chat" }
  /** No confirmed plan yet: their onboarding step. */
  | { mode: "onboarding"; session: FirstSessionState };

export const readHome = cache(async (userId: string): Promise<HomeRead> => {
  // Someone who skipped setup has no plan to confirm: Home is their chat.
  if (readProjectSetup(userId)?.setup.status === "skipped") return { mode: "chat" };
  let session: FirstSessionState;
  try {
    // Done once is done for good: Home stays the chat even if a step opens again later.
    session = markSessionDone(userId, await readFirstSession(userId));
  } catch (problem) {
    if (!(problem instanceof WorkspaceRequestError)) throw problem;
    // After the first session the chat doesn't need it; during it, Home says so in plain words, with the server's own
    // under "Technical details".
    return firstSessionOver(userId) ? { mode: "chat" } : { mode: "session", session: null, error: problem.message };
  }
  if (!session.confirmed) return { mode: "onboarding", session };
  return sessionDone(session) ? { mode: "chat" } : { mode: "session", session };
});
