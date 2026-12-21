"use client";

/**
 * The OpenUI components a campaign's full plan is laid out with. A layout names goals and plan items only by their
 * number (`PlanPhase("Baseline", "Weeks 0–2", [1, 2, 3])`); the components show the plan's own words, agents and
 * timings from `PlanContent`. So the model arranges the plan and never copies, rewords or invents its text, and its
 * program stays a few short lines.
 */

import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { ChevronDown, Info, LifeBuoy, PackageCheck, ShieldAlert, StickyNote, Target, type LucideIcon } from "lucide-react";
import { createContext, useContext } from "react";
import { z } from "zod/v4";

import { MarkdownInline } from "@/components/workspace-document";

import { stepParts, type PlanStep } from "./campaign-plan";

/** The plan a layout's numbers point into: goal 1 is `goals[0]`, plan item 1 is `items[0]`. */
export type PlanContentValue = { goals: string[]; items: PlanStep[] };
export const PlanContent = createContext<PlanContentValue>({ goals: [], items: [] });

/** Each phase's place on the page (1-based), keyed by its plan item numbers, so phases are numbered in reading order. */
const PhaseOrder = createContext<Map<string, number>>(new Map());

const itemNumbers = z.array(z.number().int().min(1).max(32)).min(1);

/** Compares a model's heading with the plan's own words, so the page doesn't say the same thing twice. */
const same = (a = "", b = "") => a.replace(/[–—]/g, "-").trim().toLowerCase() === b.replace(/[–—]/g, "-").trim().toLowerCase();

/** The labelled parts of a step: what it delivers, what happens when a tool is missing, anything else. */
const partIcons: Record<string, LucideIcon> = { output: PackageCheck, fallback: LifeBuoy };

function Item({ step, number, phase }: { step: PlanStep; number: number; phase: { name: string; when: string } }) {
  const [lead, ...more] = stepParts(step.body);
  // The phase already says when (in its timing or, in the plain layout, its name), and a one-step phase may already
  // carry the step's name.
  const times = step.times.filter((time) => !same(time, phase.name) && !same(time, phase.when));
  const title = step.title && !same(step.title, phase.name) ? step.title : undefined;
  const who = step.who.map(({ label }) => label).join(" + ");
  const said = lead && <>{lead.label && <b>{lead.label}: </b>}<MarkdownInline text={lead.text} /></>;
  // As the design lists a step: its name, then who does it, when, and what happens, on the line under it.
  const meta = [who, ...times].filter(Boolean).join(" · ");
  return (
    <li className="pp-card">
      <span className="pp-idx" aria-label={`Plan item ${number}`}>{number}</span>
      <div className="pp-text">
        <h4>{title ? <MarkdownInline text={title} /> : said}</h4>
        {(meta || (title && said)) && <p className="pp-lead">{meta}{meta && title && said ? " · " : ""}{title && said}</p>}
        {more.length > 0 && (
          <ul className="pp-facts">
            {more.map((part, index) => {
              const kind = part.label?.toLowerCase() ?? "also";
              const Icon = partIcons[kind] ?? Info;
              return (
                <li key={index} data-label={kind}>
                  <Icon size={13} strokeWidth={2} aria-hidden="true" />
                  <span><b>{part.label ?? "Also"}</b> <MarkdownInline text={part.text} /></span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </li>
  );
}

const PlanGoals = defineComponent({
  name: "PlanGoals",
  description: "The campaign's goals, shown in the plan's own words. List every goal number once, usually as the first section.",
  props: z.object({
    heading: z.string().min(1).max(48).describe("A short heading, such as \"What it's for\"."),
    goals: itemNumbers.describe("Goal numbers, such as [1] or [1, 2]."),
  }),
  component: ({ props }) => <Goals heading={props.heading} numbers={props.goals} />,
});

/** A long goal's aim, then how it is tracked: split at its first semicolon when both halves read on their own. */
function goalParts(goal: string) {
  const cut = goal.indexOf("; ");
  if (cut < 40 || goal.length - cut < 40) return { aim: goal };
  const rest = goal.slice(cut + 2);
  return { aim: goal.slice(0, cut) + ".", detail: rest[0].toUpperCase() + rest.slice(1) };
}

function Goals({ heading, numbers }: { heading: string; numbers: number[] }) {
  const { goals } = useContext(PlanContent);
  const shown = numbers.flatMap((number) => goals[number - 1] ? [{ number, goal: goals[number - 1] }] : []);
  return (
    <section className="pp-goals">
      <h3 className="pp-inline">{heading}</h3>
      <ol className="pp-list">
        {shown.map(({ number, goal }, index) => {
          const { aim, detail } = goalParts(goal);
          return (
            <li key={number} className="pp-goal">
              <span className="pp-idx" aria-hidden="true">{index + 1}</span>
              <div className="pp-text">
                <h4 className="pp-aim"><MarkdownInline text={aim} /></h4>
                {detail && <p className="pp-lead"><MarkdownInline text={detail} /></p>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const PlanPhase = defineComponent({
  name: "PlanPhase",
  description: "One phase of the work: the plan items done in it, in order, each shown with its title, agents, timing, output and fallback.",
  props: z.object({
    name: z.string().min(1).max(32).describe("The phase in one to three words, such as \"Baseline\"."),
    when: z.string().max(32).describe("When it happens, from the plan items, such as \"Weeks 0–2\"; \"\" if they don't say."),
    steps: itemNumbers.describe("Plan item numbers in the order the work happens, such as [1, 2, 3]."),
  }),
  component: ({ props }) => <Phase name={props.name} when={props.when} numbers={props.steps} />,
});

function Phase({ name, when, numbers }: { name: string; when: string; numbers: number[] }) {
  const { items } = useContext(PlanContent);
  const place = useContext(PhaseOrder).get(numbers.join(","));
  const steps = numbers.flatMap((number) => (items[number - 1] ? [{ number, step: items[number - 1] }] : []));
  const crew = [...new Map(steps.flatMap(({ step }) => step.who).map((who) => [who.id, who])).values()];
  const summary = [place !== undefined ? `${place} · ${name}` : name, when, `${steps.length} ${steps.length === 1 ? "step" : "steps"}`];
  return (
    <>
      {/* The stages start under a rule, with their own heading, as the design groups them. */}
      {place === 1 && <><hr className="pp-rule" /><h3 className="pp-inline">Stages</h3></>}
      <details className="pp-phase" open={place === undefined || place === 1}>
        <summary className="pp-phase-head" title={crew.map((who) => who.label).join(", ") || undefined}>
          <span className="pp-phase-title">{summary.filter(Boolean).join("  ·  ")}</span>
          <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
        </summary>
        <ol className="pp-cards">
          {steps.map(({ number, step }) => <Item key={number} step={step} number={number} phase={{ name, when }} />)}
        </ol>
      </details>
    </>
  );
}

const tones = ["info", "warning", "success", "neutral"] as const;
const toneIcons: Record<(typeof tones)[number], LucideIcon> = { info: Info, warning: ShieldAlert, success: Target, neutral: StickyNote };

const PlanNotes = defineComponent({
  name: "PlanNotes",
  description: "Plan items that are not work done in a phase: scope and limits, rules, measures and KPIs, hand-offs to other teams. Use info for scope and measures, warning for limits and rules, success for targets, neutral otherwise.",
  props: z.object({
    heading: z.string().min(1).max(48).describe("A short heading, such as \"Scope and limits\" or \"How it's measured\"."),
    items: itemNumbers.describe("Plan item numbers, such as [11]."),
    tone: z.enum(tones).optional(),
  }),
  component: ({ props }) => <Notes heading={props.heading} numbers={props.items} tone={props.tone ?? "neutral"} />,
});

function Notes({ heading, numbers, tone }: { heading: string; numbers: number[]; tone: (typeof tones)[number] }) {
  const { items } = useContext(PlanContent);
  const Icon = toneIcons[tone];
  return (
    <section className="pp-notes" data-tone={tone}>
      <h3 className="pp-inline"><Icon size={14} strokeWidth={2} aria-hidden="true" />{heading}</h3>
      <ul>
        {numbers.flatMap((number) => {
          const step = items[number - 1];
          if (!step) return [];
          const titled = step.title && !(numbers.length === 1 && same(step.title, heading));
          return [<li key={number}>{titled && <b><MarkdownInline text={step.title!} />: </b>}<MarkdownInline text={step.body} /></li>];
        })}
      </ul>
    </section>
  );
}

const sections = [PlanGoals, PlanPhase, PlanNotes];

const PlanRow = defineComponent({
  name: "PlanRow",
  description: "Two short sections side by side, for a pair that belongs together, such as a one-step weekly check beside how it's measured, or two notes. A phase of two or more steps stays full width.",
  props: z.object({
    left: z.array(z.union(sections.map((section) => section.ref))).min(1),
    right: z.array(z.union(sections.map((section) => section.ref))).min(1),
  }),
  component: ({ props, renderNode }) => (
    <div className="pp-row">
      <div>{renderNode(props.left)}</div>
      <div>{renderNode(props.right)}</div>
    </div>
  ),
});

/** The phases in the order they appear on the page, side-by-side rows included. */
export function phaseOrder(sections: unknown) {
  const order = new Map<string, number>();
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    const { typeName, props } = node as { typeName?: unknown; props?: Record<string, unknown> };
    if (typeName === "PlanPhase" && Array.isArray(props?.steps)) {
      const key = props.steps.join(",");
      if (!order.has(key)) order.set(key, order.size + 1);
      return;
    }
    if (props) Object.values(props).forEach(visit);
  };
  visit(sections);
  return order;
}

const PlanPage = defineComponent({
  name: "PlanPage",
  description: "The whole plan, its sections top to bottom.",
  props: z.object({
    sections: z.array(z.union([...sections, PlanRow].map((section) => section.ref))).min(1),
  }),
  component: ({ props, renderNode }) => (
    <PhaseOrder value={phaseOrder(props.sections)}>
      <div className="pp-page">{renderNode(props.sections)}</div>
    </PhaseOrder>
  ),
});

export const planLibrary = createLibrary({
  root: "PlanPage",
  componentGroups: [{ name: "Plan", components: ["PlanPage", "PlanGoals", "PlanPhase", "PlanNotes", "PlanRow"] }],
  components: [PlanGoals, PlanPhase, PlanNotes, PlanRow, PlanPage],
});
