import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ConnectToApprove } from "../components/connect-to-approve";
import { connectToApprove } from "../lib/connect-to-approve";
import { nativeCampaignPublication } from "../lib/server/agent-workspace";

const waiting = { platform: "x", needsConnection: { platform: "x", connect: "own_app" as const } };

test("a draft whose platform isn't connected shows a locked button that leads to Tools", () => {
  assert.deepEqual(connectToApprove(waiting, "founder-posts"), {
    label: "Connect X to approve",
    why: "X isn’t connected. Connect it in Tools, then approve and OMA posts it.",
    href: "/campaigns/founder-posts?view=tools",
  });
  assert.match(connectToApprove({ platform: "reddit", needsConnection: { platform: "reddit", connect: "composio" } }, "c")!.why,
    /^Reddit isn’t connected\. Connect it in Tools/);
  assert.equal(connectToApprove({ platform: "x" }, "c"), null, "connected: the usual Approve button");

  const html = renderToStaticMarkup(createElement(ConnectToApprove, { item: waiting, campaignId: "founder-posts" }));
  assert.match(html, /href="\/campaigns\/founder-posts\?view=tools"/);
  assert.match(html, /class="broken-lock"/);
  assert.match(html, />Connect X to approve</);
  assert.doesNotMatch(html, /<button/, "nothing to approve until the connection exists");
});

test("the agent's needs_connection reaches the Console", () => {
  const parsed = nativeCampaignPublication.shape.needs_connection.parse({ platform: "x", connect: "own_app" });
  assert.deepEqual(parsed, { platform: "x", connect: "own_app" });
});
