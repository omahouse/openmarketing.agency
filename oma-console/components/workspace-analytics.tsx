"use client";

/** Renders saved OpenUI dashboards and connects their read-only queries to the active workspace record. */

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ThemeProvider } from "@openuidev/dashboard-library";
import { Renderer, useRendererQuery } from "@openuidev/react-lang";
import { RefreshCw, Sparkles } from "lucide-react";

import { AnalyticsGenerationDetails } from "@/components/analytics-generation-details";
import { SavedRecords } from "@/components/analytics-saved-records";
import { CampaignMonitoringPlan } from "@/components/campaign-monitoring-plan";
import {
  analyticsDateRange, lastUpdateNotice, legacyAnalyticsQueryTool, observationQueryTool,
  type AnalyticsCollectorStatus, type AnalyticsView, type ObservationQueryResult,
} from "@/lib/analytics";
import { AnalyticsTooltips, analyticsLibrary } from "@/lib/analytics-library";
import { analyticsTheme } from "@/lib/analytics-theme";
import { firstDashboardStep } from "@/lib/first-dashboard";

const noTooltips: Record<string, string> = {};
import { observationDashboard } from "@/lib/observation-dashboard";
import "./workspace-analytics.css";
import { Cushion, objects } from "@/components/design-system";
import { useAgo } from "@/components/native/parts";
import { DashboardSkeleton } from "@/components/skeleton-parts";

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** "25 minutes ago", with the full date and time on hover; the full date until the browser knows its own clock. */
function Ago({ at }: { at: string | number | Date }) {
  const instant = new Date(at);
  const ago = useAgo(instant.toISOString(), "long");
  return <time dateTime={instant.toISOString()} title={dateTime.format(instant)} suppressHydrationWarning>{ago || dateTime.format(instant)}</time>;
}
async function requestAnalytics<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, { ...options, cache: "no-store" });
  if (response.redirected) throw new Error("Sign in again to use analytics.");
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Couldn’t load analytics.");
  return result;
}

export function WorkspaceAnalytics({ id }: { id: string }) {
  const path = `/api/workspace/analytics/campaigns/${id}`;
  const [view, setView] = useState<AnalyticsView>();
  const [readError, setReadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [retry, setRetry] = useState(0);
  const [plan, setPlan] = useState<boolean>();
  const [observations, setObservations] = useState<number>();
  const [autoStarted, setAutoStarted] = useState(false);
  // The collector toolbar lives inside the OpenUI renderer (it needs its query state) but shows in the page header.
  const [metaSlot, setMetaSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const headerSlots = useMemo(() => ({ meta: metaSlot, actions: actionsSlot }), [metaSlot, actionsSlot]);

  useEffect(() => {
    if (submitting) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function update() {
      try {
        const result = await requestAnalytics<AnalyticsView>(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setView(result);
        setReadError("");
        if (result.generating) {
          // A start that lost the race to another one failed with "already running": the running one supersedes it.
          setActionError("");
          timer = setTimeout(update, 3000);
        }
      } catch (error) {
        if (!controller.signal.aborted) setReadError(error instanceof Error ? error.message : "Couldn’t load analytics.");
      }
    }
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, retry, submitting]);

  async function generate() {
    setActionError("");
    setSubmitting(true);
    try {
      setView(await requestAnalytics<AnalyticsView>(view?.report ? path + "?regenerate=1" : path, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(190_000),
      }));
      setReadError("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Couldn’t generate analytics.");
    } finally {
      setSubmitting(false);
    }
  }

  // Without a saved dashboard, one look at the saved measurements tells whether a first one has something to draw.
  const noDashboard = Boolean(view && !view.report && !view.generating);
  useEffect(() => {
    if (!noDashboard || observations !== undefined) return;
    const controller = new AbortController();
    requestAnalytics<ObservationQueryResult>(path + "?dateRange=28d&source=observations", { signal: controller.signal })
      .then((result) => setObservations(result.sources.total), () => {
        if (!controller.signal.aborted) setObservations(0);
      });
    return () => controller.abort();
  }, [noDashboard, observations, path]);

  const firstStep = firstDashboardStep({
    view, busy: submitting, failed: Boolean(actionError), tried: autoStarted, plan, observations,
  });
  const startFirst = useEffectEvent(() => {
    setAutoStarted(true);
    void generate();
  });
  useEffect(() => {
    if (firstStep !== "start") return;
    const timer = setTimeout(startFirst);
    return () => clearTimeout(timer);
  }, [firstStep]);

  const report = view?.report;
  const busy = submitting || Boolean(view?.generating);
  const generateButton = view && (
    <Cushion type="button" tone={report ? "white" : "navy"} size={report ? "xs" : "control"} disabled={busy} onClick={generate}>
      <Sparkles size={15} aria-hidden="true" />
      {busy ? "Generating…" : report ? "Regenerate dashboard" : "Generate dashboard"}
    </Cushion>
  );

  return (
    <section className="workspace-analytics" aria-labelledby="analytics-heading">
      {/* As the design draws it: the title with when the numbers came and Refresh data on one row, then where they came from. */}
      <header className="analytics-header">
        <h2 id="analytics-heading" className="results-part-title">What it changed</h2>
        <div className="analytics-actions">
          <span ref={setActionsSlot} className="analytics-slot" />
        </div>
      </header>
      <p className="analytics-meta">
        <span className="analytics-meta-item">Results from the numbers OMA saved</span>
        <span ref={setMetaSlot} className="analytics-slot" />
        {report && (
          <span className="analytics-meta-item">
            Layout generated <Ago at={report.generatedAt} />
          </span>
        )}
      </p>

      {readError && (
        <div className="analytics-feedback" role="alert">
          <p className="ds-problem">{readError}</p>
          <Cushion type="button" size="xs" onClick={() => setRetry((revision) => revision + 1)}>Try again</Cushion>
        </div>
      )}
      {actionError && <p className="ds-warn" data-tone="bad" role="alert">{actionError}</p>}
      <CampaignMonitoringPlan id={id} dashboardGeneratedAt={report?.generatedAt} onPlan={setPlan} />
      {(!view || firstStep === "check") && !readError && <DashboardSkeleton label="Loading analytics…" />}
      {busy && <p className="analytics-notice analytics-banner" role="status">oma-agent is generating your dashboard. You can return to this tab when it’s ready.</p>}

      {view && !report && !busy && firstStep !== "check" && (
        <div className="analytics-empty">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small picture from the design system */}
          <img className="analytics-empty-art" src={objects.lighthouse.src ?? undefined} alt="" aria-hidden="true" />
          <h3>Create your analytics dashboard</h3>
          <p>oma-agent designs a saved dashboard from your campaign’s measurements and their sources.</p>
          {generateButton}
        </div>
      )}

      {report?.fallback && !busy && (
        <p className="analytics-notice analytics-banner analytics-fallback" role="note">
          oma-agent’s drafts didn’t pass validation, so this dashboard was designed by the console from your campaign’s measurements.
          Regenerate to ask the agent again; details are under Generation details.
        </p>
      )}
      {report && (
        <>
          <OpenUIAnalytics
            key={report.generatedAt}
            source={report.dataSource === "observations" ? report.source : observationDashboard}
            path={path}
            collectorPath={`/api/campaigns/${id}/analytics`}
            headerSlots={headerSlots}
            tooltips={report.dataSource === "observations" ? report.tooltips : undefined}
          />
          {report.dataSource !== "observations" && <OpenUIAnalytics source={report.source} path={path} />}
        </>
      )}

      {/* Prompts and source are for inspection, so they follow the dashboard rather than push it down. */}
      {view && <AnalyticsGenerationDetails report={report} />}
      {report && <div className="analytics-regenerate">{generateButton}</div>}
    </section>
  );
}

type HeaderSlots = { meta: HTMLElement | null; actions: HTMLElement | null };

function OpenUIAnalytics({ source, path, collectorPath, headerSlots, tooltips }: {
  source: string; path: string; collectorPath?: string; headerSlots?: HeaderSlots; tooltips?: Record<string, string>;
}) {
  const [lastCollectedAt, setLastCollectedAt] = useState<string | null>(null);
  // The saved records are bookkeeping, not results: they fold away under the dashboard rather than sit in it.
  const [records, setRecords] = useState<ObservationQueryResult["observations"]>();
  const tools = useMemo(() => ({
    async [collectorPath ? observationQueryTool : legacyAnalyticsQueryTool]({ dateRange }: Record<string, unknown>) {
      const range = analyticsDateRange.parse(dateRange);
      const params = new URLSearchParams({ dateRange: range });
      if (collectorPath) {
        params.set("source", "observations");
        const data = await requestAnalytics<ObservationQueryResult>(path + "?" + params);
        setLastCollectedAt(data.lastCollectedAt);
        setRecords(data.observations);
        return data;
      }
      return requestAnalytics(path + "?" + params);
    },
  }), [path, collectorPath]);

  return (
    <ThemeProvider lightTheme={analyticsTheme}>
      <AnalyticsTooltips.Provider value={tooltips ?? noTooltips}>
        <Renderer response={source} library={analyticsLibrary} toolProvider={tools} publishObservability={false}>
          {collectorPath && headerSlots && <DashboardToolbar path={collectorPath} lastCollectedAt={lastCollectedAt} slots={headerSlots} />}
          <Renderer.QueryError>
            <div className="analytics-feedback" role="alert">
              <p className="ds-problem">Couldn’t load the dashboard data.</p>
              <Renderer.Retry className="ds-cushion" data-tone="white" data-size="xs">Try again</Renderer.Retry>
            </div>
          </Renderer.QueryError>
          <Renderer.Content className="analytics-canvas" />
        </Renderer>
        {collectorPath && records && <SavedRecords records={records} />}
      </AnalyticsTooltips.Provider>
    </ThemeProvider>
  );
}

function DashboardToolbar({ path, lastCollectedAt, slots }: { path: string; lastCollectedAt: string | null; slots: HeaderSlots }) {
  const { retry, isLoading } = useRendererQuery();
  const reloadData = useEffectEvent(() => retry());
  const wasActive = useRef(false);
  const [status, setStatus] = useState<AnalyticsCollectorStatus>();
  const [queueing, setQueueing] = useState(false);
  const [statusError, setStatusError] = useState("");
  const [refreshError, setRefreshError] = useState("");
  const active = status?.state === "queued" || status?.state === "running";

  useEffect(() => {
    if (queueing) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check() {
      try {
        const result = await requestAnalytics<AnalyticsCollectorStatus>(path + "/status", { signal: controller.signal });
        if (controller.signal.aborted) return;
        setStatus(result);
        setStatusError("");
        const pending = result.state === "queued" || result.state === "running";
        if (wasActive.current && !pending) reloadData();
        wasActive.current = pending;
      } catch (error) {
        if (controller.signal.aborted) return;
        setStatusError(error instanceof Error ? error.message : "Couldn’t check for new numbers.");
      }
      timer = setTimeout(check, wasActive.current ? 2_000 : 30_000);
    }

    void check();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, queueing]);

  async function refresh() {
    setQueueing(true);
    setRefreshError("");
    try {
      const result = await requestAnalytics<Omit<AnalyticsCollectorStatus, "last_successful_refresh_at"> & {
        last_successful_refresh_at?: string | null;
      }>(path + "/refresh", { method: "POST" });
      // Set even when the refresh already finished, so the next status check reloads the data.
      wasActive.current = true;
      setStatus((previous) => ({
        ...result, last_successful_refresh_at: result.last_successful_refresh_at ?? previous?.last_successful_refresh_at ?? null,
      }));
    } catch (error) {
      setRefreshError(error instanceof Error ? error.message : "Couldn’t queue an analytics refresh.");
    } finally {
      setQueueing(false);
    }
  }

  const notice = lastUpdateNotice(status, queueing || active);
  const tone = queueing || active ? "busy" : status?.state === "unavailable" || (status?.last_outcome && status.last_outcome !== "ok") ? "warning"
    : lastCollectedAt ? "ok" : "idle";

  return (
    <>
      {slots.meta && status?.last_successful_refresh_at && createPortal(
        <span className="analytics-meta-item">
          Last refresh <Ago at={status.last_successful_refresh_at} />
        </span>,
        slots.meta,
      )}
      {slots.actions && createPortal(
        <>
          <span className="analytics-status" data-tone={tone}>
            <span className="analytics-status-dot" aria-hidden="true" />
            <span role="status">
              {queueing ? "Refreshing data…" : status?.state === "queued" ? "Refresh queued"
                : status?.state === "running" ? "Collecting analytics…" : status?.state === "unavailable" ? "Analyst unavailable"
                  : isLoading ? "Loading numbers…" : lastCollectedAt
                    ? <>Updated <Ago at={lastCollectedAt} /></>
                    : "Waiting for the first numbers"}
            </span>
          </span>
          <button type="button" className="analytics-refresh" disabled={queueing || active || status?.state === "unavailable"} onClick={refresh}>
            {(active || queueing) && <RefreshCw size={13} strokeWidth={2.4} aria-hidden="true" className="analytics-spin" />}Refresh data
          </button>
        </>,
        slots.actions,
      )}
      {statusError && <p className="ds-problem" role="alert">{statusError}</p>}
      {refreshError && <p className="ds-problem" role="alert">{refreshError}</p>}
      {notice && <p className="analytics-notice analytics-banner analytics-fallback" role="note">{notice}</p>}
    </>
  );
}
