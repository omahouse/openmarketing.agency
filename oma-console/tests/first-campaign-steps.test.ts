/** The first-campaign steps against a workspace: what each person sees, and what reaches oma-agent when they go on. */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { getDb } from "../lib/db";
import { finishGuideStep, pickFirstCampaign, readFirstCampaign, screenVersion, type FirstCampaign } from "../lib/server/first-campaign";
import { registerUser } from "../lib/server/identity/users";
import { setUserMark } from "../lib/server/user-marks";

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
const sent: [string, unknown][] = [];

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
  if (path.endsWith("/start-when-ready")) return reply(200, { id: path.split("/")[3], running: false });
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
});
beforeEach(() => {
  setup = [];
  extra = {};
  researched = true;
  refuse = undefined;
  sent.length = 0;
  setUserMark(userId, "first-campaign", "none");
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

test("picking a campaign sets up that one and walks through its steps in the same chat", async () => {
  const picking = await screen();
  assert.deepEqual(open(picking), ["listings", "seo", "posts"], "OMA's suggestion comes first");
  assert.equal(picking.arriving, true, "the boat brings them here");
  assert.equal(picking.campaign, undefined);
  const again = await screen();
  assert.deepEqual([again.guide.chat, again.arriving], [picking.guide.chat, false], "a reload stays in the same chat, without the boat");

  await pickFirstCampaign(userId, "listings", 2);
  assert.deepEqual(sent.splice(0), [["/workspace/onboarding/setup", { campaignId: "listings" }]]);
  const plan = await screen();
  assert.deepEqual([plan.guide.chat, plan.guide.campaign, plan.guide.shown], [picking.guide.chat, "listings", [2]]);
  assert.deepEqual([plan.campaign?.setup, plan.campaign?.plan?.own], ["planning", false], "its play's short plan stands in");
  assert.deepEqual(open(plan), ["seo", "posts"], "the others stay ideas");
  assert.notEqual(screenVersion(plan), screenVersion(picking), "an open screen notices");

  await finishGuideStep(userId, "plan", 3);
  await finishGuideStep(userId, "plan", 9);
  await finishGuideStep(userId, "agents", 3);
  assert.deepEqual([(await screen()).guide.shown, sent.length], [[2, 3, 3], 0], "a double press goes on once, and nothing starts yet");
  await finishGuideStep(userId, "instructions", 4);
  assert.deepEqual(sent.splice(0), [["/workspace/campaigns/listings/start-when-ready", { enabled: true }]]);
  assert.deepEqual((await screen()).guide.shown, [2, 3, 3, 4]);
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
  await finishGuideStep(userId, "plan", 0);
  await finishGuideStep(userId, "agents", 0);
  refuse = { path: "/workspace/campaigns/listings/start-when-ready", status: 503, message: "Try later." };
  await assert.rejects(finishGuideStep(userId, "instructions", 0), /Try later/);
  assert.equal((await screen()).guide.shown.length, 3);
});

test("the next campaign gets a chat of its own, and one left at its tools opens there", async () => {
  await screen();
  await pickFirstCampaign(userId, "listings", 0);
  const first = await screen();
  setup = [{ ...setup[0], state: "installed" }];
  extra = { listings: { installationState: "installed", lifecycleState: "paused", startWhenReady: { state: "waiting" } } };
  await pickFirstCampaign(userId, "seo", 5);
  const second = await screen();
  assert.deepEqual([second.guide.campaign, second.guide.shown], ["seo", [0]]);
  assert.notEqual(second.guide.chat, first.guide.chat);
  const back = await screen("listings");
  assert.deepEqual([back.guide.campaign, back.guide.shown], ["listings", [0, 0, 0, 0]], "it only waits for its connections");
  assert.deepEqual(back.campaign?.start, { state: "waiting" });
});

test("a campaign picked in a chat app is gone on with, and a running one offers the ideas that are left", async () => {
  setup = [{ campaignId: "seo", card: "campaign-2", state: "planning" }];
  assert.deepEqual([(await screen()).guide.campaign, (await screen()).guide.shown], ["seo", [0]]);
  setup = [{ ...setup[0], state: "installed" }];
  extra = { seo: { installationState: "installed", lifecycleState: "resumed" } };
  const running = await screen();
  assert.deepEqual([running.campaign?.running, open(running)], [true, ["listings", "posts"]]);
});

test("people go where they belong while the research runs, and Home when nothing is left to pick", async () => {
  researched = false;
  assert.deepEqual(await readFirstCampaign(userId), { next: "/onboarding/progress" });
  researched = true;
  setup = ["listings", "seo", "posts"].map((campaignId, index) => ({ campaignId, card: `campaign-${index + 1}`, state: "installed" as const }));
  extra = Object.fromEntries(setup.map(({ campaignId }) => [campaignId, { installationState: "installed", lifecycleState: "resumed" }]));
  assert.deepEqual(await readFirstCampaign(userId), { next: "/home" });
});
