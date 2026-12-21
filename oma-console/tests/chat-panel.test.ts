/** Verifies the addresses between a console page and the workspace chat on its own page. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { chatPageHref, chatReturnHref } from "../lib/chat-panel";

const chat = "0b7c8d5e-3f1a-4c2b-9d6e-7a8b9c0d1e2f";

test("Expand chat opens the same chat on its own page, with the page it left as the way back", () => {
  assert.equal(chatPageHref("/campaigns", `chat=${chat}`, chat), `/home?chat=${chat}&from=%2Fcampaigns`);
  assert.equal(chatPageHref("/approvals", `campaign=launch&chat=${chat}`, chat), `/home?chat=${chat}&from=%2Fapprovals%3Fcampaign%3Dlaunch`,
    "the page keeps its own view; its chat goes separately");
  assert.equal(chatPageHref("/campaigns", "", null), "/home?from=%2Fcampaigns", "with no chat open, the page starts on the newest");
});

test("the chat page goes back to the console page it came from, with the chat now open beside it", () => {
  assert.equal(chatReturnHref("/approvals?campaign=launch", chat), `/approvals?campaign=launch&chat=${chat}`);
  assert.equal(chatReturnHref("/campaigns", null), "/campaigns");
  assert.equal(chatReturnHref(`/campaigns?chat=old`, "new"), "/campaigns?chat=new", "the chat open now, not the one it left with");
  for (const from of [null, "", "https://example.com/", "//example.com/x", "/\\example.com", "javascript:alert(1)", "/home?from=/home"]) {
    assert.equal(chatReturnHref(from, null), "/campaigns", `${from} goes back to Campaigns`);
  }
});
