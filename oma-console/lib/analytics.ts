/** Defines the shared analytics API types and the workspace data that backs OpenUI reports. */

import { z } from "zod";

/** The periods a reader can pick. Slow results (search, AI answers) need months, so "Since start" shows all of it. */
export const analyticsDateRanges = [
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "28d", label: "Last 28 days", days: 28 },
  { value: "90d", label: "Last 90 days", days: 90 },
  { value: "all", label: "Since start", days: null },
] as const;
export const analyticsDateRange = z.enum(["7d", "28d", "90d", "all"]);
export type AnalyticsDateRange = z.infer<typeof analyticsDateRange>;

/** Days a range covers, or null for everything saved. */
export function rangeDays(range: AnalyticsDateRange) {
  return analyticsDateRanges.find((option) => option.value === range)?.days ?? null;
}
export const legacyAnalyticsQueryTool = "workspace_activity";
export const observationQueryTool = "campaign_observations";
export const observationColumns = ["source", "account", "metric", "period", "value", "dimensions"] as const;
type LegacyMetric = "tasks" | "timeline" | "schedules" | "publications";

export type AnalyticsRows = { label: string; count: number }[];

export type AnalyticsSource = {
  rows: AnalyticsRows;
  available: boolean;
  partial: boolean;
};

export type AnalyticsSnapshot = {
  updatedAt: number;
  tasks: AnalyticsSource;
  timeline: AnalyticsRows;
  schedules: AnalyticsSource;
  publications: AnalyticsSource;
};

export type AnalyticsQueryResult = {
  updatedAt: number;
  campaignCount: number;
} & Record<LegacyMetric, {
  labels: string[];
  counts: number[];
  total: number | null;
  note: string;
}>;

export type ObservationQueryResult = {
  lastCollectedAt: string | null;
  sources: { labels: string[]; counts: number[]; total: number; note: string };
  observations: Record<typeof observationColumns[number], string[]> & { note: string };
  measurements: Record<string, {
    labels: string[];
    values: (number | null)[];
    display: (string | null)[];
    latest: number | null;
    /** The newest earlier period that doesn't overlap the latest one, for change badges. */
    previous: number | null;
    note: string;
  }>;
  /** Snapshot groups: one source's measurements compared at their latest period. */
  snapshots: Record<string, { labels: string[]; values: number[]; note: string }>;
};

export type AnalyticsCollectorStatus = {
  state: "queued" | "running" | "idle" | "unavailable";
  last_outcome: string | null;
  last_successful_refresh_at: string | null;
};

/**
 * What the dashboard says when the last data update didn't finish: what happened and what OMA does, in plain words.
 * Nothing while an update runs or once one finished. The update's own result word stays out of the owner's view.
 */
export function lastUpdateNotice(status: Pick<AnalyticsCollectorStatus, "state" | "last_outcome"> | undefined, updating = false) {
  if (updating || status?.state === "queued" || status?.state === "running" || !status?.last_outcome || status.last_outcome === "ok") return null;
  return "The last data update did not finish, so some numbers may be missing. OMA tries again at the next update.";
}

export type AnalyticsReport = {
  dataSource?: "observations";
  source: string;
  generatedAt: number;
  generation?: { systemPrompt: string; userMessage?: string; repairs?: string[] };
  /** The agent's drafts failed validation, so the console saved the starter built from the campaign's measurements. */
  fallback?: boolean;
  /** What each KPI label or card title shows, in one sentence, for its hover tooltip. Filled in on read. */
  tooltips?: Record<string, string>;
};
export type AnalyticsView = {
  report: AnalyticsReport | null;
  generating: boolean;
};
