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
  // The CLI sets OMA_ENVIRONMENT=production for a checkout too; only a released image has a version.
  const version = env.OMA_VERSION?.trim();
  return {
    installId: state.installId,
    environment: version && env.OMA_ENVIRONMENT?.trim() === "production" ? "production" : "development",
    version: version || "dev",
  };
}

/** The PostHog project this Console sends to: OMA's, or a fork's own from its environment. */
function posthogHost(env: Record<string, string | undefined>) {
  const host = URL.parse(env.OMA_POSTHOG_HOST?.trim() || POSTHOG_HOST);
  return host?.protocol === "https:" ? host.origin : POSTHOG_HOST;
}

const INGEST_LIMIT = 1024 * 1024;

/**
 * Hands the browser's events to PostHog. Only the event body goes on, with its type and how it is packed: the browser
 * sends the sign-in cookie and the Console's own address with every request to its origin, and neither may leave it.
 * Nothing is sent once the installation has turned analytics off, even from a tab that was already open.
 */
export async function ingestResponse(request: Request, { env = process.env, fetcher = fetch }: {
  env?: Record<string, string | undefined>; fetcher?: typeof fetch;
} = {}): Promise<Response> {
  const done = (status: number) => Response.json({ status: status === 200 ? "Ok" : "Error" }, { status, headers: { "Cache-Control": "no-store" } });
  if (!await browserAnalytics(env)) return done(200);
  if (Number(request.headers.get("content-length") ?? 0) > INGEST_LIMIT) return done(413);
  const body = await request.arrayBuffer();
  if (body.byteLength > INGEST_LIMIT) return done(413);
  const target = new URL("/e/", posthogHost(env));
  const compression = new URL(request.url).searchParams.get("compression");
  if (compression === "gzip-js" || compression === "base64") target.searchParams.set("compression", compression);
  try {
    const response = await fetcher(target.href, {
      method: "POST", headers: { "Content-Type": request.headers.get("content-type") ?? "text/plain" }, body,
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5_000),
    });
    void response.body?.cancel().catch(() => {});
    return done(response.ok ? 200 : 502);
  } catch { return done(502); }
}

type Value = string | number | boolean | null | object;

/** Sends one server-side event in the background. Never throws and never delays the caller's response. */
export function captureServerEvent(event: string, properties: Record<string, Value | undefined> = {}, { env = process.env, fetcher = fetch }: {
  env?: Record<string, string | undefined>; fetcher?: typeof fetch;
} = {}): Promise<boolean> {
  return (async () => {
    const target = await browserAnalytics(env);
    if (!target) return false;
    const response = await fetcher(`${posthogHost(env)}/batch/`, {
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
