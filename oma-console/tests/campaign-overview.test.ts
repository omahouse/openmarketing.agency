/** Verifies a campaign's Overview: what's waiting for the reviewer, the listing questions, and the activity timeline. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AskOmaContext, type AskOma } from "../components/ask-oma";
import { CampaignOverviewPanel, FirstRun, TeamState, draftAbout } from "../components/campaign-overview";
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
    blockers, taskCounts, tasks: { answer: async () => ({}), operate: async () => ({}) }, running,
    look: { word: "Launch", tone: "coral" }, team: { lead: "launch__lead", ids: ["launch__lead", "launch__publisher"] },
  });
  const held = tools ? createElement(CampaignToolsContext.Provider, { value: tools }, panel) : panel;
  return withRouter(ask ? createElement(AskOmaContext.Provider, { value: ask }, held) : held);
}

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
    ["Approvals &amp; blockers", "1", "Next: Reply to @dana_ships"], ["Published", "1", "On X"],
    ["Tasks done", "4", "3 left for the team"], ["Agents working", "–", "Checking the board…"],
  ]);
  assert.match(glance, /<a class="cmp-tile" href="\/campaigns\/launch\?view=tasks&amp;status=done">/, "the tasks done open the task list on them");
  assert.match(render([published], [], undefined, undefined, undefined, { state: "ready", counts: {} }), />Tasks done<\/span><strong class="cmp-tile-value">0<\/strong><span class="cmp-tile-note"[^>]*>No tasks yet</);
  assert.match(render([published], [], undefined, undefined, undefined, { state: "unavailable" }), />Tasks done<\/span><strong class="cmp-tile-value">–<\/strong><span class="cmp-tile-note"[^>]*>The board isn’t available</,
    "an unreadable board says so rather than a count");
  assert.match(render([published]), />Approvals &amp; blockers<\/span><strong class="cmp-tile-value">0<\/strong><span class="cmp-tile-note"[^>]*>Nothing waiting on you</);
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
  assert.match(drafts, /<article class="apx-card" data-state="approval"[^>]*aria-label="Reddit · [^"]+"><header class="apx-meta">[^]*?<strong>Reddit<\/strong><span class="apx-where">[^<]+<\/span><span class="apx-status" data-state="approval"><i aria-hidden="true"><\/i>Needs approval<\/span><span class="cmp-pager">[^]*?<span>1 of 3<\/span>/,
    "the reply in r/selfhosted leads, on the same card as in Approvals, under who it goes out as");
  // Compact on the Overview: what the reply answers, then its words; the whole of it is a click away, in Approvals.
  assert.match(drafts, /<div class="apx-glance"><div><small>Reply in r\/selfhosted<\/small><p>[^<]+<\/p><\/div><\/div>/);
  assert.doesNotMatch(drafts, /aria-label="Preview on Reddit"/, "no full preview on the compact card");
  assert.match(drafts, /<a class="apx-text cmp-view" href="\/approvals\/launch\/p-reddit">View in Approvals<\/a>/);
  assert.match(drafts, /<a class="apx-soft" href="\/campaigns\/launch\/drafts\/p-reddit">Edit<\/a>/,
    "Edit opens the draft's own editor");
  assert.match(drafts, /<input type="hidden" name="operation" value="approve"\/><input type="hidden" name="revision" value="3"\/>/);
  assert.match(drafts, /<button type="button" class="apx-text"><svg[^]*?<\/svg>Skip<\/button><a class="apx-soft" href="\/campaigns\/launch\/drafts\/p-reddit">Edit<\/a><form/,
    "Skip sits quietly before Edit, then Approve");
  assert.doesNotMatch(drafts, /Remade after/);
  assert.match(render([{ ...redditReply, remadeAfter: { why: ["weak_facts"], note: "" } }]),
    /<p class="cmp-note">Remade after your skip: Wrong or weak facts<\/p><footer class="apx-foot">/,
    "a draft made again after a skip says why, first");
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
  const issues = publicationIssues([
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
  ]);
  assert.deepEqual(issues.map(({ id, title, action }) => [id, title, action]), [
    ["l-badge", "Add the Listhive badge to your site", "Get the code"],
    ["l-mail", "Is this mail really from Toolhub?", "Check the mail"],
    ["p-fail", "Reply to @dana_ships didn’t go out", "See why"],
    ["l-cap", "Tracxn needs you in the publisher’s browser", "Open browser"],
    ["l-pw", "IndieLineup needs its password", "Add password"],
    ["l-g2", "The G2 listing is ready for approval", "Review"],
  ]);
  assert.equal(issues[2].detail, "The X sign-in expired.");
  assert.deepEqual(issues.map(({ stuck }) => stuck), [true, true, true, true, true, false], "a listing to check waits its turn; the rest hold things up");
  // The blocked card that delivers the badge listing is that one problem: the Overview keeps only the publication.
  const delivery = { id: "t1", publicationId: "l-badge" }, other = { id: "t2" }, review = { id: "t3", publicationId: "l-g2" };
  assert.deepEqual(unseenBlockers<{ id: string; publicationId?: string }>([delivery, other, review], issues).map(({ id }) => id), ["t2", "t3"],
    "a listing that only waits its turn doesn't hide its card");
});

test("says how long something has waited", () => {
  const start = now.getTime() / 1000;
  assert.equal(waitedFor(start - 20, now), "1 min");
  assert.equal(waitedFor(start - 40 * 60, now), "40 min");
  assert.equal(waitedFor(start - 3 * 3600 - 59 * 60, now), "3 h");
  assert.equal(waitedFor(start - 26 * 3600, now), "1 day");
  assert.equal(waitedFor(start - 50 * 3600, now), "2 days");
});

test("puts blocked tasks and stuck publications first in the deck, on red tabs, each answered on its own card", () => {
  const reason = "I need the brand's pricing page URL before I can write the comparison.";
  const blocker: CampaignBlocker = { board: "campaign-launch", id: "t_8f2a", title: "Write the comparison page", assignee: "launch__publisher",
    reason, summary: reason, stopped: false,
    body: "Write a **comparison page** against [Gamma](https://gamma.app).", bodySummary: "Write the Gamma comparison page.",
    comments: [
      { id: 1, author: "launch__publisher", body: "Need the pricing URL:\n\n1. Open the site.\n2. Copy the **pricing** link.",
        userSummary: "Asked for the pricing page URL.", at: Date.UTC(2026, 11, 10) / 1000 },
      { id: 2, author: "launch__lead", body: "No edits were made yet.", userSummary: null, at: Date.UTC(2026, 11, 11) / 1000 },
    ],
    commentsOmitted: 3,
    block: { event: 7, options: ["Use /pricing", "Skip the comparison"], at: Math.floor(Date.now() / 1000) - 3 * 3600 - 60 } };
  const password = publication({ id: "l-pw", platform: "indielineup", kind: "directory-listing", status: "failed",
    needsPassword: { message: "The saved password was refused." } });
  const html = render([redditReply, published, password, publication({ id: "l-g2", platform: "g2", kind: "directory-listing", status: "pending_approval" })],
    [], { items: [blocker], more: 2 });
  assert.match(html, /<div class="cmp-deck">[^]*?<strong>Pia<\/strong>[^]*?<span>1 of 4<\/span>/,
    "what holds things up comes first: the task, then the held listing, the listing to check and the draft");
  assert.match(html, /<strong>Pia<\/strong><span>asks you · 3 h<\/span><span class="cmp-pager">/, "how long the task has waited");
  assert.match(html, /<h3 id="[^"]+" class="cmp-bq-h">Write the comparison page<\/h3><div class="cmp-bq-wait"><b>WAITING ON YOU<\/b><div class="doc-prose cmp-bq-md"><p>I need the brand&#x27;s pricing page URL before I can write the comparison\.<\/p><\/div><\/div>[^]*?<div class="cmp-bq-foot"><details class="cmp-bq-thread"><summary>Task and comments \(5\)<svg/,
    "the title and plain summary up front, then the thread folded away in the foot, counting the comments left out");
  assert.match(html, /<a class="cmp-link cmp-view" href="\/approvals\?task=[^"]+">View in Approvals<\/a>/, "the blocker opens in Approvals too");
  assert.doesNotMatch(html, /cmp-bq-latest|>Latest</, "the thread replaces the Latest line");
  const thread = html.match(/<details class="cmp-bq-thread">[^]*?<\/details>/)?.[0] ?? "";
  assert.match(thread, /<h4>Task<\/h4><p class="kanban-summary doc-compact task-detail-text">Write the Gamma comparison page\.<\/p><div class="doc-prose doc-compact task-detail-text"><p>Write a <strong>comparison page<\/strong> against <a href="https:\/\/gamma\.app"/,
    "the task's summary, then its full description drawn as Markdown");
  assert.match(thread, /3 older comments aren’t shown here\. <a href="\/tasks\?task=campaign-launch%2Ft_8f2a#task-detail">Open the task<\/a>/);
  assert.match(thread, /<ol class="task-comments"><li><div class="task-comment-heading"><span class="task-comment-avatar" aria-hidden="true">PU<\/span><strong title="launch__publisher">Publisher<\/strong><time dateTime="2026-12-10T00:00:00.000Z">Dec 10<\/time><\/div><p class="kanban-summary doc-compact task-detail-text">Asked for the pricing page URL\.<\/p><div class="doc-prose doc-compact task-detail-text"><p>Need the pricing URL:<\/p><ol[^>]*><li>Open the site\.<\/li><li>Copy the <strong>pricing<\/strong> link\.<\/li><\/ol><\/div><\/li><li>[^]*?<strong title="launch__lead">Lead<\/strong><time[^>]*>Dec 11<\/time><\/div><div class="doc-prose doc-compact task-detail-text"><p>No edits were made yet\.<\/p><\/div><\/li><\/ol>/,
    "every comment, oldest first: its author, date, summary and full text, all visible inside the fold");
  assert.doesNotMatch(thread.slice(1), /Original comment|<details/, "no fold inside the fold");
  assert.doesNotMatch(thread, /<details [^>]*open/, "closed until the reviewer opens it");
  assert.match(html, /role="group" aria-label="Answers the task offers">[^]*?<strong>Use \/pricing<\/strong><em>Choose →<\/em><\/button>[^]*?<strong>Skip the comparison<\/strong>/);
  assert.match(html, /<input [^>]*aria-label="Or tell Pia something else" placeholder="Or tell Pia something else" name="reply"\/><button type="submit" class="cmp-bq-send" aria-label="Send and continue">/);
  assert.doesNotMatch(html, />Continue<\/button>|Answer in Approvals/, "a blocked task continues only with an answer");
  assert.match(html, /<summary>Technical details<svg[^]*?<\/summary><pre>Task: t_8f2a\nBoard: campaign-launch\nAgent: launch__publisher\nWaiting since: \d{4}-\d\d-\d\d \d\d:\d\d UTC<\/pre>/);
  assert.match(html, /href="\/tasks\?task=campaign-launch%2Ft_8f2a#task-detail">Open task<\/a>/);
  assert.match(html, /<h2 id="cmp-waiting-h" class="cmp-h2">Approvals &amp; blockers<\/h2><span class="cmp-count">6<\/span><a class="cmp-see-all" href="\/approvals\?campaign=launch">See all/,
    "everything waiting counts under Approvals & blockers: the task, 2 more on the board, 2 held listings and a draft");
  assert.match(html, /2 more tasks need your answer on the board\./);
  assert.doesNotMatch(html, /cmp-blocked|cmp-block-|>Blocked<\/h2>|All caught up/, "no separate Blocked section, and nothing caught up");

  const held = render([password]);
  assert.match(held, /<strong>IndieLineup<\/strong><span>needs you<\/span>[^]*?<h3 class="cmp-bq-h">IndieLineup needs its password<\/h3><div class="cmp-bq-wait"><b>WAITING ON YOU<\/b><p class="cmp-bq-p">The saved password was refused\.<\/p><\/div>[^]*?href="\/approvals\/launch\/l-pw"[^>]*>Add password</);

  const older = { ...blocker, block: { event: 7, options: [] } };
  assert.match(render([], [], { items: [older], more: 0 }), /<strong>Pia<\/strong><span>asks you<\/span>[^]*?placeholder="Reply to Pia: answer, or say what to do instead"/,
    "an agent that doesn't say when the task stopped, and a task with no offered answers");

  const crash = "pid 32586 exited with code 130 [owner admission settled interrupted]";
  const stopped = render([], [], { more: 0, items: [{ ...blocker, reason: crash, summary: "The run failed twice in a row, so OMA paused the task.",
    stopped: true, block: { event: 9, options: [], at: null } }] });
  assert.match(stopped, /<strong>Pia<\/strong><span>paused by OMA<\/span>[^]*?<div class="doc-prose cmp-bq-md"><p>The run failed twice in a row, so OMA paused the task\.<\/p><\/div>/);
  assert.match(stopped, /<button [^>]*type="button">Try again<\/button><button [^>]*type="button">Close task<\/button>/, "nobody asked a question: try again or close it");
  assert.match(stopped, /placeholder="Or tell Pia what to change, then try again"/);
  assert.doesNotMatch(html + stopped, /Don’t publish it/, "only a delivery card can be dropped from here");

  const card = render([], [], { more: 0, items: [{ ...blocker, title: "Canva Alternative: 7 Tools Compared",
    block: { event: 12, options: ["Done — published the rewrite on the live post"] },
    delivery: { campaignId: "launch", id: "c".repeat(32), revision: 2 } }] });
  assert.match(card, /<strong>Done — published the rewrite on the live post<\/strong>[^]*?<button [^>]*type="button"><svg[^]*?<\/svg>Don’t publish it<\/button>/,
    "whatever the publisher offers, the owner can choose not to publish it");
  assert.match(stopped, /<pre>Task: t_8f2a\n[^<]*\n\nLast error:\npid 32586 exited with code 130 \[owner admission settled interrupted\]<\/pre>/,
    "the exit stays in the technical details, and no comment does: the thread has them");
  assert.doesNotMatch(stopped.replace(/<pre>[^]*?<\/pre>/g, ""), /exited with code|cmp-bq-latest/, "no exit codes on the card itself");

  // The agent's Markdown: a short card draws its links and steps; a long one previews plain words until opened.
  const steps = "Open [Search Console](https://search.google.com/search-console):\n\n1. Choose **HTML tag**.\n2. Paste it below.";
  const marked = render([], [], { more: 0, items: [{ ...blocker, summary: steps }] });
  assert.match(marked, /<div class="doc-prose cmp-bq-md"><p class="doc-lead-in">Open <a href="https:\/\/search\.google\.com\/search-console" target="_blank" rel="noopener noreferrer nofollow">Search Console<\/a>:<\/p><ol class="doc-steps" start="1">/);
  const folded = render([], [], { more: 0, items: [{ ...blocker, summary: steps + " Then wait for OMA to check access.".repeat(6) }] });
  assert.match(folded, /<p class="cmp-bq-p">Open Search Console: Choose HTML tag\. Paste it below\. Then wait[^<]*<\/p><button type="button" class="cmp-bq-more">Show all<\/button>/);

  const crowded = render([blog, xReply, redditReply, reply("r1", "LocalLLaMA", "pending_approval"), reply("r2", "opensource", "pending_approval")], [],
    { items: [blocker], more: 0 });
  assert.match(crowded, /<span>1 of 6<\/span>/, "however many cards wait, the pager steps through them all");
  assert.equal(crowded.match(/class="cmp-dlayer"/g)?.length, 2, "two sheets show under the card, however many follow");
});

test("Ask for changes hands the draft to the chat beside the page", () => {
  const without = render([redditReply]);
  assert.doesNotMatch(without, /cmp-chat|Ask for changes/, "no chat beside the page, no Ask for changes to send nowhere");
  const html = render([redditReply], [], undefined, () => {});
  assert.doesNotMatch(html, /cmp-chat|ask-the-agents/, "the campaign's chat is the console's own, beside the page");
  assert.match(html, /<button type="button" class="apx-text">Ask for changes<\/button>/);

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
