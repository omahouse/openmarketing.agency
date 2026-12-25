/**
 * The first session: what Home shows right after the plan is confirmed. The team lead walks the person through what
 * only they can do (connect accounts, set the ground rules, approve the first draft) while the campaigns are set up.
 * Everything here reads real workspace state; the server loads it in `lib/server/first-session.ts`.
 */

import type { HarborTone } from "@/components/design-system";
import { approvalsPath, campaignPath, campaignSetupPath } from "@/lib/console-links";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import type { OnboardingPhase, StepId, StepState } from "@/lib/onboarding-progress";

export type SessionTool = { id: string; name: string; connected: boolean };

export type SessionCampaign = {
  id: string;
  name: string;
  /** setting-up: the second stage hasn't set it up yet. ready: set up and paused. */
  state: "setting-up" | "ready" | "running" | "stopping";
  /** The configuration revision a start or a mode change must name; null while the campaign has none yet. */
  revision: string | null;
  mode: "approve" | "control" | "yolo";
  replies: "approve" | "auto";
  /** Null when the console couldn't read its tools. */
  tools: SessionTool[] | null;
  /** Its colour, as everywhere it appears. */
  tone?: HarborTone;
  /** It hasn't run yet, so the person goes on with it in the setup chat. */
  guided?: true;
  /** The person went through its setup: it starts by itself once its tools are connected. */
  startsItself?: true;
};

/** A campaign of the plan that nobody picked yet. */
export type SessionIdea = { id: string; name: string };

export type SetupStep = {
  key: string; label: string; state: StepState; campaignId?: string;
  /** When it started and finished, in epoch milliseconds. */
  startedAt?: number | null; completedAt?: number | null;
};

/** A research step from onboarding, done before the plan was confirmed. Times are epoch milliseconds. */
export type ResearchDone = { id: StepId; state: StepState; now: string; startedAt: number | null; completedAt: number | null };

/** The chat apps where the person can also talk to their team lead, once connected to OMA. */
export const reachApps = ["telegram", "slack", "whatsapp", "discord"] as const;
export type ReachApp = (typeof reachApps)[number];
export const reachNames: Record<ReachApp, string> = { telegram: "Telegram", slack: "Slack", whatsapp: "WhatsApp", discord: "Discord" };

/** A publication as Home names it, with when it goes or went out. */
export type ShortPublication = {
  id: string;
  campaignId: string;
  title: string;
  platform: string;
  /** When it is planned to go out; null for as soon as it is approved. */
  at: string | null;
  status: CampaignPublication["status"];
  /** When it went out, once it has. */
  sentAt: string | null;
  /** The owner posts it from their own account; OMA never posts it. */
  person?: true;
  /** The live post, once there is one. */
  url?: string;
  /** A directory listing OMA sent that waits for the directory's review: no check has found it live yet. */
  inReview?: true;
};

/** The first publication approved: by the person, or on its own because the ground rules let it go out unasked. */
export type FirstApproval = ShortPublication & { by: "person" | "auto" };

export type FirstSessionState = {
  /** What the person's brand is called, for "Your plan for Presenton". */
  brand: string | null;
  /** The plan was confirmed: the session has started. */
  confirmed: boolean;
  /** Where onboarding stands, so Home can send someone who hasn't confirmed a plan back to their step. */
  phase: OnboardingPhase;
  /**
   * All five steps were done once. Home keeps the day from then on, even if a step opens again, such as when every
   * campaign is paused, and empty pages stop pointing back to it.
   */
  finished: boolean;
  /** The second stage: its steps while it sets the campaigns up, and what stopped it. */
  setup: { steps: SetupStep[]; running: boolean; problem: string };
  /** What onboarding did before the plan was confirmed: reading the site, the market, the playbook. */
  research?: ResearchDone[];
  /** The campaigns the person picked from the plan. */
  campaigns: SessionCampaign[];
  /** The plan's other campaigns, to set up whenever they want. */
  ideas?: SessionIdea[];
  /** A campaign has run at least once. Pausing it later doesn't undo the Connect step. */
  started: boolean;
  /** The draft waiting first for the person, in the campaign they're starting with when it has one. */
  draft: { campaignId: string; item: CampaignPublication } | null;
  /** How many drafts wait for the person in all. */
  waiting: number;
  /** How many drafts wait in each campaign, by campaign ID. */
  waitingIn?: Record<string, number>;
  /**
   * The first publication approved, or null until one is. Kept once seen, so a later failed read, or a history longer
   * than one page, can't undo the last step.
   */
  approved: FirstApproval | null;
  rules: { saved: boolean };
  /** Which chat apps are connected to OMA, where the person can talk to the team lead too; null when unreadable. */
  apps: Record<ReachApp, boolean> | null;
  /** Tips the person has closed or outgrown. Each shows once. */
  tips: string[];
  /** What goes out today, in time order. */
  today: ShortPublication[];
};

/** Each tip, by the name it's saved under once seen. */
export const tips = { approving: "approving" } as const;
export type TipName = keyof typeof tips;

export function unconnected(campaign: SessionCampaign) {
  return campaign.tools?.filter(({ connected }) => !connected) ?? [];
}

/** Every tool is connected, so nothing stops the campaign from starting. */
export function connected(campaign: SessionCampaign) {
  return campaign.tools !== null && unconnected(campaign).length === 0;
}

/**
 * The campaign that can show a result fastest, which the person starts with: one already running, else one that is set
 * up, with the fewest tools left to connect. The plan's order breaks ties, so the choice stays put while nothing changes.
 */
export function focusCampaign(campaigns: SessionCampaign[]): SessionCampaign | null {
  const running = campaigns.find(({ state }) => state === "running");
  if (running) return running;
  const missing = (campaign: SessionCampaign) => campaign.tools === null ? Infinity
    : unconnected(campaign).length + (campaign.state === "setting-up" ? 1000 : 0);
  return campaigns.reduce<SessionCampaign | null>((best, campaign) => !best || missing(campaign) < missing(best) ? campaign : best, null);
}

/** What needs the person's OK. Control mode holds everything for the person too, so it reads as "all". */
export type ApprovalLevel = "all" | "big" | "none";
export const approvalModes: Record<ApprovalLevel, { mode: SessionCampaign["mode"]; replies?: SessionCampaign["replies"] }> = {
  all: { mode: "approve", replies: "approve" },
  big: { mode: "approve", replies: "auto" },
  none: { mode: "yolo" },
};

export function approvalLevel(campaign: Pick<SessionCampaign, "mode" | "replies">): ApprovalLevel {
  if (campaign.mode === "yolo") return "none";
  return campaign.mode === "approve" && campaign.replies === "auto" ? "big" : "all";
}

/** The level every campaign shares, or "all", the careful choice, when they differ. */
export function sharedApprovalLevel(campaigns: Pick<SessionCampaign, "mode" | "replies">[]): ApprovalLevel {
  const levels = new Set(campaigns.map(approvalLevel));
  return levels.size === 1 ? [...levels][0] : "all";
}

export type ChecklistKey = "plan" | "setup" | "connect" | "rules" | "draft";
export type ChecklistItem = { key: ChecklistKey; label: string; detail: string; state: "done" | "running" | "now" | "next" };

const plural = (count: number, one: string, many = one + "s") => `${count} ${count === 1 ? one : many}`;

/** The "Getting started" list: five things, each done only when the workspace says so. */
export function checklist(state: FirstSessionState): ChecklistItem[] {
  const { campaigns } = state;
  const focus = focusCampaign(campaigns);
  const ready = campaigns.filter(({ state: s }) => s !== "setting-up").length;
  const setupDone = campaignsSetUp(state);
  const tools = campaigns.flatMap(({ tools }) => tools ?? []);
  const linked = tools.filter(({ connected: on }) => on).length;
  // Done once a campaign has run: connecting is how it gets there, and Start is the last move of this step.
  const connectDone = state.started || campaigns.some(({ state: s }) => s === "running" || s === "stopping");
  const done: Record<ChecklistKey, boolean> = {
    // Home no longer asks for the ground rules: campaigns start on the careful choice, changed in each one's Setup.
    plan: state.confirmed, setup: setupDone, connect: connectDone, rules: state.rules.saved || connectDone, draft: state.approved !== null,
  };
  const items: Omit<ChecklistItem, "state">[] = [
    { key: "plan", label: "Confirm your plan", detail: "" },
    {
      key: "setup", label: setupDone ? "Campaigns set up" : "Campaigns being set up",
      detail: setupDone ? `${plural(campaigns.length, "campaign")}, paused until you start ${campaigns.length === 1 ? "it" : "them"}`
        : state.setup.problem ? "Setup needs a look" : `${ready} of ${campaigns.length} ready`,
    },
    {
      key: "connect", label: "Connect accounts",
      detail: !connectDone && focus && connected(focus) ? "Connected. Start it when you’re ready"
        : !tools.length ? "" : `${linked} of ${tools.length} connected${connectDone && linked < tools.length ? ", enough to start" : ""}`,
    },
    { key: "rules", label: "Set the ground rules", detail: done.rules ? "Saved" : "What needs your OK" },
    {
      key: "draft", label: "Approve your first draft",
      detail: done.draft ? "" : state.draft ? "It’s in the chat now" : focus?.state === "running" ? "On its way" : "",
    },
  ];
  // Setup runs on its own; of the rest, the first one not done is the one to do now.
  const now = items.find(({ key }) => key !== "setup" && !done[key])?.key;
  return items.map((item) => ({
    ...item,
    state: done[item.key] ? "done" : item.key === "setup" && state.confirmed ? "running" : item.key === now ? "now" : "next",
  }));
}

/** All five are done, or were once: Home shows the day instead of the list. */
export function sessionDone(state: FirstSessionState) {
  return state.confirmed && (state.finished || checklist(state).every(({ state: item }) => item === "done"));
}

/** What says whether every campaign is set up: all that the chat beside every page reads of the session. */
type SetupState = Pick<FirstSessionState, "confirmed"> & {
  setup: Pick<FirstSessionState["setup"], "running">; campaigns: Pick<SessionCampaign, "state">[];
};

/** Every campaign is set up, as the "Campaigns set up" step says: Home's column shows what each campaign is doing. */
export function campaignsSetUp({ confirmed, setup, campaigns }: SetupState) {
  return confirmed && !setup.running && campaigns.length > 0 && campaigns.every(({ state }) => state !== "setting-up");
}

/** At least one campaign is set up: Home's column shows what the campaigns are doing, also while another one is set up. */
export function campaignsUnderway({ confirmed, campaigns }: Pick<SetupState, "confirmed" | "campaigns">) {
  return confirmed && campaigns.some(({ state }) => state !== "setting-up");
}

/** A first-session step that waits for the person, as an empty page names it. */
export type OpenStep = Pick<ChecklistItem, "key" | "label">;

/** The step to come back to from an empty page, such as Approvals before the first draft; none once the session is over. */
export function openStep(state: FirstSessionState) {
  if (!state.confirmed || state.finished) return null;
  return checklist(state).find(({ state: item }) => item === "now") ?? null;
}

/** What each level means, as Home's choice and its saved line say it. */
export const approvalOptions: Record<ApprovalLevel, { label: string; text: string; line: string }> = {
  all: { label: "Everything", text: "Nothing goes out until you approve it.", line: "Everything waits for your OK" },
  big: {
    label: "Only the bigger things", text: "Replies go out on their own. Posts, emails and pages wait for you.",
    line: "Replies go out on their own, and everything else waits for your OK",
  },
  none: { label: "Nothing", text: "The agents post on their own. You see it all in Calendar.", line: "Everything goes out without your OK" },
};

/** The ground rules in one line, as the team lead confirms them. */
export function rulesLine(level: ApprovalLevel) {
  return `Saved. ${approvalOptions[level].line}.`;
}

/** A campaign as a status card in the thread draws it: its state in a word, and one line on what comes next. */
export type ThreadCampaign = {
  id: string;
  name: string;
  status: "idea" | "setting-up" | "paused" | "needs" | "working";
  line: string;
  /** Where the card opens: its setup, the campaign, its accounts or its drafts. */
  href?: string;
};

export type ThreadMessage = {
  id: string;
  /** Who posts it: the name shown, and the role its face is drawn from. */
  from: { name: string; role: string };
  paragraphs: string[];
  /** Words in the paragraphs that link somewhere, such as “set up channel” to the Channels settings. */
  link?: { text: string; href: string };
  /** The campaigns under the words: one card with a row each, or the card of the one to start with. */
  campaigns?: { look: "list" | "card"; items: ThreadCampaign[] };
  /** The checklist step it belongs to; "done" once all five are. */
  step: ChecklistKey | "done";
};

const lead = { name: "OMA", role: "lead" };
const them = (count: number) => count === 1 ? "it" : "them";
const listed = (names: string[]) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);

/**
 * A campaign that hasn't started, as its row or card says it: what it needs, and where it opens. A row says only what
 * it needs, as the design's list does; the card says what comes next too.
 */
function waitingCampaign(campaign: SessionCampaign, row = false): ThreadCampaign {
  const missing = unconnected(campaign).map(({ name }) => name);
  const settingUp = campaign.state === "setting-up";
  const needs = missing.length ? `Needs ${listed(missing)}` : "";
  const itself = campaign.startsItself;
  return {
    id: campaign.id, name: campaign.name, status: settingUp ? "setting-up" : "paused",
    line: row ? (settingUp ? "Its plan is being written" : needs || "Ready to start")
      : settingUp ? "Its team lead is writing the plan. You can go on with its setup meanwhile."
      : needs ? (itself ? `${needs}. It starts on its own once ${missing.length === 1 ? "it is" : "they are"} connected.` : `${needs} before it can start.`)
      : itself ? "Everything is connected. It starts in a moment." : "Ready to start. Nothing goes out without your OK.",
    // Until it first runs, the person goes on with it in the setup chat. Its own page would offer Start too early.
    ...(campaign.guided ? { href: campaignSetupPath(campaign.id) }
      : !settingUp && { href: campaignPath(campaign.id, missing.length ? "tools" : undefined) }),
  };
}

/**
 * The team lead's first-session messages, as the design draws them: the campaigns that can wait, the plan's ideas once
 * one campaign runs, then one message on where things stand, with the card of the campaign to start with. That message
 * follows the workspace: being set up, set up and waiting to start, running with drafts for the person's OK, or running
 * with none yet.
 */
export function firstSessionThread(state: FirstSessionState): ThreadMessage[] {
  if (!state.confirmed) return [];
  const focus = focusCampaign(state.campaigns);
  const messages: ThreadMessage[] = [];
  if (!focus) return messages;
  const others = state.campaigns.filter(({ id, state: s }) => id !== focus?.id && s !== "running" && s !== "stopping");
  if (others.length) {
    messages.push({
      id: "others", from: lead, step: "connect",
      paragraphs: [others.length === 1 ? "The other campaign can wait until you have a minute. It stays paused until then."
        : `The other ${others.length} can wait until you have a minute. They stay paused until then.`],
      campaigns: { look: "list", items: others.map((campaign) => waitingCampaign(campaign, true)) },
    });
  }
  const app = state.apps && reachApps.find((name) => state.apps?.[name]);
  if (focus.state === "setting-up") {
    const being = `${focus.name} is being set up`;
    const long = `${being}: its team lead is writing the plan, which can take ten minutes.`;
    messages.push({
      id: "now", from: lead, step: "setup",
      paragraphs: [state.setup.problem ? `${being}, and setup stopped before it finished. Ask me here and I’ll look into it.`
        : app ? `${long} You don’t have to keep this open: I’ll tell you on ${reachNames[app]} when drafts wait for your OK.`
        : state.apps ? `${long} You don’t have to keep this open: set up channel below and I’ll tell you there when drafts wait for your OK.`
        : long],
      ...(!app && state.apps && !state.setup.problem && { link: { text: "set up channel", href: "/channels" } }),
      campaigns: { look: "card", items: [waitingCampaign(focus)] },
    });
    return messages;
  }
  const running = focus.state === "running" || focus.state === "stopping";
  if (!running) {
    messages.push({
      id: "now", from: lead, step: "connect",
      paragraphs: [`Setup is done. Start with ${focus.name}: it can show you a result fastest. Nothing goes live until you approve it.`],
      campaigns: { look: "card", items: [waitingCampaign(focus)] },
    });
    return messages;
  }
  if (state.ideas?.length) {
    messages.push({
      id: "ideas", from: lead, step: "done",
      paragraphs: [`Do you want to start another one? Your plan has ${plural(state.ideas.length, "more campaign")}, with the same four steps.`],
      campaigns: { look: "list", items: state.ideas.map(({ id, name }) => ({
        id, name, status: "idea", line: "Not set up yet", href: campaignSetupPath(id),
      })) },
    });
  }
  const all = state.campaigns.length > 1 && state.campaigns.every(({ state: s }) => s === "running" || s === "stopping");
  const done = all ? "Setup is done and your campaigns are running." : `Setup is done and ${focus.name} is running.`;
  // The drafts' card is the campaign whose draft comes first: the one to start with, when it has any.
  const drafts = state.draft && state.campaigns.find(({ id }) => id === state.draft?.campaignId);
  if (drafts && state.waiting > 0) {
    const waiting = state.waitingIn?.[drafts.id] ?? state.waiting;
    messages.push({
      id: "now", from: lead, step: "draft",
      // Named once: "…is running. It has 3 drafts…" when the running campaign is the one with the drafts.
      paragraphs: [`${done} ${!all && drafts.id === focus.id ? "It" : drafts.name} has ${plural(waiting, "draft")} waiting for your OK. `
        + `Nothing goes live until you approve ${them(waiting)}.`],
      campaigns: { look: "card", items: [{
        id: drafts.id, name: drafts.name, status: "needs",
        line: `${plural(waiting, "draft")} ready. Review ${them(waiting)} on the Approvals page.`,
        href: approvalsPath(drafts.id),
      }] },
    });
    return messages;
  }
  messages.push({
    id: "now", from: lead, step: state.approved ? "done" : "draft",
    paragraphs: [state.approved ? `${done} Nothing is waiting for your OK right now.`
      : `${done} Its first draft comes to you as soon as it’s ready. Nothing goes live until you approve it.`],
    campaigns: { look: "card", items: [{
      id: focus.id, name: focus.name, status: "working",
      line: state.approved ? "New drafts wait for you on the Approvals page." : "Drafting now. The first draft can take an hour or two.",
      href: campaignPath(focus.id),
    }] },
  });
  return messages;
}
