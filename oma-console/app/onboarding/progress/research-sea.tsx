/**
 * The research screen's water: the calm sea low along the bottom with the small boat in its corner. Opened from the
 * start form, it sails in from the start screen's sea (see `sail-in.ts`). It sits outside the page's loading boundary,
 * so the hand-over keeps playing while the research loads.
 */

"use client";

import { Sailboat, Sea } from "@/components/design-system";

import { useSailIn } from "../sail-in";

/** The start screen's horizon, where the hand-over begins, and this screen's, where it ends. */
const startHorizon = 217;
export const researchHorizon = 76;

export function ResearchSea() {
  const sailing = useSailIn();
  return (
    <Sea horizon={researchHorizon} calm from={sailing ? startHorizon : undefined}>
      <Sailboat className="flow-research-boat" />
    </Sea>
  );
}
