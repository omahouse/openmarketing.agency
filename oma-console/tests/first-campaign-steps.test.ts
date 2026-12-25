/** The first-campaign steps against a workspace: what each person sees, and what reaches oma-agent when they go on. */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test, type TestContext } from "node:test";

import { getDb } from "../lib/db";
import { currentStep } from "../lib/first-campaign";
import { finishGuideStep, pickFirstCampaign, readFirstCampaign, screenVersion, startFirstCampaign, type FirstCampaign } from "../lib/server/first-campaign";
import { registerUser } from "../lib/server/identity/users";
import { readUserMarks } from "../lib/server/user-marks";

const directory = mkdtempSync(join(tmpdir(), "oma-first-campaign-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
process.env.OMA_WORKSPACE_SOCKET = join(directory, "workspace.sock");
delete process.env.OMA_WORKSPACE_URL;

const research = ["brand-core", "market", "search-foundation", "creatives-own", "playbook"];
const flow = { goal: "Be found.", steps: [{ title: "Listings", text: "Finds the directories.", agent: "writer", glyph: "draft" }] };

type State = "planning" | "blocked" | "installing" | "installed" | "failed";
let setup: { campaignId: string; card: string; state: State }[] = [];
let extra: Record<string, object> = {};
let researched = true;
let refuse: { path: string; status: number; message: string } | undefined;
let signedIn = true;
let rules = "";
const sent: [string, unknown][] = [];
const asked: string[] = [];
const thoughts = {
  state: "planning", card: "plan", startedAt: 1_766_650_000, endedAt: null, cursor: "7:42",
  steps: [{ kind: "thought", name: "", text: "Their buyers compare first." }, { kind: "tool", name: "web_search", text: "Searched for “acme”" }],
};
const configuration = { revision: "a".repeat(64), provider: "openrouter", modelId: "test/model", baseUrl: "", hasModelKey: true };
/** Set up, with its plan written, and stopped until its owner starts it. */
const ready = { installationState: "installed", lifecycleState: "paused", configuration };

const campaign = (id: string) => ({
  id, name: id.toUpperCase(), description: `What ${id} does.`, playbookId: "", version: "", orchestrator: `${id}__orchestrator`,
  agentIds: [`${id}__orchestrator`, `${id}__writer`], goals: [], plans: [], board: "", playFlow: flow, ...extra[id],
});

const agent = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const path = request.url!;
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
  if (request.method !== "GET") sent.push([path, body]);
  const reply = (status: number, value: object) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (refuse?.path === path) return reply(refuse.status, { message: refuse.message });
  if (path.startsWith("/workspace/onboarding/thinking/")) {
    asked.push(path);
    return reply(200, thoughts);
  }
  if (path === "/workspace/onboarding/setup" && !setup.some(({ campaignId }) => campaignId === body.campaignId)) {
    setup = [...setup, { campaignId: body.campaignId, card: `campaign-${setup.length + 1}`, state: "planning" }];
  }
  if (path.startsWith("/workspace/onboarding")) {
    return reply(200, {
      state: "ready", campaignIds: ["listings", "seo", "posts"], confirmed: setup.length > 0, setup, provisioningFailed: false,
      provisioningComplete: setup.length > 0 && setup.every(({ state }) => state === "installed"),
      cards: research.map((key) => ({ key, status: researched ? "done" : "running", startedAt: 1, completedAt: 2, failure: "", blockReason: "" })),
    });
  }
  const id = path.split("/")[3];
  if (path.endsWith("/tool-connections")) {
    return reply(200, { configured: true, revision: configuration.revision, connections: { gmail: signedIn }, integrations: [{
      id: "gmail", name: "Gmail", composio: "gmail", local: false, binding: { source: "composio" }, explicit: true, effective_source: "composio",
      deployments: [], local_status: "unsupported", external_endpoints: [], applied: true,
    }] });
  }
  if (path.endsWith("/instructions")) {
    if (body) rules = body.text;
    return reply(200, { text: rules, revision: configuration.revision, savedAt: null, started: false, maxLength: 4000, current: null, versions: [] });
  }
  if (path.endsWith("/config") || path.endsWith("/sync")) return reply(200, configuration);
  if (path.endsWith("/lifecycle")) {
    extra = { ...extra, [id]: { ...extra[id], lifecycleState: body.state } };
    return reply(200, { id, state: body.state, revision: configuration.revision });
  }
  if (path === "/workspace") {
    return reply(200, { brands: [], playbooks: [], agents: [], skipped: 0, campaigns: ["listings", "seo", "posts"].map(campaign) });
  }
  return reply(404, { message: "Not found" });
});

let userId = "";
before(async () => {
  await new Promise<void>((resolve, reject) => agent.once("error", reject).listen(process.env.OMA_WORKSPACE_SOCKET, resolve));
  userId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  getDb().prepare("UPDATE users SET onboarding_state = ? WHERE id = ?").run(JSON.stringify({
    kind: "project-setup", setup: { status: "done", websiteUrl: "https://example.com/", githubUrl: null }, agent: null,
    delivery: { turnId: randomUUID(), boardStarted: true },
  }), userId);
  readUserMarks(userId);  // makes the marks' table
});
beforeEach(() => {
  setup = [];
  extra = {};
  researched = true;
  refuse = undefined;
  signedIn = true;
  rules = "";
  sent.length = 0;
  getDb().exec("DELETE FROM user_marks");
});
after(async () => {
  await new Promise<void>((resolve) => agent.close(() => resolve()));
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

async function screen(wanted?: string): Promise<FirstCampaign> {
  const read = await readFirstCampaign(userId, wanted);
  assert.ok("screen" in read, "next" in read ? `went to ${read.next}` : "");
  return read.screen;
}

const open = ({ ideas }: FirstCampaign) => ideas.filter(({ picked }) => !picked).map(({ id }) => id);

const require = createRequire(import.meta.url);
function stub(t: TestContext, path: string, exports: object) {
  const file = require.resolve(path);
  const previous = require.cache[file];
  const replacement = new Module(file);
  replacement.exports = exports;
  replacement.loaded = true;
  require.cache[file] = replacement;
  t.after(() => { if (previous) require.cache[file] = previous; else delete require.cache[file]; });
}

test("picking a campaign sets up that one and walks through its steps in the same chat", async () => {
  const picking = await screen();
  assert.deepEqual(open(picking), ["listings", "seo", "posts"], "OMA's suggestion comes first");
  assert.equal(picking.arriving, true, "the boat brings them here");
  assert.equal(picking.campaign, undefined);
  assert.deepEqual(picking.previews?.map(({ id }) => id), ["listings", "seo", "posts"]);
  const again = await screen();
  assert.deepEqual([again.guide.chat, again.arriving], [picking.guide.chat, false], "a reload stays in the same chat, without the boat");

  await pickFirstCampaign(userId, "listings", 2);
  assert.deepEqual(sent.splice(0), [["/workspace/onboarding/setup", { campaignId: "listings" }]]);
  const plan = await screen();
  assert.deepEqual([plan.guide.chat, plan.guide.campaign, plan.guide.shown], [picking.guide.chat, "listings", [2]]);
  assert.deepEqual([plan.campaign?.setup, plan.campaign?.plan?.own], ["planning", false], "its play's short plan stands in");
  assert.deepEqual([plan.campaign, plan.previews], [picking.previews?.[0], undefined], "what the press showed before it was saved");
  assert.deepEqual(open(plan), ["seo", "posts"], "the others stay ideas");
  assert.notEqual(screenVersion(plan), screenVersion(picking), "an open screen notices");

  await finishGuideStep(userId, "plan", 3);
  await finishGuideStep(userId, "plan", 9);
  await finishGuideStep(userId, "agents", 3);
  assert.deepEqual((await screen()).guide.shown, [2, 3, 3], "a double press goes on once");
  await finishGuideStep(userId, "instructions", 4);
  assert.deepEqual([(await screen()).guide.shown, sent.length], [[2, 3, 3, 4], 0], "none of the steps starts anything");
});

test("rules stay while the owner goes back to them, and leave the campaign when they take them out", async (t) => {
  stub(t, "server-only", {});
  stub(t, "../lib/dal.ts", { requireUser: async () => ({ id: userId }) });
  stub(t, "../lib/server/agent-setup.ts", { requireAgentSetup: () => {} });
  const { finishInstructionsAction, goBackAction } = require("../app/actions/first-campaign.ts") as typeof import("../app/actions/first-campaign");
  const now = async () => [rules, currentStep((await screen()).guide)];
  await screen();
  await pickFirstCampaign(userId, "listings", 0);
  for (const step of ["plan", "agents"] as const) await finishGuideStep(userId, step, 0);

  assert.deepEqual(await finishInstructionsAction("listings", "Never mention pricing.", 0), {});
  assert.deepEqual(await now(), ["Never mention pricing.", "connect"]);
  assert.deepEqual(await goBackAction("connect", 0), {});
  assert.deepEqual(await now(), ["Never mention pricing.", "instructions"]);
  assert.deepEqual(await finishInstructionsAction("listings", " \n", 0), {});
  assert.deepEqual(await now(), ["", "connect"]);
});

test("a campaign starts when its owner starts it, once its plan is written and its tools are connected", async () => {
  await screen();
  await pickFirstCampaign(userId, "listings", 0);
  for (const step of ["plan", "agents", "instructions"] as const) await finishGuideStep(userId, step, 0);
  sent.length = 0;
  extra = { listings: { configuration } };
  await assert.rejects(startFirstCampaign(userId, "listings", 1), /its plan isn’t finished/);
  assert.equal(sent.length, 0, "an unfinished draft is left alone");

  setup = [{ ...setup[0], state: "installed" }];
  extra = { listings: ready };
  signedIn = false;
  await assert.rejects(startFirstCampaign(userId, "listings", 1), /Gmail/);
  signedIn = true;
  const waiting = await screen();
  assert.deepEqual([waiting.campaign?.running, waiting.guide.shown], [false, [0, 0, 0, 0]], "connected, and still stopped");
  assert.ok(!sent.some(([path]) => path.endsWith("/lifecycle")));

  await startFirstCampaign(userId, "listings", 2);
  assert.deepEqual(sent.at(-1), ["/workspace/campaigns/listings/lifecycle", { state: "resumed", revision: configuration.revision }]);
  const running = await screen();
  assert.deepEqual([running.campaign?.running, running.guide.shown], [true, [0, 0, 0, 0, 2]], "the start stands where they pressed it");
});

test("a refused step keeps the person where they are", async () => {
  refuse = { path: "/workspace/onboarding/setup", status: 409, message: "The plan is being revised." };
  const { guide } = await screen();
  await assert.rejects(pickFirstCampaign(userId, "listings", 0), /being revised/);
  assert.deepEqual((await screen()).guide, guide);
  refuse = { path: "/workspace/onboarding/setup", status: 404, message: "Unknown workspace request." };
  await assert.rejects(pickFirstCampaign(userId, "listings", 0), /Update OMA Agent/);
  refuse = undefined;
  await pickFirstCampaign(userId, "listings", 0);
  for (const step of ["plan", "agents", "instructions"] as const) await finishGuideStep(userId, step, 0);
  setup = [{ ...setup[0], state: "installed" }];
  extra = { listings: ready };
  refuse = { path: "/workspace/campaigns/listings/lifecycle", status: 412, message: "Choose a model first." };
  await assert.rejects(startFirstCampaign(userId, "listings", 0), /Choose a model first/);
  assert.equal((await screen()).guide.shown.length, 4);
});

test("the next campaign gets a chat of its own, and one left at its tools opens there", async () => {
  await screen();
  await pickFirstCampaign(userId, "listings", 0);
  for (const step of ["plan", "agents", "instructions"] as const) await finishGuideStep(userId, step, 1);
  const first = await screen();
  setup = [{ ...setup[0], state: "installed" }];
  extra = { listings: ready };
  await pickFirstCampaign(userId, "seo", 5);
  const second = await screen();
  assert.deepEqual([second.guide.campaign, second.guide.shown], ["seo", [0]]);
  assert.notEqual(second.guide.chat, first.guide.chat);
  const back = await screen("listings");
  assert.deepEqual([back.guide.shown, back.guide], [[0, 1, 1, 1], first.guide], "in its own chat, at the step it was left at");
  assert.equal((await screen("seo")).guide.chat, second.guide.chat);
});

test("a campaign picked in a chat app is gone on with, and a running one offers the ideas that are left", async () => {
  setup = [{ campaignId: "seo", card: "campaign-2", state: "planning" }];
  assert.deepEqual([(await screen()).guide.campaign, (await screen()).guide.shown], ["seo", [0]]);
  setup = [{ ...setup[0], state: "installed" }];
  extra = { seo: { installationState: "installed", lifecycleState: "resumed" } };
  const running = await screen();
  assert.deepEqual([running.campaign?.running, open(running)], [true, ["listings", "posts"]]);
});

test("the setup chat reads what OMA thinks, and after that only what is new", async (t) => {
  let person: { id: string } | undefined = { id: userId };
  stub(t, "server-only", {});
  stub(t, "../lib/dal.ts", { getSessionUser: async () => person });
  const { GET } = require("../app/api/first-campaign/thinking/route.ts") as typeof import("../app/api/first-campaign/thinking/route");
  const ask = (query: string) => GET(new Request(`http://console.test/api/first-campaign/thinking?${query}`));

  const answer = await ask("campaign=listings");
  assert.deepEqual([answer.status, await answer.json()], [200, thoughts]);
  assert.equal((await ask("campaign=listings&after=7:42")).status, 200);
  for (const query of ["", "campaign=../brand", "campaign=listings&after=7", "campaign=listings&after=7:42%26x"]) {
    assert.equal((await ask(query)).status, 400, query);
  }
  assert.deepEqual(asked, ["/workspace/onboarding/thinking/listings", "/workspace/onboarding/thinking/listings?after=7:42"]);
  refuse = { path: "/workspace/onboarding/thinking/listings", status: 404, message: "This campaign isn’t being set up." };
  assert.equal((await ask("campaign=listings")).status, 404);
  person = undefined;
  assert.equal((await ask("campaign=listings")).status, 401);
});

test("people go where they belong while the research runs, and Home when nothing is left to pick", async () => {
  researched = false;
  assert.deepEqual(await readFirstCampaign(userId), { next: "/onboarding/progress" });
  researched = true;
  setup = ["listings", "seo", "posts"].map((campaignId, index) => ({ campaignId, card: `campaign-${index + 1}`, state: "installed" as const }));
  extra = Object.fromEntries(setup.map(({ campaignId }) => [campaignId, { installationState: "installed", lifecycleState: "resumed" }]));
  assert.deepEqual(await readFirstCampaign(userId), { next: "/home" });
});
