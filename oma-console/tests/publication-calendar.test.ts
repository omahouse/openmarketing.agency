/** Reads the workspace publication calendar and moves a draft's release time. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { boardStatus } from "../app/(console)/(workspace)/calendar/calendar-board";
import {
  miniMonth, modeParam, monthGrid, monthParam, shiftMonth, shiftWeek, weekGrid, weekOfMonth, weekParam,
} from "../app/(console)/(workspace)/calendar/calendar-range";
import { changeCampaignPublicationSchedule, loadPublicationCalendar, updatePlannedPost } from "../lib/server/agent-publications";

test("the week view shows seven days from the picked day and reads a day either side", () => {
  // 2035-01-10 is a Wednesday: picking it shows Wednesday the 10th to Tuesday the 16th.
  assert.equal(weekParam("2035-01-10", undefined, "2035-03-04"), "2035-01-10");
  assert.deepEqual([weekGrid("2035-01-10").days[0], weekGrid("2035-01-10").days[6]], ["2035-01-10", "2035-01-16"]);
  assert.equal(weekParam(undefined, "2035-02", "2035-03-04"), "2035-02-01");
  // With nothing picked, it is the week of today, from its Monday.
  // A day that doesn't exist falls back to today's week; 2035-03-04 is a Sunday.
  assert.equal(weekParam("2035-02-31", undefined, "2035-03-04"), "2035-02-26");
  assert.equal(weekParam(undefined, undefined, "2035-03-04"), "2035-02-26");
  assert.equal(shiftWeek("2035-01-08", 1), "2035-01-15");
  assert.equal(shiftWeek("2035-01-01", -1), "2034-12-25");
  const grid = weekGrid("2035-01-08");
  assert.deepEqual([grid.days[0], grid.days[6]], ["2035-01-08", "2035-01-14"]);
  assert.equal(grid.start, "2035-01-07T00:00:00.000Z");
  assert.equal(grid.end, "2035-01-16T00:00:00.000Z");
});

test("the mini month runs whole Monday-first weeks from the one holding the 1st", () => {
  const weeks = miniMonth("2035-02");
  assert.equal(weeks[0][0], "2035-01-29");
  assert.equal(weeks.at(-1)?.at(-1), "2035-03-04");
  assert.ok(weeks.every((week) => week.length === 7));
});

test("the month view shows its whole weeks and reads a day either side", () => {
  const grid = monthGrid("2035-02");
  assert.deepEqual([grid.weeks[0][0], grid.weeks.at(-1)?.[6], grid.weeks.length], ["2035-01-29", "2035-03-04", 5]);
  assert.equal(grid.start, "2035-01-28T00:00:00.000Z");
  assert.equal(grid.end, "2035-03-06T00:00:00.000Z");
  assert.deepEqual([modeParam("month"), modeParam("week"), modeParam(undefined), modeParam("year")], ["month", "week", "week", "week"]);
  assert.equal(shiftMonth("2035-01", -1), "2034-12");
  assert.equal(shiftMonth("2035-12", 1), "2036-01");
  assert.equal(monthParam("2035-13", new Date("2035-03-04T00:00:00Z")), "2035-03");
  // Going from a month to its week: today's own week when the month holds today, else the month's first days.
  assert.equal(weekOfMonth("2035-03", "2035-03-14"), "2035-03-12");
  assert.equal(weekOfMonth("2035-04", "2035-03-14"), "2035-04-01");
});

test("loads calendar publications and reschedules a draft", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-calendar-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const id = "a".repeat(32);
  const base = {
    campaign_id: "demo", campaign_name: "Demo", revision: 1, kind: "post", platform: "x", task_id: null,
    account: { id: "acct", name: "Demo brand" }, title: null, excerpt: "Hello", media_count: 0, approval_source: null,
    url: null, error: null, schedule_version: 1, schedule_editable: true, created_at: "t", updated_at: "t",
  };
  const calls: Array<{ method?: string; path?: string; body?: unknown }> = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    calls.push({ method: request.method, path: request.url, ...(body && { body: JSON.parse(body) }) });
    if (request.method === "GET") {
      response.end(JSON.stringify({ start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [
        { ...base, id, status: "pending_approval", scheduled_at: "2035-01-10T03:45:00+00:00",
          calendar_at: "2035-01-10T03:45:00+00:00", calendar_basis: "scheduled" },
        { ...base, id: "b".repeat(32), status: "draft", platform: null, account: null, scheduled_at: null,
          calendar_at: null, calendar_basis: "unscheduled" },
        { ...base, id: "c".repeat(32), status: "published", url: "https://x.com/demo/1", approval_source: "human",
          scheduled_at: null, calendar_at: "2035-01-02T10:00:00.123456+00:00", calendar_basis: "published" },
        { ...base, id: "d".repeat(32), status: "published", kind: "directory-listing", platform: "verifiedtools-info",
          url: "https://www.verifiedtools.info/preview/244c", scheduled_at: null, calendar_at: "2035-01-02T09:10:00+00:00",
          calendar_basis: "published", listing_state: "sent" },
        { ...base, id: "not-an-id" },
      ], planned_posts: [{ campaign_id: "demo", campaign_name: "Demo", id: "e".repeat(32), version: 3, kind: "post",
        platform: "linkedin", account: null, topic: null, go_live_at: "2035-01-12T03:45:00+00:00", plan_at: "2035-01-11T03:45:00+00:00" }] }));
      return;
    }
    const payload = JSON.parse(body);
    if (request.url?.endsWith("/update")) {
      response.end(JSON.stringify({ id: "e".repeat(32), version: payload.version + 1, go_live_at: payload.go_live_at,
        plan_at: "2035-01-12T10:00:00+00:00", platform: "linkedin", topic: null }));
      return;
    }
    response.end(JSON.stringify({ id: "b".repeat(32), revision: 1, status: "draft", scheduled_at: payload.scheduled_at,
      schedule_version: payload.schedule_version + 1, kind: "post", content: { text: "Hello" } }));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  const calendar = await loadPublicationCalendar({ start: "2034-12-29T00:00:00.000Z", end: "2035-02-11T00:00:00.000Z", campaign: "demo" });
  assert.equal(calendar.skipped, 1);
  const [scheduled, draft, published] = calendar.publications;
  assert.equal(scheduled.at, "2035-01-10T03:45:00+00:00");
  assert.equal(scheduled.account, "Demo brand");
  assert.equal(draft.basis, "unscheduled");
  assert.equal(draft.platform, "");
  assert.equal(published.url, "https://x.com/demo/1");
  // A directory listing that went out says it is only sent until a check finds it live; a post says nothing of it.
  assert.equal(calendar.publications[3].listingState, "sent");
  assert.equal("listingState" in published, false);
  assert.equal(calls[0].path, "/workspace/calendar?start=2034-12-29T00%3A00%3A00.000Z&end=2035-02-11T00%3A00%3A00.000Z&campaign=demo");
  await assert.rejects(loadPublicationCalendar({ start: "yesterday", end: "today" }), /valid calendar range/);

  // A planned post comes apart from the publications and shows as Planning, with the time the owner can move.
  const [planned] = calendar.planned ?? [];
  assert.equal(calendar.publications.some(({ id }) => id === planned.id), false);
  assert.equal(boardStatus(planned), "planning");
  assert.deepEqual([planned.at, planned.scheduleVersion, planned.scheduleEditable], ["2035-01-12T03:45:00+00:00", 3, true]);
  assert.equal((await updatePlannedPost("demo", planned.id, 3, { go_live_at: "2035-01-13T10:00:00Z" })).version, 4);
  assert.deepEqual(calls.at(-1), { method: "POST", path: `/workspace/campaigns/demo/planned-posts/${planned.id}/update`,
    body: { version: 3, go_live_at: "2035-01-13T10:00:00Z" } });
  await assert.rejects(updatePlannedPost("demo", planned.id, 3, { go_live_at: "tomorrow" }), /valid time/);

  const moved = await changeCampaignPublicationSchedule("demo", "b".repeat(32),
    { revision: 1, schedule_version: 1, status: "draft", scheduled_at: "2035-01-20T10:00:00Z" });
  assert.equal(moved.schedule_version, 2);
  assert.deepEqual(calls.at(-1), { method: "POST", path: `/workspace/campaigns/demo/publications/${"b".repeat(32)}/schedule`,
    body: { revision: 1, schedule_version: 1, status: "draft", scheduled_at: "2035-01-20T10:00:00Z" } });
  await assert.rejects(changeCampaignPublicationSchedule("demo", "b".repeat(32),
    { revision: 1, schedule_version: 1, status: "published", scheduled_at: "2035-01-20T10:00:00Z" }), /valid release time/);
});
