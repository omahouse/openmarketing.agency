/** Verifies that a LinkedIn post shows, counts, edits and copies its first comment apart from its own words. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { YouPost } from "../app/(console)/(workspace)/approvals/you-post";
import { characterBudget } from "../components/native-preview";
import { FeedLook } from "../components/native/feeds";
import { postPreview } from "../components/post-shell";
import { firstComment, withFirstComment } from "../lib/draft-identity";
import type { CampaignPublication } from "../lib/server/agent-publications";

const own = "We cut our build from 9 minutes to 2.";
const comment = "The full write-up: https://crumb.example/build";

function draft(text = `${own}\n---\n${comment}`, extra: Record<string, unknown> = {}) {
  return {
    id: "p1", revision: 1, status: "pending_approval", platform: "linkedin", kind: "post", awaitingPublisher: false,
    createdAt: "2035-01-01T08:00:00+00:00", account: { id: "page", displayName: "Crumb", handle: "crumb", avatar: "" },
    accountChoice: null, accountOptions: [], content: { text, media: [] }, target: null, approval: null, result: null,
    answers: null, rationale: "It answers a question from the week. More.", checks: [], author: "", scheduledAt: null,
    scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false, ...extra,
  } as unknown as CampaignPublication;
}

const look = (item: CampaignPublication) => renderToStaticMarkup(createElement(FeedLook, { item, app: "linkedin" }));

test("the first comment is drawn under the post, and the line between them is never shown", () => {
  const html = look(draft());
  const [post, under] = html.split('aria-label="First comment"');
  assert.ok(under, "the first comment has its own place");
  assert.match(post, /We cut our build/);
  assert.doesNotMatch(post, /crumb\.example/);
  assert.match(under, /crumb\.example\/build/);
  assert.doesNotMatch(html, /---/);
  assert.doesNotMatch(look(draft(own)), /First comment/);
});

test("the card says nothing about a thread for a post with a first comment", () => {
  const { shown, note } = postPreview(draft());
  assert.equal(shown.content.text, `${own}\n---\n${comment}`);
  assert.doesNotMatch(note, /[Tt]hread/);
});

test("the post and its comment are each held to their own limit", () => {
  assert.deepEqual(characterBudget(draft()), { used: own.length, limit: 3000, over: false, parts: [own.length, comment.length] });
  const long = characterBudget(draft(`${own}\n---\n${"c".repeat(1251)}`));
  assert.ok(long?.over && long.used === 1251 && long.limit === 1250);
  const both = characterBudget(draft(`${"p".repeat(3001)}\n---\n${"c".repeat(1251)}`));
  assert.ok(both?.over && both.used === 3001 && both.limit === 3000);
});

test("the two are changed apart and saved together, and an emptied comment leaves the post alone", () => {
  const parts = firstComment(draft());
  assert.deepEqual(parts, { post: own, comment });
  assert.equal(withFirstComment("New words.", comment), `New words.\n---\n${comment}`);
  assert.equal(withFirstComment(own, "  "), own);
  assert.equal(firstComment(draft(undefined, { platform: "x" })), null);
  assert.equal(firstComment(draft(undefined, { kind: "reply" })), null);
});

test("someone who posts it themselves copies the post and its first comment one by one", () => {
  const steps = (text: string) => renderToStaticMarkup(createElement(YouPost, {
    item: draft(text, { status: "approved" }), text, busy: false, dirty: false, now: null, run: () => {} }));
  assert.match(steps(`${own}\n---\n${comment}`), /Copy the text[\s\S]*Copy the first comment/);
  assert.doesNotMatch(steps(own), /Copy the first comment/);
});
