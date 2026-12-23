/**
 * The calendar's boards: which part of its day a card sits in, which posts share a stack, what a day's header and panel
 * say, and that nothing waiting on the owner goes out of sight. Also the two reads behind the opened card and the dots.
 */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentType, type ReactElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";

import {
  campaignLook, cardTile, cardTitle, dayLine, dayPart, daySlots, dayTag, destinationLabel, partLabel, placeCards, smallHours, togetherLine,
  type BoardStatus, type Placed,
} from "../app/(console)/(workspace)/calendar/calendar-board";
import { slidesOf } from "../app/(console)/(workspace)/calendar/publication-preview";
import type { CalendarPublication, PublicationCalendar } from "../lib/server/agent-publications";

const require = createRequire(import.meta.url);
const real = {
  workspace: require("../lib/server/agent-workspace.ts") as typeof import("../lib/server/agent-workspace"),
  publications: require("../lib/server/agent-publications.ts") as typeof import("../lib/server/agent-publications"),
};

/** Puts `exports` in place of a module until the test ends. */
function stub(t: TestContext, path: string, exports: object) {
  const file = require.resolve(path);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
}
/** Loads a module again, so it reads the stubs in place now. */
function fresh<T>(t: TestContext, path: string): T {
  const file = require.resolve(path);
  const previous = require.cache[file];
  delete require.cache[file];
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
  return require(file) as T;
}

const render = (element: ReactElement) => {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
};

let made = 0;
const post = (at: string | null, fields: Partial<CalendarPublication> = {}): CalendarPublication => ({
  campaignId: "social", campaignName: "Social & community", id: String(made += 1).padStart(32, "0"), revision: 1, status: "approved", kind: "post",
  platform: "x", account: "", title: `Post ${made}`, excerpt: "Hello", mediaCount: 0, approvalSource: null, url: "", error: "", scheduledAt: at,
  scheduleVersion: 1, scheduleEditable: true, at, basis: "scheduled", ...fields,
});
const plan = (at: string, fields: Partial<CalendarPublication> = {}) => post(at, { status: "draft", title: "", excerpt: "", planned: true, ...fields });
const blocked = (meant: string | null, fields: Partial<CalendarPublication> = {}) =>
  post(null, { basis: "blocked", deliveryState: "blocked", scheduledAt: meant, blockedReason: "The site asked for a new password.", ...fields });

const zone = (timeZone: string) => ({
  day: new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }),
  clock: new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
});
const days = ["2035-01-15", "2035-01-16"];

test("a card sits on its day in the reader's zone, and one that stopped on the day it was meant for", () => {
  const late = post("2035-01-15T23:30:00Z");
  const stopped = blocked("2035-01-16T09:00:00Z");
  const placed = placeCards([late, stopped, blocked(null), post("2035-01-20T09:00:00Z")], days, zone("UTC"));
  assert.deepEqual(placed.map(({ item, day, minutes, status }) => [item, day, minutes, status]),
    [[late, "2035-01-15", 1410, "scheduled"], [stopped, "2035-01-16", 540, "blocker"]]);
  const [east] = placeCards([late], days, zone("Asia/Kathmandu"));
  assert.deepEqual([east.day, east.minutes], ["2035-01-16", 5 * 60 + 15]);
});

test("a day has a morning, an afternoon and an evening, and the small hours stay on their own day", () => {
  assert.deepEqual([0, 359, 360, 719, 720, 1019, 1020, 1439].map(dayPart),
    ["morning", "morning", "morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
  assert.deepEqual([359, 360].map(smallHours), [true, false]);
  assert.deepEqual(partLabel("morning", false), { name: "Morning", from: "6 AM–", to: "12 PM" });
  assert.deepEqual(partLabel("evening", false), { name: "Evening", from: "5 PM–", to: "6 AM" });
  // With something at 2 AM on the board, the hours say where it is.
  assert.equal(partLabel("morning", true).from, "12 AM–");
  assert.equal(partLabel("evening", true).to, "12 AM");
});

test("posts that share a minute share a stack, the one that waits on the owner on top", () => {
  const cards = placeCards([
    post("2035-01-15T08:00:00Z"), post("2035-01-15T06:30:00Z"), post("2035-01-15T08:00:40Z"), blocked("2035-01-15T08:00:00Z"),
  ], days, zone("UTC"));
  const slots = daySlots(cards);
  assert.deepEqual(slots.map(({ key, cards }) => [key, cards.map(({ status }) => status)]),
    [["2035-01-15/390", ["scheduled"]], ["2035-01-15/480", ["blocker", "scheduled", "scheduled"]]]);
  assert.equal(togetherLine(slots[1].cards), "3 posts go out together");
  assert.equal(togetherLine([{ status: "published" }, { status: "published" }]), "2 posts went out together");
  assert.equal(togetherLine([{ status: "scheduled" }]), "1 post goes out", "the others were moved from the panel");
});

test("a day is Ready once OMA has made all of it, and its panel says what matters first", () => {
  const of = (...statuses: BoardStatus[]) => statuses.map((status) => ({ status })) as Placed[];
  assert.equal(dayTag([]), null);
  assert.equal(dayTag(of("published", "approval", "blocker")), "ready");
  assert.equal(dayTag(of("published", "planning")), "planning");
  assert.equal(dayLine(of("planning", "planning", "planning", "planning")), "4 plans · all being planned");
  assert.equal(dayLine(of("approval")), "1 plan · needs approval");
  assert.equal(dayLine(of("published", "approval", "blocker", "approval", "planning")), "5 plans · 1 blocked · 2 need approval");
  assert.equal(dayLine(of("published", "approval")), "2 plans · 1 needs approval · 1 published");
});

test("a plan is called what it will be", () => {
  const named = (platform: string, kind: CalendarPublication["kind"] = "post") => destinationLabel({ platform, kind });
  assert.deepEqual([named("email"), named("tiktok"), named("wordpress"), named("instagram"), named("reddit", "reply"), named("github", "pull-request")],
    ["Email", "TikTok video", "Web page", "Instagram post", "Reddit reply", "GitHub pull request"]);
  const docs = campaignLook({ id: "dev", name: "Developer tutorials" });
  const answers = campaignLook({ id: "ai", name: "AI search & citations" });
  const page = plan("2035-01-15T09:00:00Z", { platform: "github", kind: "pull-request" });
  assert.equal(cardTitle(page, docs), "Docs page");
  assert.equal(cardTitle({ ...page, status: "pending_approval", title: "Add the quick start" }, docs), "Add the quick start");
  assert.match(cardTile({ platform: "wordpress", kind: "post" }, answers), /ai\.svg$/);
  assert.match(cardTile({ platform: "x", kind: "post" }, answers), /x\.svg$/);
});

type View = typeof import("../app/(console)/(workspace)/calendar/calendar-view");
const campaigns = [{ id: "social", name: "Social & community" }];
function draw(t: TestContext, publications: CalendarPublication[], more: { mode?: "week" | "month"; planned?: CalendarPublication[] } = {}) {
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const { CalendarView } = fresh<View>(t, "../app/(console)/(workspace)/calendar/calendar-view.tsx");
  const calendar: PublicationCalendar = { publications, planned: more.planned ?? [], skipped: 0, truncated: false, unavailableCampaigns: [] };
  return render(createElement(CalendarView, { mode: more.mode ?? "week", week: "2035-01-15", month: "2035-01", campaigns, calendar })).replaceAll("<!-- -->", "");
}
const part = (html: string, name: string) => html.split('<div class="cal-part"').find((piece) => piece.startsWith(` data-part="${name}"`)) ?? "";

test("the week board sets each card in its part of the day and says when a part has nothing", (t) => {
  const html = draw(t, [
    post("2035-01-15T09:00:00Z", { title: "Morning post" }), post("2035-01-16T14:00:00Z", { title: "First of two" }), post("2035-01-16T14:00:00Z", { title: "Second of two" }),
  ]);
  assert.match(part(html, "morning"), /9:00 AM<\/span><button[^>]*aria-label="Morning post · Scheduled · 9:00 AM · Social &amp; community"/);
  const afternoon = part(html, "afternoon");
  assert.match(afternoon, /2:00 PM<small> · 2 posts<\/small>/);
  assert.match(afternoon, /class="cal-stack"[^>]*aria-label="2 posts at 2:00 PM"/);
  assert.match(part(html, "evening"), /Nothing planned/);
  assert.doesNotMatch(afternoon, /Nothing planned/);
  assert.match(html, /<a[^>]*aria-current="page"[^>]*href="\/calendar\?week=2035-01-15"[^>]*>Week<\/a>/);
  assert.match(html, /href="\/calendar\?view=month&amp;month=2035-01"[^>]*>Month<\/a>/);
});

test("the month board shows a day's first two cards, then counts the rest", (t) => {
  const four = [9, 10, 11, 12].map((hour) => plan(`2035-01-16T${String(hour).padStart(2, "0")}:00:00Z`));
  const html = draw(t, [post("2035-01-15T09:00:00Z", { status: "published", basis: "published" })], { mode: "month", planned: four });
  assert.match(html, /aria-label="Tue 16 January, 4 plans · all being planned"[^>]*>16<\/button>/);
  assert.match(html, /aria-label="2 more on Tue 16 January">\+2<span> more<\/span>/);
  assert.equal(html.split('data-status="planning" data-short').length - 1, 2);
  // The year's months take the small month's place, with a dot on the one something went live in.
  assert.match(html, /aria-label="January 2035, something went live"[^>]*data-published="true"[^>]*>Jan</);
  assert.doesNotMatch(html, /Nothing planned|cal-part/);
});

test("what waits on the owner stays in sight and is counted, whichever days are shown", (t) => {
  const html = draw(t, [blocked("2035-01-16T13:00:00Z", { title: "Stopped this week" }), blocked("2034-12-04T13:00:00Z", { title: "Stopped last month" })]);
  assert.match(part(html, "afternoon"), /Stopped this week[^]*?cal-card-state">Blocked/);
  const list = html.slice(html.indexOf('class="cal-loose"'));
  assert.match(list, /No time on the board <b>1<\/b>[^]*Stopped last month/);
  assert.doesNotMatch(list, /Stopped this week/);
  assert.match(html, /<span>Blocked<\/span><b class="cal-count" data-status="blocker">2<\/b>/);
});

test("an opened card names its campaign, its account and where to see it live", (t) => {
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const { CalendarPopover } = fresh<typeof import("../app/(console)/(workspace)/calendar/calendar-popover")>(t, "../app/(console)/(workspace)/calendar/calendar-popover.tsx");
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  const formats = { time: format({ hour: "numeric", minute: "2-digit" }), weekday: format({ weekday: "short" }),
    monthDay: format({ month: "short", day: "numeric" }), full: format({ dateStyle: "medium", timeStyle: "short" }) };
  const open = (item: CalendarPublication) => render(createElement(CalendarPopover, { item, zone: "UTC", formats, anchor: null, onClose() {} })).replaceAll("<!-- -->", "");
  const live = { status: "published", basis: "published", scheduleEditable: false, url: "https://example.com/1", account: "useoma" } as const;
  const html = open(post("2035-01-15T08:00:00Z", { ...live, platform: "linkedin", mediaCount: 5 }));
  assert.match(html, /<b>Social &amp; community<\/b>[^]*>Published<\/span>/);
  assert.match(html, /<span>Jan 15, Mon · 8:00 AM<\/span>/);
  assert.match(html, /<strong>LinkedIn post<\/strong><small>@useoma<\/small>/);
  assert.match(html, /href="\/approvals\/social\/0+\d+">Open full preview ↗<\/a>/);
  assert.match(html, />View on LinkedIn ↗<\/a>/);
  assert.equal(html.split('class="cal-slide" data-waiting').length - 1, 3, "its pictures are on their way");
  assert.match(open(post("2035-01-15T08:00:00Z", { ...live, platform: "wordpress" })), />View post ↗<\/a>/);
  assert.match(open(post("2035-01-15T08:00:00Z", { ...live, platform: "g2", kind: "directory-listing" })), />View listing ↗<\/a>/);
});

test("a post's slides are its pictures and films, or its document's pages", () => {
  const media = (kind: string, role?: string, url = "https://cdn.example/1.png") => ({ assetId: `${kind}-${role ?? ""}`, kind, url, alt: "", ...(role && { role }) });
  assert.equal(slidesOf("instagram", [media("image"), media("image", "cover"), media("video"), media("image", undefined, "")]).length, 2);
  assert.deepEqual(slidesOf("linkedin", [media("document"), media("image", "page"), media("image", "page"), media("image", "cover")]).map(({ role }) => role), ["page", "page"]);
});

test("the page reads only the days it shows, so what waits on the owner is never cut off a longer read", async (t) => {
  const css = require.extensions[".css"];
  require.extensions[".css"] = () => {};
  t.after(() => { if (css) require.extensions[".css"] = css; else delete require.extensions[".css"]; });
  const asked: unknown[] = [];
  stub(t, "../lib/dal.ts", { requireUser: async () => ({ id: "owner" }) });
  stub(t, "../lib/server/first-session.ts", { readOpenStep: async () => null });
  stub(t, "../lib/server/agent-workspace.ts", { ...real.workspace, loadAgentWorkspace: async () => ({ records: { campaigns } }) });
  stub(t, "../lib/server/agent-publications.ts", { ...real.publications, loadPublicationCalendar: async (range: unknown) => {
    asked.push(range);
    return { publications: [], skipped: 0, truncated: false, unavailableCampaigns: [] };
  } });
  stub(t, "../app/actions/workspace.ts", { updateCampaignPublicationAction: async () => ({}) });
  stub(t, "../app/actions/tasks.ts", { answerBlockedTask: async () => ({}) });
  const { default: CalendarPage } = fresh<{ default: ComponentType<{ searchParams: Promise<object> }> }>(t, "../app/(console)/(workspace)/calendar/page.tsx");
  const show = async (query: object) => {
    const stream = await renderToReadableStream(createElement(CalendarPage, { searchParams: Promise.resolve(query) }));
    await stream.allReady;
    return new Response(stream).text();
  };
  assert.match(await show({ week: "2035-01-31" }), /class="cal-page" data-mode="week"/);
  assert.match(await show({ view: "month", month: "2035-02" }), /class="cal-page" data-mode="month"/);
  assert.deepEqual(asked, [
    { start: "2035-01-30T00:00:00.000Z", end: "2035-02-08T00:00:00.000Z" }, { start: "2035-01-28T00:00:00.000Z", end: "2035-03-06T00:00:00.000Z" },
  ]);
});

test("the calendar's route can answer with only the times things went live", async (t) => {
  let signedIn = true;
  stub(t, "../lib/dal.ts", { getSessionUser: async () => signedIn ? { id: "owner" } : null });
  stub(t, "../lib/server/agent-publications.ts", { ...real.publications, loadPublicationCalendar: async () => ({
    publications: [post("2035-01-15T08:00:00Z", { status: "published", basis: "published" }), post("2035-01-16T08:00:00Z"), blocked(null)],
    planned: [plan("2035-01-17T08:00:00Z")], skipped: 0, truncated: false, unavailableCampaigns: [] }) });
  const { GET } = fresh<typeof import("../app/api/workspace/calendar/route")>(t, "../app/api/workspace/calendar/route.ts");
  const ask = (more = "") => GET(new Request(`http://oma.test/api/workspace/calendar?start=2035-01-01T00:00:00Z&end=2035-02-01T00:00:00Z${more}`));
  assert.deepEqual(await (await ask("&only=published")).json(), { published: [Date.parse("2035-01-15T08:00:00Z")] });
  assert.equal((await (await ask()).json()).publications.length, 3);
  signedIn = false;
  assert.equal((await ask("&only=published")).status, 401);
});

test("an opened card reads one publication's words and media, for the signed-in owner only", async (t) => {
  let signedIn = true;
  const { WorkspaceRequestError } = real.workspace;
  const media = [{ assetId: "a1", kind: "image", url: "https://cdn.example/1.png", alt: "" }];
  stub(t, "../lib/dal.ts", { getSessionUser: async () => signedIn ? { id: "owner" } : null });
  stub(t, "../lib/server/agent-publications.ts", { ...real.publications, readCampaignPublication: async (campaign: string, id: string) => {
    if (campaign === "down") throw new WorkspaceRequestError(503, "Couldn’t reach the agent workspace.");
    return id === "gone" ? null : { id, revision: 4, content: { text: "Hello", media }, approval: { approvedBy: "owner" } };
  } });
  const { GET } = fresh<typeof import("../app/api/campaigns/[id]/publications/[publicationId]/route")>(t, "../app/api/campaigns/[id]/publications/[publicationId]/route.ts");
  const ask = (id: string, publicationId = "p1") => GET(new Request("http://oma.test"), { params: Promise.resolve({ id, publicationId }) });
  const answer = await ask("social");
  assert.deepEqual([answer.status, answer.headers.get("cache-control"), await answer.json()], [200, "private, no-store", { revision: 4, text: "Hello", media }]);
  assert.equal((await ask("social", "gone")).status, 404);
  const down = await ask("down");
  assert.deepEqual([down.status, await down.json()], [503, { error: "Couldn’t reach the agent workspace." }]);
  signedIn = false;
  assert.equal((await ask("social")).status, 401);
});
