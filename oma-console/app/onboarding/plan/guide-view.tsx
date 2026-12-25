/**
 * The setup chat: OMA leads the owner through picking a campaign, its plan, its team, their instructions and its tools,
 * until they start it. The chat goes on around the steps, so they can ask for a change at any of them.
 */

"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useOptimistic, useState, useTransition, type ReactNode } from "react";

import { finishInstructionsAction, finishStepAction, pickCampaignAction, startCampaignAction, type StepResult } from "@/app/actions/first-campaign";
import { leaveSetup } from "@/app/actions/leave-setup";
import { CampaignChatContext, type ChatGuide } from "@/components/campaign-chat-context";
import { HermesChat } from "@/components/hermes-chat";
import type { AgentStatus, ChatHistory } from "@/lib/agent-chat";
import { flowAgents } from "@/lib/campaign-plan";
import { afterStep, currentStep, guidePrefix, type GuideStep } from "@/lib/first-campaign";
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

/** Which campaign the person sets up, and how far they are with it. */
type Place = Pick<FirstCampaign, "guide" | "campaign">;

/** Draws the screen again when something moved elsewhere: a plan arrived, or a campaign was installed or started. */
function useFollow(version: string, waiting: boolean) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  // One refresh at a time: the next takes the place of the one before, so where a page takes longer than a round none would show.
  const looking = waiting && !refreshing;
  useEffect(() => {
    if (!looking) return;
    let timer: ReturnType<typeof setTimeout>;
    let left = false;
    async function look() {
      clearTimeout(timer);
      if (!document.hidden) {
        try {
          const response = await fetch("/api/first-campaign", { cache: "no-store" });
          if (response.status === 401) return router.replace("/login");
          const now = response.ok ? (await response.json() as { version: string }).version : version;
          if (!left && now !== version) startRefresh(() => router.refresh());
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
  }, [router, version, looking]);
}

export function GuideView({ screen, version, status, history, tools, appLogin, badges, revision, instructions }: {
  screen: FirstCampaign;
  /** What the screen was drawn from; another one means there is something new to show. */
  version: string;
  status: AgentStatus;
  history: ChatHistory;
  tools?: CampaignToolConnections;
  appLogin?: CampaignAppLogin;
  badges?: { mode: CampaignMode; chosen: BadgeHandling | null };
  revision?: string;
  instructions?: { text: string; maxLength: number };
}) {
  const { revising } = screen;
  const router = useRouter();
  const [sailing, setSailing] = useState(screen.arriving);
  const [busy, startMove] = useTransition();
  const [starting, startStart] = useTransition();
  // A press opens the next step at once and is saved meanwhile. One that can't be saved leads back.
  const [{ guide, campaign }, goOn] = useOptimistic<Place>({ guide: screen.guide, campaign: screen.campaign });
  // What went wrong, and at which step, so it never shows at another one.
  const [problem, setProblem] = useState<{ at: string; text: string }>();
  const at = `${guide.campaign}:${guide.shown.length}`;
  const ideas = screen.ideas.map((idea) => idea.id === campaign?.id ? { ...idea, picked: true } : idea);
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
  // After a problem too: the agent may have done what was asked all the same, only later than the Console waited.
  const waiting = revising || Boolean(problem) || Boolean(campaign && !campaign.running && (!settled || step === "connect"));
  // A press draws the screen again by itself once it is saved.
  useFollow(version, waiting && !busy && !starting);

  function move(go: () => Promise<StepResult>, next?: Place, start = startMove) {
    setProblem(undefined);
    start(async () => {
      if (next) goOn(next);
      const { error } = await go().catch((): StepResult => ({ error: "Couldn’t reach OMA. Try again." }));
      start(() => {
        if (error) setProblem({ at, text: error });
        router.refresh();
      });
    });
  }
  // A link to a campaign chooses it. A change of the plan can take the chosen idea out of it; the first idea left is OMA's own pick.
  const chosen = open.find(({ id }) => id === (choice ?? screen.wanted)) ?? open[0];
  function pick(id: string, sent = 0) {
    const preview = screen.previews?.find((each) => each.id === id);
    move(() => pickCampaignAction(id, sent), preview && { guide: { ...guide, campaign: id, shown: [sent] }, campaign: preview });
  }
  const finish = (done: GuideStep, sent: number, save: () => Promise<StepResult>) => move(save, { guide: afterStep(guide, done, sent), campaign });

  // The ideas stay in the chat the first campaign was picked in; the chat of a later one starts with its plan.
  const first = campaign && ideas.filter(({ picked }) => picked).length === 1;
  const offered = !campaign ? open : first ? ideas : [];
  const drawing = useMemo(() => campaign?.plan && {
    flow: campaign.plan.flow, agents: flowAgents(campaign.agentIds, campaign.orchestrator),
    tools: Object.fromEntries(campaign.tools.map(({ id, name, slug }) => [id, { name, slug }])), approves: campaign.approves,
  }, [campaign]);

  const error = problem?.at === at && <p className="fc-problem" role="alert">{problem.text}</p>;
  const thread: ChatGuide["thread"] = [];
  const show = (key: string, after: number, said: string | undefined, body: ReactNode) => thread.push({ key, after, said, body });
  if (offered.length || !campaign) {
    show("pick", 0, undefined, <PickStep ideas={offered} pick={campaign ? ideas[0] : open[0]} chosen={campaign?.id ?? chosen?.id} done={Boolean(campaign)}
      later={!campaign && open.length < ideas.length} revising={revising} onChoose={setChoice} onCustom={() => setAdding((count) => count + 1)} />);
  }
  if (campaign) {
    const [plan, team, words, connect, started] = guide.shown;
    // Until what they wrote is saved, the page still holds the text from before it.
    const rules = connect === undefined || busy ? text : instructions?.text ?? text;
    show("plan", plan, `Start ${campaign.name}`, <PlanStep campaign={campaign} drawing={drawing} />);
    if (team !== undefined) show("agents", team, "Looks good", <TeamStep campaign={campaign} />);
    if (words !== undefined) {
      show("instructions", words, "Looks good", <InstructionsStep campaign={campaign} text={rules} maxLength={instructions?.maxLength}
        done={connect !== undefined} onChange={setText} />);
    }
    if (connect !== undefined) {
      show("connect", connect, rules.trim() ? "Save and go on" : "Nothing to add",
        <ConnectStep campaign={campaign} drawing={drawing} initial={tools} appLogin={appLogin} badges={badges}
          revision={revision} retrying={busy} onSetUpAgain={() => pick(campaign.id)} onReady={setReady} />);
    }
    // One started somewhere else, such as on its own page, was not started by a word in this chat.
    if (campaign.running) show("running", started ?? Infinity, started === undefined ? undefined : startLabel, <RunningStep campaign={campaign} />);
  }
  const last = thread.at(-1);
  if (error && last) last.body = <>{last.body}{error}</>;

  const over = instructions ? text.length > instructions.maxLength : false;
  const actions: Record<GuideStep, ChatGuide["action"]> = {
    plan: { label: "Looks good", busy, press: (sent) => finish("plan", sent, () => finishStepAction("plan", sent)) },
    agents: { label: "Looks good", busy, press: (sent) => finish("agents", sent, () => finishStepAction("agents", sent)) },
    instructions: {
      label: text.trim() ? "Save and go on" : "Nothing to add", disabled: over, busy,
      press: (sent) => finish("instructions", sent, () => finishInstructionsAction(campaign!.id, text, sent)),
    },
    connect: ready ? {
      label: starting ? "Starting…" : startLabel, busy: busy || starting,
      press: (sent) => move(() => startCampaignAction(campaign!.id, sent), undefined, startStart),
    } : { label: "Do this later", press: () => router.push("/home") },
  };
  const action: ChatGuide["action"] = campaign?.running ? { label: "Show my campaign", press: () => router.push(`/campaigns/${campaign.id}`) }
    : step ? actions[step]
      : revising ? { label: "Changing your plan…", busy: true, press: () => {} }
        : chosen && { label: `Start ${chosen.name}`, busy, press: (sent) => pick(chosen.id, sent) };

  const steps: ChatGuide = {
    thread, action,
    placeholder: adding ? "Describe the campaign you want…" : step ? placeholders[step] : "Ask anything, or tell me what to change",
    prefix: guidePrefix(step, campaign),
    focus: adding,
    onSend: () => setAdding(0),
    onLeave: () => setAdding(0),
    aside: campaign ? <Link className="chat-side-button" href="/home" aria-label="Close setup" title="Close setup"><X size={19} strokeWidth={1.6} aria-hidden="true" /></Link>
      : <LeaveSetup />,
  };
  return (
    <>
      <main id="main-content" tabIndex={-1} className="fc-chat" inert={sailing || undefined}>
        <h1 className="sr-only">{campaign ? `Set up ${campaign.name}` : "Pick your first campaign"}</h1>
        {/* Setup is one chat, so it lists no others and the way out stands alone in the header. */}
        <CampaignChatContext.Provider value={{
          crew: [], expanded: false, toggleExpanded: () => {}, side: { mode: "page", chatsHref: "" }, guide: steps,
        }}>
          <HermesChat status={status} history={history} />
        </CampaignChatContext.Provider>
      </main>
      {sailing && <ChartingRoute count={open.length} onDone={() => setSailing(false)} />}
    </>
  );
}

/** The way out before a campaign was picked: the console opens for this browser session (`leaveSetup`). */
function LeaveSetup() {
  return (
    <form action={leaveSetup} className="fc-leave">
      <button type="submit" className="chat-side-button" aria-label="Leave setup for now" title="Leave setup for now"><X size={19} strokeWidth={1.6} aria-hidden="true" /></button>
    </form>
  );
}
