/** Verifies a campaign's Overview: what's waiting for the reviewer, the listing questions, and the activity timeline. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AskOmaContext, type AskOma } from "../components/ask-oma";
import type { ToolSyncNotice } from "../lib/campaign-tools-view";
import { CampaignToolsContext, type CampaignToolsState } from "../lib/use-campaign-tools-state";
import type { CampaignKanbanStatus } from "../lib/server/agent-workspace";
import {
  activityDays, comingUp, draftLabels, goesOutAt, justStarted, listingAsk, publicationIssues, shortWhen, teamStateDetails, unseenBlockers,
  waitedFor, waitingForYou, wentOutToday,
  type CampaignBlocker,
} from "../lib/campaign-overview";
import type { CampaignPublication } from "../lib/server/agent-publications";
import type { CampaignActivityEntry } from "../lib/server/campaign-activity";
import type { BlockedTask } from "../lib/server/blocked-tasks";

// The deck draws the Approvals cards, whose server actions need a request; these tests render without one.
const require = createRequire(import.meta.url);
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) },
  "../app/actions/tasks.ts": { answerBlockedTask: async () => ({}), operateTask: async () => ({}) },
  "../app/actions/chat.ts": { sendChatMessage: async () => ({ ok: true }) },
})) {
  const resolved = require.resolve(path);
  if (require.cache[resolved]) continue;
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { CampaignOverviewPanel, FirstRun, TeamState, draftAbout } = require("../components/campaign-overview.tsx") as
  typeof import("../components/campaign-overview");

const base = {
  revision: 3, scheduledAt: null, scheduleVersion: 1, scheduleEditable: false, scheduledHold: false, canPostNow: false,
  awaitingPublisher: false, accountChoice: null, accountOptions: [], approval: null, result: null,
  account: { id: "acct", displayName: "Presenton", handle: "presentonai", avatar: "" },
  content: { text: "Presenton does this.", media: [] }, target: null,
} as const;
const publication = (fields: Record<string, unknown>) => ({ ...base, ...fields }) as unknown as CampaignPublication;

const redditReply = publication({ id: "p-reddit", platform: "reddit", kind: "reply", status: "pending_approval",
  target: { providerId: "t3", url: "https://www.reddit.com/r/selfhosted/comments/abc/x/", text: "Self-hosted alternative?", author: "kdelta" } });
const xReply = publication({ id: "p-x", platform: "x", kind: "reply", status: "pending_approval",
  target: { providerId: "1", url: "https://x.com/dana/status/1", text: "is there an AI slide generator…", author: "dana_ships" } });
const blog = publication({ id: "p-blog", platform: "wordpress", kind: "post", status: "pending_approval",
  content: { title: "How to make presentations with a local LLM", text: "Which model size you need…", media: [] } });
const published = publication({ id: "p-old", platform: "x", kind: "post", status: "published" });
const asking = (id: string, platform: string, questions: string[]) => publication({ id, platform, kind: "directory-listing", status: "failed",
  needsInput: { message: "It filled what it found on presenton.ai.", questions } });
const listed = publication({ id: "d-ph", platform: "product-hunt", kind: "directory-listing", status: "published" });
const queued = publication({ id: "d-ih", platform: "indiehackers", kind: "directory-listing", status: "queued" });

test("lists the drafts waiting for approval, oldest first, labelled where they go", () => {
  // The workspace lists newest first.
  const waiting = waitingForYou([blog, published, xReply, redditReply, asking("d-g2", "g2", ["Year founded"])]);
  assert.deepEqual(waiting.map(({ id }) => id), ["p-reddit", "p-x", "p-blog"]);
  const toList = (kind: "directory-listing" | "product-launch") => publication({ id: kind, platform: "g2", kind, status: "pending_approval" });
  assert.deepEqual(waitingForYou([toList("product-launch"), toList("directory-listing"), blog]).map(({ id }) => id),
    ["p-blog", "directory-listing", "product-launch"], "a listing or launch to approve waits like a post does, as in Approvals");
  assert.deepEqual(draftLabels(redditReply), { tab: "r/selfhosted", title: "Reply in r/selfhosted" });
  assert.deepEqual(draftLabels(xReply), { tab: "@dana_ships", title: "Reply to @dana_ships" });
  assert.deepEqual(draftLabels(blog), { tab: "WordPress", title: "How to make presentations with a local LLM" });
});

test("gathers the listings' questions once each, with every directory's state", () => {
  assert.equal(listingAsk([listed, redditReply]), undefined, "nothing to ask");
  const ask = listingAsk([listed, asking("d-g2", "g2", ["Year founded", "Contact email"]),
    asking("d-alt", "alternativeto", ["Contact email"]), queued])!;
  assert.deepEqual(ask.questions, ["Year founded", "Contact email"]);
  assert.deepEqual(ask.listings.map(({ id, questions }) => [id, questions]),
    [["d-g2", ["Year founded", "Contact email"]], ["d-alt", ["Contact email"]]]);
  assert.deepEqual(ask.directories.map(({ name, state }) => `${name}:${state}`),
    ["Product Hunt:done", "G2:you", "Alternativeto:you", "Indiehackers:queued"]);
  assert.equal(ask.message, "It filled what it found on presenton.ai.");
});

const entry = (fields: Partial<CampaignActivityEntry>): CampaignActivityEntry => ({
  kind: "session", category: "agent", profile: "launch__publisher", ref: "s1", parent: null, title: "", at: null,
  status: "completed", messages: 4, tools: 2, ...fields,
});

test("lays the agents' work out by day, newest first, with open sessions marked as now", () => {
  const now = new Date(2026, 11, 8, 11, 45);
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 30).getTime() / 1000;
  const days = activityDays([
    entry({ ref: "old", at: at(7, 9), title: "Checked yesterday's replies" }),
    entry({ ref: "live", at: at(8, 11), status: "", profile: "launch__responder", title: "Drafting reply 4 of 5" }),
    entry({ ref: "fail", at: at(8, 10), status: "error: sign-in expired", title: "Couldn't post the X reply" }),
    entry({ ref: "chat", category: "chat", at: at(8, 11), title: "You asked about r/sysadmin" }),
    entry({ ref: "helper", category: "delegated", at: at(8, 11), title: "Search r/selfhosted" }),
    entry({ ref: "review", at: at(8, 9), category: "cron", title: "oma:campaign-review · Dec 08 09:30" }),
    entry({ ref: "follow", category: "worker", at: at(8, 8), title: "Follow up on completed task t_6e20d499" }),
    entry({ ref: "task", category: "worker", at: at(8, 8), title: "" }),
    entry({ ref: "quiet", category: "cron", status: "", at: at(8, 7), title: "" }),
    entry({ ref: "errors.log", kind: "profile-log", at: at(8, 11), status: "", title: "errors.log", category: "agent" }),
    entry({ ref: "agent.log", kind: "profile-log", at: at(8, 11), status: "", title: "agent.log", category: "agent" }),
    entry({ ref: "t1.log", kind: "task-log", at: at(8, 8), status: "", title: "t1 · worker log", category: "worker" }),
  ], { "launch__publisher": "Publisher" }, now);
  assert.deepEqual(days.map(({ label, rows }) => [label, rows.map(({ entry: { ref } }) => ref)]),
    [["Today", ["live", "fail", "review", "follow", "task", "quiet"]], ["Yesterday", ["old"]]],
    "log files, campaign chats and helper sessions stay out of the feed");
  const [live, fail, review, follow, task, quiet] = days[0].rows;
  assert.equal(live.time, "Now");
  assert.equal(live.live, true);
  assert.equal(live.who, "Responder", "an agent without a saved name goes by its role");
  assert.equal(fail.stuck, true);
  assert.equal(fail.who, "Publisher");
  assert.equal(review.what, "Campaign review", "a command name reads as words");
  assert.equal(follow.what, "Follow up on completed task", "task IDs drop out");
  assert.equal(task.what, "Worked on a task");
  assert.equal(quiet.live, false, "a session silent for hours has stopped, even without an end");
  assert.equal(quiet.what, "Ran a scheduled check");
});

function render(publications: CampaignPublication[], missingTools: { id: string; name: string }[] = [],
  blockers: { items: CampaignBlocker[]; more: number; error?: string } = { items: [], more: 0 }, ask?: AskOma,
  tools?: CampaignToolsState, taskCounts?: CampaignKanbanStatus, running = false) {
  const panel = createElement(CampaignOverviewPanel, {
    campaignId: "launch", publications, missingTools, agents: { launch__publisher: "Pia" }, update: async () => ({}),
    campaignName: "Launch", blockers: { ...blockers, items: blockers.items.map(asTask) }, taskCounts, running,
    look: { word: "Launch", tone: "coral" }, team: { lead: "launch__lead", ids: ["launch__lead", "launch__publisher"] },
  });
  const held = tools ? createElement(CampaignToolsContext.Provider, { value: tools }, panel) : panel;
  return withRouter(ask ? createElement(AskOmaContext.Provider, { value: ask }, held) : held);
}

/** A campaign's blocked task as Approvals reads it: the same task, on its campaign's board. */
const asTask = (blocker: CampaignBlocker): BlockedTask => ({ boardName: "Launch", campaign: { id: "launch", name: "Launch" },
  createdAt: null, ...blocker });

function withRouter(element: ReturnType<typeof createElement>) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
}

/** The campaign's shared tools state, as the campaign page would hold it. */
function toolsState(missing: string[], notice?: ToolSyncNotice): CampaignToolsState {
  const rows = missing.map((name) => ({
    id: name.toLowerCase(), name, composio: null, local: false, binding: null, deployments: [], external_endpoints: [], applied: false,
  }));
  return {
    status: { loading: false, data: { configured: true, connections: {}, revision: "a".repeat(64), integrations: rows } },
    missing: rows, notice, applying: false,
    refresh() {}, expectSignIn() {}, syncNow() { assert.fail("Rendering must not sync"); },
  };
}

test("the Overview follows the campaign's live tools: what to connect, changes waiting on it, and a failed sync", () => {
  // The page's own check said GitHub was missing; the live state has since seen it connected.
  assert.doesNotMatch(render([published], [{ id: "github", name: "GitHub" }], undefined, undefined, toolsState([])), /cmp-alert/);
  const waiting = { kind: "waiting", title: "Tool changes are waiting to sync", text: "…", sync: true } as const;
  const held = render([published], [], undefined, undefined, toolsState(["GitHub"], waiting));
  assert.match(held, /<strong>GitHub isn’t connected<\/strong>[^]*<span class="cmp-alert-held">Your saved tool changes sync once it’s connected\. <button type="button" class="ds-quiet-link">Sync now<\/button>/);
  assert.equal(held.match(/class="cmp-alert"/g)?.length, 1, "one alert for the tool and the changes waiting on it");
  assert.doesNotMatch(render([published], [], undefined, undefined, toolsState(["GitHub"])), /cmp-alert-held/, "nothing waits");
  const failed = render([published], [], undefined, undefined,
    toolsState([], { kind: "failed", title: "Tool changes didn’t reach the agents", text: "Campaign stopped. Sync to try again.", sync: true }));
  assert.match(failed, /<strong>Tool changes didn’t reach the agents<\/strong><span>Campaign stopped\. Sync to try again\.<\/span><\/div><button[^>]*>Sync tools<\/button>/);
});

test("At a glance counts what waits, what went out, the tasks done and who is working, in the campaign's colour", () => {
  const glance = render([published, xReply], [], undefined, undefined, undefined, { state: "ready", counts: { done: 4, todo: 2, blocked: 1 } });
  assert.match(glance, /<section class="cmp-atg" data-tint="coral" aria-labelledby="cmp-atg-h"><div class="cmp-atg-head"><h2 id="cmp-atg-h">At a glance<\/h2>/);
  const tiles = [...glance.matchAll(/<(?:a|div) class="cmp-tile"[^>]*><span class="cmp-tile-label"[^>]*><i[^>]*><\/i>([^<]+)<\/span><strong class="cmp-tile-value">([^<]+)<\/strong><span class="cmp-tile-note"[^>]*>([^<]+)<\/span>/g)]
    .map(([, label, value, note]) => [label, value, note]);
  assert.deepEqual(tiles, [
    ["Approvals", "1", "Next: Reply to @dana_ships"], ["Published", "1", "On X"],
    ["Tasks done", "4", "3 left for the team"], ["Agents working", "–", "Checking the board…"],
  ]);
  assert.match(glance, /<a class="cmp-tile" href="\/campaigns\/launch\?view=tasks&amp;status=done">/, "the tasks done open the task list on them");
  assert.match(render([published], [], undefined, undefined, undefined, { state: "ready", counts: {} }), />Tasks done<\/span><strong class="cmp-tile-value">0<\/strong><span class="cmp-tile-note"[^>]*>No tasks yet</);
  assert.match(render([published], [], undefined, undefined, undefined, { state: "unavailable" }), />Tasks done<\/span><strong class="cmp-tile-value">–<\/strong><span class="cmp-tile-note"[^>]*>The board isn’t available</,
    "an unreadable board says so rather than a count");
  assert.match(render([published]), />Approvals<\/span><strong class="cmp-tile-value">0<\/strong><span class="cmp-tile-note"[^>]*>Nothing waiting on you</);
});

test("shows what needs the reviewer: missing tools, then one deck with the listings' details first and the drafts after", () => {
  const html = render([blog, xReply, redditReply, asking("d-g2", "g2", ["Year founded"]), listed],
    [{ id: "bing-webmaster-tools", name: "Bing Webmaster Tools" }]);
  assert.match(html, /<strong>Bing Webmaster Tools isn’t connected<\/strong><span>Connect it, or remove it from the campaign, to start or resume\.<\/span>[^]*?href="\/campaigns\/launch\/connect"[^>]*>Connect</);
  assert.doesNotMatch(html, /role="tab"/, "the deck is a stack of cards, without a tab strip");
  assert.match(html, /<strong id="[^"]+">List on G2<\/strong><span class="cmp-dq-count">1 detail needed<\/span><span class="cmp-pager"><button type="button" aria-label="Previous" disabled=""><svg[^]*?<\/svg><\/button><span>1 of 4<\/span><button type="button" aria-label="Next"><svg/,
    "each card says where it is in the deck, with a step either way; the first has none before it");
  assert.match(html, /<p class="cmp-dq-copy"><span>It filled what it found on presenton\.ai\.<\/span><\/p>/);
  assert.match(html, /<li class="cmp-dq-dir" data-state="done">Product Hunt<em>Listed<\/em><\/li>/);
  assert.match(html, /<label for="[^"]+">Year founded<span class="cmp-dq-tag">Needed<\/span><\/label>/);
  assert.match(html, /Send to Publisher<\/button><button[^>]*type="button">Later<\/button><span>Saved for the campaign’s other listings too\.<\/span>/,
    "Later moves on to the next card");
  assert.doesNotMatch(html, /Publisher needs a few details/, "no second form above the deck");
  assert.equal(html.match(/class="cmp-dlayer"/g)?.length, 2, "the drafts stack under the card");
  assert.doesNotMatch(render([asking("d-g2", "g2", ["Year founded"])]), />Later</, "with nothing after it, there is no Later");

  const drafts = render([blog, xReply, redditReply]);
  assert.match(drafts, /<article class="apx-card" data-state="approval"[^>]*aria-label="Reddit · [^"]+"><header class="apx-meta">[^]*?<strong>Reddit<\/strong>[^]*?<span class="apx-where"><\/span><span class="apx-status" data-state="approval"><i aria-hidden="true"><\/i>Needs approval<\/span><span class="apx-end"><span class="cmp-pager">[^]*?<span>1 of 3<\/span>[^]*?<button type="button" class="apx-expand"/,
    "the reply in r/selfhosted leads, on the same card as in Approvals, with the deck's pager in its head");
  assert.match(drafts, /<div class="apx-preview" data-opens="true"[^]*?aria-label="Preview on Reddit"/, "the post as its platform shows it, as on the Approvals board");
  assert.doesNotMatch(drafts, /apx-glance|View in Approvals|Ask for changes/, "no separate compact card: a click opens it in Approvals");
  assert.match(drafts, /<a class="apx-icon" aria-label="Edit" title="Edit" href="\/campaigns\/launch\/drafts\/p-reddit">/,
    "Edit opens the draft's own editor, which comes back to the campaign");
  assert.equal(drafts.match(/class="cmp-dlayer"/g)?.length, 2, "two more drafts stack under the card");
  assert.match(drafts, /<h2 id="cmp-activities-h">Activities<\/h2>[^]*?href="\/campaigns\/launch\?view=activity"[^>]*>See all</);

  const empty = render([published]);
  assert.doesNotMatch(empty, /cmp-alert|cmp-dq|role="tab"|cmp-bq|cmp-count/);
  assert.match(empty, /<strong>All caught up<\/strong><span>Nothing needs you right now\. New drafts show up here as soon as the agents write them\.<\/span>/);
  assert.doesNotMatch(empty, /Went out today|Coming up/, "nothing went out today, and the schedule isn't read yet");
});

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const now = new Date(2026, 11, 10, 11, 45);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const iso = (day: number, hour: number, minute = 0) => at(day, hour, minute).toISOString();

test("says when things happen as briefly as the page needs", () => {
  const saturday = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(at(12, 9));
  assert.equal(shortWhen(at(10, 13), now), clock.format(at(10, 13)), "today: the time alone");
  assert.equal(shortWhen(at(11, 9), now), `Tomorrow ${clock.format(at(11, 9))}`);
  assert.equal(shortWhen(at(12, 9), now), `${saturday} ${clock.format(at(12, 9))}`, "this week: the day and time");
  assert.equal(shortWhen(at(18, 9), now), new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(at(18, 9)));
  assert.equal(goesOutAt(at(10, 13), now), `at ${clock.format(at(10, 13))}`);
  assert.equal(goesOutAt(at(11, 9), now), `tomorrow at ${clock.format(at(11, 9))}`);
  assert.equal(goesOutAt(at(12, 9), now), `on ${saturday} at ${clock.format(at(12, 9))}`);
});

const reply = (id: string, community: string, status: string, publishedAt?: string) => publication({
  id, platform: "reddit", kind: "reply", status,
  target: { providerId: id, url: `https://www.reddit.com/r/${community}/comments/${id}/x/`, text: "", author: "kdelta" },
  ...(publishedAt && { result: { providerId: id, url: `https://www.reddit.com/r/${community}/comments/${id}/c/`, publishedAt } }),
});

test("lists what went out today in the order it went out, with the link to each", () => {
  const out = wentOutToday([
    reply("late", "LocalLLaMA", "published", iso(10, 11, 20)),
    reply("early", "selfhosted", "published", iso(10, 10, 42)),
    reply("yesterday", "opensource", "published", iso(9, 16)),
    publication({ id: "ph", platform: "product-hunt", kind: "directory-listing", status: "published",
      result: { providerId: "ph", url: "", publishedAt: iso(10, 9) } }),
    redditReply,
  ], now);
  assert.deepEqual(out.map(({ id, title, time }) => [id, title, time]), [
    ["ph", "Listed on Product Hunt", clock.format(at(10, 9))],
    ["early", "Reply in r/selfhosted", clock.format(at(10, 10, 42))],
    ["late", "Reply in r/LocalLLaMA", clock.format(at(10, 11, 20))],
  ]);
  assert.equal(out[1].url, "https://www.reddit.com/r/selfhosted/comments/early/c/");
  assert.equal(out[0].url, "", "without a link, View opens the publication in Approvals");

  // "Today" and its times are the reader's, which the server doesn't know: the list shows once the browser has its
  // clock, so the server's page and the browser's first render agree.
  const html = render([reply("early", "selfhosted", "published", new Date().toISOString())]);
  assert.match(html, /<strong>All caught up<\/strong>/);
  assert.doesNotMatch(html, /Went out today|cmp-glance-when/);
});

test("a listing sent to a directory's form waits for its review; a live one is listed with its link", () => {
  const listing = (id: string, platform: string, listingState: string, url: string) => publication({ id, platform,
    kind: "directory-listing", status: "published", listingState, result: { providerId: id, url, publishedAt: iso(10, 9) } });
  const sent = listing("vt", "verifiedtools-info", "sent", "https://www.verifiedtools.info/preview/244c");
  const live = listing("tf", "toolfound-mcp", "live", "https://toolfound.com/tool/presenton");
  const out = wentOutToday([sent, live, reply("early", "selfhosted", "published", iso(10, 10, 42))], now);
  assert.deepEqual(out.map(({ id, title, url }) => [id, title, url]), [
    ["vt", "Sent to Verifiedtools Info · waiting for its review", "https://www.verifiedtools.info/preview/244c"],
    ["tf", "Listed on Toolfound", "https://toolfound.com/tool/presenton"],
    ["early", "Reply in r/selfhosted", "https://www.reddit.com/r/selfhosted/comments/early/c/"],
  ]);
  const ask = listingAsk([sent, live, asking("d-g2", "g2", ["Year founded"])])!;
  assert.deepEqual(ask.directories.map(({ name, state }) => `${name}:${state}`),
    ["Verifiedtools Info:sent", "Toolfound:done", "G2:you"]);
});

test("lists what comes next soonest first: approved posts waiting for their time, then the agents' scheduled runs", () => {
  const next = comingUp([
    publication({ id: "launch", platform: "x", kind: "post", status: "approved", scheduledAt: iso(10, 13),
      content: { title: "Launch post", text: "We shipped.", media: [] } }),
    publication({ id: "held", platform: "x", kind: "post", status: "approved", scheduledAt: iso(10, 12), scheduledHold: true }),
    publication({ id: "due", platform: "x", kind: "post", status: "approved", scheduledAt: iso(10, 9) }),
    publication({ id: "waiting", platform: "x", kind: "post", status: "pending_approval", scheduledAt: iso(10, 12) }),
  ], [
    { id: "launch__scout:check", agent: "launch__scout", name: "oma:thread-check", state: "scheduled", nextRun: iso(10, 14) },
    { id: "launch__orchestrator:review", agent: "launch__orchestrator", name: "oma:campaign-review", state: "scheduled", nextRun: iso(11, 9) },
    { id: "launch__orchestrator:perf", agent: "launch__orchestrator", name: "performance-review", state: "scheduled", nextRun: iso(15, 15) },
    { id: "launch__publisher:post", agent: "launch__publisher", name: "Publish", state: "paused", nextRun: iso(10, 12) },
    { id: "launch__analyst:analytics", agent: "launch__analyst", name: "Campaign analytics", state: "scheduled", nextRun: "" },
    { id: "launch__analyst:old", agent: "launch__analyst", name: "Campaign analytics", state: "scheduled", nextRun: iso(4, 12) },
  ], { launch__orchestrator: "Team lead" }, now);
  assert.deepEqual(next.map(({ what, who, when }) => [what, who, when]), [
    ["Launch post goes out", undefined, clock.format(at(10, 13))],
    ["Thread check", "Scout", clock.format(at(10, 14))],
    ["Campaign review", "Team lead", `Tomorrow ${clock.format(at(11, 9))}`],
    ["Performance review", "Team lead", `${new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(at(15, 15))} ${clock.format(at(15, 15))}`],
  ], "a held post, a paused run and times already past stay out; a job's slug reads as words");
});

test("knows a campaign has only just started: it runs, nothing is drafted yet, and all its work is from the last day", () => {
  const seconds = (day: number, hour: number) => at(day, hour).getTime() / 1000;
  const recent = { entries: [entry({ at: seconds(10, 9) })], nextOffset: null };
  assert.equal(justStarted(true, [], recent, now), true);
  assert.equal(justStarted(true, [], { entries: [], nextOffset: null }, now), true, "no work yet");
  assert.equal(justStarted(true, [], { entries: [entry({ category: "chat", at: seconds(1, 9) }), ...recent.entries], nextOffset: null }, now), true,
    "an old chat is not the agents' work");
  assert.equal(justStarted(false, [], recent, now), false, "a paused campaign");
  assert.equal(justStarted(true, [published], recent, now), false, "something went out already");
  assert.equal(justStarted(true, [], { entries: [entry({ at: seconds(8, 9) })], nextOffset: null }, now), false, "work from days ago");
  assert.equal(justStarted(true, [], { ...recent, nextOffset: 30 }, now), false, "more work than one page");
  assert.equal(justStarted(true, [], undefined, now), undefined, "not read yet");
  assert.match(render([], [], undefined, undefined, undefined, undefined, true),
    /role="status" aria-busy="true"><span class="sr-only">Checking the campaign…<\/span>/,
    "a running campaign with nothing drafted waits for its activity before it says which");
});

test("a new campaign's first run shows what's done, what the agents do now and what comes to the reviewer", () => {
  const firstRun = (approves: boolean) => withRouter(createElement(FirstRun, {
    campaignId: "launch", now, approves, connected: ["Reddit", "X", "WordPress"], agents: { launch__orchestrator: "Team lead" },
    activity: { entries: [entry({ profile: "launch__scout", status: "", at: at(10, 11, 40).getTime() / 1000, title: "Running the first search" })],
      nextOffset: null, partial: false },
    runs: [{ id: "launch__orchestrator:review", agent: "launch__orchestrator", name: "oma:campaign-review", state: "scheduled", nextRun: iso(11, 9) }],
  }));
  const html = firstRun(true);
  assert.match(html, /<strong>Your campaign just started<\/strong><span>Nothing to approve yet\. The first drafts show up here as soon as the agents write them\.<\/span>/);
  assert.deepEqual([...html.matchAll(/<li data-state="(\w+)">[^]*?<span class="cmp-glance-what">([^]*?)<\/span>(?:<span class="cmp-glance-when"[^>]*>([^<]*)<\/span>)?<\/li>/g)]
    .map(([, state, what, when]) => [state, what.replace(/<[^>]+>/g, ""), when ?? ""]), [
    ["done", "Campaign started", ""],
    ["done", "Reddit, X and WordPress connected", ""],
    ["now", "Scout · Running the first search", "now"],
    ["next", "First drafts show up here for you to approve", ""],
    ["next", "Each one goes out once you approve it", ""],
    ["next", "Team lead · first campaign review", `Tomorrow ${clock.format(at(11, 9))}`],
  ]);
  assert.match(html, /href="\/campaigns\/launch\?view=overview"[^>]*>Review the plan<\/a>/);
  assert.match(html, /href="\/campaigns\/launch\?view=tools"[^>]*>Check setup<\/a><span>You can close this page\. Drafts wait here until you approve them\.<\/span>/);

  const own = firstRun(false);
  assert.match(own, /First posts go out as the agents write them/);
  assert.doesNotMatch(own, /once you approve|for you to approve/, "nothing waits for approval when the agents post on their own");
});

test("lists the publications held on the reviewer, newest first, and leaves out what the Overview asks itself", () => {
  const publications = [
    publication({ id: "l-g2", platform: "g2", kind: "directory-listing", status: "pending_approval" }),
    publication({ id: "l-pw", platform: "indielineup", kind: "directory-listing", status: "failed",
      needsPassword: { message: "The saved password was refused." } }),
    publication({ id: "l-cap", platform: "tracxn", kind: "directory-listing", status: "publishing",
      personStep: { url: "https://tracxn.com/submit", reason: "Solve the CAPTCHA, then press Done" } }),
    publication({ id: "p-fail", platform: "x", kind: "reply", status: "failed",
      target: { providerId: "1", url: "https://x.com/dana/status/1", text: "", author: "dana_ships" },
      deliveryIssue: { error: "The X sign-in expired.", nextStep: null } }),
    asking("l-ask", "saashub", ["Year founded"]),
    publication({ id: "l-skip", platform: "capterra", kind: "directory-listing", status: "failed",
      skipped: { reason: "paid", message: "Paid only" }, deliveryIssue: { error: "Paid", nextStep: null } }),
    publication({ id: "l-mail", platform: "toolhub", kind: "directory-listing", status: "approved",
      blocked: { error: "Toolhub: the confirmation mail came from hello@mailbrand.io.", nextStep: "sender_mismatch", digest: "d1" } }),
    publication({ id: "l-badge", platform: "listhive", kind: "directory-listing", status: "approved",
      blocked: { error: "Add the Listhive badge to the site first.", nextStep: "add_badge", digest: "d2" } }),
    xReply, published,
  ];
  const issues = publicationIssues(publications);
  assert.deepEqual(issues.map(({ id, title, action }) => [id, title, action]), [
    ["l-badge", "Add the Listhive badge to your site", "Get the code"],
    ["l-mail", "Is this mail really from Toolhub?", "Check the mail"],
    ["p-fail", "Reply to @dana_ships didn’t go out", "See why"],
    ["l-cap", "Tracxn needs you in the publisher’s browser", "Open browser"],
    ["l-pw", "IndieLineup needs its password", "Add password"],
  ], "a listing to approve isn't held: it waits for a yes, with the drafts");
  assert.equal(issues[2].detail, "The X sign-in expired.");
  assert.ok(issues.every(({ stuck }) => stuck), "each of these holds things up");
  // The blocked card that delivers the badge listing is that one problem: the Overview keeps only the publication.
  const delivery = { id: "t1", publicationId: "l-badge" }, other = { id: "t2" }, review = { id: "t3", publicationId: "l-g2" };
  const details = { id: "t4", publicationId: "l-ask" };
  assert.deepEqual(unseenBlockers<{ id: string; publicationId?: string }>([delivery, other, review, details], publications).map(({ id }) => id),
    ["t2", "t3"], "nor does it repeat a listing whose details it asks for itself; one that only waits for a yes doesn't hide its card");
});

test("says how long something has waited", () => {
  const start = now.getTime() / 1000;
  assert.equal(waitedFor(start - 20, now), "1 min");
  assert.equal(waitedFor(start - 40 * 60, now), "40 min");
  assert.equal(waitedFor(start - 3 * 3600 - 59 * 60, now), "3 h");
  assert.equal(waitedFor(start - 26 * 3600, now), "1 day");
  assert.equal(waitedFor(start - 50 * 3600, now), "2 days");
});

test("puts what waits on the reviewer first in the deck, each on the same card as in Approvals, answered right there", () => {
  const reason = "I need the brand's pricing page URL before I can write the comparison.";
  const blocker: CampaignBlocker = { board: "campaign-launch", id: "t_8f2a", title: "Write the comparison page", assignee: "launch__publisher",
    reason, summary: reason, stopped: false, comments: [], commentsOmitted: 3,
    block: { event: 7, options: ["Use /pricing", "Skip the comparison"], at: Math.floor(Date.now() / 1000) - 3 * 3600 - 60 } };
  const password = publication({ id: "l-pw", platform: "indielineup", kind: "directory-listing", status: "failed",
    needsPassword: { message: "The saved password was refused." } });
  const html = render([redditReply, published, password, publication({ id: "l-g2", platform: "g2", kind: "directory-listing", status: "pending_approval" })],
    [], { items: [blocker], more: 2 });
  const card = html.match(/<div class="cmp-deck">[^]*?<\/article>/)?.[0] ?? "";
  assert.match(card, /<article class="apx-card" data-state="blocked"[^>]*aria-label="Write the comparison page · Needs you">[^]*?<strong>Publisher<\/strong>[^]*?<span class="apx-status" data-state="blocked"><i aria-hidden="true"><\/i>Needs you<\/span><span class="apx-end"><span class="cmp-pager">[^]*?<span>1 of 4<\/span>/,
    "what holds things up comes first: the task, then the held listing, then what waits for a yes: a listing and a draft");
  assert.match(card, /OMA needs an answer<\/p><h3>Write the comparison page<\/h3><div class="apx-brief"><div class="doc-prose"><p>I need the brand&#x27;s pricing page URL/,
    "what OMA needs, its title, then its words, as in Approvals");
  assert.match(card, /aria-label="Answers to pick"><button type="button" class="apx-choice" aria-pressed="false">Use \/pricing<\/button><button type="button" class="apx-choice" aria-pressed="false">Skip the comparison<\/button>/);
  assert.match(card, /placeholder="Or type your own answer…"/, "answered right on the card");
  assert.doesNotMatch(html, /cmp-bq|WAITING ON YOU|#fde4e4|>Blocked</, "no pink blocker card and no Blocked label");
  assert.match(html, /<h2 id="cmp-waiting-h" class="cmp-h2">Approvals<\/h2><span class="cmp-count">6<\/span><a class="cmp-see-all" href="\/approvals\?campaign=launch">See all/,
    "everything waiting counts: the task, 2 more on the board, a held listing, a listing to approve and a draft");
  assert.match(html, /2 more tasks need your answer\. <a href="\/approvals\?campaign=launch">See them in Approvals<\/a>/);
  assert.doesNotMatch(html, /All caught up/);

  const held = render([password]);
  assert.match(held, /<strong>IndieLineup<\/strong>[^]*?Needs you<\/span>[^]*?<span>IndieLineup needs its password<\/span><\/p>[^]*?<button type="button" class="apx-ink">Add password<\/button>/,
    "a held listing says what it waits on, with the button that fixes it");

  const stopped = render([], [], { more: 0, items: [{ ...blocker, summary: "The run failed twice in a row, so OMA paused the task.",
    stopped: true, block: { event: 9, options: [], at: null } }] });
  assert.match(stopped, /Paused<\/span>[^]*?<p>The run failed twice in a row, so OMA paused the task\.<\/p>[^]*?<button type="button" class="apx-ink">See why<\/button>/,
    "a paused task opens where it can be tried again or closed");

  const crowded = render([blog, xReply, redditReply, reply("r1", "LocalLLaMA", "pending_approval"), reply("r2", "opensource", "pending_approval")], [],
    { items: [blocker], more: 0 });
  assert.match(crowded, /<span>1 of 6<\/span>/, "however many cards wait, the pager steps through them all");
  assert.equal(crowded.match(/class="cmp-dlayer"/g)?.length, 2, "two sheets show under the card, however many follow");
});

test("a draft about to be talked over names itself to the chat; its card has no Ask for changes, Edit is where it changes", () => {
  const html = render([redditReply], [], undefined, () => {});
  assert.doesNotMatch(html, /cmp-chat|ask-the-agents|Ask for changes/, "the campaign's chat is the console's own, beside the page");

  const about = draftAbout(redditReply, 3);
  assert.equal(about.label, "Reply in r/selfhosted");
  assert.equal(about.key, 3);
  assert.match(about.prefix, /^\[About the draft "Reply in r\/selfhosted" waiting for my approval in this campaign \(publication p-reddit, revision 3\)\. It reads:\nPresenton does this\.\nWhat should change:\]$/);
});

test("shows what the team did, is doing and will do next, each column counted, with who, where and when", () => {
  const now = new Date(2035, 0, 1, 8, 0);
  const html = renderToStaticMarkup(createElement(TeamState, {
    now,
    state: {
      done: [{ source: "publication", id: "p-1", summary: "Notion page went live.", status: "published",
        at: new Date(2034, 11, 30, 9, 0).toISOString(), kind: "post", platform: "x", account: "@acme",
        url: "https://x.com/acme/status/1" }],
      doing: [
        { source: "card", id: "t_1", summary: "Write the launch thread.", status: "running", at: now.toISOString(), role: "writer" },
        { source: "card", id: "t_2", summary: "Post the Reddit answer.", status: "blocked", at: null, role: "publisher",
          reason: "Needs the Reddit password." },
      ],
      next: [],
      awaitingApproval: 0, asOf: now.toISOString(),
    },
  }));
  assert.match(html, /<h2 id="cmp-state-h" class="cmp-h2">What the team is up to<\/h2>/);
  for (const label of ["Done", "Doing", "Next"]) assert.match(html, new RegExp(`aria-label="${label}"`));
  // The server doesn't know the reader's time zone: each time is its own element, in UTC until the browser has its clock.
  const went = new Date(2034, 11, 30, 9, 0).toISOString();
  assert.match(html, new RegExp(`<a href="https://x\\.com/acme/status/1"[^>]*>Notion page went live\\.</a><span class="cmp-state-meta">X @acme · <time dateTime="${went}">[^<]+ UTC</time></span>`, "i"));
  assert.match(html, new RegExp(`Write the launch thread\\.<span class="cmp-state-meta">Writer · Running · <time dateTime="${now.toISOString()}">[^<]+ UTC</time></span>`, "i"));
  assert.match(html, /Post the Reddit answer\.<span class="cmp-state-meta">Publisher · Blocked · Needs the Reddit password\.<\/span>/);
  assert.match(html, /data-col="next"[^]*Nothing yet\./);
  assert.ok(html.indexOf('data-col="done"') < html.indexOf('data-col="doing"'));
});

test("a team-state line keeps its time in its own element, so the server's page and the reader's browser agree", () => {
  const at = "2035-01-01T08:58:00.000Z";
  const html = renderToStaticMarkup(createElement(TeamState, {
    state: { done: [], doing: [{ source: "card", id: "t_9", summary: "Fix the sitemap.", status: "done", at, role: "engineer" }], next: [],
      awaitingApproval: 0, asOf: at },
  }));
  // The words around the time are plain text; the time is a <time> with the instant, filled in the reader's zone.
  assert.match(html, /Fix the sitemap\.<span class="cmp-state-meta">Engineer · <time dateTime="2035-01-01T08:58:00\.000Z">Jan 1, 8:58\sAM UTC<\/time><\/span>/i);
  // The words the browser shows once it has its clock: the reader's own day and time.
  assert.deepEqual(teamStateDetails({ source: "card", id: "t_9", summary: "s", status: "done", at, role: "engineer" }, new Date(at)),
    [shortWhen(new Date(at), new Date(at))]);
});

test("each team-state column's badge counts the whole column, not only the items the server sent", () => {
  const now = new Date(2035, 0, 1, 8, 0);
  const item = (id: string) => ({ source: "card" as const, id, summary: `Card ${id}.`, status: "done", at: null });
  const html = renderToStaticMarkup(createElement(TeamState, {
    now,
    state: { done: [item("a"), item("b")], doing: [item("c")], next: [], counts: { done: 9, doing: 1, next: 4 },
      awaitingApproval: 0, asOf: now.toISOString() },
  }));
  for (const [column, count] of [["done", 9], ["doing", 1], ["next", 4]] as const) {
    assert.match(html, new RegExp(`data-col="${column}"[^>]*><h3[^>]*>.*?<span class="cmp-glance-n">${count}</span>`));
  }
  assert.equal(html.match(/<li /g)?.length, 3);
});

test("a publication on the team's state names its platform and account, and how it stands", () => {
  assert.deepEqual(teamStateDetails({ source: "publication", id: "p", summary: "s", status: "held", at: null,
    platform: "linkedin", account: null }), ["Held", "LinkedIn"]);
  assert.deepEqual(teamStateDetails({ source: "job", id: "review", summary: "Campaign review", status: "scheduled",
    at: null, role: "orchestrator" }), []);
});
