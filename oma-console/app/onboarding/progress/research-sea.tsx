/**
 * The research screen's water: the calm sea low along the bottom with the small boat in its corner. Opened from the
 * start form, it sails in from the start screen's sea (see `sail-in.ts`). It sits outside the page's loading boundary,
 * so the hand-over keeps playing while the research loads.
 *
 * The boat rides on a second, otherwise empty copy of the sea laid over the page, so its mast can reach up in front of
 * the stream's last item as the design draws it, while the water itself stays behind everything.
 */

"use client";

import { Sailboat, Sea } from "@/components/design-system";

import { useSailIn } from "../sail-in";

/** The start screen's horizon, where the hand-over begins, and this screen's, where it ends. */
const startHorizon = 217;
export const researchHorizon = 76;

export function ResearchSea() {
  const from = useSailIn() ? startHorizon : undefined;
  return (
    <>
      <Sea horizon={researchHorizon} calm from={from} />
      <Sea horizon={researchHorizon} calm from={from} className="flow-research-boat-layer">
        <Sailboat className="flow-research-boat" />
      </Sea>
    </>
  );
}
