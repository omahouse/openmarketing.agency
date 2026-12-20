import assert from "node:assert/strict";
import test from "node:test";

import { campaignLines, mostActive, publicationLabel, type OverviewCampaign } from "../lib/chat-overview";
import { campaignTone } from "../lib/campaign-tone";
import { greetingName } from "../lib/greeting-name";

const now = Date.parse("2026-12-18T12:00:00Z");
const hours = (count: number) => new Date(now + count * 3_600_000).toISOString();
const campaign = (id: string, name: string, tasks: OverviewCampaign["tasks"] = [], running = true): OverviewCampaign =>
  ({ id, name, running, team: ["lead"], tasks });

test("a campaign that waits on the owner says so before anything else", () => {
  const [line] = campaignLines([campaign("seo", "Technical SEO", [{ title: "Crawl the site", status: "running" }])], [
    { campaignId: "seo", status: "pending_approval", kind: "pull-request", platform: "", at: null },
    { campaignId: "seo", status: "pending_approval", kind: "pull-request", platform: "", at: null },
  ], now);
  assert.equal(line.state, "needs");
  assert.equal(line.line, "2 drafts need your OK");
});

test("a blocked card names what it waits on; one waiting draft reads in the singular", () => {
  const [blocked] = campaignLines([campaign("a", "Social", [{ title: "Connect LinkedIn", status: "blocked" }])], [], now);
  assert.deepEqual([blocked.state, blocked.line], ["needs", "Connect LinkedIn"]);
  const [one] = campaignLines([campaign("a", "Social")], [{ campaignId: "a", status: "pending_approval", kind: "post", platform: "x", at: null }], now);
  assert.equal(one.line, "1 draft needs your OK");
});

test("a running card shows only while the campaign runs; otherwise what goes out next", () => {
  const tasks = [{ title: "Finding post ideas on Reddit", status: "running" }];
  const next = { campaignId: "a", status: "approved", kind: "post", platform: "linkedin", at: hours(20) };
  assert.equal(campaignLines([campaign("a", "Social", tasks)], [next], now)[0].line, "Finding post ideas on Reddit");
  const [paused] = campaignLines([campaign("a", "Social", tasks, false)], [next], now);
  assert.equal(paused.state, "scheduled");
  assert.deepEqual(paused.next, { what: "LinkedIn post", at: hours(20) });
});

test("nothing to say gives no state, and an unreadable board is not a blocked one", () => {
  const [line] = campaignLines([campaign("a", "Search", null)], [], now);
  assert.equal(line.state, undefined);
  assert.equal(line.line, undefined);
});

test("the week's counts and the most active campaign come from what was sent and drafted in the last seven days", () => {
  const lines = campaignLines([campaign("a", "Search"), campaign("b", "Social & Community")], [
    { campaignId: "b", status: "published", kind: "post", platform: "instagram", at: hours(-30) },
    { campaignId: "b", status: "published", kind: "reply", platform: "reddit", at: hours(-3) },
    { campaignId: "b", status: "draft", kind: "post", platform: "instagram", at: hours(-2) },
    // Older than a week: not this week's.
    { campaignId: "a", status: "published", kind: "post", platform: "wordpress", at: hours(-24 * 8) },
  ], now);
  assert.deepEqual(lines[1].week, { sent: 1, drafts: 1, replies: 1 });
  assert.deepEqual(lines[0].week, { sent: 0, drafts: 0, replies: 0 });
  assert.equal(mostActive(lines)?.id, "b");
  assert.equal(mostActive([lines[0]]), undefined);
});

test("each campaign keeps one colour by its kind, or by its id", () => {
  assert.equal(campaignTone({ id: "x", name: "Occasionwear Social & Community" }), "lemon");
  assert.equal(campaignTone({ id: "x", name: "AI Search & Citations" }), "sky");
  const other = { id: "abc123", name: "Quarterly Partnerships" };
  assert.equal(campaignTone(other), campaignTone({ ...other }));
});

test("publications are named for what they are", () => {
  assert.equal(publicationLabel({ kind: "post", platform: "LinkedIn" }), "LinkedIn post");
  assert.equal(publicationLabel({ kind: "post", platform: "mastodon" }), "Post");
  assert.equal(publicationLabel({ kind: "pull-request", platform: "" }), "Change");
});

test("the greeting uses a name only when the email starts with one", () => {
  assert.equal(greetingName("aasamsha@missas.shop"), "Aasamsha");
  assert.equal(greetingName("jane.doe@example.com"), "Jane");
  assert.equal(greetingName("info@example.com"), undefined);
  assert.equal(greetingName("j2@example.com"), undefined);
  assert.equal(greetingName(undefined), undefined);
});
