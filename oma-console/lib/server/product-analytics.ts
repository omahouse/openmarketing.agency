/**
 * The Console's product analytics on the server: the installation's setting (read through the host app manager and kept
 * for 30 seconds), the props the browser needs to start PostHog, and server-side events for what happens off the page
 * (signing in, a confirmed plan, a chat message). Events carry kinds and counts, never content, and use the
 * installation's anonymous ID as their PostHog distinct ID, like the CLI's and the agent's.
 */

import { POSTHOG_HOST, POSTHOG_PROJECT_KEY, SURFACE, type AnalyticsState, type ConsoleAnalytics } from "@/lib/product-analytics";
import { readAnalytics } from "@/lib/server/apps-http";

const CACHE_MS = 30_000;
let cached: { at: number; state: Promise<AnalyticsState | null> } | undefined;

/** DO_NOT_TRACK=1 or OMA_ANALYTICS=0 in the Console's environment, and test runs, send nothing. */
export function analyticsOptedOut(env: Record<string, string | undefined> = process.env) {
  const value = (key: string) => (env[key] ?? "").trim().toLowerCase();
  return ["1", "true", "yes"].includes(value("DO_NOT_TRACK")) || ["0", "false", "no", "off"].includes(value("OMA_ANALYTICS")) ||
    value("NODE_ENV") === "test";
}

/** The installation's setting, or null when the host can't say. Cached briefly; a change made here clears it. */
export function analyticsState(read: () => Promise<AnalyticsState | null> = readAnalytics): Promise<AnalyticsState | null> {
  if (!cached || performance.now() - cached.at > CACHE_MS) cached = { at: performance.now(), state: read().catch(() => null) };
  return cached.state;
}

export function rememberAnalytics(state: AnalyticsState | null) {
  cached = { at: performance.now(), state: Promise.resolve(state) };
}

/** What the browser needs to send its own events, or null when this installation sends none. */
export async function browserAnalytics(env: Record<string, string | undefined> = process.env): Promise<ConsoleAnalytics | null> {
  if (analyticsOptedOut(env)) return null;
  const state = await analyticsState();
  if (!state?.enabled) return null;
  return {
    installId: state.installId,
    environment: env.OMA_ENVIRONMENT?.trim() === "production" ? "production" : "development",
    version: env.OMA_VERSION?.trim() || "dev",
  };
}

type Value = string | number | boolean | null;

/** Sends one server-side event in the background. Never throws and never delays the caller's response. */
export function captureServerEvent(event: string, properties: Record<string, Value> = {}, { env = process.env, fetcher = fetch }: {
  env?: Record<string, string | undefined>; fetcher?: typeof fetch;
} = {}): Promise<boolean> {
  return (async () => {
    const target = await browserAnalytics(env);
    if (!target) return false;
    const host = URL.parse(env.OMA_POSTHOG_HOST?.trim() || POSTHOG_HOST);
    const response = await fetcher(`${host?.protocol === "https:" ? host.origin : POSTHOG_HOST}/batch/`, {
      method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(3_000),
      body: JSON.stringify({
        api_key: env.OMA_POSTHOG_KEY?.trim() || POSTHOG_PROJECT_KEY,
        batch: [{
          event, distinct_id: target.installId, timestamp: new Date().toISOString(),
          properties: { ...properties, oma_surface: SURFACE, install_id: target.installId, oma_version: target.version,
            oma_environment: target.environment, $lib: "oma-console-server" },
        }],
      }),
    });
    void response.body?.cancel().catch(() => {});
    return response.ok;
  })().catch(() => false);
}
