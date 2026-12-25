/**
 * Tells a plan flow in the few stages any campaign goes through: get ready, make the drafts, the owner's approval, go
 * live, review. Each stage holds its steps of the flow in their order, so a plan of any length reads at a glance and
 * none of its steps is left out. `planCards` tells each stage as the one card the setup chat draws for it.
 */

import { glyphStage, PERSON, stepTools, type Glyph, type GlyphStage, type PlanFlow, type PlanFlowStep } from "./spec";

export type PlanStageKind = "prepare" | "make" | "approve" | "release" | "review";
export type PlanStage = { kind: PlanStageKind; steps: PlanFlowStep[] };
/** A step of the flow as it is, or a stage's several told as one, with everyone who does them. */
export type PlanCard = Omit<PlanFlowStep, "agent"> & { kind: PlanStageKind; agents: string[] };

const isAt = ({ glyph }: PlanFlowStep, ...stages: GlyphStage[]) => glyph !== undefined && stages.includes(glyphStage(glyph));
const prepares = (step: PlanFlowStep) => step.when?.toLowerCase() === "first" || isAt(step, "research", "plan");
const onCalendar = (when = "") => /^(hourly|daily|weekly|fortnightly|monthly|quarterly|every .+)$/i.test(when);

/** The flow's steps by stage. A stage the campaign doesn't have is left out. */
export function planStages({ steps }: PlanFlow): PlanStage[] {
  const approval = steps.findIndex(({ agent }) => agent === PERSON);
  // Without an approval, the work goes out with the first step that publishes or answers.
  const out = approval < 0 ? steps.findIndex((step) => isAt(step, "publish", "engage")) : approval;
  let ready = 0;
  while (ready < (out < 0 ? steps.length : out) && prepares(steps[ready])) ready++;
  const from = approval < 0 ? Math.max(out, ready) : approval + 1;
  let last = steps.length;
  while (last > from && isAt(steps[last - 1], "measure")) last--;
  // A step drawn with its tool has no icon to tell by: one that ends the plan and goes by the calendar is its review.
  const end = steps[steps.length - 1];
  if (last === steps.length && last - 1 > from && !end.glyph && onCalendar(end.when)) last--;
  const stages: PlanStage[] = [
    { kind: "prepare", steps: steps.slice(0, ready) },
    { kind: "make", steps: steps.slice(ready, out < 0 ? last : out) },
    { kind: "approve", steps: approval < 0 ? [] : [steps[approval]] },
    { kind: "release", steps: out < 0 ? [] : steps.slice(from, last) },
    { kind: "review", steps: steps.slice(last) },
  ];
  return stages.filter((stage) => stage.steps.length > 0);
}

/** What a card for several steps is called, and its icon when none of them uses a tool. */
const looks: Record<Exclude<PlanStageKind, "approve">, { title: string; glyph: Glyph }> = {
  prepare: { title: "Get ready", glyph: "plan" },
  make: { title: "Make the drafts", glyph: "draft" },
  release: { title: "Go live", glyph: "publish" },
  review: { title: "Review", glyph: "results" },
};
const names = new Intl.ListFormat("en-GB", { type: "conjunction" });
/** The steps by name, with commas alone where a name has an "and" of its own. */
const told = (titles: string[]) => `${titles.some((title) => title.includes(" and ")) ? titles.join(", ") : names.format(titles)}.`;

/** When a stage happens: as most of its steps do. Between equals, going live starts with its first step and the others end in their last. */
function cadence(kind: PlanStageKind, steps: PlanFlowStep[]) {
  const times = steps.flatMap(({ when }) => when ?? []);
  if (kind === "release") times.reverse();
  const often = (time: string) => times.filter((each) => each === time).length;
  return times.reduce<string | undefined>((most, time) => most !== undefined && often(most) > often(time) ? most : time, undefined);
}

/** How often a plan that repeats starts over: as often as its last card happens, when that goes by the calendar ("weekly"). */
export function planRhythm(cards: PlanCard[]): string | undefined {
  const when = cards.at(-1)?.when;
  return when && onCalendar(when) ? when[0].toLowerCase() + when.slice(1) : undefined;
}

/** The flow in at most five cards. A stage with one step keeps that step's own words. */
export function planCards(flow: PlanFlow): PlanCard[] {
  const stages = planStages(flow);
  // What nobody approves isn't a draft.
  const drafts = stages.some(({ kind }) => kind === "approve");
  return stages.map(({ kind, steps }) => {
    const agents = [...new Set(steps.map(({ agent }) => agent))];
    if (kind === "approve" || steps.length === 1) return { ...steps[0], kind, agents };
    const tools = [...new Set(steps.flatMap(stepTools))];
    const makes = kind === "make";
    return {
      kind, agents, title: makes && !drafts ? "Do the work" : looks[kind].title, text: told(steps.map(({ title }) => title)),
      ...(tools.length ? { tool: tools } : { glyph: looks[kind].glyph }),
      when: cadence(kind, steps), handoff: makes && drafts ? "Drafts" : steps.at(-1)!.handoff,
    };
  });
}
