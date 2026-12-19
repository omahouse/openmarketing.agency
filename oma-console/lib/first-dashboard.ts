/** When the Results tab starts a campaign's first dashboard by itself, so the owner never has to press a button for it. */

import type { AnalyticsView } from "@/lib/analytics";

export type FirstDashboardFacts = {
  /** The saved dashboard as read; undefined until it loads. */
  view?: AnalyticsView;
  /** A start or a regenerate is on its way. */
  busy: boolean;
  /** The last start failed; its error shows beside the button. */
  failed: boolean;
  /** This visit already started one. */
  tried: boolean;
  /** Whether the campaign has a monitoring plan, which names every measure; undefined until known. */
  plan?: boolean;
  /** Measurements saved in the last 28 days; undefined until known. */
  observations?: number;
};

/**
 * "start": draw the first dashboard now. "check": wait for the plan or the saved measurements before offering the
 * button it may not need. "none": show what there is, with the button as the fallback.
 * It starts once per visit, and only with something to draw, so a failed start shows its error instead of looping.
 */
export function firstDashboardStep({ view, busy, failed, tried, plan, observations }: FirstDashboardFacts): "start" | "check" | "none" {
  if (!view || view.report || view.generating || busy || failed || tried) return "none";
  if (plan || (observations ?? 0) > 0) return "start";
  return plan === undefined || observations === undefined ? "check" : "none";
}
