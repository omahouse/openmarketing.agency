/**
 * What the first-campaign steps show now, and the moves between them. oma-agent knows the plan, the campaigns picked and
 * how far each is; the Console keeps, per person, which campaign they set up, in which chat, and the steps they saw.
 */

import { createHash, randomUUID } from "node:crypto";

import {
  afterStep, currentStep, guideSteps, guidedCampaign, planIdeas, readGuide, type Guide, type GuidedCampaign, type GuideStep, type Idea,
} from "@/lib/first-campaign";
import { phaseHome } from "@/lib/onboarding-progress";
import { startCampaignWhenReady, WorkspaceRequestError, type AgentWorkspace } from "./agent-workspace";
import { readOnboarding, setUpCampaign } from "./onboarding-progress";
import { captureServerEvent } from "./product-analytics";
import { readUserMarks, setUserMark } from "./user-marks";

const guideMark = "first-campaign";

export type FirstCampaign = {
  guide: Guide;
  site: string;
  /** The plan's campaigns in its order. The first one not picked yet is OMA's suggestion. */
  ideas: Idea[];
  /** The idea a link asked for, chosen when the step opens. */
  wanted?: string;
  /** The campaign the person is setting up, or the one that just started. */
  campaign?: GuidedCampaign;
  /** OMA is changing the plan now, so these ideas are about to be replaced. */
  revising: boolean;
  /** The person sees their campaigns for the first time: the boat brings them here from the research. */
  arriving: boolean;
};

/** Changes whenever something moved that the person didn't do on the screen: a plan arrived, a campaign installed or started. */
export function screenVersion({ ideas, campaign, revising }: Pick<FirstCampaign, "ideas" | "campaign" | "revising">) {
  return createHash("sha256").update(JSON.stringify([ideas, campaign ?? null, revising])).digest("hex").slice(0, 16);
}

const saveGuide = (userId: string, guide: Guide) => setUserMark(userId, guideMark, JSON.stringify(guide));
const savedGuide = (userId: string) => readGuide(readUserMarks(userId)[guideMark]);

/** The setup in a chat of its own. One that waits only for its connections opens at that step. */
function guideFor(campaign?: { id: string; startWhenReady?: unknown }): Guide {
  return { chat: randomUUID(), ...(campaign ? { campaign: campaign.id } : {}),
    shown: campaign ? Array<number>(campaign.startWhenReady ? guideSteps.length : 1).fill(0) : [] };
}

/**
 * The steps as the person left them, or the address they belong on instead. `wanted` names the campaign to go on with or
 * the idea to pick next, as Home's links do. A campaign picked elsewhere, such as from a chat app, is gone on with here too.
 */
export async function readFirstCampaign(userId: string, wanted?: string, read = readOnboarding):
Promise<{ screen: FirstCampaign; records: AgentWorkspace } | { next: string }> {
  const { progress, records } = await read(userId);
  const { phase, setup, campaignIds, revising, site } = progress;
  if (phase === "starting" || phase === "researching") return { next: phaseHome[phase] };
  const ideas = planIdeas(records.campaigns, campaignIds, setup);
  const running = (id: string) => records.campaigns.some((campaign) => campaign.id === id && guidedCampaign(campaign, "installed").running);
  const picked = setup.flatMap(({ campaignId }) => records.campaigns.find(({ id }) => id === campaignId) ?? []);
  const saved = savedGuide(userId);
  const known = saved && (!saved.campaign || picked.some(({ id }) => id === saved.campaign)) ? saved : undefined;
  // Another campaign asked for by its link, or picked elsewhere and not running yet, takes the place of what was saved.
  const asked = wanted !== known?.campaign ? picked.find(({ id }) => id === wanted && !running(id)) : undefined;
  const elsewhere = known?.campaign ? undefined : picked.findLast(({ id }) => !running(id));
  const idea = ideas.find(({ id, picked }) => id === wanted && !picked);
  const guide = idea ? (known?.campaign ? guideFor() : known ?? guideFor()) : asked || elsewhere ? guideFor(asked ?? elsewhere) : known ?? guideFor();
  const current = picked.find(({ id }) => id === guide.campaign);
  if (!current && ideas.every(({ picked }) => picked)) return { next: "/home" };
  if (guide !== saved) saveGuide(userId, guide);
  return {
    records,
    screen: {
      guide, site, revising, ideas, arriving: !saved && !current && !idea, ...(idea ? { wanted: idea.id } : {}),
      ...(current ? { campaign: guidedCampaign(current, setup.find(({ campaignId }) => campaignId === current.id)!.state) } : {}),
    },
  };
}

/**
 * The person picked a campaign: OMA sets it up while they look at its plan. The chat they picked it in goes on; after
 * another campaign, the next one gets a chat of its own. Picking it again tries a setup that stopped again.
 */
export async function pickFirstCampaign(userId: string, campaignId: string, sent: number) {
  const { progress } = await readOnboarding(userId);
  const others = progress.campaignIds.filter((id) => id !== campaignId && !progress.setup.some((entry) => entry.campaignId === id));
  await setUpCampaign(campaignId);
  // The first pick confirms the plan; the other ideas stay in it.
  if (!progress.setup.length) void captureServerEvent("onboarding_plan_confirmed", { campaigns_left_out: others.length });
  const guide = savedGuide(userId);
  if (guide?.campaign === campaignId) return;
  saveGuide(userId, guide && !guide.campaign ? { ...guide, campaign: campaignId, shown: [sent] } : guideFor({ id: campaignId }));
}

/** The person is done with a step. After the instructions the campaign starts by itself, once its tools are connected. */
export async function finishGuideStep(userId: string, step: GuideStep, sent: number) {
  const guide = savedGuide(userId);
  if (!guide?.campaign) throw new WorkspaceRequestError(409, "Pick a campaign first. Reload the page to see where you are.");
  if (currentStep(guide) !== step) return;
  if (step === "instructions") await startCampaignWhenReady(guide.campaign);
  saveGuide(userId, afterStep(guide, step, sent));
}
