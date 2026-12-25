/**
 * What a campaign does, as the Plan tab's "What it does": its goal, its main loop as small nodes (who does each step
 * and how often) joined by what each hands the next, then how the loop comes back round. When the loop first scrolls
 * into view each node lights in turn and each hand-off as the work passes it; then it rests, fully drawn. Opening a
 * node shows the part of the plan it stands for.
 */

"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Pause, Play, Repeat2, RotateCcw, UserRound, X } from "lucide-react";

import { agents as mascots, roleLabel, type AgentName } from "@/components/design-system";
import { MarkdownInline } from "@/components/workspace-document";
import { layoutPlanFlow, loopStart, PERSON, planFlowTimeline, stepTools, WIDE_WIDTH, type FlowCard, type PlanFlow } from "@/lib/plan-flow";

/** How the campaign names an agent role used in the flow, such as "technical-auditor", and the mascot it wears. */
export type PlanFlowAgent = { label: string; face: string; mascot?: AgentName };
/** A campaign tool by id: its name and Composio toolkit. */
export type PlanFlowTool = { name: string; slug: string | null };

type State = "still" | "armed" | "playing" | "paused";
type Run = "waiting" | "playing" | "paused" | "done";

const calmQuery = "(prefers-reduced-motion: reduce)";
function subscribeCalm(change: () => void) {
  const query = window.matchMedia(calmQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Below this the wide layout would shrink past easy reading, so the nodes stack in one column.
const SCALE_FLOOR = 720;

const words = (id: string) => id.replace(/[-_]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());

function agentOf(agent: string, agents: Record<string, PlanFlowAgent>): PlanFlowAgent {
  if (agent === PERSON) return { label: "You", face: PERSON };
  return agents[agent] ?? { label: roleLabel(words(agent)), face: agent };
}

function Avatar({ agent, agents }: { agent: string; agents: Record<string, PlanFlowAgent> }) {
  if (agent === PERSON) return <span className="pf-avatar"><UserRound size={18} strokeWidth={2.2} aria-hidden="true" /></span>;
  const mascot = agentOf(agent, agents).mascot ?? "stone";
  // eslint-disable-next-line @next/next/no-img-element -- the agent's mascot from public/
  return <span className="pf-avatar"><img src={mascots[mascot].src ?? undefined} alt="" width={30} height={26} /></span>;
}

function Node({ card, open, onOpen, detail, agents, onEnd }: {
  card: FlowCard; open: boolean; onOpen: () => void; detail: string; agents: Record<string, PlanFlowAgent>; onEnd?: () => void;
}) {
  const { step } = card;
  const who = agentOf(step.agent, agents);
  return (
    <button type="button" className="pf-node" data-mascot={step.agent === PERSON ? "you" : who.mascot ?? "stone"}
      aria-expanded={open} aria-controls={open ? detail : undefined} onClick={onOpen}
      onAnimationEnd={onEnd && ((event) => { if (event.animationName === "pf-wake") onEnd(); })}
      aria-label={[step.title, step.text, who.label, step.when].filter(Boolean).join(". ")}>
      <Avatar agent={step.agent} agents={agents} />
      <span className="pf-words">
        <b className="pf-title">{step.title}</b>
        <span className="pf-meta">{[who.label, step.when].filter(Boolean).join(" · ")}</span>
      </span>
    </button>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(WIDE_WIDTH);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** The goal's target, as the design draws it. */
function GoalIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="6.75" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="9" cy="9" r="3.75" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="9" cy="9" r="1.2" fill="currentColor" />
    </svg>
  );
}

/** The loop coming back round, as the design draws it. */
function LoopIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M3 9a6 6 0 0 1 10.27-4.2L15 6.53M11.48 6.53H15V3M15 9a6 6 0 0 1-10.27 4.2L3 11.48M6.53 11.48H3V15"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PlanFlowView({ flow, agents, tools, plans, heading, intro }: {
  flow: PlanFlow;
  /** The campaign's agents by the role names the flow uses. */
  agents: Record<string, PlanFlowAgent>;
  tools: Record<string, PlanFlowTool>;
  /** The plan's own text, which an opened node quotes by item number. */
  plans: string[];
  /** The section's title, and the line under it. */
  heading: string;
  intro?: ReactNode;
}) {
  const { ref, width } = useWidth();
  const layout = useMemo(() => layoutPlanFlow(flow, width >= SCALE_FLOOR ? WIDE_WIDTH : width), [flow, width]);
  const timeline = useMemo(() => planFlowTimeline(layout), [layout]);
  const scale = Math.min(1, width / layout.width);
  // People who ask for less motion, and the server render, get the finished picture.
  const calm = useSyncExternalStore(subscribeCalm, () => window.matchMedia(calmQuery).matches, () => true);
  const [phase, setPhase] = useState<Run>("waiting");
  const state: State = calm || phase === "done" ? "still" : phase === "waiting" ? "armed" : phase;
  const [run, setRun] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const detail = useId();
  const title = useId();

  // Wait, dimmed, until the loop is on screen, then run once.
  useEffect(() => {
    const element = ref.current;
    if (calm || !element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      setRun((count) => count || 1);
      setPhase((current) => (current === "waiting" ? "playing" : current));
    }, { threshold: 0.3 });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, calm]);

  // Pausing freezes the CSS run where it is; the run ends when the last node has had its turn.
  function toggle() {
    if (state === "playing") setPhase("paused");
    else if (state === "paused") setPhase("playing");
    else {
      setRun((count) => count + 1);
      setPhase("playing");
    }
  }

  const openStep = open === null ? null : layout.cards[open]?.step ?? null;
  const openTools = openStep ? stepTools(openStep).map((id) => tools[id]?.name ?? words(id)) : [];
  const quoted = (openStep?.from ?? []).filter((item) => plans[item - 1]);
  const at = (time: number, extra?: CSSProperties) => ({ "--pf-at": `${time}ms`, ...extra }) as CSSProperties;
  // A hand-off lights halfway between the nodes it joins; the loop's as the last node finishes.
  const edgeTime = (after: number, loop?: true) => loop || after + 1 >= timeline.nodes.length ? timeline.nodes[after].leave
    : Math.round((timeline.nodes[after].leave + timeline.nodes[after + 1].arrive) / 2);
  const start = loopStart(flow);
  const again = flow.steps[start];
  const back = flow.loop && again
    ? `${flow.loop} brings the work back to ${again.title}, with ${again.agent === PERSON ? "you" : agentOf(again.agent, agents).label}.`
    : null;
  const key = (after: number, loop?: true) => `${after}${loop ? "-loop" : ""}`;

  return (
    <section className="pf" data-state={state} data-columns={layout.columns} data-loop={layout.loopCloses || undefined}
      aria-labelledby={title}>
      <div className="pf-head">
        <div className="pf-head-text">
          <h2 id={title}>{heading}</h2>
          {intro && <p>{intro}</p>}
        </div>
        {!calm && (state !== "still" || run > 0) ? (
          <button type="button" className="pf-play" onClick={toggle}>
            {state === "playing" ? <><Pause size={14} aria-hidden="true" />Pause</>
              : state === "paused" || state === "armed" ? <><Play size={14} aria-hidden="true" />Play</>
                : <><RotateCcw size={14} aria-hidden="true" />Replay</>}
          </button>
        ) : null}
      </div>
      <div className="pf-goal">
        <GoalIcon />
        <b>Goal</b>
        <p>{flow.goal}</p>
      </div>
      <div className="pf-board">
        <div className="pf-wrap" ref={ref} style={{ height: layout.height * scale }}>
          <div key={run} className="pf-host" role="group" aria-label="What the campaign does"
            style={{ width: layout.width, height: layout.height, left: Math.max(0, (width - layout.width * scale) / 2),
              transform: scale < 1 ? `scale(${scale})` : undefined,
              "--pf-dur": `${timeline.nodes[0].leave - timeline.nodes[0].arrive + 300}ms`,
              "--pf-again": `${timeline.nodes.at(-1)!.leave}ms` } as CSSProperties}>
            <svg className="pf-lines" width={layout.width} height={layout.height} aria-hidden="true">
              {layout.edges.map((edge) => (
                <line key={key(edge.after, edge.loop)} className="pf-edge" data-loop={edge.loop ? "" : undefined}
                  x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} style={at(edgeTime(edge.after, edge.loop))} />
              ))}
            </svg>
            {layout.edges.map((edge) => (
              <span key={key(edge.after, edge.loop)} className="pf-ports" aria-hidden="true">
                <i className="pf-port-out" style={at(edgeTime(edge.after, edge.loop), { left: edge.x1, top: edge.y1 })} />
                <i className="pf-port-in" data-across={edge.y1 === edge.y2 ? "" : undefined}
                  style={at(edgeTime(edge.after, edge.loop), { left: edge.x2, top: edge.y2 })} />
              </span>
            ))}
            <ol className="pf-steps">
              {layout.cards.map((card, i) => (
                <li key={i} data-again={i === start ? "" : undefined}
                  style={at(timeline.nodes[i].arrive, { left: card.x, top: card.y, width: card.w, height: card.h })}>
                  <Node card={card} open={open === i} onOpen={() => setOpen(open === i ? null : i)} detail={detail} agents={agents}
                    onEnd={i === layout.cards.length - 1 ? () => setPhase("done") : undefined} />
                </li>
              ))}
            </ol>
            {layout.pills.map((pill) => (
              <span key={key(pill.after, pill.loop)} className="pf-pill" data-loop={pill.loop ? "" : undefined}
                style={at(edgeTime(pill.after, pill.loop), { left: pill.x, top: pill.y })}>
                {pill.loop && <Repeat2 size={11} strokeWidth={1.6} aria-hidden="true" />}{pill.text}
              </span>
            ))}
          </div>
        </div>
        {openStep && (
          <div className="pf-detail" id={detail} role="region" aria-label={openStep.title}>
            <div className="pf-detail-head">
              <b>{openStep.title}</b>
              <span>{[agentOf(openStep.agent, agents).label, openTools.join(", "), openStep.when].filter(Boolean).join(" · ")}</span>
              <button type="button" className="pf-close" onClick={() => setOpen(null)} aria-label="Close"><X size={16} aria-hidden="true" /></button>
            </div>
            <p>{openStep.text}</p>
            {quoted.length > 0 && <ul>{quoted.map((item) => <li key={item}><MarkdownInline text={plans[item - 1]} /></li>)}</ul>}
          </div>
        )}
      </div>
      {back && (
        <div className="pf-back">
          <LoopIcon />
          <p>{back}</p>
        </div>
      )}
    </section>
  );
}
