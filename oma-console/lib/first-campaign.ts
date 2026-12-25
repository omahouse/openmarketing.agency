/**
 * The steps that take the owner from the finished plan to a running campaign, in one chat: pick a campaign, look at its
 * plan and its team, add instructions, connect its tools, start it. oma-agent knows how far the campaign is. The Console keeps,
 * for each person, only the chat and which steps they were shown (`lib/server/first-campaign.ts`).
 */

import { z } from "zod";

import { agentLabel } from "./campaign-agents";
import type { CampaignSetup } from "./onboarding-progress";
import { readSavedPlanFlow, type PlanFlow } from "./plan-flow";

export const guideSteps = ["plan", "agents", "instructions", "connect"] as const;
export type GuideStep = (typeof guideSteps)[number];

const guide = z.object({
  /** The chat the steps are shown in. */
  chat: z.uuid(),
  /** The campaign being set up; none while the person still picks one. */
  campaign: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64).optional(),
  /** How many messages the person had sent when each step was shown, and then when they started the campaign: that is where it stands in the chat. */
  shown: z.array(z.number().int().min(0).max(9999)).max(guideSteps.length + 1),
});
export type Guide = z.infer<typeof guide>;

/** A saved guide, or undefined when there is none to go on with. */
export function readGuide(value: string | undefined): Guide | undefined {
  if (!value) return undefined;
  try {
    const saved = guide.safeParse(JSON.parse(value));
    return saved.success && Boolean(saved.data.campaign) === saved.data.shown.length > 0 ? saved.data : undefined;
  } catch {
    return undefined;
  }
}

export function currentStep({ shown }: Guide): GuideStep | undefined {
  return guideSteps[Math.min(shown.length, guideSteps.length) - 1];
}

/**
 * The guide once the person finished `step`, having sent `sent` messages. Finishing a step twice changes nothing, and
 * finishing the last one is starting the campaign: one that was stopped and started again starts where they are now.
 */
export function afterStep(current: Guide, step: GuideStep, sent: number): Guide {
  if (currentStep(current) !== step) return current;
  const shown = current.shown.slice(0, guideSteps.length);
  return { ...current, shown: [...shown, Math.max(sent, shown.at(-1) ?? 0)] };
}

/**
 * The guide once the person went back from `step`: the one before it is shown again, below what they said meanwhile.
 * Nothing comes before the plan, as picking its campaign has set it up already.
 */
export function beforeStep(current: Guide, step: GuideStep, sent: number): Guide {
  const at = guideSteps.indexOf(step);
  if (at < 1 || currentStep(current) !== step) return current;
  return { ...current, shown: [...current.shown.slice(0, at - 1), Math.max(sent, current.shown[at - 1])] };
}

/** Where each step stands in the chat: right before the message the person sent next, or after the last one. */
export function placeSteps<Step extends { after: number }>(steps: Step[], messages: { id: string; role: string }[]) {
  const sent = messages.filter(({ role }) => role === "user").map(({ id }) => id);
  return {
    sent: sent.length,
    before: (id: string) => steps.filter(({ after }) => sent[after] === id),
    /** Shown before a message that is on its way. */
    now: steps.filter(({ after }) => after === sent.length),
    /** Shown while a message was on its way, so below the reply to it. */
    last: steps.filter(({ after }) => after > sent.length),
  };
}

/** What the steps need to know of a campaign record. */
type Saved = {
  id: string; name: string; description: string; orchestrator: string; agentIds: string[]; flow?: unknown; playFlow?: unknown;
  requiredIntegrations?: { id: string; name: string; slug: string | null }[]; notice?: string; configuration?: { mode?: string };
  installationState?: string; lifecycleState?: string;
};

/** A campaign of the plan: one to pick, or one that was. */
export type Idea = { id: string; name: string; description: string; notice?: string; picked: boolean };

export type TeamMember = { id: string; role: string; does: string };

/** A campaign on its way from picked to running. */
export type GuidedCampaign = {
  id: string; name: string; description: string;
  /** What its owner should know before it starts, from its play. */
  notice?: string;
  setup: CampaignSetup["state"];
  /** Its plan as a short flow. Until the campaign's own is written (`own`), its play's stands in. */
  plan?: { flow: PlanFlow; own: boolean };
  team: TeamMember[];
  agentIds: string[]; orchestrator: string;
  tools: { id: string; name: string; slug: string | null }[];
  /** Nothing it makes goes out before the owner approves it, as every campaign starts out. */
  approves: boolean;
  running: boolean;
};

/** The plan's campaigns in its order: the first one nobody picked yet is what OMA suggests. */
export function planIdeas(
  campaigns: Pick<Saved, "id" | "name" | "description" | "notice" | "installationState">[], campaignIds: string[], setup: CampaignSetup[],
): Idea[] {
  return campaignIds.flatMap((id) => {
    const campaign = campaigns.find((item) => item.id === id);
    if (!campaign) return [];
    const { name, description, notice, installationState } = campaign;
    const picked = installationState === "installed" || setup.some(({ campaignId }) => campaignId === id);
    return [{ id, name, description, ...(notice ? { notice } : {}), picked }];
  });
}

/** Each agent with its first job in the plan, in the order they come in; one the plan leaves out comes last. */
function team({ agentIds, orchestrator }: Saved, flow: PlanFlow | undefined): TeamMember[] {
  const members = agentIds.filter((id) => !id.endsWith("__analyst"));
  const firstJob = (id: string) => flow?.steps.findIndex(({ agent }) => id === agent || id.endsWith("__" + agent)) ?? -1;
  return members.map((id) => ({ id, at: firstJob(id) }))
    .sort((a, b) => (a.at < 0 ? Infinity : a.at) - (b.at < 0 ? Infinity : b.at) || members.indexOf(a.id) - members.indexOf(b.id))
    .map(({ id, at }) => ({ id, role: agentLabel(id, orchestrator), does: flow?.steps[at]?.text ?? "" }));
}

export function guidedCampaign(saved: Saved, setup: CampaignSetup["state"]): GuidedCampaign {
  const own = saved.flow === undefined || saved.flow === null ? undefined : readSavedPlanFlow(saved.flow);
  const play = own?.ok || saved.playFlow === undefined ? undefined : readSavedPlanFlow(saved.playFlow);
  const plan = own?.ok ? { flow: own.flow, own: true } : play?.ok ? { flow: play.flow, own: false } : undefined;
  const installed = saved.installationState === "installed";
  return {
    id: saved.id, name: saved.name, description: saved.description, ...(saved.notice ? { notice: saved.notice } : {}), setup, plan,
    team: team(saved, plan?.flow), agentIds: saved.agentIds, orchestrator: saved.orchestrator,
    tools: (saved.requiredIntegrations ?? []).map(({ id, name, slug }) => ({ id, name, slug })),
    approves: saved.configuration?.mode !== "yolo",
    running: installed && (saved.lifecycleState ?? "resumed") === "resumed",
  };
}

const seen: Record<GuideStep, string> = {
  plan: "its plan", agents: "its team", instructions: "the step for my instructions", connect: "the tools it needs",
};

/**
 * The words sent ahead of the person's own, so OMA knows what they are looking at. The chat leaves them out of the
 * message it shows (`lib/chat-about.ts`), so the first words and the last line stay as they are.
 */
export function guidePrefix(step?: GuideStep, campaign?: Pick<GuidedCampaign, "id" | "setup">) {
  const now = !step || !campaign
    ? "I am choosing which campaign of the onboarding plan to start first. To change an idea or add one, revise the plan with "
      + "`board.py revise` of the `oma-onboarding` skill. Don’t set up or start a campaign from this chat: I pick it on the screen."
    : `I am setting up campaign \`${campaign.id}\` step by step and I see ${seen[step]} now. ${campaign.setup === "installed"
      ? "It is installed and not started. Change it the way the `oma-campaigns` skill says and leave it stopped"
      : "Its own plan is still being written. Pass on what I ask for with `board.py steer` of the `oma-onboarding` skill, so "
        + "the plan follows it, and don’t start it"}: I start it on the screen myself.`;
  return `[First campaign setup. ${now}\nWhat I say:]`;
}
