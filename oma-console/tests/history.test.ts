/** History rows read as one plain sentence each, offer one action for where the post stands, and group by day. */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  filterHistory, historyAction, historyDays, historyDetail, historyItem, historyPosts, historyRemake, historySentence,
  type HistoryItem,
} from "../lib/history";
import { railDestinationOf } from "../lib/console-rail";

const viewer = { id: "user-1", email: "owner@example.com" };
const links = { approval: (campaign: string, id: string) => `/approvals/${campaign}/${id}`,
  task: (board: string, id: string) => `/tasks?task=${board}/${id}` };
const id = "a".repeat(32);

function row(fields: Record<string, unknown>): HistoryItem {
  return historyItem.parse({ key: "p:x", at: "2035-01-02T09:12:00+00:00", actor: "person", by: "user-1",
    campaign_id: "social", campaign_name: "Social", reason: null, ...fields });
}

const post = (status: string, extra: Record<string, unknown> = {}) => ({ id, revision: 1, status, kind: "post",
  platform: "x", account: { handle: "acme" }, title: null, excerpt: "New colours.\nIn stores Friday.", url: null, ...extra });

test("each row is one sentence: who, what they did, and to which post or card", () => {
  assert.equal(historySentence(row({ event: "approved", publication: post("approved") }), viewer),
    "You approved the X post “New colours.”");
  assert.equal(historySentence(row({ event: "approved", actor: "oma", by: null, publication: post("approved") }), viewer),
    "OMA approved the X post “New colours.” by itself, as the campaign’s settings say");
  assert.equal(historySentence(row({ event: "posted", actor: "oma", by: null, publication: post("published") }), viewer),
    "OMA posted the X post “New colours.”");
  assert.equal(historySentence(row({ event: "opened_pull_request", actor: "oma", by: null,
    publication: post("published", { kind: "pull-request", platform: "github", title: "Add the guide" }) }), viewer),
  "OMA opened the GitHub pull request “Add the guide”");
  assert.equal(historySentence(row({ event: "rejected", by: "someone@example.com", publication: post("stopped") }), viewer),
    "someone@example.com rejected the X post “New colours.”");
  const answered = row({ event: "answered", by: "OWNER@example.com", publication: null, reason: "Chose: \"Done\"",
    task: { board: "campaign-social", id: "t_2", title: "Connect YouTube", summary: null, role: null, asked_by_person: false } });
  assert.equal(historySentence(answered, viewer), "You answered Connect YouTube");
  assert.equal(historyDetail(answered), "\"Done\"");
});

test("a directory listing is sent until a check finds it live, and only then offers its live link", () => {
  const listing = (state: string, url: string) => row({ event: "posted", actor: "oma", by: null, publication: post("published",
    { kind: "directory-listing", platform: "verifiedtools-info", title: "Demo", url, listing_state: state }) });
  const sent = listing("sent", "https://www.verifiedtools.info/preview/244c");
  assert.equal(historySentence(sent, viewer), "OMA sent the Verifiedtools Info directory listing “Demo”");
  assert.equal(historyDetail(sent), "Waiting for Verifiedtools Info’s review.");
  assert.deepEqual(historyAction(sent, links),
    { kind: "view", label: "See what OMA sent", href: "https://www.verifiedtools.info/preview/244c" });
  const live = listing("live", "https://www.verifiedtools.info/tool/demo");
  assert.equal(historySentence(live, viewer), "OMA posted the Verifiedtools Info directory listing “Demo”");
  assert.equal(historyDetail(live), "");
  assert.deepEqual(historyAction(live, links), { kind: "view", label: "View live", href: "https://www.verifiedtools.info/tool/demo" });
  // A post has no listing state: it reads as before.
  const posted = row({ event: "posted", actor: "oma", by: null, publication: post("published", { url: "https://x.com/acme/status/1" }) });
  assert.equal(historySentence(posted, viewer), "OMA posted the X post “New colours.”");
  assert.equal(historyDetail(posted), "");
  assert.deepEqual(historyAction(posted, links), { kind: "view", label: "View live", href: "https://x.com/acme/status/1" });
});

test("a row offers one action for where its post stands now", () => {
  const action = (status: string, extra = {}) => historyAction(row({ event: "approved", publication: post(status, extra) }), links);
  assert.deepEqual(action("approved"), { kind: "cancel", label: "Cancel" });
  assert.deepEqual(action("stopped"), { kind: "restore", label: "Put back" });
  assert.deepEqual(action("pending_approval"), { kind: "review", label: "Review" });
  assert.deepEqual(action("published", { url: "https://x.com/acme/status/1" }),
    { kind: "view", label: "View live", href: "https://x.com/acme/status/1" });
  assert.equal(action("published", { url: "javascript:alert(1)" }), null);
  assert.equal(action("publishing"), null);
  assert.deepEqual(historyAction(row({ event: "answered", publication: null, task: { board: "campaign-social",
    id: "t_1", title: "Connect YouTube" } }), links),
  { kind: "open", label: "Open", href: "/tasks?task=campaign-social/t_1" });
});

test("rows group by day in the reader's zone, and a post acts only on its newest row", () => {
  const cancelled = row({ key: "s:1:stopped", event: "cancelled", at: "2035-01-02T09:30:00+00:00", publication: post("stopped") });
  const approved = row({ key: "s:1:approved", event: "approved", at: "2035-01-02T08:00:00+00:00", publication: post("stopped") });
  const older = row({ key: "p:b", event: "approved", at: "2034-12-30T08:00:00+00:00",
    publication: post("approved", { id: "b".repeat(32) }) });
  const days = historyDays([cancelled, approved, older], new Date("2035-01-02T12:00:00Z"), "UTC");
  assert.deepEqual(days.map((day) => day.label), ["Today", "Sat, 30 Dec 2034"]);
  assert.deepEqual(days[0].rows.map((entry) => entry.acts), [true, false]);
  assert.equal(days[1].rows[0].acts, true);
  // At 18:30 UTC it is still the same day in UTC, but already the next day in Kathmandu (UTC+5:45).
  const evening = new Date("2035-01-02T18:30:00Z");
  assert.equal(historyDays([cancelled], evening, "UTC")[0].label, "Today");
  assert.equal(historyDays([cancelled], evening, "Asia/Kathmandu")[0].label, "Yesterday");
});

test("filters keep your rows or OMA's, posts or answers", () => {
  const answer = row({ key: "c", event: "answered", publication: null, task: { board: "b", id: "t_1", title: "Connect YouTube" } });
  const oma = row({ key: "p", event: "posted", actor: "oma", by: null, publication: post("published") });
  assert.deepEqual(filterHistory([answer, oma], { who: "you", type: "all" }, viewer), [answer]);
  assert.deepEqual(filterHistory([answer, oma], { who: "oma", type: "all" }, viewer), [oma]);
  assert.deepEqual(filterHistory([answer, oma], { who: "all", type: "answers" }, viewer), [answer]);
  assert.deepEqual(filterHistory([answer, oma], { who: "all", type: "posts" }, viewer), [oma]);
});

test("OMA's own cards stay out of History: an older OMA's rows about them don't parse", () => {
  const card = { board: "b", id: "t_1", title: "Write the launch guide", summary: "A guide.", role: "writer", asked_by_person: false };
  for (const event of ["finished", "resolved"]) {
    assert.equal(historyItem.safeParse({ key: "t:t_1", at: "2035-01-02T09:12:00+00:00", event, actor: "oma", by: "writer",
      campaign_id: "social", campaign_name: "Social", task: card }).success, false, event);
  }
});

test("History is left out of the sidebar, as the design draws it; its page stays at /history", () => {
  assert.equal(railDestinationOf("/history"), undefined);
});

test("an owner's drop reads as their choice, not as OMA giving up", () => {
  const dropped = row({ event: "dropped", by: "owner@example.com", publication: post("failed"),
    reason: "The page is built with Elementor." });
  assert.equal(historySentence(dropped, viewer), "You chose not to publish the X post “New colours.”");
  assert.equal(historyDetail(dropped), "The page is built with Elementor.");
});

test("a publisher's card is named for its post, never by its ID", () => {
  const card = (title: string) => row({ event: "answered", publication: null, reason: 'Chose: "Keep the page as it is"',
    task: { board: "campaign-social", id: "t_2", title, summary: null, role: "publisher", asked_by_person: false } });
  const answered = card(`Publish publication ${id}`);
  const approved = row({ event: "approved", publication: post("failed", { title: "Open-Source Canva Alternative" }) });
  assert.equal(historySentence(answered, viewer, historyPosts([approved, answered])),
    "You answered the card for the X post “Open-Source Canva Alternative”");
  assert.equal(historySentence(answered, viewer), "You answered Publish an approved post", "the step in words when no row is about the post");
  assert.equal(historySentence(card("Write the launch guide"), viewer, historyPosts([approved])), "You answered Write the launch guide");
});

test("a skipped post links to the better one OMA made from it, never by its ID", () => {
  const remake = "b".repeat(32);
  const skipped = row({ event: "skipped", reason: "Too salesy", publication: post("stopped"),
    remade_as: { id: remake, status: "pending_approval" } });
  assert.deepEqual(historyRemake(skipped, links.approval),
    { line: "OMA made a new one.", link: { label: "See it", href: `/approvals/social/${remake}` } });
  assert.deepEqual(historyRemake(row({ event: "skipped", publication: post("stopped"), remade_as: { id: remake, status: "stopped" } }),
    links.approval), { line: "OMA made a new one, and you skipped that too." });
  assert.equal(historyRemake(row({ event: "skipped", publication: post("stopped") }), links.approval), null,
    "no remake asked for, or none made yet");
  assert.equal(historyRemake(row({ event: "approved", publication: post("approved"), remade_as: { id: remake, status: "approved" } }),
    links.approval), null, "only the skipped row links to it");
  assert.equal(historyItem.safeParse({ key: "p:x", at: "2035-01-02T09:12:00+00:00", event: "skipped", actor: "person",
    campaign_id: "social", campaign_name: "Social", publication: post("stopped"), remade_as: { id: "nope", status: "x" } }).success,
  false);
});
