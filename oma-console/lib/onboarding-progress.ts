/** Turns oma-agent's onboarding board into the setup screens: research steps, an activity feed, and launch progress. */

import { agentBlockReason } from "./tasks";

/** A card on the `oma-onboarding` board, keyed by the onboarding skill's stable card key. Times are epoch seconds. */
export type OnboardingCard = {
  key: string;
  status: string;
  startedAt: number | null;
  completedAt: number | null;
  failure: string;
  blockReason: string;
};

/** A campaign the user picked from the plan, with the card that writes its own plan and how far OMA is with it. */
export type CampaignSetup = {
  campaignId: string; card: string; state: "planning" | "blocked" | "installing" | "installed" | "failed";
};

export type OnboardingSnapshot = {
  /** "missing" until oma-agent creates the board from the submitted link. */
  board: "missing" | "ready";
  cards: OnboardingCard[];
  campaignIds: string[];
  confirmed: boolean;
  provisioningComplete: boolean;
  provisioningFailed: boolean;
  /** The campaigns the user picked, in that order; the plan's others stay ideas. An older agent set up the whole plan. */
  setup?: CampaignSetup[];
};

/**
 * - starting: the link was sent and the board does not exist yet.
 * - researching: the first stage is running.
 * - review: the plan is ready and waits for the user to pick a campaign.
 * - launching: a picked campaign is being planned or installed.
 * - saved: every picked campaign is installed; onboarding does not start any campaigns.
 */
export type OnboardingPhase = "starting" | "researching" | "review" | "launching" | "saved";
export type StepState = "waiting" | "running" | "done" | "blocked";
export type StepId = "brand" | "market" | "search" | "posts" | "playbook" | "campaigns";

export type ResearchStep = {
  id: StepId;
  label: string;
  state: StepState;
  /** What the step is doing right now, shown while it runs. */
  now: string;
  startedAt: number | null;
  completedAt: number | null;
  problem: string;
};

export type ActivityKind = "page" | "search" | "file" | "image" | "step";

export type FeedItem = { id: string; at: number; text: string; tone: "started" | "done" | "warning" | "activity"; kind?: ActivityKind };

/** What the research workers did, from their tool calls. Times are epoch seconds. */
export type ResearchActivity = {
  items: { id: string; at: number; card: string; kind: ActivityKind; text: string }[];
  totals: { pages: number; searches: number; files: number; images: number };
};

/** The board's milestones with the workers' actions between them, oldest first. */
export function mergeActivity(feed: FeedItem[], activity: ResearchActivity | undefined): FeedItem[] {
  if (!activity?.items.length) return feed;
  const actions = activity.items.map(({ id, at, kind, text }): FeedItem => ({ id: "activity:" + id, at: at * 1000, text, tone: "activity", kind }));
  return [...feed, ...actions].sort((a, b) => a.at - b.at);
}

export type LaunchStep = {
  key: string;
  /** A short name for the step, such as "Design system"; a campaign's briefing names its campaign instead. */
  label: string;
  state: StepState;
  /** The campaign a briefing step prepares. */
  campaignId?: string;
  /** When its card started and finished, in epoch milliseconds; null until it has. */
  startedAt?: number | null;
  completedAt?: number | null;
};

export type LaunchProgress = {
  total: number; done: number; current: string[]; installing: boolean; problem: string;
  /** What the picked campaigns wait for, in board order: the brand's visuals, then a briefing per campaign. */
  steps: LaunchStep[];
};

export type OnboardingView = {
  phase: OnboardingPhase;
  steps: ResearchStep[];
  feed: FeedItem[];
  launch: LaunchProgress;
  /** The plan's campaigns, in order; the ones not in `setup` are ideas the user can still pick. */
  campaignIds: string[];
  setup: CampaignSetup[];
  /** oma-agent is applying changes the user asked for; the plan can't be confirmed until it finishes. */
  revising: boolean;
};

type StepCopy = { label: string; card: string; now: (site: string) => string; started: string; done: string };

const stepCopy: Record<StepId, StepCopy> = {
  brand: {
    label: "Brand", card: "brand-core",
    now: (site) => `Reading ${site}, your public profiles, launches, and docs`,
    started: "Started reading your website and public profiles",
    done: "Brand profile saved: what you sell, who it’s for, and where you show up",
  },
  market: {
    label: "Market", card: "market",
    now: () => "Sizing your market and mapping who buys, and why",
    started: "Started researching your market",
    done: "Market research saved",
  },
  search: {
    label: "Search", card: "search-foundation",
    now: (site) => `Mapping how ${site} shows up in search: its pages, search properties, and demand`,
    started: "Started mapping your search presence",
    done: "Search foundation saved: your pages, search demand, and who ranks",
  },
  posts: {
    label: "Social posts", card: "creatives-own",
    now: () => "Collecting your recent posts and labelling what works",
    started: "Started collecting your recent posts",
    done: "Your recent posts are collected and labelled",
  },
  playbook: {
    label: "Playbook", card: "playbook",
    now: () => "Writing your playbook: positioning, priorities, and what to run first",
    started: "Started writing your playbook",
    done: "Playbook written",
  },
  campaigns: {
    label: "Campaigns", card: "playbook",
    now: () => "Naming your campaigns and the agents each one needs",
    started: "Started drafting your campaigns",
    done: "Campaigns drafted",
  },
};

export const stepOrder: StepId[] = ["brand", "market", "search", "posts", "playbook", "campaigns"];

/** The board card behind each step, which the research workers' activity is filed under. */
export const stepCard = Object.fromEntries(stepOrder.map((id) => [id, stepCopy[id].card])) as Record<StepId, string>;

/** Cards of the brand's look, which every campaign's own plan waits for. */
const launchCopy: Record<string, string> = {
  visuals: "Capturing your site’s pages and visual assets",
  "design-system": "Building your design system",
  "playbook-refresh": "Refreshing your playbook with your visuals",
};
const launchLabels: Record<string, string> = { visuals: "Site visuals", "design-system": "Design system", "playbook-refresh": "Playbook" };
function cardState(card: OnboardingCard | undefined): StepState {
  if (!card) return "waiting";
  if (card.status === "done") return "done";
  if (card.status === "blocked") return "blocked";
  // A card that failed and was queued again is still being worked on.
  if (card.status === "running" || card.failure) return "running";
  return "waiting";
}

/**
 * Why a step stopped, in words for the owner. An agent's question shows as it wrote it. `failure` is the last run's
 * error, worker text the owner can't act on: the step says what happened instead, and the error stays on the task.
 */
function problemOf(card: OnboardingCard | undefined) {
  if (card?.status !== "blocked") return "";
  return agentBlockReason(card.blockReason)
    || (card.failure.trim() ? "This step stopped before it finished, so OMA paused it until you try it again."
      : "This step stopped and needs a look.");
}

const ms = (seconds: number | null) => seconds === null ? null : seconds * 1000;

function researchSteps(snapshot: OnboardingSnapshot, site: string): ResearchStep[] {
  const cards = new Map(snapshot.cards.map((card) => [card.key, card]));
  // A plan drafted before the search foundation card existed has no such step.
  const legacy = !cards.has("search-foundation") && cards.get("playbook")?.status === "done";
  return stepOrder.filter((id) => !(legacy && id === "search")).map((id) => {
    const copy = stepCopy[id];
    const card = cards.get(copy.card);
    // The last card verifies the playbook and drafts together. Saved files may belong to an earlier attempt.
    const cardProgress = cardState(card);
    const state = id === "campaigns" && cardProgress !== "done" ? "waiting" : cardProgress;
    const retrying = state === "running" && card?.status !== "running" && Boolean(card?.failure);
    return {
      id, label: copy.label, state,
      now: (retrying ? "Trying again: " : "") + copy.now(site),
      startedAt: ms(card?.startedAt ?? null),
      completedAt: state === "done" ? ms(card?.completedAt ?? null) : null,
      problem: id === "campaigns" ? "" : problemOf(card),
    };
  });
}

function researchFeed(snapshot: OnboardingSnapshot, steps: ResearchStep[]): FeedItem[] {
  const cards = new Map(snapshot.cards.map((card) => [card.key, card]));
  const feed: FeedItem[] = [];
  for (const step of steps) {
    const copy = stepCopy[step.id];
    const card = cards.get(copy.card);
    // The campaigns step shares the playbook card, so it has no start or finish of its own.
    if (step.id === "campaigns") continue;
    const started = ms(card?.startedAt ?? null);
    const completed = ms(card?.completedAt ?? null);
    if (started !== null) feed.push({ id: step.id + ":started", at: started, text: copy.started, tone: "started" });
    if (step.id === "playbook" && step.state === "done" && completed !== null && snapshot.campaignIds.length) {
      const count = snapshot.campaignIds.length;
      feed.push({ id: "playbook:done", at: completed, text: copy.done, tone: "done" });
      feed.push({
        id: "campaigns:done", at: completed + 1,
        text: `${count} ${count === 1 ? "campaign" : "campaigns"} drafted, each with its team of agents`, tone: "done",
      });
    } else if (completed !== null && step.state === "done") {
      feed.push({ id: step.id + ":done", at: completed, text: copy.done, tone: "done" });
    }
    if (step.state === "blocked") {
      feed.push({ id: step.id + ":blocked", at: Math.max(completed ?? 0, started ?? 0) + 2, text: `${copy.label} needs attention: ${step.problem}`, tone: "warning" });
    }
  }
  return feed.sort((a, b) => a.at - b.at);
}

/** The campaigns being set up with their cards. An agent that doesn't say which set up the whole plan, a card each. */
function pickedCampaigns({ setup, campaignIds }: OnboardingSnapshot): Pick<CampaignSetup, "campaignId" | "card">[] {
  return setup ?? campaignIds.map((campaignId, index) => ({ campaignId, card: `campaign-${index + 1}` }));
}

function launchProgress(snapshot: OnboardingSnapshot): LaunchProgress {
  const picked = pickedCampaigns(snapshot);
  const expected = new Map(Object.entries(launchCopy));
  picked.forEach(({ card }, index) => expected.set(card, `Briefing the agents for campaign ${index + 1}`));
  const cards = snapshot.cards.filter(({ key }) => expected.has(key));
  const done = cards.filter(({ status }) => status === "done").length;
  const current = cards.flatMap(({ status, key }) => status === "running" ? expected.get(key) ?? [] : []);
  const blocked = cards.find(({ status }) => status === "blocked");
  const installing = snapshot.setup ? !current.length && snapshot.setup.some(({ state }) => state === "installing")
    : snapshot.confirmed && done === expected.size && !snapshot.provisioningComplete && !snapshot.provisioningFailed;
  const problem = blocked ? problemOf(blocked) : snapshot.provisioningFailed ? "Campaign installation needs attention." : "";
  const byKey = new Map(cards.map((card) => [card.key, card]));
  const steps = [...expected.keys()].map((key): LaunchStep => {
    const briefing = picked.findIndex(({ card }) => card === key);
    const campaignId = picked[briefing]?.campaignId;
    const card = byKey.get(key);
    const state = cardState(card);
    return {
      key, label: launchLabels[key] ?? `Campaign ${briefing + 1}`, state, ...(campaignId ? { campaignId } : {}),
      startedAt: ms(card?.startedAt ?? null), completedAt: state === "done" ? ms(card?.completedAt ?? null) : null,
    };
  });
  return { total: expected.size, done, current, installing, problem, steps };
}

function phaseOf(snapshot: OnboardingSnapshot, steps: ResearchStep[]): OnboardingPhase {
  if (snapshot.board === "missing") return "starting";
  if (snapshot.confirmed) return snapshot.provisioningComplete ? "saved" : "launching";
  return steps.every(({ state }) => state === "done") ? "review" : "researching";
}

/** Cards that the user's change requests add before confirmation, one per request. */
const revisionCard = /^plan-revision-\d+$/;

export function onboardingView(snapshot: OnboardingSnapshot, site: string): OnboardingView {
  const steps = researchSteps(snapshot, site);
  const launch = launchProgress(snapshot);
  const revising = !snapshot.confirmed && snapshot.cards.some(({ key, status }) => revisionCard.test(key) && status !== "done");
  return {
    phase: phaseOf(snapshot, steps), steps, feed: researchFeed(snapshot, steps), launch, campaignIds: snapshot.campaignIds,
    setup: snapshot.setup ?? [], revising,
  };
}

/** Where a signed-in user with a delivered project link belongs. */
export const phaseHome: Record<OnboardingPhase, string> = {
  starting: "/onboarding/progress",
  researching: "/onboarding/progress",
  review: "/onboarding/progress",
  launching: "/home",
  saved: "/home",
};

/** A campaign agent's role from its id, such as `launch-week__publisher` → "Publisher". */
export function agentRole(agentId: string) {
  const role = agentId.includes("__") ? agentId.slice(agentId.lastIndexOf("__") + 2) : agentId;
  const words = role.replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : agentId;
}

/** The display host for a submitted link: `presenton.ai`, or `owner/repo` for GitHub. */
export function siteLabel(link: string | null | undefined) {
  const url = link ? URL.parse(link) : null;
  if (!url) return "your website";
  if (url.hostname === "github.com") return url.pathname.replace(/^\/|\/$/g, "") || "your repository";
  return url.hostname.replace(/^www\./, "");
}
