/**
 * Keeps someone in the middle of onboarding on their onboarding step: until the plan is confirmed, a console page opened
 * by its address (Campaigns, Calendar, …) sends them back to the step they are on. "Leave setup for now" on the
 * onboarding screens is the one way past it (`lib/setup-later.ts`).
 */

import { phaseHome } from "@/lib/onboarding-progress";
import { workspaceConfigured, WorkspaceRequestError } from "./agent-workspace";
import { readOnboarding } from "./onboarding-progress";
import { isProjectSetupComplete, readProjectSetup } from "./project-setup";
import { readUserMarks, setUserMark } from "./user-marks";

/** Kept once the plan is confirmed, so the console stops asking oma-agent on every page from then on. */
const confirmedMark = "plan-confirmed";

/**
 * The onboarding screen this person belongs on instead of a console page, or null when the console is theirs: no
 * agent workspace, setup skipped, the plan confirmed, or oma-agent unreachable (a page that can't load its data says
 * so itself; bouncing between screens wouldn't help).
 */
export async function onboardingStep(userId: string, read = readOnboarding): Promise<string | null> {
  if (!workspaceConfigured()) return null;
  const project = readProjectSetup(userId);
  if (project?.setup.status === "skipped") return null;
  if (!isProjectSetupComplete(project)) return "/onboarding";
  if (readUserMarks(userId)[confirmedMark]) return null;
  let phase;
  try {
    phase = (await read(userId)).progress.phase;
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return null;
    throw error;
  }
  if (phase === "launching" || phase === "saved") {
    setUserMark(userId, confirmedMark);
    return null;
  }
  return phaseHome[phase];
}
