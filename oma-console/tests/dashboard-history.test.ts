/** A campaign's dashboard is designed as soon as its plan exists, and once more when its numbers have a trend. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { getDb } from "../lib/db";
import {
  designedWithoutHistory, historyCheckMs, readAnalytics, redesignWithHistory, startMissingDashboards, trendReady,
} from "../lib/server/analytics";
import type { MeasurementField } from "../lib/server/campaign-observations";

const now = Date.UTC(2026, 11, 19, 12);
const day = 86_400_000;

const field = (id: string, periods: number, numeric = true) => ({ id, label: id, periods, numeric }) as MeasurementField;

test("a dashboard without trends is redesigned only once a numeric measurement has 3 periods", () => {
  assert.equal(designedWithoutHistory([field("a", 0), field("b", 2)]), true);
  assert.equal(designedWithoutHistory([field("a", 3), field("b", 0)]), false, "already designed with a trend");
  assert.equal(designedWithoutHistory([]), false, "an older dashboard without saved fields is left alone");
  assert.deepEqual(trendReady([field("a", 3), field("b", 5, false), field("c", 2)]).map(({ id }) => id), ["a"]);
});

test("the dashboard starts without a Results visit and gets its trends once", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oma-dashboard-history-"));
  const socket = join(dir, "ws");
  t.mock.method(Date, "now", () => now);
  const env = { OMA_DATA_DIR: dir, OMA_WORKSPACE_SOCKET: socket };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const db = getDb();
  db.prepare("INSERT INTO users (id, email, hashed_password) VALUES ('owner', 'owner@example.test', '')").run();

  const plan = {
    summary: "Do AI assistants recommend us?", gaps: [], created_at: "2026-12-01T10:00:00+00:00",
    measures: [{ id: "recommended", label: "Answers that recommend us", question: "Do they recommend us?",
      source: "oma-play", metric: "ai_recommended_share", unit: "ratio", window: "weekly", how: "Weekly check", headline: true }],
  };
  let weeks = 1;
  const prompts: string[] = [];
  const paths: string[] = [];
  const row = (week: number) => ({
    id: week, source: "oma-play", metric: "ai_recommended_share", account: "aeo", value: 0.05 * week, unit: "ratio",
    dimensions: {}, period_start: new Date(now - (week + 1) * 7 * day).toISOString(),
    period_end: new Date(now - week * 7 * day).toISOString(), collected_at: new Date(now - week * 7 * day).toISOString(),
  });
  const server = createServer(async (request, response) => {
    const url = request.url ?? "";
    paths.push(url);
    if (url === "/workspace/campaigns/aeo/monitoring") {
      response.end(JSON.stringify({ plan, planning: false }));
    } else if (url.startsWith("/workspace/campaigns/aeo/analytics?")) {
      response.end(JSON.stringify({ campaign_id: "aeo", observations: Array.from({ length: weeks }, (_, week) => row(week + 1)),
        last_collected_at: null, next_cursor: null }));
    } else if (url === "/workspace/analytics") {
      let body = "";
      for await (const chunk of request) body += chunk;
      prompts.push(String(JSON.parse(body).prompt));
      // Both drafts fail, so the console saves its starter dashboard: enough to see what was asked and saved.
      response.end(JSON.stringify({ source: "incomplete program", userMessage: "sample" }));
    } else {
      response.writeHead(404).end(JSON.stringify({ message: "Not found" }));
    }
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));

  const key = { userId: "owner", id: "aeo" };
  const savedFields = () => JSON.parse(String(db.prepare(
    "SELECT layout FROM workspace_analytics WHERE user_id = ? AND target_id = ?").get(key.userId, key.id)?.layout)).measurementFields;
  async function designed(count: number) {
    for (let tries = 0; tries < 200 && (prompts.length < count * 2 || readAnalytics(key).generating); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  // A page view starts the first dashboard: the plan exists, nobody has opened Results.
  assert.equal(await startMissingDashboards(key.userId, [key.id]), "aeo");
  await designed(1);
  assert.ok(readAnalytics(key).report, "the dashboard is saved without a Results visit");
  assert.equal(designedWithoutHistory(savedFields()), true, "one week of data: no trend yet");
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + historyCheckMs), null, "a saved dashboard isn't started again");

  // One saved week: no redesign, and the next look waits an hour.
  assert.equal(await redesignWithHistory(key), false);
  const reads = paths.filter((path) => path.startsWith("/workspace/campaigns/aeo/analytics?")).length;
  assert.equal(await redesignWithHistory(key, now + 1000), false);
  assert.equal(paths.filter((path) => path.startsWith("/workspace/campaigns/aeo/analytics?")).length, reads, "no sample read within the hour");

  // The third weekly check: the dashboard is designed once more, with the trend.
  weeks = 3;
  assert.equal(await redesignWithHistory(key, now + historyCheckMs), true);
  await designed(2);
  assert.equal(prompts.length, 4);
  assert.match(prompts[2], /designed before any measurement had 3 saved periods/);
  assert.match(prompts[2], /Answers that recommend us/);
  assert.doesNotMatch(prompts[2], /noticeably different/, "a history redesign keeps what the owner knows");
  assert.equal(designedWithoutHistory(savedFields()), false);
  assert.equal(await redesignWithHistory(key, now + 3 * historyCheckMs), false, "it happens once");
  assert.equal(prompts.length, 4);
});
