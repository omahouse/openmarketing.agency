/** Checks Home's "Thinking" column: what onboarding did and does, from real state, in order, with no invented times. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HomeStart } from "../app/(console)/(workspace)/home/home-view";
import type { FirstSessionState, SessionCampaign } from "../lib/first-session";
import { ago, clock, feedHeading, thinkingFeed } from "../lib/thinking-feed";

const campaign = (fields: Partial<SessionCampaign> & Pick<SessionCampaign, "id" | "name">): SessionCampaign => ({
  state: "ready", revision: "rev-1", mode: "approve", replies: "approve", tools: [], ...fields,
});
const seo = campaign({ id: "technical-seo", name: "Technical SEO & Site Health", tone: "mint", state: "setting-up" });
const social = campaign({ id: "social", name: "Occasionwear Social & Community", tone: "lemon", state: "setting-up",
  tools: [{ id: "instagram", name: "Instagram", connected: false }, { id: "tiktok", name: "TikTok", connected: false }] });
const search = campaign({ id: "search", name: "Occasionwear Search", tone: "sky", state: "setting-up" });

const t = (minutes: number) => Date.UTC(2035, 0, 1, 9, minutes);

/** Mid-setup: research done, the site captured, the design system building, the first campaign briefed. */
function session(fields: Partial<FirstSessionState> = {}): FirstSessionState {
  return {
    brand: "Occasionwear", confirmed: true, phase: "launching", finished: false, started: false,
    research: [
      { id: "brand", state: "done", now: "Reading occasionwear.com", startedAt: t(0), completedAt: t(4) },
      { id: "playbook", state: "done", now: "Writing your playbook", startedAt: t(5), completedAt: t(9) },
      { id: "campaigns", state: "done", now: "Naming your campaigns", startedAt: t(5), completedAt: t(9) },
    ],
    setup: { running: true, problem: "", steps: [
      { key: "visuals", label: "Site visuals", state: "done", startedAt: t(10), completedAt: t(12) },
      { key: "design-system", label: "Design system", state: "running", startedAt: t(12), completedAt: null },
      { key: "campaign-1", label: "Campaign 1", state: "done", campaignId: "technical-seo", startedAt: t(10), completedAt: t(13) },
      { key: "campaign-2", label: "Campaign 2", state: "running", campaignId: "social", startedAt: t(13), completedAt: null },
      { key: "campaign-3", label: "Campaign 3", state: "waiting", campaignId: "search", startedAt: null, completedAt: null },
    ] },
    campaigns: [seo, social, search], draft: null, waiting: 0, approved: null,
    rules: { saved: false }, apps: null, tips: [], today: [],
    ...fields,
  };
}

test("what runs leads, then what waits, then what is done, newest first", () => {
  const cards = thinkingFeed(session());
  assert.deepEqual(cards.map(({ title, state }) => [title, state]), [
    ["Occasionwear Social & Community", "running"],
    ["Technical SEO & Site Health", "running"],
    ["Building your design system", "running"],
    ["Occasionwear Search", "waiting"],
    ["Captured your site", "done"],
    ["Plan confirmed", "done"],
    ["Wrote your playbook", "done"],
    ["Read your website", "done"],
  ]);
});

test("a campaign says what it is doing, in its own colour, and what it needs once ready", () => {
  const byTitle = (state: FirstSessionState) => new Map(thinkingFeed(state).map((card) => [card.title, card]));
  const cards = byTitle(session());
  assert.equal(cards.get("Occasionwear Social & Community")?.line, "Briefing its agents on your brand.");
  assert.equal(cards.get("Occasionwear Social & Community")?.tone, "lemon");
  // Briefed and being installed: still running, timed from the briefing's end.
  assert.deepEqual(cards.get("Technical SEO & Site Health"), {
    id: "campaign-1", title: "Technical SEO & Site Health", line: "Setting up its agents.", state: "running", tone: "mint", at: t(13),
  });
  assert.equal(cards.get("Occasionwear Search")?.line, "Waits for its turn.");
  assert.equal(cards.get("Plan confirmed")?.line, "3 campaigns, starting with Technical SEO & Site Health.");
  // The plan's confirmation has no time on the board, so the card shows none.
  assert.equal(cards.get("Plan confirmed")?.at, null);

  const ready = byTitle(session({ campaigns: [{ ...seo, state: "ready" }, { ...social, state: "ready" }, { ...search, state: "running" }],
    setup: { running: false, problem: "", steps: session().setup.steps.map((step) => ({ ...step, state: "done", completedAt: t(20) })) } }));
  assert.equal(ready.get("Technical SEO & Site Health")?.line, "Ready to start.");
  assert.equal(ready.get("Occasionwear Social & Community")?.line, "Ready. Connect Instagram and TikTok to start it.");
  assert.equal(ready.get("Occasionwear Search")?.line, "Running.");
});

test("a stopped step says why, and the header says it needs a look", () => {
  const cards = thinkingFeed(session({ campaigns: [], setup: { running: false, problem: "Couldn’t open your site.", steps: [
    { key: "visuals", label: "Site visuals", state: "blocked", startedAt: t(10), completedAt: null },
  ] } }));
  assert.deepEqual(cards[0], { id: "visuals", title: "Capturing your site", state: "blocked", tone: "sky", at: t(10), line: "Couldn’t open your site." });
  assert.equal(feedHeading(cards, t(30)).label, "Needs a look");
});

test("the header times the work from its first start, and says when everything is set up", () => {
  const cards = thinkingFeed(session());
  // The design system started first, at 9:12.
  assert.equal(feedHeading(cards, t(14) + 12_000).label, "Thinking · 2:12");
  // Before the reader's clock is known, no time at all.
  assert.equal(feedHeading(cards, null).label, "Thinking");
  assert.equal(feedHeading(thinkingFeed(session({ setup: { running: false, problem: "", steps: [] },
    campaigns: [{ ...seo, state: "ready" }] })), t(30)).label, "All set up");
  assert.equal(clock(3_725_000), "1:02:05");
  assert.deepEqual([ago(t(0), t(0) + 5_000), ago(t(0), t(0) + 20_000), ago(t(0), t(4)), ago(t(0), t(0) + 7_200_000)], ["now", "20s", "4m", "2h"]);
});

test("Home's column leads with the feed, above How this works; the server render shows no times", () => {
  const html = renderToStaticMarkup(createElement(HomeStart, { session: session() }));
  const feed = html.indexOf("hm-feed-head");
  assert.ok(feed > -1 && feed < html.indexOf("How this works"), html);
  assert.doesNotMatch(html, /Getting started/);
  assert.match(html, /<h2 class="hm-feed-head" id="hm-feed-title" data-state="running"><i aria-hidden="true"><\/i>Thinking<\/h2>/);
  assert.match(html, /<li class="hm-toast" data-state="running" data-tint="lemon">/);
  assert.doesNotMatch(html, /<time/);
  assert.equal((html.match(/role="progressbar" aria-label="[^"]+: working"/g) ?? []).length, 3);
});
