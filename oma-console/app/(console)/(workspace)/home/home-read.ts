/**
 * What Home shows, read once per request for both of its parts: the page (the column on the left) and the chat slot
 * beside it. Once the plan is confirmed Home is the conversation onboarding began: the team lead's thread, with the
 * chat going on under it, for good. Someone who skipped setup has no such thread, and Home is the chat.
 */

import { cache } from "react";

import type { FirstSessionState } from "@/lib/first-session";
import { WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { firstSessionOver, markSessionDone, readFirstSession } from "@/lib/server/first-session";
import { readProjectSetup } from "@/lib/server/project-setup";

export type HomeRead =
  /** A confirmed plan, or a read that failed before the first session was ever done: the team lead's thread. */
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
    // Done once is done for good: the steps' column gives way to the campaigns even if a step opens again later.
    session = markSessionDone(userId, await readFirstSession(userId));
  } catch (problem) {
    if (!(problem instanceof WorkspaceRequestError)) throw problem;
    // After the first session the chat doesn't need it; during it, Home says so in plain words, with the server's own
    // under "Technical details".
    return firstSessionOver(userId) ? { mode: "chat" } : { mode: "session", session: null, error: problem.message };
  }
  if (!session.confirmed) return { mode: "onboarding", session };
  return { mode: "session", session };
});
