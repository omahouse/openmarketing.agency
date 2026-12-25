/**
 * Product analytics shared by the Console's browser and server code: OMA's PostHog project, the label every event
 * carries (`oma_surface: "console"`), and the scrubbing that keeps an installation's content out of events.
 *
 * Whether the Console sends anything is the installation's choice (`.oma/analytics.json`, read through the host app
 * manager; see `lib/server/product-analytics.ts`). Pages are counted by route shape only: `/campaigns/:id/plan`, never
 * the campaign's name, a query string, the page title or the Console's own hostname.
 */

import { browserReport } from "./error-reports";

/** OMA's PostHog project (US cloud). A project key is public by design: it can only send events. */
export const POSTHOG_PROJECT_KEY = "phc_mStGGo5LsqutNuPZs27hAE6HBd3rxxL85Ne3gBhDUvBm";
export const POSTHOG_HOST = "https://us.i.posthog.com";
export const POSTHOG_UI_HOST = "https://us.posthog.com";
/** The Console's same-origin route to PostHog (`app/ingest`), so browser blockers and strict networks don't drop events. */
export const INGEST_PATH = "/ingest";
export const SURFACE = "console";

export type AnalyticsState = { enabled: boolean; installId: string };
/** What the browser needs to send its own events. */
export type ConsoleAnalytics = { installId: string; environment: string; version: string };

// Every fixed word in the Console's routes. Anything else in a path is an ID, a slug or a name, and becomes ":id".
const ROUTE_WORDS = new Set(("account activity agent agent-setup agents analytics api api-keys approvals apps assets authorize backups brand brands browser " +
  "calendar call callback campaign-integrations campaigns channels chat claude-sign-in connect console console-domain default-tools docs drafts " +
  "external-mcps files health history home hosting incidents jobs layouts lifecycle login logos lookup maintenance mcp mcp-apps " +
  "mcp-keys media model-catalog monitoring oauth onboarding onboarding-backup plan playbook preview-files previews privacy progress " +
  "provider-auth publications read ready register report research resources screen secrets settings static tasks time-zone tools updates uploads " +
  "v1 waiting whatsapp work workspace overview setup new edit start ideas").split(" "));
// Query keys that only switch a view; their values are fixed words too.
const VIEW_KEYS = new Set(["view", "tab", "status", "step", "panel", "group"]);

/** A Console path reduced to its route shape: `/campaigns/acme-launch/plan?view=tasks&q=x` → `/campaigns/:id/plan?view=tasks`. */
export function routeShape(path: string): string {
  const url = URL.parse(path, "http://console.invalid");
  if (!url) return "/";
  const shape = url.pathname.split("/").filter(Boolean)
    .map((segment) => ROUTE_WORDS.has(segment.toLowerCase()) ? segment.toLowerCase() : ":id").join("/");
  const view = [...url.searchParams].filter(([key, value]) => VIEW_KEYS.has(key) && /^[a-z][a-z-]{0,23}$/.test(value))
    .map(([key, value]) => `${key}=${value}`).sort().join("&");
  return `/${shape}${view ? `?${view}` : ""}`;
}

const URL_KEYS = new Set(["$current_url", "$initial_current_url", "$session_entry_url"]);
const PATH_KEYS = new Set(["$pathname", "$initial_pathname", "$prev_pageview_pathname", "$session_entry_pathname"]);
const DROPPED_KEYS = new Set(["title", "$title", "$referrer", "$referring_domain", "$initial_referrer", "$initial_referring_domain",
  "$session_entry_referrer", "$session_entry_referring_domain", "$initial_title", "$el_text", "$external_click_url"]);
const HOST_KEYS = new Set(["$host", "$initial_host", "$session_entry_host"]);

type Properties = Record<string, unknown>;

/** Rewrites one property bag in place: URLs and paths to route shapes, the host to "console", referrers and titles out. */
export function scrubProperties(properties: Properties | undefined): void {
  if (!properties) return;
  for (const key of Object.keys(properties)) {
    const value = properties[key];
    if (DROPPED_KEYS.has(key)) delete properties[key];
    else if (HOST_KEYS.has(key)) properties[key] = SURFACE;
    else if (typeof value !== "string") continue;
    else if (URL_KEYS.has(key)) properties[key] = `https://${SURFACE}${routeShape(value)}`;
    else if (PATH_KEYS.has(key)) properties[key] = routeShape(value).split("?")[0];
  }
}

/** PostHog's `before_send` hook: every event leaves the browser with only route shapes and no content, and an error report
 * without its message. An error with none of the Console's code in it, such as a browser extension's, isn't sent. */
export function scrubEvent<T extends { event?: string; properties: Properties; $set?: Properties; $set_once?: Properties }>(event: T | null): T | null {
  if (!event) return null;
  scrubProperties(event.properties);
  if (event.event === "$exception") {
    const report = browserReport(event.properties);
    if (!report) return null;
    for (const key of Object.keys(event.properties)) if (key.startsWith("$exception")) delete event.properties[key];
    Object.assign(event.properties, report);
  }
  scrubProperties(event.$set);
  scrubProperties(event.$set_once);
  return event;
}
