/** The setup chat's messages as the owner reads them: what they are offered, what they can connect, and that they start it. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { guidedCampaign, guideSteps } from "../lib/first-campaign";
import type { CampaignToolConnections, ToolIntegration } from "../lib/server/agent-workspace";

// The step's server actions need a request, and these tests only render it. Stylesheets load as nothing here.
const require = createRequire(import.meta.url);
const actions = new Module(require.resolve("../app/actions/workspace.ts"));
actions.exports = Object.fromEntries(["composioSignInAction", "saveBadgeChoiceAction", "saveCampaignIntegrationConnectionAction", "updateAppLoginAction",
  "updateCampaignToolAction", "searchCampaignIntegrationsAction"].map((name) => [name, async () => ({})]));
actions.loaded = true;
require.cache[actions.id] = actions;
require.extensions[".css"] = () => {};
const { ConnectStep } = require("../app/onboarding/plan/connect-step.tsx") as typeof import("../app/onboarding/plan/connect-step");
const { PickStep, RunningStep, StepFoot } = require("../app/onboarding/plan/steps.tsx") as typeof import("../app/onboarding/plan/steps");

const noop = () => {};
const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, {
  value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
}, element));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const ideas = ["Directory Listings", "Founder Posts"].map((name, index) => ({ id: `idea-${index}`, name, description: `What ${name} does.`, picked: false }));
const flow = { goal: "Be found.", steps: [{ title: "Existing listings", text: "Finds where you are listed.", agent: "researcher", glyph: "baseline" }] };
const campaign = (setup: "planning" | "installing" | "installed") => guidedCampaign({
  id: "listings", name: "Directory Listings", description: "", orchestrator: "listings__orchestrator",
  agentIds: ["listings__orchestrator", "listings__researcher"], playFlow: flow,
}, setup);

const row = (id: string, name: string, more: Partial<ToolIntegration> = {}): ToolIntegration => ({
  id, name, composio: id, local: false, binding: null, explicit: false, effective_source: null, deployments: [], local_status: "unsupported",
  external_endpoints: [], applied: true, composio_status: "not-selected", ...more,
});
const tools = (integrations: ToolIntegration[], connections: Record<string, boolean>, more: Partial<CampaignToolConnections> = {}): CampaignToolConnections =>
  ({ configured: true, revision: "a".repeat(64), connections, integrations, ...more });
const connect = (setup: Parameters<typeof campaign>[0], initial?: CampaignToolConnections, props: Partial<ComponentProps<typeof ConnectStep>> = {}) =>
  render(createElement(ConnectStep, { campaign: campaign(setup), initial, revision: "a".repeat(64), retrying: false, onSetUpAgain: noop, onReady: noop, ...props }));

test("OMA suggests the first campaign, and leaves the choice of a later one to the owner", () => {
  const pick = (later: boolean) => render(createElement(PickStep, {
    ideas, pick: ideas[0], chosen: "idea-1", done: false, later, revising: false, onChoose: noop,
  }));
  const first = pick(false);
  assert.match(text(first), /^Which one do you want first\? My pick is Directory Listings\. You’ll see the first drafts/);
  assert.equal(first.match(/>My pick</g)?.length, 1);
  assert.match(text(pick(true)), /^Which one do you want next\? You’ll see the first drafts/);
  assert.doesNotMatch(pick(true), /My pick/);
});

test("the owner picks from every campaign of the plan at once", () => {
  const many = Array.from({ length: 8 }, (_, index) => ({ id: `idea-${index}`, name: `Campaign ${index}`, description: "", picked: false }));
  const html = render(createElement(PickStep, {
    ideas: many, pick: many[0], chosen: "idea-2", done: false, later: true, revising: false, onChoose: noop,
  }));
  assert.equal(html.match(/type="radio"/g)?.length, many.length);
  assert.match(text(html), /Campaign 7$/);
});

test("the row under a step leads back to the one before it, which the plan has none of", () => {
  const foot = (props: ComponentProps<typeof StepFoot>) => text(render(createElement(StepFoot, props)));
  assert.deepEqual(guideSteps.map((step) => foot({ step, back: { press: noop }, next: { label: "Continue", press: noop } })), [
    "Step 1 of 4 Continue", "Back to plan Step 2 of 4 Continue", "Back to agents Step 3 of 4 Continue", "Back to instructions Step 4 of 4 Continue",
  ]);
  assert.equal(foot({ custom: { press: noop }, next: { label: "Start Founder Posts", press: noop } }), "Custom campaign Start Founder Posts");
});

test("the setup ends with the running campaign and offers nothing more", () => {
  const html = render(createElement(RunningStep, { campaign: { ...campaign("installed"), running: true } }));
  assert.match(text(html), /^Directory Listings is running The first drafts come to Approvals .*\. Researcher starts with Existing listings You approve in Approvals$/);
  assert.doesNotMatch(html, /<button|another one/);
});

test("while the plan is written, the apps the campaign always uses can be connected", () => {
  const rows = [row("gmail", "Gmail"), row("github", "GitHub")];
  const early = connect("planning", tools(rows, { gmail: false, github: true }, { early: true }));
  assert.match(text(early), /Last step\. This campaign always uses Gmail and GitHub, so you can connect them now\./);
  assert.match(text(early), /I’m writing the full plan for your brand now, .* You can close this page: I’ll keep your place\.$/);
  assert.match(early, /<button [^>]*aria-label="Connect: Gmail"[^>]*>Connect<\/button>/);
  assert.match(early, /data-on="true"><span class="fc-tool-on">/, "GitHub is signed in already");
  assert.doesNotMatch(early, /Remove|Add tools|team lead/, "nothing can be saved on the campaign yet");
  assert.match(text(connect("installing", tools(rows, { gmail: true, github: true }, { early: true }))), /Last step\. Gmail and GitHub are connected\./);
  assert.match(text(connect("installing", tools([], {}, { early: true }))),
    /The tools the campaign uses show up here once it is set up\. Setting up the campaign’s team… The full plan is written\. I’m setting up/);

  // A play without such an app, and an agent from before it offered them, wait for the plan.
  for (const nothing of [tools([], {}, { early: true }), tools([], {}), undefined]) {
    const html = connect("planning", nothing);
    assert.match(text(html), /Last step\. I need the full plan first, because it says which tools the campaign uses\./);
    assert.doesNotMatch(html, /fc-tool"/);
  }
});

test("setting up a campaign never asks the owner for a channel", () => {
  for (const setup of ["planning", "installing", "installed"] as const) {
    assert.doesNotMatch(connect(setup, tools([row("gmail", "Gmail")], { gmail: false }, { early: setup !== "installed" })), /channel/i, setup);
  }
});

test("connecting everything only makes the campaign ready: the owner starts it", () => {
  const gmail = row("gmail", "Gmail", { binding: { source: "composio" }, explicit: true });
  const waiting = connect("installed", tools([gmail, row("reddit", "Reddit")], { gmail: true, reddit: false }));
  assert.match(text(waiting), /Once Reddit is connected, you can start the campaign\./);
  assert.match(text(waiting), /Add tools Connect any app$/);
  assert.match(waiting, /aria-label="Remove Reddit from the campaign"/);
  const ready = connect("installed", tools([gmail], { gmail: true }));
  assert.match(text(ready), /Everything is connected\. Start the campaign when you’re ready\./);
  assert.doesNotMatch(ready, /Starting|starts on its own|flow-spinner/);
});

test("a connected tile shows its account, and lets the owner switch between several", () => {
  const accounts = [{ id: "gmail_blue-fox", name: "hi@acme.test" }, { id: "gmail_red-owl", name: "ines@acme.test", title: "Ines Duarte", picture: "https://cdn.test/ines.jpg" }];
  const gmail = (more: Partial<ToolIntegration>) => connect("installed", tools([row("gmail", "Gmail", { binding: { source: "composio" }, ...more })], { gmail: true }));
  const one = gmail({ accounts: accounts.slice(0, 1) });
  assert.match(one, /<strong title="Gmail">Gmail<\/strong><span class="fc-tool-note" title="hi@acme\.test">hi@acme\.test<\/span>/);
  assert.doesNotMatch(one, /role="menu"|tool-face/);
  // An account with a name and picture of its own shows them, with the app's badge on the picture.
  const own = gmail({ accounts: accounts.slice(1) });
  assert.match(own, /<article class="fc-tool" aria-label="Gmail" data-on="true">/);
  assert.match(own, /<span class="tool-face"><img src="https:\/\/cdn\.test\/ines\.jpg"[^>]*><span class="tool-face-badge" data-tool="gmail">/);
  assert.match(own, /<strong title="Ines Duarte">Ines Duarte<\/strong><span class="fc-tool-note" title="ines@acme\.test">/);
  const several = gmail({ accounts, binding: { source: "composio", account: "gmail_red-owl" } });
  assert.match(several, /<strong title="Ines Duarte">.*aria-label="Gmail account: ines@acme\.test"/);
  assert.doesNotMatch(several, /through Composio/);
  assert.match(text(several), /Everything is connected\./);
  // The chosen account signed out: the campaign waits, and the tile offers the other account.
  const gone = gmail({ accounts: accounts.slice(0, 1), binding: { source: "composio", account: "gmail_red-owl" }, account_missing: true });
  assert.match(text(gone), /Once Gmail is connected, you can start the campaign\./);
  assert.match(text(gone), /The chosen account is signed out\. Choose another or sign in again\. Choose another Gmail accounts/);
  assert.doesNotMatch(gone, /<strong title="Ines Duarte">/, "the tile stands for the app until an account is chosen");
  assert.match(gone, /aria-label="Connect: Gmail"/);
});

test("on a hosted install, connecting never sends the owner to Composio's key, credentials or wallet", () => {
  // X has no one-click sign-in, and Gemini runs on Composio Instant.
  const rows = [row("x", "X", { composio: "twitter", connectable: false }), row("gemini", "Gemini", { composio_instant: true }), row("reddit", "Reddit")];
  const connections = { twitter: false, gemini: false, reddit: false };
  const hosted = connect("installed", tools(rows, connections, { hostKeys: true }));
  assert.match(text(hosted), /X can’t be connected here yet\. Remove it to run this campaign without it\./);
  assert.doesNotMatch(hosted, /aria-label="Connect: X"/, "there is nothing the owner could press");
  assert.match(hosted, /aria-label="Remove X from the campaign"/);
  assert.match(hosted, /aria-label="Connect: Reddit"/);
  assert.doesNotMatch(hosted, /settings#composio-url|dashboard\.composio|docs\.composio|wallet/i);
  assert.match(connect("installed", tools(rows, connections)), /aria-label="Connect: X"/, "an owner with a Composio project of their own can add credentials");

  for (const [setup, early] of [["planning", true], ["installed", undefined]] as const) {
    const without = (hostKeys?: boolean) => connect(setup, tools([row("reddit", "Reddit")], {}, { configured: false, early, hostKeys }));
    assert.match(text(without(true)), /Your hosting service hasn’t turned on app sign-ins yet\./);
    assert.doesNotMatch(without(true), /Composio/);
    assert.match(without(), /href="\/settings#composio-url"[^>]*>Add your Composio key</);
  }
});
