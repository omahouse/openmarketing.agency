/** A saved dashboard follows its campaign's plan: a newer plan redesigns it once, by itself, and never during a live design. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { getDb } from "../lib/db";
import { missingCheckMs, readAnalytics, readOrStartAnalytics, redesignForPlan, startMissingDashboards } from "../lib/server/analytics";
import { measurementFieldId } from "../lib/server/campaign-observations";

const now = Date.UTC(2026, 11, 19, 12);
const day = 86_400_000;

test("a newer plan redesigns the saved dashboard once, and a live design is left alone", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oma-dashboard-plan-"));
  const socket = join(dir, "ws");
  t.mock.method(Date, "now", () => now);
  const env = { OMA_DATA_DIR: dir, OMA_WORKSPACE_SOCKET: socket };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const db = getDb();
  db.prepare("INSERT INTO users (id, email, hashed_password) VALUES ('owner', 'owner@example.test', '')").run();

  const indexed = { id: "indexed", label: "Key pages in Google's index", question: "Can Google find the key pages?",
    source: "google-search-console", metric: "key_pages_indexed_share", unit: "ratio", window: "28d", how: "Search Console", headline: true };
  const speed = { ...indexed, id: "speed", label: "Pages that load fast", question: "Do the key pages load fast?",
    source: "oma-play", metric: "fast_pages_share" };
  let plan = { summary: "Can Google find and load the site?", gaps: [], created_at: new Date(now - day).toISOString(), measures: [indexed] };
  const prompts: string[] = [];
  const contexts: { source_names: Record<string, string> }[] = [];
  const server = createServer(async (request, response) => {
    const url = request.url ?? "";
    if (url === "/workspace/campaigns/seo/monitoring") {
      response.end(JSON.stringify({ plan, planning: false }));
    } else if (url.startsWith("/workspace/campaigns/seo/analytics?")) {
      response.end(JSON.stringify({ campaign_id: "seo", observations: [{
        id: 1, source: "google-search-console", metric: "key_pages_indexed_share", account: "seo", value: 1, unit: "ratio",
        dimensions: {}, period_start: new Date(now - 28 * day).toISOString(), period_end: new Date(now).toISOString(),
        collected_at: new Date(now).toISOString(),
      }], last_collected_at: null, next_cursor: null }));
    } else if (url === "/workspace/analytics") {
      let body = "";
      for await (const chunk of request) body += chunk;
      prompts.push(String(JSON.parse(body).prompt));
      contexts.push(JSON.parse(body).observationContext);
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

  const key = { userId: "owner", id: "seo" };
  const saved = () => JSON.parse(String(db.prepare(
    "SELECT layout FROM workspace_analytics WHERE user_id = ? AND target_id = ?").get(key.userId, key.id)?.layout));
  async function designed(count: number) {
    for (let tries = 0; tries < 200 && (prompts.length < count * 2 || readAnalytics(key).generating); tries++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  // The first dashboard follows the first plan; a page view a while later starts nothing more.
  assert.equal(await startMissingDashboards(key.userId, [key.id]), "seo");
  await designed(1);
  assert.equal(prompts.length, 2);
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + missingCheckMs), null);
  assert.equal(prompts.length, 2);

  // The model gets each source's display name beside its ID.
  assert.deepEqual(contexts[0].source_names, { "google-search-console": "Google Search Console" });

  // A dashboard saved with the saved records, a measure twice, and a source ID as a title reaches the owner with
  // measurements only, once each, under the source's name.
  const layout = saved();
  const share = `activity.measurements.${measurementFieldId("google-search-console", "seo", "key_pages_indexed_share", "ratio", [])}`;
  const cluttered = layout.source.replace('Section("Campaign at a glance"', 'Section("google-search-console"').replace(/^root = Dashboard\(\[filters, section1\]\)$/m, "root = Dashboard([filters, section1, records])")
    + `\nrecords = Section("Saved observations", [Row([Card("Key pages in Google's index", [Stat(${share}.latest, "ratio")], "half", ${share}.note), `
    + 'Card("Saved records by source", [Bars(activity.sources.labels, [Series("Records", activity.sources.counts)], "number")], "half", activity.sources.note)], 320)])';
  db.prepare("UPDATE workspace_analytics SET layout = ? WHERE user_id = ? AND target_id = ?")
    .run(JSON.stringify({ ...layout, source: cluttered }), key.userId, key.id);
  const shown = readAnalytics(key).report!.source;
  assert.doesNotMatch(shown, /activity\.(sources|observations)|Saved records|Saved observations/);
  assert.equal(shown.match(new RegExp(`${share.replaceAll(".", "\\.")}\\.latest`, "g"))?.length, 1);
  assert.match(shown, /^section1 = Section\("Google Search Console", /m);

  // A play update gives the campaign a new plan with a new measure: the next page view redesigns the dashboard for it.
  plan = { ...plan, created_at: new Date(now + 60_000).toISOString(), measures: [indexed, speed] };
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + 2 * missingCheckMs), "seo");
  await designed(2);
  assert.equal(prompts.length, 4);
  assert.match(prompts[2], /monitoring plan changed after the saved dashboard was designed/);
  assert.doesNotMatch(prompts[2], /noticeably different/, "a plan redesign follows the plan, not a new look");
  assert.ok(saved().measurementFields.some((field: { label?: string }) => field.label === "Pages that load fast"));
  // The new plan's measure comes from another source, still without saved rows: its name is offered too.
  assert.deepEqual(contexts[2].source_names, { "google-search-console": "Google Search Console", "oma-play": "Campaign checks" });

  // The design saved before the plan's time, so the plan still reads newer: it isn't redesigned again for it.
  assert.ok(Date.parse(plan.created_at) > readAnalytics(key).report!.generatedAt);
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + 3 * missingCheckMs), null);
  assert.equal((await readOrStartAnalytics(key)).generating, false);
  assert.equal(prompts.length, 4);

  // Another new plan while a design runs: nothing starts during the lease, and the redesign comes once it ends.
  plan = { ...plan, created_at: new Date(now + 120_000).toISOString() };
  db.prepare("UPDATE workspace_analytics SET attempt = 'live', lease_until = ? WHERE user_id = ? AND target_id = ?")
    .run(now + 2 * 60 * 60_000, key.userId, key.id);
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + 4 * missingCheckMs), null);
  assert.equal(redesignForPlan(key, plan), false);
  assert.equal(prompts.length, 4);
  db.prepare("UPDATE workspace_analytics SET attempt = NULL, lease_until = NULL WHERE user_id = ? AND target_id = ?").run(key.userId, key.id);
  assert.equal(await startMissingDashboards(key.userId, [key.id], now + 5 * missingCheckMs), "seo");
  await designed(3);
  assert.equal(prompts.length, 6);
});
