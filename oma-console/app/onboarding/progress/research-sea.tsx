/**
 * The research screen's water: the calm sea with the small boat in its corner. Opened from the start form, it sails in
 * from the start screen's sea (see `sail-in.ts`). It sits outside the page's loading boundary, so the hand-over keeps
 * playing while the research loads.
 */

"use client";

import { CalmSea } from "../calm-sea";
import { useSailIn } from "../sail-in";

/** The start screen's horizon, where the hand-over begins. */
const startHorizon = 217;

export function ResearchSea() {
  return <CalmSea from={useSailIn() ? startHorizon : undefined} />;
}
