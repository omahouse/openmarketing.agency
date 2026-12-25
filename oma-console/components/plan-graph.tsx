/**
 * A plan as the setup chat draws it before a campaign starts: its few steps as cards, each with its tool, what it does,
 * who does it and how often, joined by lines. `PlanWindow` is the peek in the chat, which opens the whole plan in a dialog.
 */

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { MessageSquare, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { roleLabel } from "@/components/design-system";
import type { PlanFlowAgent, PlanFlowTool } from "@/components/plan-flow";
import { glyphIcons } from "@/components/plan-flow-glyphs";
import { ToolLogo } from "@/components/tool-logo";
import { GRAPH_WIDTH, layoutPlanGraph, PERSON, planCards, planRhythm, stepTools, type GraphNode, type PlanCard, type PlanFlow } from "@/lib/plan-flow";
import "./plan-graph.css";

export type PlanDrawing = {
  flow: PlanFlow;
  /** The campaign's agents by the role names the flow uses. */
  agents: Record<string, PlanFlowAgent>;
  tools: Record<string, PlanFlowTool>;
  /** Tools the campaign uses that aren't connected yet: their steps say so. */
  unconnected?: string[];
  /** Nothing goes out before the owner approves it. */
  approves?: boolean;
};

const words = (id: string) => id.replace(/[-_]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());
const steps = (count: number) => `${count} ${count === 1 ? "step" : "steps"}`;

function Tile({ card, tools }: { card: PlanCard; tools: PlanDrawing["tools"] }) {
  const [id, ...more] = stepTools(card);
  if (!id) {
    const Icon = glyphIcons[card.glyph!];
    return <span className="plan-graph-tile"><Icon size={18} strokeWidth={2} aria-hidden="true" /></span>;
  }
  const tool = tools[id] ?? { name: words(id), slug: null };
  return (
    <span className="plan-graph-tile" data-more={more.length ? `+${more.length}` : undefined}>
      <ToolLogo row={{ id, name: tool.name, composio: tool.slug }} letterClass="plan-graph-letter" />
    </span>
  );
}

/** Who does the card's work: the first of them by name, and how many more help. */
function Crew({ card, agents }: { card: PlanCard; agents: PlanDrawing["agents"] }) {
  const each = card.agents.map((agent) => agent === PERSON ? { label: "You", mascot: "you" }
    : agents[agent] ?? { label: roleLabel(words(agent)), mascot: undefined });
  // The team lead goes by several role names.
  const [first, ...more] = new Map(each.map((member) => [member.label, member])).values();
  return (
    <>
      <span className="plan-graph-face" data-mascot={first.mascot ?? "stone"} aria-hidden="true">{first.label.slice(0, 1)}</span>
      <b title={more.length ? [first, ...more].map(({ label }) => label).join(", ") : undefined}><span>{first.label}</span>{more.length > 0 && ` +${more.length}`}</b>
    </>
  );
}

function Step({ node: { card, index, needs, x, y, w, h }, plan }: { node: GraphNode; plan: PlanDrawing }) {
  const box = { left: x, top: y, width: w, height: h };
  if (card.kind === "approve") {
    return (
      <li className="plan-graph-review" style={box}>
        <span className="plan-graph-review-top">
          <span className="plan-graph-you" aria-hidden="true">You</span>
          <span><b>{card.title}</b><small>In Approvals · nothing goes out</small></span>
        </span>
        <span className="plan-graph-review-ways"><span>Approve</span><span>Ask for changes</span></span>
      </li>
    );
  }
  return (
    <li className="plan-graph-step" style={box} data-first={index === 0 || undefined} data-needs={needs || undefined}>
      <span className="plan-graph-head">
        <Tile card={card} tools={plan.tools} />
        <b>{card.title}</b>
        <span className="plan-graph-turn">{index === 0 ? "Now" : "Next"}</span>
      </span>
      <span className="plan-graph-text">{card.text}</span>
      {needs && <span className="plan-graph-needs">Connect in step 4</span>}
      <span className="plan-graph-foot">
        <Crew card={card} agents={plan.agents} />
        {card.when && <span className="plan-graph-when">{card.when}</span>}
      </span>
    </li>
  );
}

/** The drawing, scaled down to `width` (and `height`, when it must fit one). It never grows past its own size. */
function PlanGraph({ plan, width, height }: { plan: PlanDrawing; width: number; height?: number }) {
  const { flow, unconnected } = plan;
  const { layout, rhythm } = useMemo(() => {
    const missing = new Set(unconnected);
    const cards = planCards(flow);
    const often = planRhythm(cards);
    // Under two thirds of its size the words are too small to read, so the steps stand in one column instead.
    return { rhythm: often, layout: layoutPlanGraph({ cards, loop: flow.loop && [flow.loop, often].filter(Boolean).join(" · ") },
      width >= GRAPH_WIDTH * 0.62 ? GRAPH_WIDTH : width, (card) => stepTools(card).some((id) => missing.has(id))) };
  }, [flow, width, unconnected]);
  const count = layout.nodes.length;
  const wide = layout.columns > 1 || count === 1;
  const scale = Math.min(1, width / layout.width, wide && height ? height / layout.height : 1);
  return (
    <div className="plan-graph" style={{ width: layout.width * scale, height: layout.height * scale }}>
      <div className="plan-graph-host" style={{ width: layout.width, height: layout.height, scale } as CSSProperties}>
        <div className="plan-graph-count">{steps(count)}<span aria-hidden="true">&nbsp;&nbsp;·&nbsp;&nbsp;</span>{flow.loop ? ["repeats", rhythm].filter(Boolean).join(" ") : "runs once"}</div>
        <svg className="plan-graph-lines" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map(({ path, tone }) => <path key={path} d={path} data-tone={tone} />)}
        </svg>
        <ol>{layout.nodes.map((node) => <Step key={node.index} node={node} plan={plan} />)}</ol>
        <svg className="plan-graph-lines" data-ends width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map(({ path, tone, ends }) => tone !== "loop" && ends.map(({ x, y }) => <circle key={`${path} ${x} ${y}`} cx={x} cy={y} r={3.6} data-tone={tone} />))}
        </svg>
        {layout.pills.map(({ x, y, text, tone }) => (
          <span key={`${tone}-${text}-${y}`} className="plan-graph-pill" data-tone={tone} style={{ left: x, top: y }}>
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** The room an element has, as it changes with the window. */
function useRoom(first: { width: number; height: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(first);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setRoom((last) => last.width === width && last.height === height ? last : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, ...room };
}

/** Two arrows pulling apart, as the design draws them. */
function OpenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.17" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.67 5.83v-3.5h-3.5M11.67 2.33 7.88 6.13M2.33 8.17v3.5h3.5M2.33 11.67l3.8-3.8" />
    </svg>
  );
}

/** The plan's peek in the chat: its first steps on a card that fades out, and the way to all of it. */
export function PlanWindow({ name, plan }: { name: string; plan: PlanDrawing }) {
  const { ref, width } = useRoom({ width: 598, height: 0 });
  const [open, setOpen] = useState(false);
  return (
    <div className="plan-graph-window">
      <div className="plan-graph-window-card"><div ref={ref}><PlanGraph plan={plan} width={width} /></div></div>
      <span className="plan-graph-window-fade" aria-hidden="true" />
      <PlanDialog name={name} plan={plan} open={open} onOpenChange={setOpen}
        trigger={<button type="button" className="plan-graph-open"><OpenIcon />Open full plan <span>· {steps(planCards(plan.flow).length)}</span></button>} />
    </div>
  );
}

/** The whole plan, as large as the screen allows. */
export function PlanDialog({ name, plan, open, onOpenChange, trigger }: {
  name: string; plan: PlanDrawing; open: boolean; onOpenChange: (open: boolean) => void; trigger: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="plan-graph-scrim" />
        <Dialog.Content className="plan-graph-dialog">
          <div className="plan-graph-dialog-head">
            <div>
              <Dialog.Title>Full plan · {name}</Dialog.Title>
              <Dialog.Description>
                {steps(planCards(plan.flow).length)}. Your team runs them in order{plan.approves ? ", and nothing goes out until you approve." : "."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="plan-graph-dialog-close" aria-label="Close"><X size={20} strokeWidth={2.16} aria-hidden="true" /></Dialog.Close>
          </div>
          <Canvas plan={plan} />
          <p className="plan-graph-dialog-foot"><MessageSquare size={16} strokeWidth={1.6} aria-hidden="true" />Want to change a step? Close this and tell OMA in the chat.</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Canvas({ plan }: { plan: PlanDrawing }) {
  const { ref, width, height } = useRoom({ width: 950, height: 498 });
  return <div className="plan-graph-canvas" tabIndex={0} role="group" aria-label="The plan’s steps"><div ref={ref}><PlanGraph plan={plan} width={width} height={height} /></div></div>;
}
