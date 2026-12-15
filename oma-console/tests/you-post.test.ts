/** Verifies "you post" drafts: the owner posts them from their own account, so after approval Approvals shows the steps
 * to post it, "I posted it" and two skips, and OMA never says it posts them. */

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

import { approveLabel, approvedLine, headLine, queueRows, readyToPost, rowTimes } from "../app/(console)/(workspace)/approvals/queue";
import { postByLine } from "../app/(console)/(workspace)/approvals/you-post";
import { deleteCampaignPublication, listCampaignPublications, markCampaignPublicationPosted, type CampaignPublication } from "../lib/server/agent-publications";

const require = createRequire(import.meta.url);
const clock: number | null = Date.parse("2035-01-01T10:00:00Z");
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}) },
  "../app/actions/tasks.ts": { answerBlockedTask: async () => ({}) },
  "../app/actions/chat.ts": { sendChatMessage: async () => ({ ok: true }) },
  "../components/use-now.ts": { useNow: () => clock },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { ApprovalQueue } = require("../app/(console)/(workspace)/approvals/approval-queue.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/approval-queue");

function render(element: ReactElement) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
}

const answer = (status: CampaignPublication["status"], extra: Partial<CampaignPublication> = {}): CampaignPublication => ({
  id: "p1", revision: 1, status, platform: "reddit", kind: "reply", delivery: "person", postBy: "2035-01-01T14:00:00+00:00",
  awaitingPublisher: false, createdAt: "2035-01-01T09:00:00+00:00",
  account: { id: "", displayName: "", handle: "", avatar: "" }, accountChoice: null, accountOptions: [],
  content: { text: "At your size you don’t need a full suite. Slotbox does this (full disclosure, it’s mine).", media: [] },
  target: { providerId: "t3_1abc", url: "https://www.reddit.com/r/consulting/comments/1abc/decks/", text: "Two of us, weekly client decks. What do you use?",
    author: "jane_k", authorName: "", handle: "jane_k", avatar: "", title: "AI apps for client decks?", community: "r/consulting",
    postedAt: "2035-01-01T08:00:00+00:00", stats: {}, parent: null },
  approval: null, result: null, answers: "post", rationale: "", checks: [], author: "demo__writer",
  scheduledAt: "2035-01-01T09:00:00+00:00", scheduleVersion: 1, scheduleEditable: false, scheduledHold: false, canPostNow: false, ...extra,
});
const groups = (...items: CampaignPublication[]) => [{ id: "demo", name: "Buying intent", skipped: 0, items }];

test("an approved \"you post\" draft waits in To approve with the steps to post it", () => {
  const ready = answer("approved");
  assert.equal(readyToPost(ready), true);
  assert.equal(readyToPost(answer("pending_approval")), false);
  assert.equal(readyToPost({ ...ready, delivery: undefined }), false, "OMA posts the rest");
  const { drafts } = queueRows(groups(ready), []);
  assert.equal(drafts.length, 1);
  const times = rowTimes(drafts[0], clock!);
  assert.equal(times.short, "4 h left");
  assert.match(times.long, /^post it .+ at the latest$/);

  const html = render(createElement(ApprovalQueue, { groups: groups(ready, { ...answer("pending_approval"), id: "p2" }),
    initial: { campaignId: "demo", publicationId: "p1" } }));
  assert.match(html, /<p>1 draft to approve and 1 to post yourself\. Nothing goes out without you\.<\/p>/);
  assert.match(html, /href="https:\/\/www\.reddit\.com\/r\/consulting\/comments\/1abc\/decks\/" target="_blank" rel="noreferrer">Open the thread/);
  assert.match(html, />Copy the text<\/button>/);
  assert.match(html, />I posted it<\/button>/);
  assert.match(html, />Skip: not a good fit<\/button>[^]*>Skip: no time<\/button>/);
  assert.match(html, /Click the text to correct it/, "the words can still be corrected before posting");
  assert.doesNotMatch(html, /The publisher (posts|is sending)|Goes out/, "OMA never says it posts it");
  assert.match(html, /<strong[^>]*>You<\/strong>|>You</, "it goes out as the owner");
});

test("before approval it says the owner posts it, and Approve is just Approve", () => {
  const pending = answer("pending_approval");
  assert.equal(approveLabel(pending, clock!), "Approve");
  assert.equal(approvedLine(pending, clock!), "Approved. Post it from your account, then tap “I posted it”.");
  const html = render(createElement(ApprovalQueue, { groups: groups(pending), initial: { campaignId: "demo", publicationId: "p1" } }));
  assert.match(html, /You post this one from your own account once you approve it\. OMA doesn’t post it\./);
  assert.match(html, /class="cb pri q-cush"><svg[^]*?<\/svg>Approve<\/button>/);
  assert.match(html, />Reject<\/button>/);
  assert.doesNotMatch(html, />I posted it</);
});

test("a late one says so, and a posted one leaves the queue", () => {
  assert.equal(postByLine(answer("approved"), Date.parse("2035-01-01T15:00:00Z")),
    "It’s late: the thread may have gone cold. Post it anyway, or skip it.");
  const posted = answer("published", { result: { providerId: "", url: "", publishedAt: "2035-01-01T11:00:00+00:00", postedByPerson: true } });
  assert.equal(queueRows(groups(posted), []).drafts.length, 0);
  assert.equal(headLine(0, 0, 2), "2 to post yourself. Nothing goes out without you.");
  assert.equal(headLine(3, 1, 2), "3 drafts to approve, 2 to post yourself and 1 blocker. Nothing goes out without you.");
});

test("reads \"you post\" drafts with no account, sends I posted it with its link, and a skip with its reason", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-you-post-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const id = "a".repeat(32);
  const draft = {
    id, revision: 1, approval: null, result: null, task_id: null, created_at: "2035-01-01T09:00:00+00:00", updated_at: "test",
    status: "approved", platform: "reddit", kind: "reply", delivery: "person", post_by: "2035-01-01T14:00:00+00:00",
    content: { text: "Exact text" }, target: { id: "t3_1abc", url: "https://www.reddit.com/r/consulting/comments/1abc/x/" },
    scheduled_at: "2035-01-01T09:00:00+00:00", schedule_version: 1,
  };
  const calls: Array<{ path?: string; body?: Record<string, unknown> }> = [];
  const server = createServer(async (request, response) => {
    if (request.method === "GET") {
      response.end(JSON.stringify({ campaign_id: "demo", mode: "approve", next_cursor: null, publications: [draft, {
        ...draft, id: "b".repeat(32), status: "published",
        result: { posted_by: "person", by: "user", url: "https://www.reddit.com/r/consulting/comments/1abc/x/k1/", published_at: "2035-01-01T11:00:00+00:00" },
      }] }));
      return;
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const payload = JSON.parse(body);
    calls.push({ path: request.url, body: payload });
    if (request.url?.endsWith("/delete")) {
      response.end(JSON.stringify({ id: request.url.split("/").at(-2), revision: payload.revision, deleted: true }));
      return;
    }
    response.end(JSON.stringify({ ...draft, status: "published",
      result: { posted_by: "person", by: payload.approver, ...(payload.url && { url: payload.url }), published_at: "2035-01-01T11:00:00+00:00" } }));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  const page = await listCampaignPublications("demo", 5);
  assert.equal(page.skipped, 0, "no connected account is needed when the owner posts it");
  const [ready, posted] = page.publications;
  assert.equal(ready.delivery, "person");
  assert.equal(ready.postBy, "2035-01-01T14:00:00+00:00");
  assert.deepEqual(posted.result, { providerId: "", url: "https://www.reddit.com/r/consulting/comments/1abc/x/k1/",
    publishedAt: "2035-01-01T11:00:00+00:00", postedByPerson: true });

  const done = await markCampaignPublicationPosted("demo", id, { revision: 1, approver: "user", url: " https://www.reddit.com/r/consulting/comments/1abc/x/k2/ " });
  assert.equal(done.status, "published");
  assert.deepEqual(calls.at(-1), { path: `/workspace/campaigns/demo/publications/${id}/posted`,
    body: { revision: 1, approver: "user", url: "https://www.reddit.com/r/consulting/comments/1abc/x/k2/" } });
  await markCampaignPublicationPosted("demo", id, { revision: 1, approver: "user" });
  assert.deepEqual(calls.at(-1)?.body, { revision: 1, approver: "user" }, "the link is optional");
  await assert.rejects(markCampaignPublicationPosted("demo", id, { revision: 1, approver: "user", url: "javascript:alert(1)" }), /starts with https/);

  await deleteCampaignPublication("demo", id, { revision: 1, approver: "user", reason: "Skip: no time" });
  assert.deepEqual(calls.at(-1), { path: `/workspace/campaigns/demo/publications/${id}/delete`,
    body: { revision: 1, approver: "user", reason: "Skip: no time" } });
});
