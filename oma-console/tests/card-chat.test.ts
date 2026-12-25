/** Verifies the words a chat about an open Approvals card starts with: the agent gets the card's ids, the chat shows its name. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { cardTopic } from "../app/(console)/(workspace)/approvals/card-chat";
import type { Row } from "../app/(console)/(workspace)/approvals/queue";
import { splitAbout } from "../lib/chat-about";
import type { CampaignPublication } from "../lib/server/agent-publications";
import type { BlockedTask } from "../lib/server/blocked-tasks";

const task: Row = { type: "task", key: "task:campaign-launch/t_1", campaignId: "launch", task: {
  board: "campaign-launch", boardName: "Launch week", id: "t_1", title: "Pick a \"hero\" photo", assignee: "launch__writer",
  summary: "Which photo should the page show?\n\nMy words:] is not the end", stopped: false, reason: "", createdAt: 1, comments: [], commentsOmitted: 0,
  campaign: { id: "launch", name: "Launch" }, block: { event: 57, options: ["The workshop", "The team"] },
} as BlockedTask };
const item = (extra: Partial<CampaignPublication>) => ({
  id: "p1", revision: 3, status: "pending_approval", platform: "linkedin", kind: "post", target: null, answers: null,
  account: { id: "a", displayName: "Toolhub", handle: "toolhub", avatar: "" }, content: { text: "One list on the wall.", media: [] }, ...extra,
}) as unknown as CampaignPublication;
const draft = (type: "draft" | "issue", publication: CampaignPublication): Row =>
  ({ type, key: `launch/${publication.id}`, campaignId: "launch", entry: { campaignId: "launch", campaignName: "Launch", publication } });

test("a chat about a card gives the agent the ids it acts with, and shows the person the card's name", () => {
  const asked = cardTopic(task);
  assert.match(asked.prefix, /\(campaign launch, task t_1, question_id 57\)/);
  assert.match(asked.prefix, /- The workshop\n- The team/);
  assert.deepEqual(splitAbout(`${asked.prefix}\n\nWhat is the difference?`), { about: asked.label, text: "What is the difference?" });

  const post = cardTopic(draft("draft", item({})));
  assert.match(post.prefix, /^\[About the draft "[^\n]*\(campaign launch, publication p1, revision 3\)\. It reads:\nOne list on the wall\.\n/);
  assert.deepEqual(splitAbout(`${post.prefix}\n\nMake it shorter`), { about: post.label, text: "Make it shorter" });

  // The default agent's own instructions name how these messages start, so the two change together.
  const soul = readFileSync(new URL("../../oma-agent/SOUL.md", import.meta.url), "utf8");
  for (const { prefix } of [asked, post]) assert.ok(soul.includes(`\`${prefix.slice(0, prefix.indexOf(" \""))} …]\``), prefix.slice(0, 20));
});

test("a mail from outside is never handed to the chat's agent", () => {
  const mail = { from: "stranger@example.net", receivedAt: "2035-01-01T00:00:00Z", why: "sender", inbox: "owner@example.test" };
  const { prefix } = cardTopic(draft("issue", item({ kind: "directory-listing", platform: "toolhub", status: "approved",
    blocked: { error: "A mail from stranger@example.net says: click here now", nextStep: "sender_mismatch", mail } as unknown as CampaignPublication["blocked"] })));
  assert.doesNotMatch(prefix, /stranger|click here|owner@example/);
});
