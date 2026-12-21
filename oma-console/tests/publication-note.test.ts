/** OMA's note on a post it published in another form than approved: read from the result, shown as one calm line where
 * the post's result shows, cut short with the rest behind "More", and never shown when it reads like a log. */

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

import { PublicationNote } from "../components/publication-note";
import { wentOutToday } from "../lib/campaign-overview";
import { historyItem } from "../lib/history";
import { noteLineLength, ownerNote, shortNote } from "../lib/publication-note";
import { listCampaignPublications, loadPublicationCalendar } from "../lib/server/agent-publications";

// The pages' server actions need a request, and these tests render without one.
const require = createRequire(import.meta.url);
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}), updateAppLoginAction: async () => ({}) },
  "../app/actions/tasks.ts": { answerBlockedTask: async () => ({}) },
  "../app/actions/history.ts": { loadMoreHistoryAction: async () => ({ items: [], nextBefore: null }) },
  // A minute after the post went out: the same day in every time zone.
  "../components/use-now.ts": { useNow: () => Date.parse("2035-01-02T09:01:00Z") },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { HistoryView } = require("../app/(console)/(workspace)/history/history-view.tsx") as
  typeof import("../app/(console)/(workspace)/history/history-view");
const { CalendarPopover } = require("../app/(console)/(workspace)/calendar/calendar-popover.tsx") as
  typeof import("../app/(console)/(workspace)/calendar/calendar-popover");
const { CaughtUp } = require("../app/(console)/(workspace)/approvals/caught-up.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/caught-up");

const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider,
  { value: router as never }, element));

const note = "LinkedIn refused the PDF, so the 6 pages went out as pictures.";

test("a note in plain words is kept on one line; one that reads like a log is never shown", () => {
  assert.equal(ownerNote(note), note);
  assert.equal(ownerNote("  LinkedIn refused the PDF,\n so the 6 pages went out as pictures.  "), note, "one line");
  assert.equal(ownerNote("Instagram's daily limit was used up, so it went out at 9:40 instead."),
    "Instagram's daily limit was used up, so it went out at 9:40 instead.");
  for (const technical of [
    '{"error": "document rejected", "code": 100}',
    "[object Object]",
    "Traceback (most recent call last):\n  File \"publish.py\", line 12, in send\nValueError: bad pdf",
    "TypeError: Cannot read properties of undefined (reading 'urn')",
    "Error: upload failed",
    "LinkedIn answered HTTP 422, so it went out as pictures.",
    "Posted as urn:li:share:7002 after the PDF failed.",
    "Went out as pictures (asset 3f2a9c1b8e7d6a5f4c3b).",
    "Fell back to LINKEDIN_CREATE_POST with images.",
    "See https://www.linkedin.com/feed/update/1 for the post.",
    "Uploaded /tmp/oma/pages/p1.jpg instead.",
    "1234567890 9876543210",
    "",
    "   ",
    null,
    undefined,
  ]) assert.equal(ownerNote(technical), "", String(technical));
});

test("a long note shows its start, cut at a word, with the whole note on hover and behind More", () => {
  assert.equal(shortNote(note), note);
  const long = "LinkedIn refused the PDF because it was larger than the 100 page limit for documents, so OMA posted the first "
    + "twenty pages as pictures and kept the rest for a second post next week.";
  const short = shortNote(long);
  assert.ok(short.length <= noteLineLength, short);
  assert.match(short, /^LinkedIn refused the PDF because .* [a-z]+…$/);

  const plain = renderToStaticMarkup(createElement(PublicationNote, { note }));
  assert.match(plain, /^<p class="ds-oma-note"><svg [^>]*class="lucide lucide-info" aria-hidden="true">.*<\/svg><span><b>Note from OMA:<\/b> /);
  assert.ok(plain.endsWith(`<b>Note from OMA:</b> ${note}</span></p>`), "the whole note, with nothing to open");
  const cut = renderToStaticMarkup(createElement(PublicationNote, { note: long, as: "span" }));
  assert.ok(cut.startsWith(`<span class="ds-oma-note" title="${long}">`), "the whole note on hover");
  assert.ok(cut.includes(`<b>Note from OMA:</b> ${short} <button type="button" class="ds-quiet" data-tone="link" aria-expanded="false">More</button>`));
  assert.equal(renderToStaticMarkup(createElement(PublicationNote, { note: "" })), "", "no note, no line");
});

test("the Console reads the note from what went out: the post list, the calendar and History", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "oma-note-"));
  const socket = join(directory, "workspace.sock");
  const original = process.env.OMA_WORKSPACE_SOCKET;
  const id = (letter: string) => letter.repeat(32);
  const post = {
    revision: 1, approval: null, task_id: null, created_at: "t", updated_at: "t", platform: "linkedin", kind: "post",
    account: { id: "acct", name: "Demo" }, content: { text: "Six slides on pricing." },
  };
  const at = "2035-01-02T09:00:00+00:00";
  const receipt = { provider_id: "urn:li:share:1", url: "https://www.linkedin.com/feed/update/urn:li:share:1/", published_at: at };
  const day = { campaign_id: "demo", campaign_name: "Demo", revision: 1, kind: "post", platform: "linkedin", account: null,
    title: null, excerpt: "Six slides on pricing.", media_count: 6, approval_source: "human", url: receipt.url, error: null,
    schedule_version: 1, schedule_editable: false, scheduled_at: null, calendar_at: at, calendar_basis: "published" };
  const server = createServer((request, response) => {
    if (request.url?.startsWith("/workspace/calendar")) {
      response.end(JSON.stringify({ start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [
        { ...day, id: id("a"), status: "published", note },
        { ...day, id: id("b"), status: "published", note: '{"error": "pdf"}' },
        { ...day, id: id("c"), status: "published", note: 42 },
        { ...day, id: id("d"), status: "published" },
      ] }));
      return;
    }
    response.end(JSON.stringify({ campaign_id: "demo", mode: "approve", next_cursor: null, publications: [
      { ...post, id: id("a"), status: "published", result: { ...receipt, note } },
      { ...post, id: id("b"), status: "published", result: { ...receipt, note: "Traceback (most recent call last):" } },
      { ...post, id: id("c"), status: "published", result: { ...receipt, note: ["not", "words"] } },
      { ...post, id: id("d"), status: "published", result: receipt },
    ] }));
  });
  t.after(async () => {
    if (original === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = original;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  // The post list (the campaign page, Approvals and the chat's post card read it).
  const { publications, skipped } = await listCampaignPublications("demo");
  assert.equal(skipped, 0, "a bad note never hides the post");
  assert.deepEqual(publications.map(({ result }) => result?.note), [note, undefined, undefined, undefined]);
  assert.deepEqual(publications[3].result, { providerId: "urn:li:share:1", url: receipt.url, publishedAt: at });
  const [out, plain] = wentOutToday(publications.filter(({ id: item }) => [id("a"), id("d")].includes(item)),
    new Date("2035-01-02T09:01:00Z"));
  assert.equal(out.note, note, "the campaign page's \"Went out today\" carries it");
  assert.equal("note" in plain, false);
  const caught = render(createElement(CaughtUp, { groups: [{ id: "demo", name: "Demo", items: publications, skipped: 0 }] }));
  assert.match(caught, /<small><i class="cu-dot"[^>]*><\/i>Demo<\/small><span class="ds-oma-note">.*<b>Note from OMA:<\/b> LinkedIn refused the PDF, so the 6 pages went out as pictures\.<\/span><\/span><\/span>/,
    "Approvals' \"Went out today\" shows it under the post");
  assert.equal(caught.match(/Note from OMA/g)?.length, 1, "only the post with a note in plain words");

  // The calendar (and the chat's "Went out" rows, which read it).
  const calendar = await loadPublicationCalendar({ start: "2035-01-01T00:00:00Z", end: "2035-02-01T00:00:00Z" });
  assert.equal(calendar.skipped, 0);
  assert.deepEqual(calendar.publications.map((item) => item.note), [note, undefined, undefined, undefined]);
  const formats = { time: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }),
    monthDay: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat("en", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) };
  const detail = render(createElement(CalendarPopover, { item: calendar.publications[0], zone: "UTC", formats, anchor: null, onClose() {} }));
  assert.match(detail, /<p class="ds-oma-note[^"]*">.*<b>Note from OMA:<\/b> LinkedIn refused the PDF, so the 6 pages went out as pictures\.<\/span><\/p>/);
  assert.doesNotMatch(detail, /ds-problem/, "a note, not an error");
  assert.doesNotMatch(render(createElement(CalendarPopover, { item: calendar.publications[1], zone: "UTC", formats, anchor: null, onClose() {} })),
    /Note from OMA|error/);
});

test("History shows the note under what went out, and only there", () => {
  const row = (fields: Record<string, unknown>) => historyItem.parse({ key: `p:${fields.event}`, at: "2035-01-02T09:12:00+00:00",
    actor: "oma", by: null, campaign_id: "social", campaign_name: "Social", reason: null,
    publication: { id: "a".repeat(32), revision: 1, status: "published", kind: "post", platform: "linkedin", title: null,
      excerpt: "Six slides on pricing.", url: "https://www.linkedin.com/feed/update/1/" }, ...fields });
  const posted = row({ event: "posted", note });
  assert.equal(posted.note, note);
  assert.equal(row({ event: "approved", actor: "person", by: "user-1", note }).note, undefined);
  assert.equal(row({ event: "posted", note: "status code 500" }).note, undefined);
  assert.equal(row({ event: "posted", note: { text: note } }).note, undefined, "a bad note never hides the row");
  assert.equal(row({ event: "posted" }).note, undefined);

  const html = render(createElement(HistoryView, { viewer: { id: "user-1", email: "owner@example.com" }, campaigns: [],
    first: { items: [posted], nextBefore: null, unavailable: [], skipped: 0 } }));
  assert.match(html, /OMA<\/b> posted the LinkedIn post “Six slides on pricing\.”<\/p><p class="ds-oma-note">.*<b>Note from OMA:<\/b> LinkedIn refused the PDF, so the 6 pages went out as pictures\.<\/span><\/p><p class="history-meta">/);
});
