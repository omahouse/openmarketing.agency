/** The plan screen's actions: send changes for oma-agent to make, steer a revision while it runs, or confirm the plan. */

"use server";

import { requireUser } from "@/lib/dal";
import { planFiles, planRequest } from "@/lib/onboarding-attachments";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { workspaceId, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { confirmOnboarding, requestOnboardingChanges, steerOnboardingChanges } from "@/lib/server/onboarding-progress";
import { captureServerEvent } from "@/lib/server/product-analytics";
import { readProjectSetup } from "@/lib/server/project-setup";

export type ConfirmState = { error?: string; confirmed?: boolean };
export type ChangesState = { error?: string; sent?: string };

async function requireLinkedUser() {
  const user = await requireUser();
  requireAgentSetup(user.id);
  return readProjectSetup(user.id)?.setup.status === "done";
}

/**
 * Starts the second onboarding stage, which sets up the campaigns paused. Campaigns the user unticked on the plan
 * (`leaveOut`) leave it now, not when they were unticked. The screen then shows where to go next.
 */
export async function confirmPlan(_previous: ConfirmState, form: FormData): Promise<ConfirmState> {
  if (!await requireLinkedUser()) return { error: "Add your project link first." };
  const leaveOut = [...new Set(form.getAll("leaveOut").map(String))];
  if (leaveOut.some((id) => !workspaceId.safeParse(id).success)) return { error: "Couldn’t confirm your plan. Reload and try again." };
  try {
    await confirmOnboarding(leaveOut);
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message };
    console.error("Onboarding confirmation failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "Couldn’t confirm your plan. Try again." };
  }
  void captureServerEvent("onboarding_plan_confirmed", { campaigns_left_out: leaveOut.length });
  // No revalidatePath here: an action that revalidates re-renders the page it was called from, and the plan page,
  // now past review, would redirect to Home mid-voyage. The screen opens Home itself once the boat lands, and Home
  // is rendered fresh on arrival.
  return { confirmed: true };
}

/** Asks oma-agent to revise the plan before it's confirmed. Files saved with the onboarding files (`files`) go with it. */
export async function requestPlanChanges(_previous: ChangesState, form: FormData): Promise<ChangesState> {
  if (!await requireLinkedUser()) return { error: "Add your project link first." };
  const asked = String(form.get("changes") ?? "").trim();
  const files = planFiles(form.get("files"));
  if (!files) return { error: "Couldn’t send your files. Attach them again." };
  // Custom campaign words its request in the thread itself, as "Add a campaign: …".
  const request = planRequest(asked, files);
  if ("error" in request) return { error: request.error };
  const { text } = request;
  try {
    await requestOnboardingChanges(text);
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message };
    console.error("Plan change request failed", error instanceof Error ? error.name : "Unknown error");
    return { error: "Couldn’t send your changes. Try again." };
  }
  void captureServerEvent("onboarding_plan_change_requested", { files: files.length });
  return { sent: text };
}

export type SteerResult = { ok: true } | { ok: false; error: string; idle?: boolean };

/** Gives the running plan revision more guidance, with any files saved for it, so the user needn't wait for it to finish. */
export async function steerPlanChanges(text: string, attached: unknown = []): Promise<SteerResult> {
  if (!await requireLinkedUser()) return { ok: false, error: "Add your project link first." };
  const files = planFiles(attached);
  if (!files) return { ok: false, error: "Couldn’t send your files. Attach them again." };
  const request = planRequest(text, files);
  if ("error" in request) return { ok: false, error: files.length || text.trim() ? request.error : "Say how the revision should change." };
  const guidance = request.text;
  try {
    await steerOnboardingChanges(guidance);
  } catch (error) {
    if (error instanceof WorkspaceRequestError) {
      // An agent from before steering has no such route.
      if (error.status === 404) return { ok: false, error: "Update the Agent to guide a revision while it runs." };
      return { ok: false, error: error.message, idle: error.status === 409 };
    }
    console.error("Plan steer failed", error instanceof Error ? error.name : "Unknown error");
    return { ok: false, error: "Couldn’t send your guidance. Try again." };
  }
  return { ok: true };
}
