/**
 * Checks the chat's offer to set up a messaging channel for pings: its edge moves only while onboarding runs, by the
 * rule Home's column goes by, and after that the offer stays and stands still. Once onboarding has been seen to end, the
 * chat no longer asks oma-agent about it.
 */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ComponentType } from "react";
import { renderToReadableStream } from "react-dom/server";

import { CampaignChatContext, type CampaignChat } from "../components/campaign-chat-context";
import { campaignsUnderway, sessionDone } from "../lib/first-session";
import type { OnboardingPhase } from "../lib/onboarding-progress";

const require = createRequire(import.meta.url);
const real = {
  workspace: require("../lib/server/agent-workspace.ts") as typeof import("../lib/server/agent-workspace"),
  publications: require("../lib/server/agent-publications.ts") as typeof import("../lib/server/agent-publications"),
};

/** Puts `exports` in place of a module until the test ends. */
function stub(t: TestContext, path: string, exports: object) {
  const file = require.resolve(path);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
}

/** Loads a module again, so it reads the stubs in place now. */
function fresh<T>(t: TestContext, path: string): T {
  const file = require.resolve(path);
  const previous = require.cache[file];
  delete require.cache[file];
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
  return require(file) as T;
}

type Saved = { id: string; name: string; installationState: "draft" | "installing" | "installed"; lifecycleState?: "paused" | "resumed" };
const saved = (id: string, installationState: Saved["installationState"] = "installed"): Saved => ({
  id, name: id, installationState, ...(installationState === "installed" && { lifecycleState: "paused" as const }),
});
const plan = ["product-social", "technical-seo"];

type World = {
  phase?: OnboardingPhase; campaigns?: Saved[]; problem?: string; marks?: Record<string, string>; skipped?: boolean;
  /** The campaigns picked from the plan; an agent from before picking names none. */
  picked?: string[];
  /** A messaging channel is connected already. */
  connected?: boolean;
  /** oma-agent can't be reached. */
  down?: boolean;
};

/** Stubs the workspace the chat is read from; says how often it was asked where onboarding stands. */
function stubWorkspace(t: TestContext, { phase = "saved", campaigns = plan.map((id) => saved(id)), problem = "", marks = {}, skipped, picked = [], connected, down }: World) {
  const seen = { asked: 0, marks };
  const records = { campaigns, brands: [] };
  stub(t, "../lib/server/onboarding-progress.ts", {
    readOnboarding: async () => {
      seen.asked++;
      if (down) throw new real.workspace.WorkspaceRequestError(503, "Couldn’t reach the agent workspace.");
      return { progress: { phase, campaignIds: plan, setup: picked.map((campaignId, index) => ({ campaignId, card: `campaign-${index + 1}`, state: "installed" })),
        brandName: null, steps: [], launch: { steps: [], problem } }, records, campaignIds: plan };
    },
  });
  stub(t, "../lib/server/project-setup.ts", { readProjectSetup: () => ({ setup: { status: skipped ? "skipped" : "done" } }) });
  stub(t, "../lib/server/user-marks.ts", {
    readUserMarks: () => ({ ...marks }), setUserMark: (_: string, mark: string, value = "1") => { marks[mark] = value; },
  });
  stub(t, "../lib/server/agent-workspace.ts", { ...real.workspace, readCampaignToolConnections: async () => ({ integrations: [], connections: [] }) });
  stub(t, "../lib/server/agent-publications.ts", {
    ...real.publications, listCampaignPublications: async () => ({ publications: [], skipped: 0 }),
    loadPublicationCalendar: async () => ({ publications: [] }),
  });
  stub(t, "../lib/server/channels.ts", {
    loadChannelSettings: async () => ({ connections: { telegram: { configured: Boolean(connected), disabled: false, state: "connected" } } }),
  });
  return seen;
}

const loadServer = (t: TestContext) => fresh<typeof import("../lib/server/first-session")>(t, "../lib/server/first-session.ts");

const chat: CampaignChat = { crew: [], expanded: false, toggleExpanded: () => {} };
/** Where the workspace chat offers a channel: Home, "Ask OMA" beside a page, and the chat's own page. */
const surfaces: Record<string, CampaignChat> = {
  "on Home": { ...chat, page: true }, "beside a page": { ...chat, side: { mode: "panel", page: "Campaigns" } }, "on its own page": { ...chat, side: { mode: "page" } },
};

/** Renders the workspace chat as the console's slot does, with its saved chats, the person and the server actions stubbed. */
async function renderChat(t: TestContext, panel: CampaignChat) {
  const css = require.extensions[".css"];
  require.extensions[".css"] = () => {};
  t.after(() => { if (css) require.extensions[".css"] = css; else delete require.extensions[".css"]; });
  stub(t, "../lib/dal.ts", { requireUser: async () => ({ id: "owner" }) });
  stub(t, "../lib/server/agent-setup.ts", { requireAgentSetup: () => {} });
  stub(t, "../lib/server/agent-chat.ts", { agentStatus: async () => ({ ready: true }) });
  stub(t, "../lib/server/chat-history.ts", { loadChatHistory: async () => ({ chats: [] }) });
  stub(t, "../lib/server/previews.ts", { findPreview: async () => undefined });
  for (const actions of ["auth", "chat", "survey", "tasks", "workspace"]) stub(t, `../app/actions/${actions}.ts`, {});
  stub(t, "../app/actions/project-setup.ts", { retryProjectSetup: async () => ({}) });
  loadServer(t);
  const { Conversation } = fresh<{ Conversation: ComponentType }>(t, "../app/(console)/@conversation/conversation.tsx");
  const noop = () => {};
  const stream = await renderToReadableStream(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, createElement(CampaignChatContext.Provider, { value: panel }, createElement(Conversation))));
  await stream.allReady;
  return new Response(stream).text();
}

const offer = /<div class="chat-notify">[^]*<p>Get pinged when something needs your OK<\/p><a[^>]* href="\/channels">Set up Channel →<\/a>/;
const comet = /chat-notify-comet/;

for (const [where, panel] of Object.entries(surfaces)) {
  test(`${where}, the channel offer's edge moves while onboarding runs, and once it is over the offer stays and stands still`, async (t) => {
    await t.test("a campaign is still being set up", async (t) => {
      stubWorkspace(t, { phase: "launching", campaigns: plan.map((id) => saved(id, "draft")) });
      const html = await renderChat(t, panel);
      assert.match(html, offer);
      assert.match(html, comet);
    });
    await t.test("every campaign is set up, and none has started", async (t) => {
      stubWorkspace(t, {});
      const html = await renderChat(t, panel);
      assert.match(html, offer);
      assert.doesNotMatch(html, comet);
    });
    await t.test("where onboarding stands can't be read", async (t) => {
      stubWorkspace(t, { down: true });
      const html = await renderChat(t, panel);
      assert.match(html, offer);
      assert.doesNotMatch(html, comet);
    });
    await t.test("a channel is connected", async (t) => {
      stubWorkspace(t, { phase: "launching", connected: true });
      assert.doesNotMatch(await renderChat(t, panel), /chat-notify/);
    });
  });
}

test("onboarding is over for the chat exactly when Home's column stops showing its progress", async (t) => {
  const cases: [string, World, boolean][] = [
    ["the research runs", { phase: "researching", campaigns: [] }, true],
    ["the plan waits to be confirmed", { phase: "review", campaigns: plan.map((id) => saved(id, "draft")) }, true],
    ["the campaigns are being set up", { phase: "launching", campaigns: plan.map((id) => saved(id, "draft")) }, true],
    ["one is set up, and another one still is being", { phase: "launching", campaigns: [saved(plan[0]), saved(plan[1], "draft")] }, false],
    ["the picked campaign is set up, and the other is an idea", { picked: [plan[0]], campaigns: [saved(plan[0]), saved(plan[1], "draft")] }, false],
    ["the picked campaign is being set up", { phase: "launching", picked: [plan[1]], campaigns: [saved(plan[0]), saved(plan[1], "draft")] }, true],
    ["setup stopped before a campaign was installed", { phase: "launching", problem: "This step stopped.", campaigns: plan.map((id) => saved(id, "draft")) }, true],
    // Installed later from its own page: the board still says setup failed, and Home already shows the campaigns.
    ["setup stopped, and the campaign was installed since", { phase: "launching", problem: "This step stopped." }, false],
    ["every campaign is set up", {}, false],
    ["a campaign outside the plan is being installed", { campaigns: [...plan.map((id) => saved(id)), saved("later", "installing")] }, false],
  ];
  for (const [name, world, underway] of cases) {
    await t.test(name, async (t) => {
      stubWorkspace(t, world);
      const { onboardingUnderway, readFirstSession } = loadServer(t);
      const session = await readFirstSession("owner", { refresh: false });
      assert.equal(!(sessionDone(session) || campaignsUnderway(session)), underway, "Home's column");
      assert.equal(await onboardingUnderway("owner"), underway, "the chat");
    });
  }
});

test("onboarding's end is kept, so the chat beside every page asks oma-agent only until then", async (t) => {
  await t.test("asked while it runs, and once more to see it end", async (t) => {
    const marks = {};
    const running = stubWorkspace(t, { phase: "launching", marks, campaigns: plan.map((id) => saved(id, "draft")) });
    const { onboardingUnderway } = loadServer(t);
    assert.equal(await onboardingUnderway("owner"), true);
    assert.equal(await onboardingUnderway("owner"), true);
    assert.equal(running.asked, 2);
    assert.deepEqual(marks, {}, "nothing is kept while it runs");

    const over = stubWorkspace(t, { marks });
    const { onboardingUnderway: after } = loadServer(t);
    assert.equal(await after("owner"), false);
    assert.equal(await after("owner"), false);
    assert.equal(over.asked, 1);
  });
  for (const [name, world] of Object.entries<World>({
    "the first session was done once": { phase: "launching", marks: { session: "done" } }, "setup was skipped": { phase: "starting", skipped: true },
  })) {
    await t.test(name, async (t) => {
      const seen = stubWorkspace(t, world);
      assert.equal(await loadServer(t).onboardingUnderway("owner"), false);
      assert.equal(seen.asked, 0);
    });
  }
});
