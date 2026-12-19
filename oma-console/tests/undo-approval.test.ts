/** Undo approval: an approved delivery that hasn't gone out shows an "Undo approval" button in Approvals and the
 * calendar, which sends the exact revision and release-time version; oma-agent's refusal is shown as it says it. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { canUnapprove, unapproveFields } from "../app/(console)/(workspace)/approvals/queue";
import { listCampaignPublications, loadPublicationCalendar, unapproveCampaignPublication } from "../lib/server/agent-publications";
import { WorkspaceRequestError } from "../lib/server/agent-workspace";

// The pages' server actions need a request, and these tests render without one.
const require = createRequire(import.meta.url);
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) },
  "../app/actions/tasks.ts": { answerBlockedTask: async () => ({}) },
  "../app/actions/chat.ts": { sendChatMessage: async () => ({ ok: true }) },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { ApprovalQueue } = require("../app/(console)/(workspace)/approvals/approval-queue.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/approval-queue");
const { CalendarPopover } = require("../app/(console)/(workspace)/calendar/calendar-popover.tsx") as
  typeof import("../app/(console)/(workspace)/calendar/calendar-popover");

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider,
  { value: router as never }, element));

const id = "a".repeat(32);
const queued = {
  id, revision: 2, status: "approved", kind: "post", platform: "x", task_id: "t_1", account: { id: "acct" },
  content: { text: "Hello" }, created_at: "2035-01-01T00:00:00Z", updated_at: "2035-01-01T00:00:00Z",
  scheduled_at: "2035-01-02T09:00:00Z", schedule_version: 3, approval: { revision: 2, by: "owner", at: "t", source: "human" },
  result: null, delivery_state: "held",
};

test("only a person's approval of what hasn't gone out can be undone", () => {
  assert.equal(canUnapprove({ status: "approved", human: true, deliveryState: "held" }), true);
  assert.equal(canUnapprove({ status: "approved", human: true, deliveryState: "blocked" }), true);
  assert.equal(canUnapprove({ status: "approved", human: true }), true, "no card yet");
  assert.equal(canUnapprove({ status: "approved", human: true, deliveryState: "going_out" }), false);
  assert.equal(canUnapprove({ status: "approved", human: false, deliveryState: "queued" }), false, "OMA approved it");
  assert.equal(canUnapprove({ status: "approved", human: true, delivery: "person" }), false, "the owner posts it");
  assert.equal(canUnapprove({ status: "publishing", human: true }), false);
  assert.equal(canUnapprove({ status: "published", human: true }), false);
  assert.deepEqual(unapproveFields(2, 3), { operation: "unapprove", revision: "2", schedule_version: "3" });
});

test("Approvals and the calendar offer Undo approval, which posts the revision and version", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-unapprove-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const calls: Array<{ method?: string; path?: string; body?: Record<string, unknown> }> = [];
  let refuse = false;
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    calls.push({ method: request.method, path: request.url, ...(body && { body: JSON.parse(body) }) });
    if (request.method === "GET" && request.url?.includes("/calendar")) {
      response.end(JSON.stringify({ start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [{
        campaign_id: "demo", campaign_name: "Demo", ...queued, account: { id: "acct", name: "Brand" }, title: null,
        excerpt: "Hello", media_count: 0, approval_source: "human", url: null, error: null, schedule_editable: false,
        calendar_at: queued.scheduled_at, calendar_basis: "scheduled",
      }, { campaign_id: "demo", campaign_name: "Demo", ...queued, id: "b".repeat(32), delivery_state: "going_out",
        account: null, title: null, excerpt: "Sending", media_count: 0, approval_source: "human", url: null, error: null,
        schedule_editable: false, calendar_at: queued.scheduled_at, calendar_basis: "scheduled" }] }));
      return;
    }
    if (request.method === "GET") {
      response.end(JSON.stringify({ campaign_id: "demo", mode: "approve", publications: [queued] }));
      return;
    }
    if (refuse) {
      response.statusCode = 409;
      response.end(JSON.stringify({ message: "This publication is already going out, so its approval can't be undone." }));
      return;
    }
    response.end(JSON.stringify({ ...queued, status: "pending_approval", approval: null, task_id: null, delivery_state: undefined }));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  const { publications: [item] } = await listCampaignPublications("demo");
  const html = render(createElement(ApprovalQueue, { groups: [{ id: "demo", name: "Demo", skipped: 0, items: [item] }],
    initial: { campaignId: "demo", publicationId: id } }));
  assert.match(html, /<button type="button" class="cb wh q-cush"><svg[^]*?<\/svg>Undo approval<\/button>/);

  const calendar = await loadPublicationCalendar({ start: "2035-01-01T00:00:00Z", end: "2035-02-01T00:00:00Z" });
  const formats = { time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }),
    monthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) };
  const [held, sending] = calendar.publications;
  assert.match(render(createElement(CalendarPopover, { item: held, zone: "UTC", formats, anchor: null, onClose() {} })), />Undo approval</);
  assert.doesNotMatch(render(createElement(CalendarPopover, { item: sending, zone: "UTC", formats, anchor: null, onClose() {} })),
    />Undo approval</, "it is already going out");

  const undone = await unapproveCampaignPublication("demo", id, { revision: 2, schedule_version: 3, approver: "owner" });
  assert.equal(undone.status, "pending_approval");
  const [posted] = calls.filter(({ method }) => method === "POST");
  assert.deepEqual(posted, { method: "POST", path: `/workspace/campaigns/demo/publications/${id}/unapprove`,
    body: { revision: 2, schedule_version: 3, approver: "owner" } });
  refuse = true;
  await assert.rejects(unapproveCampaignPublication("demo", id, { revision: 2, schedule_version: 3, approver: "owner" }),
    (error: unknown) => error instanceof WorkspaceRequestError && error.status === 409 && /already going out/.test(error.message));
  await assert.rejects(unapproveCampaignPublication("demo", id, { revision: 2, approver: "owner" }),
    (error: unknown) => error instanceof WorkspaceRequestError && error.status === 422, "a stale-click check needs the version");
});
