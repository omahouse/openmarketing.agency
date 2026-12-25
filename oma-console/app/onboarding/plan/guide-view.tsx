/**
 * The setup chat: OMA leads the owner through picking a campaign, its plan, its team, their instructions and its tools,
 * until they start it. The chat goes on around the steps, so they can ask for a change at any of them.
 */

"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useState, useTransition, type ReactNode } from "react";

import { finishInstructionsAction, finishStepAction, pickCampaignAction, startCampaignAction, type StepResult } from "@/app/actions/first-campaign";
import { leaveSetup } from "@/app/actions/leave-setup";
import { CampaignChatContext, type ChatGuide } from "@/components/campaign-chat-context";
import { HermesChat } from "@/components/hermes-chat";
import type { AgentStatus, ChatHistory } from "@/lib/agent-chat";
import { flowAgents } from "@/lib/campaign-plan";
import { unconnectedTools } from "@/lib/campaign-tools-view";
import { currentStep, guidePrefix, type GuideStep } from "@/lib/first-campaign";
import type { BadgeHandling, CampaignAppLogin, CampaignMode, CampaignToolConnections } from "@/lib/server/agent-workspace";
import type { FirstCampaign } from "@/lib/server/first-campaign";

import { ChartingRoute } from "./charting-route";
import { ConnectStep } from "./connect-step";
import { InstructionsStep } from "./instructions-step";
import { PickStep, PlanStep, RunningStep, TeamStep } from "./steps";

const placeholders: Record<GuideStep, string> = {
  plan: "Tell OMA what to change in the plan…", agents: "Tell OMA what to change about the team…", instructions: "Ask OMA anything…",
  connect: "Ask OMA anything…",
};
const startLabel = "Start campaign";
const lookEvery = 4000;

/** Draws the screen again when something moved elsewhere: a plan arrived, or a campaign was installed or started. */
function useFollow(version: string, waiting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!waiting) return;
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    async function look() {
      clearTimeout(timer);
      if (!document.hidden) {
        try {
          const response = await fetch("/api/first-campaign", { cache: "no-store" });
          if (response.status === 401) return router.replace("/login");
          const now = response.ok ? (await response.json() as { version: string }).version : version;
          if (!left && now !== version) router.refresh();
        } catch {
          // The agent can't be reached for now: look again in the next round.
        }
      }
      if (!left) timer = setTimeout(look, lookEvery);
    }
    timer = setTimeout(look, lookEvery);
    const back = () => { if (!document.hidden) void look(); };
    document.addEventListener("visibilitychange", back);
    return () => { left = true; clearTimeout(timer); document.removeEventListener("visibilitychange", back); };
  }, [router, version, waiting]);
}

/** Draws the screen again when the person comes back to it while OMA offers a channel: they may have connected one. */
function useReturn(offerChannel: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!offerChannel) return;
    const back = () => { if (!document.hidden) router.refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [router, offerChannel]);
}

export function GuideView({ screen, version, status, history, offerChannel, visiting, tools, appLogin, badges, revision, instructions }: {
  screen: FirstCampaign;
  /** What the screen was drawn from; another one means there is something new to show. */
  version: string;
  status: AgentStatus;
  history: ChatHistory;
  /** No messaging channel is connected yet, so OMA offers to tell the person there. */
  offerChannel: boolean;
  /** Another of the person's chats is open instead of the steps. */
  visiting: boolean;
  tools?: CampaignToolConnections;
  appLogin?: CampaignAppLogin;
  badges?: { mode: CampaignMode; chosen: BadgeHandling | null };
  revision?: string;
  instructions?: { text: string; maxLength: number };
}) {
  const { guide, ideas, campaign, revising } = screen;
  const router = useRouter();
  const [sailing, setSailing] = useState(screen.arriving);
  const [busy, startMove] = useTransition();
  const [problem, setProblem] = useState<string>();
  const open = ideas.filter(({ picked }) => !picked);
  const [choice, setChoice] = useState<string>();
  // The page stays alive when the owner leaves it. What they chose there, and what went wrong, must not meet the next link.
  useLayoutEffect(() => () => { setChoice(undefined); setProblem(undefined); }, [screen.wanted]);
  const [adding, setAdding] = useState(0);
  const [text, setText] = useState(instructions?.text ?? "");
  // Nothing is missing any more, so the owner can start the campaign.
  const [ready, setReady] = useState(false);
  const step = campaign?.running ? undefined : currentStep(guide);
  const settled = campaign?.setup === "installed" || campaign?.setup === "blocked" || campaign?.setup === "failed";
  useFollow(version, revising || Boolean(campaign && !campaign.running && (!settled || step === "connect")));
  useReturn(offerChannel);

  const move = (go: () => Promise<StepResult>) => startMove(async () => {
    setProblem(undefined);
    const result = await go().catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
    if (result.error) setProblem(result.error);
    else startMove(() => router.refresh());
  });
  // A link to a campaign chooses it. A change of the plan can take the chosen idea out of it; the first idea left is OMA's own pick.
  const chosen = open.find(({ id }) => id === (choice ?? screen.wanted)) ?? open[0];
  const pick = (id: string, sent = 0) => move(() => pickCampaignAction(id, sent));

  // The ideas stay in the chat the first campaign was picked in; the chat of a later one starts with its plan.
  const first = campaign && ideas.filter(({ picked }) => picked).length === 1;
  const offered = !campaign ? open : first ? ideas : [];
  const drawing = useMemo(() => campaign?.plan && {
    flow: campaign.plan.flow, agents: flowAgents(campaign.agentIds, campaign.orchestrator),
    tools: Object.fromEntries(campaign.tools.map(({ id, name, slug }) => [id, { name, slug }])),
    unconnected: tools && unconnectedTools(tools).map(({ id }) => id), approves: campaign.approves,
  }, [campaign, tools]);

  const error = problem && <p className="fc-problem" role="alert">{problem}</p>;
  const thread: ChatGuide["thread"] = [];
  const show = (key: string, after: number, said: string | undefined, body: ReactNode) => thread.push({ key, after, said, body });
  if (offered.length || !campaign) {
    show("pick", 0, undefined, <PickStep ideas={offered} pick={campaign ? ideas[0] : open[0]} chosen={campaign?.id ?? chosen?.id} done={Boolean(campaign)}
      later={!campaign && open.length < ideas.length} revising={revising} onChoose={setChoice} onCustom={() => setAdding((count) => count + 1)} />);
  }
  if (campaign) {
    const [plan, team, words, connect, started] = guide.shown;
    show("plan", plan, `Start ${campaign.name}`, <PlanStep campaign={campaign} drawing={drawing} />);
    if (team !== undefined) show("agents", team, "Looks good", <TeamStep campaign={campaign} />);
    if (words !== undefined) {
      show("instructions", words, "Looks good", <InstructionsStep campaign={campaign} text={connect === undefined ? text : instructions?.text ?? text}
        maxLength={instructions?.maxLength} done={connect !== undefined} onChange={setText} />);
    }
    if (connect !== undefined) {
      show("connect", connect, (instructions?.text ?? text).trim() ? "Save and go on" : "Nothing to add",
        <ConnectStep campaign={campaign} offerChannel={offerChannel} drawing={drawing} initial={tools} appLogin={appLogin} badges={badges}
          revision={revision} retrying={busy} onSetUpAgain={() => pick(campaign.id)} onReady={setReady} />);
    }
    // One started somewhere else, such as on its own page, was not started by a word in this chat.
    if (campaign.running) show("running", started ?? Infinity, started === undefined ? undefined : startLabel, <RunningStep campaign={campaign} />);
  }
  const last = thread.at(-1);
  if (error && last) last.body = <>{last.body}{error}</>;

  const over = instructions ? text.length > instructions.maxLength : false;
  const actions: Record<GuideStep, ChatGuide["action"]> = {
    plan: { label: "Looks good", press: (sent) => move(() => finishStepAction("plan", sent)) },
    agents: { label: "Looks good", press: (sent) => move(() => finishStepAction("agents", sent)) },
    instructions: {
      label: text.trim() ? "Save and go on" : "Nothing to add", disabled: over,
      press: (sent) => move(() => finishInstructionsAction(campaign!.id, text, sent)),
    },
    connect: ready ? { label: busy ? "Starting…" : startLabel, press: (sent) => move(() => startCampaignAction(campaign!.id, sent)) }
      : { label: "Do this later", press: () => router.push("/home") },
  };
  const action: ChatGuide["action"] = campaign?.running ? { label: "Show my campaign", press: () => router.push(`/campaigns/${campaign.id}`) }
    : step ? actions[step]
      : revising ? { label: "Changing your plan…", busy: true, press: () => {} }
        : chosen && { label: `Start ${chosen.name}`, press: (sent) => pick(chosen.id, sent) };

  const steps: ChatGuide = {
    thread,
    ...(action ? { action: { ...action, busy: action.busy || busy } } : {}),
    placeholder: adding ? "Describe the campaign you want…" : step ? placeholders[step] : "Ask anything, or tell me what to change",
    prefix: guidePrefix(step, campaign),
    focus: adding,
    onSend: () => setAdding(0),
    onLeave: () => setAdding(0),
    // The last step has one thing to do, so nothing else asks for attention there. Its own message offers a channel while the plan is on the way.
    ...(offerChannel && !campaign?.running && step !== "connect" ? {
      notify: { words: "Get notified when drafts are ready", go: campaign ? undefined : <LeaveFor to="channels" className="chat-notify-go">Set up Channel →</LeaveFor> },
    } : {}),
    aside: campaign ? <Link className="chat-side-button" href="/home" aria-label="Close setup" title="Close setup"><X size={19} strokeWidth={1.6} aria-hidden="true" /></Link>
      : <LeaveFor className="chat-side-button" label="Leave setup for now"><X size={19} strokeWidth={1.6} aria-hidden="true" /></LeaveFor>,
  };
  return (
    <>
      <main id="main-content" tabIndex={-1} className="fc-chat" inert={sailing || undefined}>
        <h1 className="sr-only">{campaign ? `Set up ${campaign.name}` : "Pick your first campaign"}</h1>
        <CampaignChatContext.Provider value={{
          crew: [], expanded: false, toggleExpanded: () => {}, side: { mode: "page", chatsHref: "/onboarding/plan" }, ...(visiting ? {} : { guide: steps }),
        }}>
          <HermesChat status={status} history={history} notifyChannels={offerChannel} onboarding />
        </CampaignChatContext.Provider>
        {visiting && <Link className="fc-back" href="/onboarding/plan">Back to setup</Link>}
      </main>
      {sailing && <ChartingRoute count={open.length} onDone={() => setSailing(false)} />}
    </>
  );
}

/** Leaves setup before a campaign was picked: the console opens for this browser session (`leaveSetup`). */
function LeaveFor({ to, className, label, children }: { to?: string; className: string; label?: string; children: ReactNode }) {
  return (
    <form action={leaveSetup} className="fc-leave">
      {to && <input type="hidden" name="to" value={to} />}
      <button type="submit" className={className} aria-label={label} title={label}>{children}</button>
    </form>
  );
}
