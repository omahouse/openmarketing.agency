'use client';

/**
 * Anonymous product analytics for the docs, sent to OMA's PostHog project through the landing site's `/ingest` route
 * (openmarketing.agency), so content blockers that list PostHog's own hosts don't drop it.
 *
 * It is on by default and the reader is told once, with a way to turn it off that stays off in this browser. Do Not
 * Track counts as off until the reader turns it on. Global Privacy Control doesn't: it asks a site not to sell or share
 * personal data, which this one never does, and browsers such as Brave send it for everyone.
 *
 * Every event carries `oma_surface: "docs"`; the cookie is shared with openmarketing.agency, so a visitor who came from
 * the landing page is one person in PostHog.
 *
 * Visits are also recorded (clicks, scrolling and the page as shown, with every field masked) while Session replay is on
 * in the PostHog project. The recorder is part of this site and loads once the page is idle. No surveys, no feature
 * flags, no scripts from elsewhere.
 */

import { useEffect, useState } from 'react';

/** OMA's PostHog project (US cloud). A project key is public by design: it can only send events. */
const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY || 'phc_mStGGo5LsqutNuPZs27hAE6HBd3rxxL85Ne3gBhDUvBm';
const POSTHOG_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://openmarketing.agency/ingest';
const NOTICE_SEEN = 'oma-analytics-notice';
const CHANGED = 'oma:analytics-choice';

type PostHog = typeof import('posthog-js').default;
let client: Promise<PostHog> | undefined;
/** True from the click that says no: PostHog would still send the recording it was holding. */
let declined = false;

function analytics(): Promise<PostHog> | undefined {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'production') return undefined;
  client ??= import('posthog-js').then(({ default: posthog }) => {
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const choice = localStorage.getItem(`__ph_opt_in_out_${POSTHOG_KEY}`);
    const doNotTrack = navigator.doNotTrack === '1';
    // Someone who said no sends nothing, not even the question whether to record.
    const quiet = local || choice === '0' || (doNotTrack && choice !== '1');
    posthog.init(POSTHOG_KEY, {
      api_host: POSTHOG_HOST,
      ui_host: 'https://us.posthog.com',
      persistence: 'localStorage+cookie',
      cross_subdomain_cookie: !local,
      person_profiles: 'identified_only',
      capture_pageview: 'history_change',
      capture_pageleave: true,
      autocapture: true,
      capture_dead_clicks: false,
      capture_heatmaps: false,
      capture_exceptions: false,
      capture_performance: false,
      disable_session_recording: true, // until the recorder is here
      session_recording: { maskAllInputs: true, recordHeaders: false, recordBody: false },
      enable_recording_console_log: false,
      disable_surveys: true,
      disable_external_dependency_loading: true,
      advanced_disable_flags: quiet,
      advanced_disable_feature_flags: true,
      respect_dnt: false, // PostHog's version also obeys Global Privacy Control and overrules the reader's own choice
      opt_out_capturing_by_default: doNotTrack,
      opt_out_persistence_by_default: true, // no cookie for someone who said no
      before_send: (event) => (declined ? null : event),
    });
    posthog.register({ oma_surface: 'docs', oma_environment: local ? 'development' : 'production' });
    if (!quiet) whenIdle(() => void record(posthog).catch(() => {}));
    return posthog;
  });
  return client;
}

function whenIdle(run: () => void) {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5_000 });
  else setTimeout(run, 2_000);
}

/** Starts the recorder. PostHog's own rules still apply: nothing is recorded once the reader has turned analytics off. */
async function record(posthog: PostHog) {
  if (posthog.has_opted_out_capturing()) return;
  await import('posthog-js/dist/posthog-recorder');
  posthog.set_config({ disable_session_recording: false });
}

function choose(on: boolean) {
  declined = !on;
  localStorage.setItem(NOTICE_SEEN, '1');
  void analytics()?.then((posthog) => {
    if (on) posthog.opt_in_capturing();
    else posthog.opt_out_capturing();
    window.dispatchEvent(new Event(CHANGED));
  });
}

const quiet = 'text-sm font-medium text-fd-muted-foreground transition-colors hover:text-fd-foreground';
const primary = 'rounded-full bg-fd-primary px-4 py-1.5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90';

/** Starts analytics and tells the reader once, at the bottom of the page. */
export function Analytics() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    void analytics()?.then((posthog) => {
      if (!localStorage.getItem(NOTICE_SEEN) && !posthog.has_opted_out_capturing()) setOpen(true);
    });
  }, []);

  if (!open) return null;
  return (
    <aside
      aria-label="Privacy choices"
      className="fixed bottom-4 left-4 z-50 flex w-[min(380px,calc(100%-2rem))] flex-col gap-3 rounded-2xl border border-fd-border bg-fd-card p-4 text-fd-card-foreground shadow-lg"
    >
      <p className="text-sm text-fd-muted-foreground">
        We count and record visits to these docs anonymously, never what you type, to see which pages help. No ads, no tracking across other sites.{' '}
        <a className="underline" href="/docs/user/privacy">How it works</a>
      </p>
      <div className="flex items-center justify-end gap-3">
        <button type="button" className={quiet} onClick={() => { choose(false); setOpen(false); }}>Turn off</button>
        <button type="button" className={primary} onClick={() => { choose(true); setOpen(false); }}>Okay</button>
      </div>
    </aside>
  );
}

/** The docs' own switch, on the privacy page: on or off for this browser. */
export function AnalyticsChoice() {
  const [state, setState] = useState<'on' | 'off' | 'unavailable' | 'loading'>('loading');

  useEffect(() => {
    const started = analytics();
    if (!started) { setState('unavailable'); return; }
    const read = () => void started.then((posthog) => setState(posthog.has_opted_out_capturing() ? 'off' : 'on'));
    read();
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, []);

  return (
    <span className="not-prose my-4 flex flex-wrap items-center gap-3 rounded-xl border border-fd-border bg-fd-card p-4">
      <span className="flex-1 text-sm text-fd-card-foreground">
        {state === 'on' ? 'Docs analytics is on in this browser.' : state === 'off' ? 'Docs analytics is off in this browser.'
          : state === 'unavailable' ? 'Docs analytics doesn’t run in this preview.' : 'Checking…'}
      </span>
      {(state === 'on' || state === 'off') && (
        <button type="button" className={state === 'on' ? quiet : primary} onClick={() => choose(state === 'off')}>
          {state === 'on' ? 'Turn off' : 'Turn on'}
        </button>
      )}
    </span>
  );
}
