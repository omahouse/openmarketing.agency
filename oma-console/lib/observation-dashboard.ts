/** The fixed parts every campaign dashboard has: its date picker and its one live query of the saved measurements. */

import { analyticsDateRanges, observationQueryTool } from "./analytics";

export const observationQueryStatement = `activity = Query("${observationQueryTool}", {dateRange: $dateRange}, {}, 60)`;

/** The picker's label before it was plain: a saved dashboard with it gets the plain one. */
const oldDateLabel = '"Observation period"';

/** The one date picker every campaign dashboard has, with every period a reader can pick. */
export const dateRangeFilter = `SelectFilter($dateRange, [${analyticsDateRanges.map(({ value, label }) =>
  `{value: "${value}", label: "${label}"}`).join(", ")}], "Period")`;
export const dateFilterStatement = `filters = FilterBar([${dateRangeFilter}])`;

/**
 * Give a saved or generated dashboard the current date picker. Dashboards keep the program they were made with,
 * so one saved with fewer periods gets the new ones when it is read. Its label and placement stay as they were.
 */
export function withCurrentDateRanges(source: string) {
  return source.replace(/SelectFilter\(\s*\$dateRange\s*,\s*\[[^\]]*\]\s*,\s*("(?:[^"\\\n]|\\.)*")\s*\)/g,
    (_, label: string) => label === oldDateLabel ? dateRangeFilter : dateRangeFilter.replace('"Period"', () => label));
}

/**
 * The fixed parts on their own: the generator's example of the picker and query to copy, and the console's layout
 * for a dashboard saved before measurements. The saved records themselves are never part of a dashboard: the
 * console lists them in a details area under it.
 */
export const observationDashboard = [
  "root = Dashboard([filters])",
  '$dateRange = "7d"',
  observationQueryStatement,
  dateFilterStatement,
].join("\n");
