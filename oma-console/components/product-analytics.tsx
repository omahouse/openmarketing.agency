/**
 * Starts PostHog in the browser when the installation allows product analytics. Nothing loads otherwise: the PostHog
 * library is fetched only after the server says this installation sends events.
 *
 * Every event is labelled `oma_surface: "console"` and sent as the installation (its anonymous ID), through the
 * Console's own `/ingest` route. Pages are counted by route shape, clicks by element type with all text and attributes
 * masked; there is no session recording, no stored cookie (memory persistence) and no extra script. An error nothing
 * caught is reported by its class and place in the Console's code, never its message.
 */

"use client";

import { useEffect } from "react";

import { INGEST_PATH, POSTHOG_PROJECT_KEY, POSTHOG_UI_HOST, SURFACE, scrubEvent, type ConsoleAnalytics } from "@/lib/product-analytics";

type PostHog = typeof import("posthog-js").default;
let client: Promise<PostHog> | undefined;

function start({ installId, environment, version }: ConsoleAnalytics): Promise<PostHog> {
  client ??= import("posthog-js").then(({ default: posthog }) => {
    posthog.init(POSTHOG_PROJECT_KEY, {
      api_host: INGEST_PATH,
      ui_host: POSTHOG_UI_HOST,
      bootstrap: { distinctID: installId, isIdentifiedID: true },
      persistence: "memory",
      person_profiles: "identified_only",
      capture_pageview: "history_change",
      capture_pageleave: true,
      autocapture: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: true,
      respect_dnt: false, // PostHog's version also obeys Global Privacy Control, so ProductAnalytics checks Do Not Track itself
      before_send: scrubEvent,
    });
    posthog.register({ oma_surface: SURFACE, install_id: installId, oma_environment: environment, oma_version: version });
    watchErrors(posthog);
    return posthog;
  });
  return client;
}

const REPORTS = 10;

/** Reports errors nothing caught: each kind once per page load, and at most ten. */
function watchErrors(posthog: PostHog) {
  const reported = new Set<string>();
  const report = (error: unknown) => {
    // Leaving a page cancels its requests; an error with a digest came from the server, which reports it itself.
    if (!(error instanceof Error) || error.name === "AbortError" || "digest" in error) return;
    const key = `${error.name}:${error.stack?.split("\n").find((line) => line.includes("/_next/")) ?? ""}`;
    if (reported.has(key) || reported.size >= REPORTS) return;
    reported.add(key);
    posthog.captureException(error);
  };
  window.addEventListener("error", (event) => report(event.error));
  window.addEventListener("unhandledrejection", (event) => report(event.reason));
}

/** Called by Settings → Privacy when the switch changes, so the open tab follows the new choice at once. */
export function followAnalyticsChoice(enabled: boolean) {
  void client?.then((posthog) => enabled ? posthog.opt_in_capturing() : posthog.opt_out_capturing());
}

/** Counts something only the browser knows, such as a report being opened. Send fixed words, never content. */
export function captureUsage(event: string, properties: Record<string, string | number | boolean | null> = {}) {
  void client?.then((posthog) => posthog.capture(event, properties)).catch(() => {});
}

/** Do Not Track keeps a browser out. Global Privacy Control doesn't: it asks a site not to sell or share personal data, which
 * OMA never does, and browsers such as Brave send it for everyone. */
export function ProductAnalytics({ analytics }: { analytics: ConsoleAnalytics | null }) {
  useEffect(() => {
    if (analytics && navigator.doNotTrack !== "1") void start(analytics).then((posthog) => { if (posthog.has_opted_out_capturing()) posthog.opt_in_capturing(); });
    else followAnalyticsChoice(false);
  }, [analytics]);
  return null;
}
