import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { OnboardingStatus } from "../components/onboarding-banner";
import { mergeActivity, onboardingView, type OnboardingCard, type OnboardingSnapshot } from "../lib/onboarding-progress";

const initial: OnboardingSnapshot = {
  board: "ready", campaignIds: ["search"], cards: [],
  confirmed: false, provisioningComplete: false, provisioningFailed: false,
};

const card = (key: string, status: string, fields?: Partial<OnboardingCard>): OnboardingCard => ({
  key, status, startedAt: null, completedAt: null, failure: "", blockReason: "", ...fields,
});
const research = ["brand-core", "market", "search-foundation", "creatives-own", "playbook"];

test("a saved plan cannot move the screen past waiting research cards", () => {
  const missing = onboardingView({ ...initial, board: "missing" }, "example.com");
  assert.equal(missing.phase, "starting");
  assert.ok(missing.steps.every((step) => step.state === "waiting"));
  const active = onboardingView({
    ...initial, cards: [card("brand-core", "running", { startedAt: 50 }), card("playbook", "todo")],
  }, "example.com");
  assert.equal(active.phase, "researching");
  assert.deepEqual(active.steps.map(({ state }) => state), ["running", "waiting", "waiting", "waiting", "waiting", "waiting"]);
  assert.equal(active.feed[0]?.at, 50_000);
});

test("review requires all five cards, and the playbook card completes both presentation steps", () => {
  assert.equal(onboardingView({ ...initial, cards: [card("playbook", "done")] }, "example.com").phase, "researching");
  const view = onboardingView({
    ...initial, cards: research.map((key) => card(key, "done", { completedAt: 50 })),
  }, "example.com");
  assert.equal(view.phase, "review");
  assert.ok(view.steps.every((step) => step.state === "done"));
  assert.ok(view.feed.some(({ id, text }) => id === "campaigns:done" && text.startsWith("1 campaign drafted")));
});

test("a requested change holds the plan under revision until its card finishes", () => {
  const reviewed = research.map((key) => card(key, "done", { completedAt: 50 }));
  assert.equal(onboardingView({ ...initial, cards: reviewed }, "example.com").revising, false);
  const revising = onboardingView({ ...initial, cards: [...reviewed, card("plan-revision-1", "running")] }, "example.com");
  assert.equal(revising.phase, "review");
  assert.equal(revising.revising, true);
  const revised = onboardingView({ ...initial, cards: [...reviewed, card("plan-revision-1", "done")] }, "example.com");
  assert.equal(revised.revising, false);
});

test("a plan drafted before the search foundation card existed reaches review without that step", () => {
  const legacy = ["brand-core", "market", "creatives-own", "playbook"].map((key) => card(key, "done", { completedAt: 50 }));
  const view = onboardingView({ ...initial, cards: legacy }, "example.com");
  assert.equal(view.phase, "review");
  assert.ok(!view.steps.some(({ id }) => id === "search"));
  const waiting = onboardingView({ ...initial, cards: [...legacy.slice(0, 3), card("playbook", "running")] }, "example.com");
  assert.equal(waiting.steps.find(({ id }) => id === "search")?.state, "waiting");
});

test("confirmation and provisioning are separate milestones, and a failed installation stays visible", () => {
  const cards = [
    ...research.map((key) => card(key, "done")),
    ...["visuals", "design-system", "playbook-refresh", "campaign-1", "campaign-2"].map((key) => card(key, "done")),
  ];
  assert.equal(onboardingView({ ...initial, cards }, "example.com").phase, "review", "a partial confirmation can be retried");
  const launching = { ...initial, cards, confirmed: true };
  assert.deepEqual(onboardingView(launching, "example.com").launch, {
    total: 4, done: 4, current: [], installing: true, problem: "",
    steps: [
      { key: "visuals", label: "Site visuals", state: "done", startedAt: null, completedAt: null },
      { key: "design-system", label: "Design system", state: "done", startedAt: null, completedAt: null },
      { key: "playbook-refresh", label: "Playbook", state: "done", startedAt: null, completedAt: null },
      { key: "campaign-1", label: "Campaign 1", state: "done", campaignId: "search", startedAt: null, completedAt: null },
    ],
  });
  // Each briefing names the campaign it prepares, so the dashboard can mark that campaign's card, and when it began.
  const briefing = onboardingView({ ...launching, cards: [...cards.slice(0, -2), card("campaign-1", "running", { startedAt: 1_900_000_000 })] },
    "example.com").launch;
  assert.deepEqual(briefing.steps.at(-1), {
    key: "campaign-1", label: "Campaign 1", state: "running", campaignId: "search", startedAt: 1_900_000_000_000, completedAt: null,
  });
  assert.equal(briefing.installing, false);
  const failed = onboardingView({ ...launching, provisioningFailed: true }, "example.com");
  assert.equal(failed.phase, "launching");
  assert.equal(failed.launch.installing, false);
  assert.match(failed.launch.problem, /installation needs attention/);
});

test("completed campaign setup is shown as saved, not running", () => {
  const confirmed = { ...initial, confirmed: true };
  assert.equal(onboardingView(confirmed, "example.com").phase, "launching");
  const saved = onboardingView({ ...confirmed, provisioningComplete: true }, "example.com");
  assert.equal(saved.phase, "saved");
});

test("worker actions sit between the board's milestones, oldest first", () => {
  const feed = [
    { id: "brand:started", at: 10_000, text: "Started", tone: "started" as const },
    { id: "brand:done", at: 40_000, text: "Done", tone: "done" as const },
  ];
  const merged = mergeActivity(feed, {
    items: [
      { id: "7:0", at: 20, card: "brand-core", kind: "page", text: "Opened example.com/about" },
      { id: "9:0", at: 50, card: "market", kind: "search", text: "Searched for “clogs”" },
    ],
    totals: { pages: 1, searches: 1, files: 0, images: 0 },
  });
  assert.deepEqual(merged.map(({ id }) => id), ["brand:started", "activity:7:0", "brand:done", "activity:9:0"]);
  assert.equal(merged[1].tone, "activity");
  assert.equal(merged[1].kind, "page");
  assert.equal(mergeActivity(feed, undefined), feed);
});

/** What the dispatcher records when a worker ended its run without closing its card. */
const protocolViolation = "worker exited cleanly (rc=0) without kanban_complete, kanban_block or kanban_request_review — "
  + "protocol violation. If the prior run already did the work, verify it and report it via kanban_complete "
  + "(or kanban_request_review); a run without a terminal kanban call counts as failed no matter what it did.";
const workerText = /rc=0|protocol|kanban_|exited|worker|pid \d/i;
const stopped = "This step stopped before it finished, so OMA paused it until you try it again.";

test("a step stopped by a worker error tells the owner what happened in plain words, never the error", () => {
  const cards = [...research.slice(0, 4).map((key) => card(key, "done", { startedAt: 10, completedAt: 20 })),
    card("playbook", "blocked", { startedAt: 30, failure: protocolViolation })];
  const view = onboardingView({ ...initial, cards }, "example.com");
  const playbook = view.steps.find(({ id }) => id === "playbook")!;
  assert.equal(playbook.state, "blocked");
  assert.equal(playbook.problem, stopped);
  assert.ok(view.feed.some(({ text, tone }) => tone === "warning" && text === `Playbook needs attention: ${stopped}`));
  assert.doesNotMatch(JSON.stringify(view), workerText);

  // A worker record saved as the block reason reads the same way.
  const recorded = onboardingView({ ...initial, cards: [card("brand-core", "blocked", {
    blockReason: "pid 4242 exited with code 1. Worker's last output: Traceback (most recent call last)", failure: "pid 4242 exited with code 1",
  })] }, "example.com");
  assert.equal(recorded.steps[0].problem, stopped);

  // With no reason and no error at all, the step still says something a person can read.
  assert.equal(onboardingView({ ...initial, cards: [card("market", "blocked")] }, "example.com").steps[1].problem,
    "This step stopped and needs a look.");
});

test("an agent's question to the owner shows as written, even when a run also failed", () => {
  const question = "Which of your two pricing pages is the current one?";
  const view = onboardingView({ ...initial, cards: [card("market", "blocked", { blockReason: question, failure: protocolViolation })] },
    "example.com");
  assert.equal(view.steps.find(({ id }) => id === "market")?.problem, question);
  assert.ok(view.feed.some(({ text }) => text === `Market needs attention: ${question}`));
});

test("the setup banner shows a stopped launch step in plain words", () => {
  const cards = [...research.map((key) => card(key, "done")), card("visuals", "done"),
    card("design-system", "blocked", { failure: protocolViolation })];
  const view = onboardingView({ ...initial, cards, confirmed: true }, "example.com");
  assert.equal(view.launch.problem, stopped);
  const html = renderToStaticMarkup(createElement(OnboardingStatus, {
    progress: { ...view, site: "example.com", brandName: null, setupRun: "active" },
  }));
  assert.match(html, /This step stopped before it finished/);
  assert.match(html, /href="\/approvals"/);
  assert.doesNotMatch(html, workerText);
});
