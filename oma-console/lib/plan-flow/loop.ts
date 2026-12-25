/**
 * Where a plan that repeats starts over, and how often. Set-up is done once, so the work never goes back to a card marked
 * "First", and a round never opens with the owner's approval: something is made for it first. Both of a plan's drawings
 * read it here, so they send the work back to the same card.
 */

import { isApproval, type PlanFlow } from "./spec";

const setUp = (when = "") => /^(first|once)$/i.test(when);
const onCalendar = (when = "") => /^(hourly|daily|weekly|fortnightly|monthly|quarterly|every .+)$/i.test(when);
const units = { hourly: "hour", daily: "day", weekly: "week", fortnightly: "fortnight", monthly: "month", quarterly: "quarter" };
const small = (text: string) => text[0].toLowerCase() + text.slice(1);

/** The position of the card the loop goes back to: the first one that isn't set-up or the approval. */
export function loopStart({ steps }: Pick<PlanFlow, "steps">): number {
  return Math.max(0, steps.findIndex((step) => !setUp(step.when) && !isApproval(step)));
}

/** How often a loop's own label says it comes round: "Next week" is weekly, "Every Monday" is just that. */
function said(loop = ""): string | undefined {
  if (onCalendar(loop)) return small(loop);
  return Object.entries(units).find(([, unit]) => new RegExp(`\\b${unit}\\b`, "i").test(loop))?.[0];
}

/** How often the loop comes round: as its label says, or else as often as its first card happens, or its last, when that goes by the calendar. */
export function loopRhythm(flow: PlanFlow): string | undefined {
  const cards = [flow.steps[loopStart(flow)], flow.steps[flow.steps.length - 1]];
  const when = cards.map((step) => step.when).find((each) => onCalendar(each));
  return said(flow.loop) ?? (when && small(when));
}

/** The loop's label with its rhythm, unless it says that itself: "Next article · daily", "Next week". */
export function loopLabel(flow: PlanFlow): string | undefined {
  const often = loopRhythm(flow);
  return !flow.loop || !often || said(flow.loop) ? flow.loop : `${flow.loop} · ${often}`;
}
