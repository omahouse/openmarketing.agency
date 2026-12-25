/**
 * A plan as the setup chat draws it before a campaign starts: each step a card with its tool, what it does, who does it
 * and how often, on dotted paper. `PlanWindow` is the peek in the chat, which opens the whole plan in a dialog.
 */

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Maximize2, MessageSquare, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { roleLabel } from "@/components/design-system";
import type { PlanFlowAgent, PlanFlowTool } from "@/components/plan-flow";
import { glyphIcons } from "@/components/plan-flow-glyphs";
import { ToolLogo } from "@/components/tool-logo";
import { GRAPH_WIDTH, layoutPlanGraph, PERSON, stepTools, type GraphNode, type PlanFlow, type PlanFlowStep } from "@/lib/plan-flow";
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
const peek = { width: 598, height: 290, padding: 42 };

function Tile({ step, tools }: { step: PlanFlowStep; tools: PlanDrawing["tools"] }) {
  const [id, ...more] = stepTools(step);
  if (!id) {
    const Icon = glyphIcons[step.glyph!];
    return <span className="plan-graph-tile"><Icon size={18} strokeWidth={2} aria-hidden="true" /></span>;
  }
  const tool = tools[id] ?? { name: words(id), slug: null };
  return (
    <span className="plan-graph-tile" data-more={more.length ? `+${more.length}` : undefined}>
      <ToolLogo row={{ id, name: tool.name, composio: tool.slug }} letterClass="plan-graph-letter" />
    </span>
  );
}

function Step({ node, plan, needs }: { node: GraphNode; plan: PlanDrawing; needs: boolean }) {
  const { step, index } = node;
  const box = { left: node.x, top: node.y, width: node.w, height: node.h };
  if (step.agent === PERSON) {
    return (
      <li className="plan-graph-review" style={box}>
        <span className="plan-graph-review-top">
          <span className="plan-graph-you" aria-hidden="true">You</span>
          <span><b>{step.title}</b><small>In Approvals · nothing goes out first</small></span>
        </span>
        <span className="plan-graph-review-ways"><span>Approve</span><span>Ask for changes</span></span>
      </li>
    );
  }
  const agent = plan.agents[step.agent] ?? { label: roleLabel(words(step.agent)), mascot: undefined };
  return (
    <li className="plan-graph-step" style={box} data-first={index === 0 || undefined} data-needs={needs || undefined}>
      <span className="plan-graph-head">
        <Tile step={step} tools={plan.tools} />
        <b>{step.title}</b>
        <span className="plan-graph-turn">{index === 0 ? "Now" : "Next"}</span>
      </span>
      <span className="plan-graph-text">{step.text}</span>
      {needs && <span className="plan-graph-needs">Connect in step 4</span>}
      <span className="plan-graph-foot">
        <span className="plan-graph-face" data-mascot={agent.mascot ?? "stone"} aria-hidden="true">{agent.label.slice(0, 1)}</span>
        <b>{agent.label}</b>
        {step.when && <span className="plan-graph-when">{step.when}</span>}
      </span>
    </li>
  );
}

/** The drawing, scaled down to `width` (and `height`, when it must fit one). It never grows past its own size. */
function PlanGraph({ plan, width, height }: { plan: PlanDrawing; width: number; height?: number }) {
  const { flow, unconnected } = plan;
  const layout = useMemo(() => {
    const missing = new Set(unconnected);
    // Under two thirds of its size the words are too small to read, so the steps stand in one column instead.
    return layoutPlanGraph(flow, width >= GRAPH_WIDTH * 0.62 ? GRAPH_WIDTH : width, (step) => stepTools(step).some((id) => missing.has(id)));
  }, [flow, width, unconnected]);
  const missing = new Set(unconnected);
  const wide = layout.columns > 1 || flow.steps.length === 1;
  const scale = Math.min(1, width / layout.width, wide && height ? height / layout.height : 1);
  const count = `${flow.steps.length} ${flow.steps.length === 1 ? "step" : "steps"}`;
  return (
    <div className="plan-graph" style={{ width: layout.width * scale, height: layout.height * scale }}>
      <div className="plan-graph-host" style={{ width: layout.width, height: layout.height, scale } as CSSProperties}>
        <p className="plan-graph-count">{count}<span aria-hidden="true">&nbsp;&nbsp;·&nbsp;&nbsp;</span>{flow.loop ? "repeats" : "runs once"}</p>
        <svg className="plan-graph-lines" width={layout.width} height={layout.height} aria-hidden="true">
          {layout.edges.map(({ path, tone, ends }) => (
            <g key={path} data-tone={tone}>
              <path d={path} />
              {tone !== "loop" && ends.map(({ x, y }) => <circle key={`${x}-${y}`} cx={x} cy={y} r={4.5} />)}
            </g>
          ))}
        </svg>
        <ol>
          {layout.nodes.map((node) => (
            <Step key={node.index} node={node} plan={plan} needs={stepTools(node.step).some((id) => missing.has(id))} />
          ))}
        </ol>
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

/** The plan's peek in the chat: its first steps on a card that fades out, and the way to all of it. */
export function PlanWindow({ name, plan }: { name: string; plan: PlanDrawing }) {
  const { ref, width } = useRoom({ width: peek.width, height: 0 });
  const [open, setOpen] = useState(false);
  const count = plan.flow.steps.length;
  return (
    <div className="plan-graph-window">
      <div className="plan-graph-window-card"><div ref={ref}><PlanGraph plan={plan} width={width} /></div></div>
      <span className="plan-graph-window-fade" aria-hidden="true" />
      <PlanDialog name={name} plan={plan} open={open} onOpenChange={setOpen}
        trigger={<button type="button" className="plan-graph-open">
          <Maximize2 size={14} strokeWidth={1.8} aria-hidden="true" />Open full plan <span>· {count} {count === 1 ? "step" : "steps"}</span>
        </button>} />
    </div>
  );
}

/** The whole plan, as large as the screen allows. */
export function PlanDialog({ name, plan, open, onOpenChange, trigger }: {
  name: string; plan: PlanDrawing; open: boolean; onOpenChange: (open: boolean) => void; trigger: React.ReactNode;
}) {
  const count = plan.flow.steps.length;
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
                {count} {count === 1 ? "step" : "steps"}. Your team runs them in order{plan.approves ? ", and nothing goes out until you approve." : "."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="plan-graph-dialog-close" aria-label="Close"><X size={16} strokeWidth={2.2} aria-hidden="true" /></Dialog.Close>
          </div>
          <Canvas plan={plan} />
          <p className="plan-graph-dialog-foot"><MessageSquare size={16} strokeWidth={1.6} aria-hidden="true" />Want to change a step? Close this and tell OMA in the chat.</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Canvas({ plan }: { plan: PlanDrawing }) {
  const { ref, width, height } = useRoom({ width: 950, height: 500 });
  return <div className="plan-graph-canvas" tabIndex={0} role="group" aria-label="The plan’s steps"><div ref={ref}><PlanGraph plan={plan} width={width} height={height} /></div></div>;
}
