/**
 * Errors the Console's server didn't expect while it rendered a page, answered a request or ran an action, reported to
 * OMA's PostHog error tracking while product analytics is on. See `lib/error-reports.ts` for what a report carries.
 */

import { exceptionReport, stackFrames } from "@/lib/error-reports";
import { captureServerEvent } from "@/lib/server/product-analytics";

const EVERY = 3_600_000;
const AT_ONCE = 50;
const reported = new Map<string, number>();
const parts = { render: "page", route: "API", action: "action", proxy: "proxy" } as const;

/** Next's route file path as an address: `/(console)/campaigns/[id]/plan/page` → `/campaigns/:id/plan`. */
export function routeOf(path: string) {
  const words = path.split("/").filter((word) => word && !/^\(.*\)$/.test(word) && !word.startsWith("@"));
  if (["page", "route"].includes(words.at(-1) ?? "")) words.pop();
  return `/${words.map((word) => word.startsWith("[") ? `:${word.replace(/[^\w-]/g, "")}` : word).join("/")}`;
}

/** Sends one report, and the same error at most once an hour. Never throws. */
export async function reportServerError(error: unknown, { routePath, routeType }: { routePath: string; routeType: keyof typeof parts },
  options: Parameters<typeof captureServerEvent>[2] & { now?: number } = {}): Promise<boolean> {
  if (typeof error !== "object" || error === null || !("stack" in error)) return false;
  const now = options.now ?? Date.now();
  for (const [key, at] of reported) if (now - at >= EVERY) reported.delete(key);
  const report = exceptionReport("name" in error ? error.name : null, stackFrames(String(error.stack ?? "")),
    { part: parts[routeType], route: routeOf(routePath) });
  const key = report.$exception_fingerprint;
  if (reported.has(key) || reported.size >= AT_ONCE) return false;
  reported.set(key, now);
  const sent = await captureServerEvent("$exception", report as Record<string, object>, options);
  // Switched off or offline: the next one still counts as new.
  if (!sent) reported.delete(key);
  return sent;
}
