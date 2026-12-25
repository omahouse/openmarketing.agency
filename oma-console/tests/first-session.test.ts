/** Checks Home's first session: the steps from real state, the team lead's thread, and its blocks. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, Fragment, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HomeStart, HomeView } from "../app/(console)/(workspace)/home/home-view";
import { chatLibrary } from "../lib/chat-library";
import {
  approvalLevel, approvalModes, checklist, firstSessionThread, focusCampaign, openStep, rulesLine, sessionDone,
  type FirstSessionState, type SessionCampaign,
} from "../lib/first-session";
import type { CampaignPublication } from "../lib/server/agent-publications";
import spec from "../lib/server/chat-library.spec.json";

const campaign = (fields: Partial<SessionCampaign> & Pick<SessionCampaign, "id" | "name">): SessionCampaign => ({
  state: "ready", revision: "rev-1", mode: "approve", replies: "approve", tools: [], ...fields,
});
const pulse = campaign({ id: "presentation-pulse", name: "Presentation Pulse", tools: [
  { id: "resend", name: "Resend", connected: false }, { id: "google-analytics", name: "Google Analytics", connected: false },
] });
const listening = campaign({ id: "buying-intent", name: "Buying-Intent Listening", tools: [{ id: "reddit", name: "Reddit", connected: false }] });
const tutorials = campaign({ id: "youtube-tutorials", name: "YouTube tutorials", state: "setting-up", tools: [
  { id: "youtube", name: "YouTube", connected: false },
] });
const connectedListening = { ...listening, tools: [{ id: "reddit", name: "Reddit", connected: true }] };
const runningListening = { ...connectedListening, state: "running" as const };

const draftId = "4f1c9e2a7b3d4c5e8f9a0b1c2d3e4f5a";
const draft: CampaignPublication = {
  id: draftId, revision: 2, status: "pending_approval", platform: "reddit", kind: "reply", awaitingPublisher: false,
  createdAt: "2035-01-01T07:30:00+00:00", account: { id: "acct-1", displayName: "Presenton", handle: "presenton_dev", avatar: "" },
  accountChoice: null, accountOptions: [], content: { text: "Depends how much AI you want in the loop.", media: [] },
  target: {
    providerId: "1", url: "https://www.reddit.com/r/selfhosted/comments/abc/x/", text: "Self-hosted alternative to Gamma?",
    author: "kdelta", authorName: "", handle: "", avatar: "", title: "", community: "r/selfhosted", postedAt: null, stats: {}, parent: null,
  },
  approval: null, result: null, answers: null, rationale: "", checks: [], author: "", scheduledAt: null, scheduleVersion: 0,
  scheduleEditable: false, scheduledHold: false, canPostNow: false,
};

/** Right after confirming: one campaign still being set up, nothing connected, no draft yet. */
function session(fields: Partial<FirstSessionState> = {}): FirstSessionState {
  return {
    brand: "Presenton", confirmed: true, phase: "launching", finished: false, started: false,
    setup: { steps: [{ key: "campaign-3", label: "Campaign 3", state: "running", campaignId: "youtube-tutorials" }], running: true, problem: "" },
    campaigns: [pulse, listening, tutorials], draft: null, waiting: 0, approved: null,
    rules: { saved: false }, apps: { telegram: true, slack: false, whatsapp: false, discord: false }, tips: [], today: [],
    ...fields,
  };
}

/** Everything done: the campaigns set up, one running, the rules saved, the first draft approved. */
const finished = () => session({
  setup: { steps: [], running: false, problem: "" },
  campaigns: [pulse, runningListening, { ...tutorials, state: "ready" }],
  rules: { saved: true },
  approved: { id: draftId, campaignId: "buying-intent", title: "Reply in r/selfhosted", platform: "reddit", at: null, status: "approved", sentAt: null, by: "person" },
});

/** Home refreshes the page after an action, so it renders inside the app router. */
function render(element: ReactElement) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
}

/** Home during the first session: the thread with the chat under it, then the column with what OMA is doing. */
const home = (state: FirstSessionState | null, error?: string) => render(createElement(Fragment, null,
  createElement(HomeView, { session: state, error, chat: createElement("p", null, "the workspace chat") }),
  createElement(HomeStart, { session: state })));

test("the list starts where a confirmed plan leaves the person: setup running, accounts to connect", () => {
  const items = checklist(session());
  assert.deepEqual(items.map(({ key, state }) => [key, state]), [
    ["plan", "done"], ["setup", "running"], ["connect", "now"], ["rules", "next"], ["draft", "next"],
  ]);
  assert.equal(items[1].detail, "2 of 3 ready");
  assert.equal(items[2].detail, "0 of 4 connected");
  assert.equal(openStep(session())?.label, "Connect accounts");
  assert.equal(openStep(session({ confirmed: false })), null);
});

test("starts with the campaign that can show a result fastest, and keeps the plan's order on a tie", () => {
  assert.equal(focusCampaign([pulse, listening, tutorials])?.id, "buying-intent");
  assert.equal(focusCampaign([pulse, listening, { ...tutorials, state: "running" }])?.id, "youtube-tutorials");
  assert.equal(focusCampaign([campaign({ id: "a", name: "A" }), campaign({ id: "b", name: "B" })])?.id, "a");
  // A campaign whose tools couldn't be read never wins over one that can be checked.
  assert.equal(focusCampaign([campaign({ id: "unknown", name: "Unknown", tools: null }), pulse])?.id, "presentation-pulse");
});

test("each step is done only when the workspace says so", () => {
  // Connected but not started: Start is still to do, so the step stays open.
  const connectedNow = checklist(session({ campaigns: [pulse, connectedListening, tutorials] }));
  assert.deepEqual(connectedNow.map(({ state }) => state), ["done", "running", "now", "next", "next"]);
  assert.equal(connectedNow[2].detail, "Connected. Start it when you’re ready");
  // Home doesn't ask for the ground rules: a started campaign runs on the careful choice, changed in its Setup.
  const started = checklist(session({ campaigns: [pulse, runningListening, tutorials] }));
  assert.deepEqual(started.map(({ state }) => state), ["done", "running", "done", "done", "now"]);
  assert.equal(started[2].detail, "1 of 4 connected, enough to start");
  assert.equal(started[4].detail, "On its way");
  assert.ok(sessionDone(finished()));
  assert.equal(openStep(finished()), null);
  assert.ok(!sessionDone({ ...finished(), confirmed: false }));
});

test("the approval choices are the campaign modes, both ways", () => {
  for (const level of ["all", "big", "none"] as const) {
    const { mode, replies = "approve" } = approvalModes[level];
    assert.equal(approvalLevel({ mode, replies }), level);
  }
  // Control holds everything for the person too.
  assert.equal(approvalLevel({ mode: "control", replies: "auto" }), "all");
  assert.equal(rulesLine("big"), "Saved. Replies go out on their own, and everything else waits for your OK.");
});

test("the team lead's thread is the campaigns that can wait, then one message on where things stand", () => {
  // Setting up: the others wait in a list; the one to start with is a card under the setup message.
  const start = firstSessionThread(session({ apps: { telegram: false, slack: false, whatsapp: false, discord: false } }));
  assert.deepEqual(start.map(({ id }) => id), ["others", "now"]);
  assert.equal(start[0].paragraphs[0], "The other 2 can wait until you have a minute. They stay paused until then.");
  assert.deepEqual(start[0].campaigns, { look: "list", items: [
    { id: "presentation-pulse", name: "Presentation Pulse", status: "paused",
      line: "Needs Resend and Google Analytics", href: "/campaigns/presentation-pulse?view=tools" },
    { id: "youtube-tutorials", name: "YouTube tutorials", status: "setting-up", line: "Its plan is being written" },
  ] });
  assert.equal(start[1].campaigns?.items[0].name, "Buying-Intent Listening");

  // Set up, not started: the one to start with, and what it needs before it can.
  const ready = firstSessionThread(session({ setup: { steps: [], running: false, problem: "" },
    campaigns: [pulse, listening, { ...tutorials, state: "ready" }] }));
  assert.equal(ready[1].paragraphs[0], "Setup is done. Start with Buying-Intent Listening: it can show you a result fastest. "
    + "Nothing goes live until you approve it.");
  assert.deepEqual(ready[1].campaigns?.items[0], { id: "buying-intent", name: "Buying-Intent Listening", status: "paused",
    line: "Needs Reddit before it can start.", href: "/campaigns/buying-intent?view=tools" });

  // Running with drafts for the person's OK, as the design's "Campaigns started" says it.
  const running = { setup: { steps: [], running: false, problem: "" },
    campaigns: [pulse, runningListening, { ...tutorials, state: "ready" as const }] };
  const drafts = firstSessionThread(session({ ...running, draft: { campaignId: "buying-intent", item: draft }, waiting: 3,
    waitingIn: { "buying-intent": 3 } }));
  assert.equal(drafts.at(-1)?.paragraphs[0], "Setup is done and Buying-Intent Listening is running. It has 3 drafts "
    + "waiting for your OK. Nothing goes live until you approve them.");
  assert.deepEqual(drafts.at(-1)?.campaigns?.items[0], { id: "buying-intent", name: "Buying-Intent Listening", status: "needs",
    line: "3 drafts ready. Review them on the Approvals page.", href: "/approvals?campaign=buying-intent" });
  // Every campaign running: the design's own words.
  const oneDraft = { setup: { steps: [], running: false, problem: "" }, draft: { campaignId: "buying-intent", item: draft }, waiting: 1 };
  const all = firstSessionThread(session({ ...oneDraft, campaigns: [runningListening, { ...pulse, state: "running" }] }));
  assert.equal(all.at(-1)?.paragraphs[0], "Setup is done and your campaigns are running. Buying-Intent Listening has 1 draft waiting for your OK. "
    + "Nothing goes live until you approve it.");
  const only = firstSessionThread(session({ ...oneDraft, campaigns: [runningListening] }));
  assert.deepEqual(only.map(({ id }) => id), ["now"]);
  assert.equal(only[0].paragraphs[0], "Setup is done and Buying-Intent Listening is running. It has 1 draft waiting for your OK. "
    + "Nothing goes live until you approve it.");
  // Running, nothing waiting yet; then after the first approval.
  assert.match(firstSessionThread(session(running)).at(-1)!.paragraphs[0], /Its first draft comes to you as soon as it’s ready\./);
  assert.equal(firstSessionThread(finished()).at(-1)?.campaigns?.items[0].line, "New drafts wait for you on the Approvals page.");
  assert.equal(firstSessionThread(session({ confirmed: false })).length, 0);
});

/** One campaign picked from the plan, on its way through the setup chat; the plan's others are still ideas. */
const picked = (fields: Partial<SessionCampaign> = {}) => session({
  setup: { steps: [], running: false, problem: "" }, campaigns: [{ ...listening, guided: true, ...fields }],
  ideas: [{ id: "seo", name: "Search articles" }, { id: "posts", name: "Founder posts" }],
});

test("a picked campaign goes on in the setup chat until it runs, and Home says what it waits for", () => {
  const chat = "/onboarding/plan?campaign=buying-intent";
  // Its plan is being written: no word about pings that don't come, or about a minute that is ten.
  const writing = firstSessionThread({ ...picked({ state: "setting-up" }), setup: { steps: [], running: true, problem: "" } });
  assert.deepEqual(writing.map(({ id }) => id), ["now"], "one thing at a time: no ideas yet");
  assert.equal(writing[0].paragraphs[0], "Buying-Intent Listening is being set up: its team lead is writing the plan, which can take ten minutes. "
    + "You don’t have to keep this open: I’ll tell you on Telegram when drafts wait for your OK.");
  assert.deepEqual(writing[0].campaigns?.items[0], { id: "buying-intent", name: "Buying-Intent Listening", status: "setting-up",
    line: "Its team lead is writing the plan. You can go on with its setup meanwhile.", href: chat });
  const quiet = firstSessionThread({ ...picked({ state: "setting-up" }), apps: { telegram: false, slack: false, whatsapp: false, discord: false } });
  assert.match(quiet[0].paragraphs[0], /set up channel below and I’ll tell you there when drafts wait for your OK\.$/);
  assert.deepEqual(quiet[0].link, { text: "set up channel", href: "/channels" });
  const stopped = firstSessionThread({ ...picked({ state: "setting-up" }), setup: { steps: [], running: false, problem: "This step stopped." } });
  assert.match(stopped[0].paragraphs[0], /setup stopped before it finished\. Ask me here/);

  // Set up, with a tool left for later: connecting it starts the campaign, so nothing says Resume.
  assert.deepEqual(firstSessionThread(picked({ startsItself: true }))[0].campaigns?.items[0], { id: "buying-intent", name: "Buying-Intent Listening",
    status: "paused", line: "Needs Reddit. It starts on its own once it is connected.", href: chat });
  assert.equal(firstSessionThread(picked({ startsItself: true, tools: connectedListening.tools }))[0].campaigns?.items[0].line,
    "Everything is connected. It starts in a moment.");
});

test("once a campaign runs, Home offers the plan's other ideas", () => {
  const [ideas, now] = firstSessionThread(picked({ ...runningListening, guided: undefined }));
  assert.match(now.paragraphs[0], /^Setup is done and Buying-Intent Listening is running\. Its first draft /, "one campaign goes by its name");
  assert.equal(ideas.paragraphs[0], "Do you want to start another one? Your plan has 2 more campaigns, with the same four steps.");
  assert.deepEqual(ideas.campaigns, { look: "list", items: [
    { id: "seo", name: "Search articles", status: "idea", line: "Not set up yet", href: "/onboarding/plan?campaign=seo" },
    { id: "posts", name: "Founder posts", status: "idea", line: "Not set up yet", href: "/onboarding/plan?campaign=posts" },
  ] });
  assert.equal(now.id, "now");
  const html = home(picked({ ...runningListening, guided: undefined }));
  assert.match(html, /<a class="hm-camp-row" href="\/onboarding\/plan\?campaign=seo">.*?<span class="hm-status" data-status="idea"><i aria-hidden="true"><\/i>Idea<\/span>/);
});

test("a campaign that is set up comes before one whose plan is still being written", () => {
  assert.equal(focusCampaign([{ ...tutorials, tools: [] }, pulse])?.id, "presentation-pulse");
});

test("Home draws the thread as the design does: no heading, faces or Earlier, the campaigns as cards with their state", () => {
  const html = home(session({ apps: { telegram: false, slack: false, whatsapp: false, discord: false } }));
  assert.doesNotMatch(html, /<h1>|Welcome aboard|Earlier ·|hm-mascot/);
  assert.match(html, /<article class="hm-msg"><b class="hm-msg-from">OMA<\/b><p>Setup is done\. Start with Buying-Intent Listening: /);
  assert.match(home({ ...picked({ state: "setting-up" }), apps: { telegram: false, slack: false, whatsapp: false, discord: false } }),
    /this open: <a href="\/channels">set up channel<\/a> below/);
  assert.match(html, /<a class="hm-camp-row" href="\/campaigns\/presentation-pulse\?view=tools"><span class="hm-camp-text"><b>Presentation Pulse<\/b><small>Needs Resend and Google Analytics<\/small><\/span><span class="hm-status" data-status="paused"><i aria-hidden="true"><\/i>Paused<\/span><\/a>/);
  // Being set up, a campaign opens nothing yet: its pages would offer Start too early.
  assert.match(html, /<div class="hm-camp-row"><span class="hm-camp-text"><b>YouTube tutorials<\/b>/);
  assert.match(html, /<span class="hm-status" data-status="paused"><i aria-hidden="true"><\/i>Paused<\/span><\/span><span class="hm-camp-line">Needs Reddit before it can start\.<\/span>/);
  assert.doesNotMatch(html, /Start this campaign|Save these rules|ConnectAccounts|GroundRules/);
  assert.match(html, /the workspace chat/);

  const drafts = home(session({ setup: { steps: [], running: false, problem: "" }, campaigns: [runningListening],
    draft: { campaignId: "buying-intent", item: draft }, waiting: 3, waitingIn: { "buying-intent": 3 } }));
  assert.match(drafts, /<a class="hm-camp-card" href="\/approvals\?campaign=buying-intent"><span class="hm-camp-top"><b>Buying-Intent Listening<\/b><span class="hm-status" data-status="needs"><i aria-hidden="true"><\/i>Needs you<\/span><\/span><span class="hm-camp-line">3 drafts ready\. Review them on the Approvals page\.<\/span><\/a>/);
});

test("once all five are done, the column of steps goes, and the thread stays with the chat under it", () => {
  const done = finished();
  assert.equal(render(createElement(HomeStart, { session: done })), "", "no column of steps once they're done");
  const html = home(done);
  assert.doesNotMatch(html, /Getting started<span>|Going out today/);
  assert.match(html, /Setup is done and Buying-Intent Listening is running\. Nothing is waiting for your OK right now\./);
  assert.match(html, /<small>Needs Resend and Google Analytics<\/small>/);
});

test("Home says plainly when the workspace can't be read", () => {
  const html = home(null, "Couldn’t reach the agent workspace. Check that oma-agent is running.");
  assert.match(html, /role="alert">Couldn’t reach your workspace just now\./);
});

test("the agent is told about exactly the blocks Home draws", () => {
  assert.deepEqual(spec, JSON.parse(JSON.stringify(chatLibrary.toSpec())));
});
