/**
 * Tells a plan flow in the few stages any campaign goes through: get ready, make the drafts, the owner's approval, go
 * live, review. Each stage holds its steps of the flow in their order, so a plan of any length reads at a glance and
 * none of its steps is left out.
 */

import { glyphStage, PERSON, type GlyphStage, type PlanFlow, type PlanFlowStep } from "./spec";

export type PlanStageKind = "prepare" | "make" | "approve" | "release" | "review";
export type PlanStage = { kind: PlanStageKind; steps: PlanFlowStep[] };

const isAt = ({ glyph }: PlanFlowStep, ...stages: GlyphStage[]) => glyph !== undefined && stages.includes(glyphStage(glyph));
const prepares = (step: PlanFlowStep) => step.when?.toLowerCase() === "first" || isAt(step, "research", "plan");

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
  const stages: PlanStage[] = [
    { kind: "prepare", steps: steps.slice(0, ready) },
    { kind: "make", steps: steps.slice(ready, out < 0 ? last : out) },
    { kind: "approve", steps: approval < 0 ? [] : [steps[approval]] },
    { kind: "release", steps: out < 0 ? [] : steps.slice(from, last) },
    { kind: "review", steps: steps.slice(last) },
  ];
  return stages.filter((stage) => stage.steps.length > 0);
}
