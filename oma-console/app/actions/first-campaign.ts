/** The first-campaign steps' actions: pick a campaign, go on or back a step, save instructions, and start the campaign. */

"use server";

import { z } from "zod";

import { requireUser } from "@/lib/dal";
import { guideSteps, type GuideStep } from "@/lib/first-campaign";
import { requireAgentSetup } from "@/lib/server/agent-setup";
import { readCampaignInstructions, saveCampaignInstructions, workspaceId, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { finishGuideStep, leaveGuideStep, pickFirstCampaign, startFirstCampaign } from "@/lib/server/first-campaign";

export type StepResult = { error?: string };

/** How many messages the person had sent in the chat, which places the next step below them. */
const sentCount = z.number().int().min(0).max(9999);

async function step(change: (userId: string) => Promise<unknown>, fallback: string): Promise<StepResult> {
  const user = await requireUser();
  requireAgentSetup(user.id);
  try {
    await change(user.id);
    return {};
  } catch (error) {
    if (error instanceof WorkspaceRequestError) return { error: error.message };
    console.error("First campaign step failed", error instanceof Error ? error.name : "Unknown error");
    return { error: fallback };
  }
}

/** Sets the campaign up, without starting it, and opens its plan. The plan's other campaigns stay ideas for later. */
export async function pickCampaignAction(campaignId: string, sent: number): Promise<StepResult> {
  if (!workspaceId.safeParse(campaignId).success || !sentCount.safeParse(sent).success) return { error: "Pick one of the campaigns." };
  return step((userId) => pickFirstCampaign(userId, campaignId, sent), "Couldn’t start setting up this campaign. Try again.");
}

/** Goes on from a step that has nothing to save: the plan, the team, or instructions left as they are. */
export async function finishStepAction(done: Exclude<GuideStep, "connect">, sent: number): Promise<StepResult> {
  if (!guideSteps.includes(done) || !sentCount.safeParse(sent).success) return { error: "Reload the page and try again." };
  return step((userId) => finishGuideStep(userId, done, sent), "Couldn’t go on. Try again.");
}

/** Goes back from a step to the one before it. */
export async function goBackAction(from: GuideStep, sent: number): Promise<StepResult> {
  if (!guideSteps.includes(from) || !sentCount.safeParse(sent).success) return { error: "Reload the page and try again." };
  return step((userId) => leaveGuideStep(userId, from, sent), "Couldn’t go back. Try again.");
}

/** Saves the owner's instructions as they are now, also when they took all of them out again, and goes on to the tools. */
export async function finishInstructionsAction(campaignId: string, text: string, sent: number): Promise<StepResult> {
  if (!workspaceId.safeParse(campaignId).success || typeof text !== "string" || !sentCount.safeParse(sent).success) {
    return { error: "Reload the page and try again." };
  }
  return step(async (userId) => {
    const written = text.trim() ? text : "";
    const { revision, text: saved } = await readCampaignInstructions(campaignId);
    if (saved !== written) await saveCampaignInstructions(campaignId, { revision, text: written });
    await finishGuideStep(userId, "instructions", sent);
  }, "Couldn’t save your instructions. Try again.");
}

/** Starts the campaign, once the owner connected everything it needs. */
export async function startCampaignAction(campaignId: string, sent: number): Promise<StepResult> {
  if (!workspaceId.safeParse(campaignId).success || !sentCount.safeParse(sent).success) return { error: "Reload the page and try again." };
  return step((userId) => startFirstCampaign(userId, campaignId, sent), "Couldn’t start this campaign. Try again.");
}
