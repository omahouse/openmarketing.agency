/**
 * A campaign's plan before it starts, as the setup chat tells it. `PlanOutline` is the plan on one card: the few stages any
 * campaign goes through, each with what happens in it and who does it. `PlanDialog` lists every step.
 */

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { MessageSquare, Repeat, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { agents as mascots, roleLabel } from "@/components/design-system";
import type { PlanFlowAgent, PlanFlowTool } from "@/components/plan-flow";
import { glyphIcons } from "@/components/plan-flow-glyphs";
import { ToolLogo } from "@/components/tool-logo";
import { PERSON, planStages, stepTools, type Glyph, type PlanFlow, type PlanFlowStep, type PlanStage, type PlanStageKind } from "@/lib/plan-flow";
import "./plan-outline.css";

export type PlanDrawing = {
  flow: PlanFlow;
  /** The campaign's agents by the role names the flow uses. */
  agents: Record<string, PlanFlowAgent>;
  tools: Record<string, PlanFlowTool>;
  /** Nothing goes out before the owner approves it. */
  approves?: boolean;
};

/** Each stage's name and icon. The owner's own stage goes by its step's name, with "You" in the icon's place. */
const looks: Record<Exclude<PlanStageKind, "approve">, { title: string; glyph: Glyph }> = {
  prepare: { title: "Get ready", glyph: "plan" },
  make: { title: "Make the drafts", glyph: "draft" },
  release: { title: "Go live", glyph: "publish" },
  review: { title: "Review", glyph: "results" },
};
const names = new Intl.ListFormat("en-GB", { type: "conjunction" });
const words = (id: string) => id.replace(/[-_]+/g, " ").replace(/^\w/, (letter) => letter.toUpperCase());

/** Who does these steps, each once. */
function crew(steps: PlanFlowStep[], agents: PlanDrawing["agents"]) {
  const each = steps.map(({ agent }) => agent === PERSON ? { label: "You", mascot: undefined }
    : agents[agent] ?? { label: roleLabel(words(agent)), mascot: undefined });
  return [...new Map(each.map((member) => [member.label, member])).values()];
}

function Faces({ steps, agents }: { steps: PlanFlowStep[]; agents: PlanDrawing["agents"] }) {
  return (
    <span className="plan-outline-faces">
      {crew(steps, agents).map(({ label, mascot }) => {
        if (label === "You") return <span key={label} className="plan-outline-you">You</span>;
        // eslint-disable-next-line @next/next/no-img-element -- the agent's mascot from public/
        return <span key={label} title={label}><img src={mascots[mascot ?? "stone"].src ?? undefined} alt={label} /></span>;
      })}
    </span>
  );
}

function Stage({ stage: { kind, steps }, agents, drafts }: {
  stage: PlanStage; agents: PlanDrawing["agents"];
  /** The owner approves the work, so until then it is a draft. */
  drafts: boolean;
}) {
  const look = kind === "approve" ? undefined : looks[kind];
  const Icon = look && glyphIcons[look.glyph];
  return (
    <li data-kind={kind}>
      <span className="plan-outline-mark" aria-hidden="true">{Icon ? <Icon size={15} strokeWidth={2} /> : "You"}</span>
      <span className="plan-outline-words">
        <strong>{kind === "make" && !drafts ? "Do the work" : look?.title ?? steps[0].title}</strong>
        <span>{steps.length === 1 ? steps[0].text : `${names.format(steps.map(({ title }) => title))}.`}</span>
      </span>
      {kind !== "approve" && <Faces steps={steps} agents={agents} />}
    </li>
  );
}

/** The plan in the chat: its stages, and the way to every step when a stage holds more than one. */
export function PlanOutline({ name, plan }: { name: string; plan: PlanDrawing }) {
  const [open, setOpen] = useState(false);
  const { flow, agents } = plan;
  const stages = planStages(flow);
  const drafts = stages.some(({ kind }) => kind === "approve");
  const count = flow.steps.length;
  const folded = stages.length < count;
  return (
    <section className="plan-outline">
      <ol>{stages.map((stage) => <Stage key={stage.kind} stage={stage} agents={agents} drafts={drafts} />)}</ol>
      {(flow.loop || folded) && (
        <div className="plan-outline-foot">
          {flow.loop && <span><Repeat size={13} strokeWidth={2} aria-hidden="true" />Then it starts again: {flow.loop.replace(/^\w/, (letter) => letter.toLowerCase())}</span>}
          {folded && <PlanDialog name={name} plan={plan} open={open} onOpenChange={setOpen}
            trigger={<button type="button" className="plan-outline-open">See all {count} steps</button>} />}
        </div>
      )}
    </section>
  );
}

function Tile({ step, tools }: { step: PlanFlowStep; tools: PlanDrawing["tools"] }) {
  const [id, ...more] = stepTools(step);
  if (!id) {
    const Icon = glyphIcons[step.glyph!];
    return <span className="plan-outline-tile"><Icon size={18} strokeWidth={2} aria-hidden="true" /></span>;
  }
  const tool = tools[id] ?? { name: words(id), slug: null };
  return (
    <span className="plan-outline-tile" data-more={more.length ? `+${more.length}` : undefined}>
      <ToolLogo row={{ id, name: tool.name, composio: tool.slug }} letterClass="plan-outline-letter" />
    </span>
  );
}

/** Every step of the plan in its order, numbered so the owner can name one in the chat. */
export function PlanDialog({ name, plan: { flow, agents, tools, approves }, open, onOpenChange, trigger }: {
  name: string; plan: PlanDrawing; open: boolean; onOpenChange: (open: boolean) => void; trigger: ReactNode;
}) {
  const count = flow.steps.length;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="plan-outline-scrim" />
        <Dialog.Content className="plan-outline-dialog" data-fit="">
          <div className="plan-outline-dialog-head">
            <div>
              <Dialog.Title>Full plan · {name}</Dialog.Title>
              <Dialog.Description>
                {count} {count === 1 ? "step" : "steps"}. Your team runs them in order{approves ? ", and nothing goes out until you approve." : "."}
              </Dialog.Description>
            </div>
            <Dialog.Close className="plan-outline-dialog-close" aria-label="Close"><X size={16} strokeWidth={2.2} aria-hidden="true" /></Dialog.Close>
          </div>
          <ol className="plan-outline-full" tabIndex={0} aria-label="The plan’s steps">
            {flow.steps.map((step, index) => (
              <li key={index}>
                <span className="plan-outline-number" aria-hidden="true">{index + 1}</span>
                <Tile step={step} tools={tools} />
                <span className="plan-outline-words"><strong>{step.title}</strong><span>{step.text}</span></span>
                <span className="plan-outline-by">{crew([step], agents)[0].label}{step.when && <small>{step.when}</small>}</span>
              </li>
            ))}
          </ol>
          <p className="plan-outline-dialog-foot"><MessageSquare size={16} strokeWidth={1.6} aria-hidden="true" />Want to change a step? Close this and tell OMA in the chat.</p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
