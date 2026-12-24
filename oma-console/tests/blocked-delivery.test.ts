/** A delivery the publisher couldn't finish stays with its owner (its card is Blocked), who tries it again now or at a
 * time, or drops it; and an approved delivery says where it stands: Queued, Held, Going out or Blocked, exactly as
 * oma-agent reads it from the publisher's card. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { heldOnReviewer, scheduleExpired } from "../app/(console)/(workspace)/approvals/queue";
import { deliveryLabels, deliveryStatus } from "../lib/delivery-state";
import {
  approveCampaignPublication, dropCampaignPublication, listCampaignPublications, loadPublicationCalendar,
  retryCampaignPublication,
} from "../lib/server/agent-publications";
import { WorkspaceRequestError } from "../lib/server/agent-workspace";

const id = "a".repeat(32);
const digest = "d".repeat(64);
const now = Date.parse("2035-01-01T00:00:00Z");

test("each delivery state has its label and line", () => {
  assert.deepEqual(Object.values(deliveryLabels), ["Queued", "Held", "Going out", "Blocked"]);
  const held = deliveryStatus({ state: "held", at: "2035-01-01T09:00:00Z", wait: { waits: 1, reason: "Reddit rate limit" } },
    () => "9:00 AM");
  assert.deepEqual(held, { label: "Held until 9:00 AM", detail: "Reddit rate limit (wait 1 of 3)" });
  assert.match(deliveryStatus({ state: "blocked", at: null, error: "Sign-in needed." }, String).detail,
    /^Sign-in needed\. Try it again now or at a time you pick, or drop it\.$/);
});

test("a draft can't be approved as it is once its time is more than 15 minutes past", () => {
  const draft = { status: "pending_approval", scheduledAt: "2035-01-01T00:00:00Z" } as Parameters<typeof scheduleExpired>[0];
  assert.equal(scheduleExpired(draft, now + 14 * 60_000), false);
  assert.equal(scheduleExpired(draft, now + 16 * 60_000), true);
  assert.equal(scheduleExpired({ ...draft, scheduledAt: null }, now + 86_400_000), false, "no time: it goes when approved");
  assert.equal(scheduleExpired({ ...draft, delivery: "person" }, now + 86_400_000), false, "the owner posts it");
  for (const kind of ["pull-request", "directory-listing", "product-launch"] as const) {
    assert.equal(scheduleExpired({ ...draft, kind }, now + 86_400_000), false, `a ${kind} has no time to miss`);
  }
});

test("lists a blocked delivery as held on its owner, retries it at a time and drops another", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-blocked-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const calls: Array<{ method?: string; path?: string; body?: Record<string, unknown> }> = [];
  // Approved, with its last try's error; its card is blocked, so oma-agent says blocked and why.
  const blocked = {
    id, revision: 1, status: "approved", kind: "post", platform: "x", task_id: "t_1", account: { id: "acct" },
    content: { text: "Hello" }, created_at: "t", updated_at: "t", scheduled_at: "2034-12-31T00:00:00Z", schedule_version: 1,
    approval: { revision: 1, by: "owner", at: "t", source: "human" },
    result: { error: "Messaging window closed.", next_step: "manual" }, result_digest: digest,
    delivery_state: "blocked", blocked_reason: "Messaging window closed.",
  };
  // The card, not the status or the time, says where it stands: a past release time still held by its card is held.
  const held = { ...blocked, id: "b".repeat(32), task_id: "t_2", result: null, result_digest: undefined, blocked_reason: undefined,
    delivery_state: "held" };
  const closed = { ...held, id: "c".repeat(32), task_id: "t_3", delivery_state: undefined };
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    calls.push({ method: request.method, path: request.url, ...(body && { body: JSON.parse(body) }) });
    if (request.url?.includes("/approve")) {
      response.statusCode = 409;
      response.end(JSON.stringify({ message: "It was scheduled for 2035-01-01 00:00 UTC, and that time has passed. "
        + "Choose a new time, or post it now.", code: "schedule_expired" }));
      return;
    }
    if (request.method === "GET" && request.url?.includes("/calendar")) {
      response.end(JSON.stringify({ start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [{
        campaign_id: "demo", campaign_name: "Demo", ...blocked, account: { id: "acct", name: "Brand" }, title: null,
        excerpt: "Hello", media_count: 0, approval_source: "human", url: null, error: "Messaging window closed.",
        next_step: "manual", schedule_editable: false, calendar_at: null, calendar_basis: "blocked",
      }] }));
      return;
    }
    if (request.method === "GET") {
      response.end(JSON.stringify({ campaign_id: "demo", mode: "approve", publications: [blocked, held, closed] }));
      return;
    }
    const retried = request.url?.endsWith("/retry");
    // Both act on the same card and revision.
    response.end(JSON.stringify({ ...blocked, status: retried ? "approved" : "failed",
      result: retried ? null : { ...blocked.result, dropped_by: "owner" }, result_digest: undefined, delivery_state: undefined,
      blocked_reason: undefined, scheduled_at: retried ? "2035-01-02T03:45:00+00:00" : blocked.scheduled_at }));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  const { publications: [item, waiting, done] } = await listCampaignPublications("demo");
  assert.equal(item.deliveryState, "blocked");
  assert.deepEqual(item.blocked, { error: "Messaging window closed.", nextStep: "manual", digest });
  assert.equal(heldOnReviewer(item), true, "Needs you lists it until the owner acts");
  assert.equal(waiting.deliveryState, "held");
  assert.equal(waiting.blocked, undefined);
  assert.equal(done.deliveryState, undefined, "no card state, no delivery state");

  const calendar = await loadPublicationCalendar({ start: "2035-01-01T00:00:00Z", end: "2035-02-01T00:00:00Z" });
  const [entry] = calendar.publications;
  assert.equal(entry.basis, "blocked");
  assert.equal(entry.deliveryState && deliveryLabels[entry.deliveryState], "Blocked");
  assert.equal(entry.blocked?.digest, digest);

  const again = await retryCampaignPublication("demo", id, { revision: 1, approver: "owner", result_digest: digest,
    scheduled_at: "2035-01-02T09:30:00+05:45" });
  assert.equal(again.revision, 1);
  // The owner's answer about a directory's mail goes with the retry; nothing but their two answers does.
  await retryCampaignPublication("demo", id, { revision: 1, approver: "owner", result_digest: digest, mail: "open" });
  assert.deepEqual(calls.pop()?.body, { revision: 1, approver: "owner", result_digest: digest, mail: "open" });
  await assert.rejects(retryCampaignPublication("demo", id, { revision: 1, approver: "owner", result_digest: digest, mail: "trust" }),
    (error: unknown) => error instanceof WorkspaceRequestError && error.status === 422);
  await dropCampaignPublication("demo", id, { revision: 1, approver: "owner", result_digest: digest });
  // A delivery card that asks the owner is dropped by its open question: "Don't publish it".
  await dropCampaignPublication("demo", id, { revision: 1, approver: "owner", block_event: 12 });
  const posted = calls.filter(({ method }) => method === "POST");
  assert.deepEqual(posted.map(({ path }) => path), [`/workspace/campaigns/demo/publications/${id}/retry`,
    `/workspace/campaigns/demo/publications/${id}/drop`, `/workspace/campaigns/demo/publications/${id}/drop`]);
  assert.deepEqual(posted[0].body, { revision: 1, approver: "owner", result_digest: digest, scheduled_at: "2035-01-02T09:30:00+05:45" });
  assert.deepEqual(posted[1].body, { revision: 1, approver: "owner", result_digest: digest });
  assert.deepEqual(posted[2].body, { revision: 1, approver: "owner", block_event: 12 });
  for (const named of [{ result_digest: digest, block_event: 12 }, { block_event: -1 }, {}]) {
    await assert.rejects(dropCampaignPublication("demo", id, { revision: 1, approver: "owner", ...named }),
      (error: unknown) => error instanceof WorkspaceRequestError && error.status === 422, "one way to name it, and a real one");
  }
  await assert.rejects(retryCampaignPublication("demo", id, { revision: 1, approver: "owner", result_digest: "stale" }),
    (error: unknown) => error instanceof WorkspaceRequestError && error.status === 422);

  // An expired release time is refused with a code the Approvals card acts on.
  await assert.rejects(approveCampaignPublication("demo", id, { revision: 1, approver: "owner", schedule_version: 1 }),
    (error: unknown) => error instanceof WorkspaceRequestError && error.status === 409 && error.code === "schedule_expired"
      && /has passed/.test(error.message));
});
