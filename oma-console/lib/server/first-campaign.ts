/**
 * What the first-campaign steps show now, and the moves between them. oma-agent knows the plan, the campaigns picked and
 * how far each is; the Console keeps, per person, which campaign they set up, in which chat, and the steps they saw.
 */

import { createHash, randomUUID } from "node:crypto";

import {
  afterStep, beforeStep, currentStep, guidedCampaign, planIdeas, readGuide, type Guide, type GuidedCampaign, type GuideStep, type Idea,
} from "@/lib/first-campaign";
import { phaseHome } from "@/lib/onboarding-progress";
import { changeCampaignRunState, WorkspaceRequestError, type AgentWorkspace } from "./agent-workspace";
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
  /** The campaign the person is setting up, or the one they just started. */
  campaign?: GuidedCampaign;
  /** While the person picks: each campaign still to pick as its setup opens, so a press shows its plan at once. */
  previews?: GuidedCampaign[];
  /** OMA is changing the plan now, so these ideas are about to be replaced. */
  revising: boolean;
  /** The person sees their campaigns for the first time: the boat brings them here from the research. */
  arriving: boolean;
};

/** Changes whenever something moved that the person didn't do on the screen: a plan arrived, a campaign installed or started. */
export function screenVersion({ ideas, campaign, revising }: Pick<FirstCampaign, "ideas" | "campaign" | "revising">) {
  return createHash("sha256").update(JSON.stringify([ideas, campaign ?? null, revising])).digest("hex").slice(0, 16);
}

/** Where the person is with one campaign, kept apart so it goes on there after they set up another one meanwhile. */
const placeMark = (campaign: string) => `${guideMark}:${createHash("sha256").update(campaign).digest("hex").slice(0, 16)}`;
const savedGuide = (userId: string, mark = guideMark) => readGuide(readUserMarks(userId)[mark]);

function saveGuide(userId: string, guide: Guide) {
  for (const mark of [guideMark, ...(guide.campaign ? [placeMark(guide.campaign)] : [])]) setUserMark(userId, mark, JSON.stringify(guide));
}

/** The steps from their start, in a chat of their own: from the plan of the campaign, or from picking one. */
const newGuide = (campaign?: string): Guide => ({ chat: randomUUID(), ...(campaign ? { campaign } : {}), shown: campaign ? [0] : [] });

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
  const other = asked ?? elsewhere;
  const guide = idea ? (known && !known.campaign ? known : newGuide())
    : other ? savedGuide(userId, placeMark(other.id)) ?? newGuide(other.id) : known ?? newGuide();
  const current = picked.find(({ id }) => id === guide.campaign);
  if (!current && ideas.every(({ picked }) => picked)) return { next: "/home" };
  if (guide !== saved) saveGuide(userId, guide);
  const toPick = new Set(ideas.filter(({ picked }) => !picked).map(({ id }) => id));
  return {
    records,
    screen: {
      guide, site, revising, ideas, arriving: !saved && !current && !idea, ...(idea ? { wanted: idea.id } : {}),
      ...(current ? { campaign: guidedCampaign(current, setup.find(({ campaignId }) => campaignId === current.id)!.state) }
        : { previews: records.campaigns.filter(({ id }) => toPick.has(id)).map((campaign) => guidedCampaign(campaign, "planning")) }),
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
  saveGuide(userId, guide && !guide.campaign ? { ...guide, campaign: campaignId, shown: [sent] } : newGuide(campaignId));
}

/** The person is done with a step before the last one. */
export async function finishGuideStep(userId: string, step: Exclude<GuideStep, "connect">, sent: number) {
  const guide = savedGuide(userId);
  if (!guide?.campaign) throw new WorkspaceRequestError(409, "Pick a campaign first. Reload the page to see where you are.");
  if (currentStep(guide) === step) saveGuide(userId, afterStep(guide, step, sent));
}

/** The person goes back from a step to the one before it. What they wrote and connected stays. */
export async function leaveGuideStep(userId: string, step: GuideStep, sent: number) {
  const guide = savedGuide(userId);
  if (guide?.campaign) saveGuide(userId, beforeStep(guide, step, sent));
}

/** The person starts the campaign at the end of its steps. Nothing else starts it, however ready it is. */
export async function startFirstCampaign(userId: string, campaignId: string, sent: number) {
  const { progress, records } = await readOnboarding(userId);
  const revision = records.campaigns.find(({ id }) => id === campaignId)?.configuration?.revision;
  if (!revision || progress.setup.find((entry) => entry.campaignId === campaignId)?.state !== "installed") {
    throw new WorkspaceRequestError(409, "This campaign can’t start yet: its plan isn’t finished.");
  }
  const { error } = await changeCampaignRunState(campaignId, { state: "resumed", revision });
  if (error) throw new WorkspaceRequestError(409, error);
  const guide = savedGuide(userId);
  if (guide?.campaign === campaignId) saveGuide(userId, afterStep(guide, "connect", sent));
}
