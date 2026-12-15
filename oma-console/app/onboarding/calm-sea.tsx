/**
 * The calm sea of the research and campaign ideas screens: the water low along the bottom, and the small boat in its
 * corner on a second, otherwise empty copy of the sea laid over the page, so its mast can reach up in front of the
 * left column's last item as the design draws it while the water stays behind everything. `from` sails it in from
 * another horizon (see `Sea`).
 */

import { Sailboat, Sea } from "@/components/design-system";

/** The calm sea's horizon, in design pixels above the bottom. */
export const calmHorizon = 76;

export function CalmSea({ from }: { from?: number }) {
  return (
    <>
      <Sea horizon={calmHorizon} calm from={from} />
      <Sea horizon={calmHorizon} calm from={from} className="flow-calm-boat-layer">
        <Sailboat className="flow-calm-boat" />
      </Sea>
    </>
  );
}
