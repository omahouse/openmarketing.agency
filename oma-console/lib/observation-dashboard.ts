/** Shares a valid live-query example with the generator and renders observations beside saved older layouts. */

import { analyticsDateRanges, observationQueryTool } from "./analytics";

export const observationQueryStatement = `activity = Query("${observationQueryTool}", {dateRange: $dateRange}, {}, 60)`;

/** The one date picker every campaign dashboard has, with every period a reader can pick. */
export const dateRangeFilter = `SelectFilter($dateRange, [${analyticsDateRanges.map(({ value, label }) =>
  `{value: "${value}", label: "${label}"}`).join(", ")}], "Observation period")`;
export const dateFilterStatement = `filters = FilterBar([${dateRangeFilter}])`;

/**
 * Give a saved or generated dashboard the current date picker. Dashboards keep the program they were made with,
 * so one saved with fewer periods gets the new ones when it is read. Its label and placement stay as they were.
 */
export function withCurrentDateRanges(source: string) {
  return source.replace(/SelectFilter\(\s*\$dateRange\s*,\s*\[[^\]]*\]\s*,\s*("(?:[^"\\\n]|\\.)*")\s*\)/g,
    (_, label: string) => dateRangeFilter.replace('"Observation period"', () => label));
}

export const observationDashboard = [
  "root = Dashboard([filters, overview])",
  '$dateRange = "7d"',
  observationQueryStatement,
  dateFilterStatement,
  'overview = Section("Campaign observations", [summary, coverage, records])',
  'summary = Kpis([Kpi("Observations shown", activity.sources.total, "number")])',
  'coverage = Row([Card("Observations by source", [Bars(activity.sources.labels, [Series("Observations", activity.sources.counts)], "number")], "full", activity.sources.note)], 320)',
  'records = Row([Card("Saved observations", [Table([Column("Source", activity.observations.source, "primary"), Column("Metric", activity.observations.metric, "text"), Column("Value", activity.observations.value, "text"), Column("Period", activity.observations.period, "text"), Column("Account", activity.observations.account, "text"), Column("Dimensions", activity.observations.dimensions, "text")])], "full", activity.observations.note)], 480)',
].join("\n");
