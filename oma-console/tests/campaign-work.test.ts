/** Results' "What OMA did": the agent's sections read as they are, shown in plain words, and nothing from an older agent. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CampaignWorkView, durationText, unitText } from "../components/campaign-work";
import { firstDashboardStep } from "../lib/first-dashboard";
import { campaignWork, readCampaignWork, type CampaignWork } from "../lib/server/campaign-work";

const now = Date.parse("2026-12-19T10:00:00+00:00");
const hoursAgo = (hours: number) => new Date(now - hours * 3_600_000).toISOString();

const problems = {
  id: "problems",
  title: "Problems on your site",
  stages: [
    { id: "found", label: "Found", count: 6, owner: false },
    { id: "proposed", label: "Fix ready, waits for you", count: 2, owner: true },
    { id: "applied", label: "Done, OMA checks it", count: 1, owner: false },
    { id: "live", label: "Works on your site", count: 4, owner: false },
    { id: "confirmed", label: "Google confirmed", count: 0, owner: false },
  ],
  aside: [{ id: "accepted", label: "Left as you chose", count: 3 }],
  status: { tone: "warn", text: "1 urgent problem" },
  facts: [{ label: "Last check", at: hoursAgo(2) }, { label: "Full check", at: null }],
  records: [
    { title: "Pages without a title", detail: "Blog · 12 pages", stage: "live", at: hoursAgo(30), effect: null },
    { title: "Broken links", detail: "Whole site · 3 pages", stage: "proposed", at: null,
      effect: { tone: "wait", text: "Too early to tell" } },
    { title: "Slow home page", detail: "Home page", stage: "accepted", at: hoursAgo(50) },
    { title: "Missing image text", detail: "Shop · 40 pages", stage: "applied", at: hoursAgo(3) },
    { title: "Duplicate page", detail: "Pricing", stage: "found", at: hoursAgo(4) },
    { title: "Sixth problem", stage: "found" },
    { title: "Seventh problem", stage: "an-internal-stage" },
  ],
};
const actions = {
  id: "actions", title: "Changes OMA made",
  stages: [{ id: "planned", label: "Planned", count: 2 }, { id: "written", label: "Written", count: 1, owner: true },
    { id: "live", label: "Live", count: 3 }],
  facts: [{ label: "Weekly checks", value: 4, unit: "count" }, { label: "Cost", value: 1.25, unit: "currency" }],
  records: [{ title: "Fix the pricing answer", detail: "Pricing page", stage: "live", at: "2026-12-18T10:00:00+00:00",
    effect: { tone: "good", text: "Real gain: 3 of 10 answers before, 7 of 10 after" } }],
};
const sample = { sections: [problems, actions], updatedAt: hoursAgo(0) };

test("the summary reads as the agent wrote it, without fields it doesn't know", () => {
  const parsed = campaignWork.parse({ ...sample, store: "x", sections: [{ ...problems, path: "/srv/issues.json" }, actions] });
  assert.doesNotMatch(JSON.stringify(parsed), /store|issues\.json/);
  assert.deepEqual(parsed.sections.map(({ id }) => id), ["problems", "actions"]);
  // Optional parts may be missing or null.
  assert.ok(campaignWork.safeParse({ sections: [{ id: "a", title: "A", stages: [], aside: null, status: null, facts: null,
    records: null }], updatedAt: hoursAgo(0) }).success);
  for (const bad of [
    { ...sample, sections: [{ ...problems, status: { tone: "urgent", text: "?" } }] },
    { ...sample, sections: [{ ...problems, stages: [{ id: "found", label: "Found", count: -1 }] }] },
    { ...sample, sections: [{ ...actions, facts: [{ label: "Cost", value: 1, unit: "euros" }] }] },
    { ...sample, updatedAt: "yesterday" },
    { updatedAt: hoursAgo(0) },
  ]) assert.equal(campaignWork.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 80));
});

test("the reader gives the summary, null from an agent without it, and an error for bad data", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-work-"));
  const socket = join(directory, "workspace.sock");
  const previous = process.env.OMA_WORKSPACE_SOCKET;
  const calls: string[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: sample };
  const server = createServer((request, response) => {
    calls.push(request.url ?? "");
    response.writeHead(reply.status).end(JSON.stringify(reply.body));
  });
  const require = createRequire(import.meta.url);
  const dalPath = require.resolve("../lib/dal.ts");
  const routePath = require.resolve("../app/api/campaigns/[id]/work/route.ts");
  const previousDal = require.cache[dalPath];
  let signedIn = true;
  const dal = new Module(dalPath);
  dal.exports = { getSessionUser: async () => signedIn ? { id: "owner" } : null };
  dal.loaded = true;
  require.cache[dalPath] = dal;
  t.after(async () => {
    if (previous === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = previous;
    if (previousDal) require.cache[dalPath] = previousDal;
    else delete require.cache[dalPath];
    delete require.cache[routePath];
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  assert.deepEqual((await readCampaignWork("demo"))?.sections.map(({ title }) => title), ["Problems on your site", "Changes OMA made"]);
  assert.deepEqual(calls, ["/workspace/campaigns/demo/work"]);
  reply = { status: 404, body: { message: "Unknown workspace request." } };
  assert.equal(await readCampaignWork("demo"), null);
  reply = { status: 200, body: { sections: "none" } };
  await assert.rejects(readCampaignWork("demo"), { status: 503 });
  reply = { status: 503, body: { message: "Busy" } };
  await assert.rejects(readCampaignWork("demo"), { status: 503, message: "Busy" });

  const { GET } = require(routePath) as typeof import("../app/api/campaigns/[id]/work/route");
  const get = (id: string) => GET(new Request(`https://console.test/api/campaigns/${id}/work`), { params: Promise.resolve({ id }) });
  reply = { status: 404, body: { message: "Unknown workspace request." } };
  const older = await get("demo");
  assert.equal(older.status, 200);
  assert.equal(await older.json(), null, "an older agent: the page shows nothing for this part");
  assert.equal(older.headers.get("cache-control"), "private, no-store");
  reply = { status: 200, body: sample };
  assert.equal((await (await get("demo")).json()).sections.length, 2);
  reply = { status: 200, body: { sections: [{ id: "x" }], updatedAt: hoursAgo(0) } };
  assert.equal((await get("demo")).status, 503);
  assert.equal((await get("../x")).status, 404);
  signedIn = false;
  assert.equal((await get("demo")).status, 401);
});

function render(work: CampaignWork) {
  return renderToStaticMarkup(createElement(CampaignWorkView, { campaign: "demo", work, now }));
}

test("each section shows its stages, status, facts and latest records in plain words", () => {
  const html = render(campaignWork.parse(sample));
  assert.match(html, /What OMA did/);
  assert.match(html, /<h3[^>]*>Problems on your site<\/h3>/);
  assert.match(html, /<h3[^>]*>Changes OMA made<\/h3>/);
  // The stages in order, each with its count; the one that waits for the owner is marked.
  const stages = [...html.matchAll(/<span class="campaign-work-count">(\d+)<\/span><span class="campaign-work-stage">([^<]+)<\/span>/g)]
    .map(([, count, label]) => `${count} ${label}`);
  assert.deepEqual(stages, ["6 Found", "2 Fix ready, waits for you", "1 Done, OMA checks it", "4 Works on your site",
    "0 Google confirmed", "2 Planned", "1 Written", "3 Live"]);
  assert.match(html, /<li data-owner="">.*?Fix ready, waits for you/);
  assert.match(html, /Left as you chose <b>3<\/b>/);
  assert.match(html, /data-tone="warn"><i aria-hidden="true"><\/i>1 urgent problem/);
  assert.match(html, /Last check <b><time[^>]*>2 h ago<\/time><\/b>/);
  assert.doesNotMatch(html, /Full check/, "a check not done yet says nothing");
  assert.match(html, /Weekly checks <b>4<\/b>/);
  assert.match(html, /Cost <b>\$1\.25<\/b>/);
  // One link per section with something waiting for the owner.
  assert.equal(html.match(/href="\/approvals\?campaign=demo"[^>]*>See what waits for you/g)?.length, 2);

  // Records: five, then Show all; the stage's own label, never its id.
  assert.match(html, /Show all 7/);
  assert.match(html, /Duplicate page/);
  assert.doesNotMatch(html, /Sixth problem|Seventh problem/);
  assert.match(html, /<strong>Pages without a title<\/strong><span class="campaign-work-pill">Works on your site<\/span>/);
  assert.match(html, /<strong>Slow home page<\/strong><span class="campaign-work-pill">Left as you chose<\/span>/);
  assert.match(html, /Blog · 12 pages/);
  assert.match(html, /data-tone="wait">.*?Too early to tell/);
  assert.match(html, /<strong>Fix the pricing answer<\/strong><span class="campaign-work-pill">Live<\/span>.*?1 day ago/);
  assert.match(html, /data-tone="good">.*?Real gain: 3 of 10 answers before, 7 of 10 after/);
  assert.doesNotMatch(html, /an-internal-stage|"proposed"|accepted"/);
});

test("a section with nothing waiting has no link, and no sections says OMA has not finished work yet", () => {
  const quiet = render(campaignWork.parse({ sections: [{ ...actions, stages: [{ id: "live", label: "Live", count: 3 },
    { id: "written", label: "Written", count: 0, owner: true }], facts: undefined, records: [] }], updatedAt: hoursAgo(0) }));
  assert.doesNotMatch(quiet, /See what waits for you|Show all|campaign-work-records|campaign-work-status/);
  const none = render({ sections: [], updatedAt: hoursAgo(0) });
  assert.match(none, /OMA has not finished any work for this campaign yet\./);
  assert.doesNotMatch(none, /<h3/);
});

test("fact values read in their unit", () => {
  assert.equal(unitText(1.25, "currency"), "$1.25");
  assert.equal(unitText(3, "currency"), "$3.00");
  assert.equal(unitText(42.5, "percent"), "42.5%");
  assert.equal(unitText(1204, "count"), "1,204");
  assert.equal(unitText(5400, "seconds"), "1 h 30 min");
  assert.deepEqual([45, 600, 3600, 90_000, 172_800].map(durationText), ["45 s", "10 min", "1 h", "1 day 1 h", "2 days"]);
});

test("the first dashboard starts by itself once, only with something to draw", () => {
  const empty = { report: null, generating: false };
  const base = { view: empty, busy: false, failed: false, tried: false };
  assert.equal(firstDashboardStep({ ...base, plan: true }), "start", "a plan names the measures");
  assert.equal(firstDashboardStep({ ...base, plan: false, observations: 12 }), "start", "a connected tool saved measurements");
  assert.equal(firstDashboardStep({ ...base, observations: 3 }), "start", "no need to wait for the plan");
  assert.equal(firstDashboardStep({ ...base, plan: false, observations: 0 }), "none", "nothing to draw: the button stays");
  assert.equal(firstDashboardStep({ ...base, plan: false }), "check", "still looking at the saved measurements");
  assert.equal(firstDashboardStep({ ...base, observations: 0 }), "check", "still reading the plan");
  assert.equal(firstDashboardStep({ ...base, view: undefined, plan: true }), "none", "the dashboard read hasn't loaded");
  const report = { source: "", generatedAt: 1 };
  assert.equal(firstDashboardStep({ ...base, view: { report, generating: false }, plan: true }), "none", "one is saved");
  assert.equal(firstDashboardStep({ ...base, view: { report: null, generating: true }, plan: true }), "none", "one is on its way");
  assert.equal(firstDashboardStep({ ...base, busy: true, plan: true }), "none");
  assert.equal(firstDashboardStep({ ...base, tried: true, plan: true }), "none", "once per visit");
  assert.equal(firstDashboardStep({ ...base, failed: true, plan: true }), "none", "a failed start shows its error and the button");
});
