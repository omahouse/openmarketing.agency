/** A campaign's Results reach back past 28 days, so a slow result can be seen growing since the start. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { analyticsDateRanges } from "../lib/analytics";
import { dateFilterStatement, observationDashboard, withCurrentDateRanges } from "../lib/observation-dashboard";
import { validateAnalyticsProgram } from "../lib/server/analytics-program";
import { measurementFieldId, observationQueryResult, queryCampaignObservations, type MeasurementField } from "../lib/server/campaign-observations";

const oldPicker = 'SelectFilter($dateRange, [{value: "7d", label: "Last 7 days"}, {value: "28d", label: "Last 28 days"}], "Period")';
const field: MeasurementField = {
  id: measurementFieldId("oma-play", "answers", "ai_recommended_share", "ratio", []),
  source: "oma-play", account: "answers", metric: "ai_recommended_share", unit: "ratio", path: [], numeric: true,
};
const week = 7 * 86_400_000;
const firstWeek = Date.UTC(2026, 11, 14);

/** One weekly share per week, newest first as the workspace returns them. */
function weeks(values: number[], firstId = 1) {
  return values.map((value, index) => ({
    id: firstId + index, source: "oma-play", account: "answers", metric: "ai_recommended_share", value, unit: "ratio",
    dimensions: {}, period_start: new Date(firstWeek + index * week).toISOString(),
    period_end: new Date(firstWeek + (index + 1) * week).toISOString(),
    collected_at: new Date(firstWeek + (index + 1) * week).toISOString(),
  })).reverse();
}

test("every dashboard offers the long periods, including one saved with fewer", () => {
  assert.deepEqual(analyticsDateRanges.map(({ value }) => value), ["7d", "28d", "90d", "all"]);
  assert.match(dateFilterStatement, /\{value: "90d", label: "Last 90 days"\}, \{value: "all", label: "Since start"\}/);
  // A saved picker keeps its own label and place.
  const upgraded = withCurrentDateRanges(`filters = FilterBar([${oldPicker}])`);
  assert.match(upgraded, /"Since start"\}\], "Period"\)\]\)$/);
  assert.equal(withCurrentDateRanges(upgraded), upgraded);

  const saved = observationDashboard.replace(/SelectFilter\(.*\)\]\)$/m, `${oldPicker}])`);
  assert.notEqual(saved, observationDashboard);
  const { source } = validateAnalyticsProgram(saved);
  for (const { value, label } of analyticsDateRanges) assert.ok(source.includes(`{value: "${value}", label: "${label}"}`), value);
});

test("since the start, each number is compared with its first saved week", () => {
  const history = weeks([0.27, 0.25, 0.31, 0.35, 0.36]);
  const page = { observations: history.slice(0, 2), last_collected_at: history[0].collected_at, next_cursor: 4 };
  const recent = observationQueryResult(page, [field], { history, range: "28d" });
  const sinceStart = observationQueryResult(page, [field], { history, range: "all" });
  assert.deepEqual(sinceStart.measurements[field.id].values, [0.27, 0.25, 0.31, 0.35, 0.36]);
  assert.equal(sinceStart.measurements[field.id].latest, 0.36);
  assert.equal(recent.measurements[field.id].previous, 0.35);
  assert.equal(sinceStart.measurements[field.id].previous, 0.27);
  // The records table stays the newest page.
  assert.equal(sinceStart.observations.metric.length, 2);
  assert.equal(sinceStart.observations.note, "Showing the 100 newest observations in this period.");
  // One saved week has nothing to be compared with.
  const one = weeks([0.27]);
  const single = observationQueryResult({ observations: one, last_collected_at: null, next_cursor: null }, [field], { history: one, range: "all" });
  assert.equal(single.measurements[field.id].previous, null);
});

test("a long period reads every page of saved records for the charts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oma-ranges-"));
  const socket = join(dir, "ws");
  const env = { OMA_DATA_DIR: dir, OMA_WORKSPACE_SOCKET: socket };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const now = firstWeek + 30 * week;
  const all = weeks(Array.from({ length: 150 }, (_, index) => index / 1000)).map((row, index) => ({ ...row, id: 150 - index }));
  const asked: URLSearchParams[] = [];
  const server = createServer((request, response) => {
    const filters = new URL(request.url ?? "", "http://localhost").searchParams;
    asked.push(filters);
    const before = Number(filters.get("before") ?? Infinity);
    const rows = all.filter((row) => row.id < before).slice(0, 100);
    response.end(JSON.stringify({ campaign_id: "answers", observations: rows, last_collected_at: all[0].collected_at,
      next_cursor: rows.length === 100 && rows.at(-1)!.id > 1 ? rows.at(-1)!.id : null }));
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));

  const result = await queryCampaignObservations("answers", "all", [field], now);
  assert.equal(asked.length, 2);
  assert.equal(asked[0].get("start"), null);
  assert.equal(asked[1].get("before"), "51");
  assert.equal(result.measurements[field.id].values.length, 150);
  assert.equal(result.measurements[field.id].previous, 0);
  assert.equal(result.observations.metric.length, 100);

  asked.length = 0;
  await queryCampaignObservations("answers", "90d", [field], now);
  assert.equal(asked[0].get("start"), new Date(now - 89 * 86_400_000).toISOString().slice(0, 10) + "T00:00:00.000Z");
  // Without measurements only the records table is shown, so one page is enough.
  asked.length = 0;
  await queryCampaignObservations("answers", "all", [], now);
  assert.equal(asked.length, 1);
});
