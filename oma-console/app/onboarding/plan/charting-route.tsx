/**
 * The sail from the research to the first campaigns: the boat crosses to the lighthouse with OMA's thoughts riding
 * beside it, one at a time, on the design's 12 second timeline. It plays once, and not for people who ask for less motion.
 */

"use client";

import { useEffect, useEffectEvent } from "react";

import { Sailboat, Sea } from "@/components/design-system";

/** The whole voyage: the boat reaches the lighthouse at 11.4s. */
const voyageMs = 12_000;

const thoughts = [
  "Reading your plan for the route.", "Matching campaigns to your channels.", "Checking what each one needs.",
  "Marking my pick for you to start.", "Land ahead. Your campaigns are ready.",
];

export function ChartingRoute({ count, onDone }: { count: number; onDone: () => void }) {
  const ashore = useEffectEvent(onDone);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => ashore(), still ? 0 : voyageMs);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flow-sail" role="status">
      <span className="sr-only">Getting your campaigns ready…</span>
      <Sea horizon={289} rise>
        <div className="flow-sail-voyage">
          <Sailboat className="flow-sail-boat" />
          <div className="flow-sail-stream">
            <p className="flow-sail-head">
              <span aria-hidden="true" />Charting the route&nbsp;&nbsp;·&nbsp;&nbsp;{count} {count === 1 ? "campaign" : "campaigns"}
            </p>
            <ol className="flow-sail-stack">
              {thoughts.map((text, index) => (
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
