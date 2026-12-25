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
import { comingUp, missedTime, publicationIssues } from "../lib/campaign-overview";
import { comingUp as comingUpInChat, type ReplyData } from "../lib/reply-blocks";
import type { CalendarPublication } from "../lib/server/agent-publications";
import { deleteCampaignPublication, listCampaignPublications, markCampaignPublicationPosted, type CampaignPublication } from "../lib/server/agent-publications";

const require = createRequire(import.meta.url);
const clock: number | null = Date.parse("2035-01-01T10:00:00Z");
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/post-media.ts": { postFilesAction: async () => ({}), addPostFileAction: async () => ({}), linkPostFileAction: async () => ({}) },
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
const { CalendarPopover, statusLabel } = require("../app/(console)/(workspace)/calendar/calendar-popover.tsx") as
  typeof import("../app/(console)/(workspace)/calendar/calendar-popover");
const { DraftEditor } = require("../components/draft-editor.tsx") as typeof import("../components/draft-editor");
const { CampaignOverviewPanel } = require("../components/campaign-overview.tsx") as typeof import("../components/campaign-overview");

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
  assert.match(html, /<article class="apx-reply" data-selected="true"[^>]*>[^]*?>Open<\/button>/, "approved, it waits for the owner, not a yes");
  assert.match(html, /href="https:\/\/www\.reddit\.com\/r\/consulting\/comments\/1abc\/decks\/" target="_blank" rel="noreferrer">Open the thread/);
  assert.match(html, />Copy the text<\/button>/);
  assert.match(html, />I posted it<\/button>/);
  assert.match(html, />Skip: not a good fit<\/button>[^]*>Skip: no time<\/button>/);
  assert.match(html, /href="\/campaigns\/demo\/drafts\/p1\?from=approvals"><svg[^]*?<\/svg>Edit<\/a>/, "the words can still be corrected before posting, on the edit page");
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
  assert.match(html, /<div class="ap-acts">[^]*?<svg[^]*?<\/svg>Skip<\/button><\/div>/);
  assert.doesNotMatch(html, />I posted it</);
});

test("a profile change with no post-by time says it is late a day after its approval", () => {
  const profile = answer("approved", { kind: "profile-update", postBy: undefined,
    approval: { approvedBy: "operator", approvedAt: "2035-01-01T10:00:00+00:00", source: "human" } });
  assert.equal(postByLine(profile, Date.parse("2035-01-02T09:00:00Z")), "");
  assert.match(postByLine(profile, Date.parse("2035-01-04T12:00:00Z")), /^It’s late: this was due on .+\. Do it now\.$/);
  assert.equal(postByLine({ ...profile, status: "pending_approval" }, Date.parse("2035-01-04T12:00:00Z")), "");
});

test("a late one says so, and a posted one leaves the queue", () => {
  assert.equal(postByLine(answer("approved"), Date.parse("2035-01-01T15:00:00Z")),
    "It’s late: the thread may have gone cold. Post it anyway, or skip it.");
  const posted = answer("published", { result: { providerId: "", url: "", publishedAt: "2035-01-01T11:00:00+00:00", postedByPerson: true } });
  assert.equal(queueRows(groups(posted), []).drafts.length, 0);
  assert.equal(headLine(0, 0, 2), "2 to post yourself. Nothing goes out without you.");
  assert.equal(headLine(3, 1, 2), "3 drafts to approve, 2 to post yourself and 1 thing that needs you. Nothing goes out without you.");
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

test("the campaign page never says OMA sends it, and counts an approved one as waiting for the owner", () => {
  const pending = answer("pending_approval", { scheduledAt: "2035-01-01T08:00:00+00:00" });
  assert.equal(missedTime(pending, clock!), null, "OMA never sends it, so its time can't pass");
  assert.deepEqual(comingUp([answer("approved", { scheduledAt: "2035-01-01T12:00:00+00:00" })], [], {}, new Date(clock!)), [],
    "nothing in Coming up goes out on its own");
  const [ready] = publicationIssues([answer("approved")]);
  assert.equal(ready.title, "Reply in r/consulting is ready for you to post");
  assert.equal(ready.detail, "Approved. Post it from your account, then tap “I posted it”.");
  assert.equal(ready.action, "Post it yourself");

  const card = render(createElement(CampaignOverviewPanel, {
    campaignId: "demo", publications: [pending], missingTools: [], agents: {}, update: async () => ({}), blockers: { items: [], more: 0 },
    running: false,
  }));
  assert.match(card, /class="apx-ink">Approve<\/button>/, "the same card as in Approvals");
  assert.doesNotMatch(card, /goes out|was due|Approve and|Pick a new time/i);
});

test("on the campaign page, a draft OMA sends whose time passed says so, and Approve opens it to post now", () => {
  const late = answer("pending_approval", { delivery: undefined, scheduledAt: "2035-01-01T08:00:00+00:00" });
  const card = render(createElement(CampaignOverviewPanel, {
    campaignId: "demo", publications: [late], missingTools: [], agents: {}, update: async () => ({}), blockers: { items: [], more: 0 },
    running: false,
  }));
  assert.match(card, /Was due/);
  // A plain approval would be refused once the time passed (schedule_expired): the card opens it, where Post now is.
  assert.match(card, /<button type="button" class="apx-ink">Approve<\/button>/);
  assert.doesNotMatch(card, /name="operation" value="approve"/);
});

test("the chat's Goes out lists leave out what the owner posts", () => {
  const at = "2035-01-01T15:00:00+00:00";
  const row = { campaignId: "demo", campaignName: "Buying intent", status: "approved" as const, platform: "reddit", title: "Reply", at, url: null };
  const data: ReplyData = { campaigns: [], tasks: [], unreadCampaigns: [], incomplete: false,
    publications: [{ ...row, id: "ours" }, { ...row, id: "mine", person: true }] };
  assert.deepEqual(comingUpInChat(data, "today", new Date(clock!)).map(({ id }) => id), ["ours"]);
});

test("the calendar shows who posts it, never a release time OMA keeps", () => {
  const item: CalendarPublication = {
    campaignId: "demo", campaignName: "Buying intent", id: "p1", revision: 1, status: "approved", kind: "reply", platform: "reddit",
    account: "", title: "", excerpt: "At your size you don’t need a full suite.", mediaCount: 0, approvalSource: "human", url: "", error: "",
    scheduledAt: "2035-01-01T09:00:00+00:00", scheduleVersion: 1, scheduleEditable: true, at: "2035-01-01T09:00:00+00:00",
    basis: "scheduled", delivery: "person", postBy: "2035-01-01T14:00:00+00:00",
  };
  const formats = { time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }),
    monthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) };
  const detail = (shown: CalendarPublication) => render(createElement(CalendarPopover, { item: shown, zone: "UTC", formats, anchor: null, onClose: () => {} }));
  assert.equal(statusLabel(item), "You post it");
  const ready = detail(item);
  assert.match(ready, /<span>You post it · by Jan 1, Mon · 2:00 PM<\/span>/);
  assert.match(ready, /Approved\. Post it from your account, then tap “I posted it”\./);
  assert.match(ready, /href="\/approvals\/demo\/p1">Post it yourself<\/a>/);
  assert.doesNotMatch(ready, /Goes live|Went live|release time|>Approved</, "no release time to move: OMA never sends it");

  const posted = { ...item, status: "published" as const, basis: "published" as const, scheduleEditable: false };
  assert.equal(statusLabel(posted), "You posted it");
  assert.match(detail(posted), /<span>You posted it · Jan 1, Mon · 9:00 AM<\/span>/);
  assert.doesNotMatch(detail(posted), /Went live|Published/);
  assert.match(detail(answerless(item)), /Move release time[^]*type="datetime-local"/, "one OMA sends keeps its release time");
});

/** The same item, sent by OMA. */
function answerless(item: CalendarPublication): CalendarPublication {
  return { ...item, delivery: undefined, postBy: undefined };
}

test("the draft page says who posts it, and once approved shows the steps to post it", () => {
  const editor = (item: CampaignPublication) => render(createElement(DraftEditor, {
    campaign: { id: "demo", name: "Buying intent" }, item, from: "approvals", author: { name: "Responder", role: "responder" },
  }));
  const pending = editor(answer("pending_approval"));
  assert.doesNotMatch(pending, /de-pill/, "a draft waiting for approval needs no pill");
  assert.match(pending, /You post this one from your own account once you approve it\. OMA doesn’t post it\./);

  const ready = editor(answer("approved"));
  assert.match(ready, /<span class="de-pill" data-status="approved">You post it<\/span>/);
  assert.match(ready, />Open the thread/);
  assert.match(ready, />Copy the text<\/button>/);
  assert.match(ready, />I posted it<\/button>/);

  const posted = editor(answer("published", { result: { providerId: "", url: "", publishedAt: "2035-01-01T11:00:00+00:00", postedByPerson: true } }));
  assert.match(posted, /<span class="de-pill" data-status="published">You posted it<\/span>/);
  assert.doesNotMatch(posted, /Went out|I posted it/);
});

test("the you-post note says why the owner posts it and offers the connection when that is the reason", async () => {
  const { youPostConnectHref, youPostWhy } = await import("../lib/you-post");
  const forbidden = { platform: "x", personReason: "platform" as const };
  assert.match(youPostWhy(forbidden), /doesn’t let apps post this/);
  assert.equal(youPostConnectHref(forbidden, "posts"), "");
  const notConnected = { platform: "x", personReason: "not_connected" as const, connect: "own_app" as const };
  assert.match(youPostWhy(notConnected), /isn’t connected yet.*Add your .* app in Tools and OMA posts it/);
  assert.equal(youPostConnectHref(notConnected, "founder-posts"), "/campaigns/founder-posts?view=tools");
  assert.match(youPostWhy({ platform: "linkedin", personReason: "not_connected", connect: "composio" }), /Connect .* and OMA posts it/);
  // Only the hosting service can connect it, so the note offers nothing to set up.
  const byHost = { ...notConnected, connect: "host" as const };
  assert.match(youPostWhy(byHost), /isn’t connected yet, so you post this one for now\.$/);
  assert.equal(youPostConnectHref(byHost, "founder-posts"), "");
});
