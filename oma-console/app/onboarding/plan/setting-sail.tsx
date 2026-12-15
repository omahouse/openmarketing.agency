/**
 * Step 4, setting sail: shown while the plan is confirmed. The sea rises, the boat sails for the lighthouse with OMA's
 * thoughts riding beside it, one at a time, on the design's 12 second timeline.
 */

import { Sailboat, Sea } from "@/components/design-system";

const thoughts = (drafts: string) => [
  `Raising the sails on ${drafts}.`, "Writing first posts and pages.", "Checking each campaign’s tools.",
  "Getting your dashboard ready.", "Shore in sight. Almost there.",
];

export function SettingSail({ count }: { count: number }) {
  const drafts = `${count} ${count === 1 ? "draft" : "drafts"}`;
  return (
    <div className="flow-sail" role="status">
      <span className="sr-only">Setting up {drafts}…</span>
      <Sea horizon={289} rise>
        <div className="flow-sail-voyage">
          <Sailboat className="flow-sail-boat" />
          <div className="flow-sail-stream">
            <p className="flow-sail-head"><span aria-hidden="true" />Setting sail&nbsp;&nbsp;·&nbsp;&nbsp;{drafts}</p>
            <ol className="flow-sail-stack">
              {thoughts(drafts).map((text, index) => (
                <li key={text} className="flow-sail-thought" data-step={index + 1}>
                  <span>{text}</span>
                  <span className="flow-typing" aria-hidden="true"><i /><i /><i /></span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Sea>
    </div>
  );
}
