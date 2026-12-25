/** When the hosting service supplies the keys, a campaign can't take its own model, and Composio is the host's to set up and pay for. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const directory = mkdtempSync(join(tmpdir(), "oma-host-keys-"));
process.env.OMA_DATA_DIR = join(directory, "data");
process.env.OMA_WORKSPACE_SOCKET = join(directory, "ws");

import { signInFallback } from "../lib/campaign-tools-view";
import { getDb } from "../lib/db";
import { readCampaignToolConnections, saveCampaignConfiguration } from "../lib/server/agent-workspace";
import { hostKeysMessage, hostSuppliesKeys, recordHostKeys } from "../lib/server/host-keys";

const revision = "a".repeat(64);
const writes: string[] = [];
let configured = false;
const server = createServer((request, response) => {
  if (request.method !== "GET") writes.push(request.url ?? "");
  if (request.url?.endsWith("/tool-connections")) return void response.end(JSON.stringify({ configured, connections: {}, integrations: [] }));
  if (request.url === "/workspace") return void response.end(JSON.stringify({ brands: [], playbooks: [], agents: [], skipped: 0, campaigns: [{
    id: "seo", name: "SEO", description: "", playbookId: "p", version: "1", orchestrator: "lead", agentIds: [], goals: [], plans: [], board: "",
    configuration: { revision, provider: "", modelId: "", baseUrl: "", hasModelKey: false } }] }));
  response.writeHead(404).end(JSON.stringify({ message: "Not found" }));
});

before(() => new Promise<void>((resolve) => server.listen(process.env.OMA_WORKSPACE_SOCKET, resolve)));
after(() => {
  server.close();
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

test("the host's keys stay in charge of every campaign", async () => {
  assert.equal(hostSuppliesKeys(), false);
  assert.equal((await readCampaignToolConnections("seo")).hostKeys, undefined);
  configured = true;
  assert.equal((await readCampaignToolConnections("seo")).hostKeys, undefined, "the owner's own Composio");
  recordHostKeys();
  recordHostKeys();
  assert.equal(hostSuppliesKeys(), true);
  for (configured of [true, false]) assert.equal((await readCampaignToolConnections("seo")).hostKeys, true);
  const own = { revision, provider: "", modelId: "own/model", baseUrl: "https://llm.example.test/v1", modelKey: "" };
  assert.equal((await saveCampaignConfiguration("seo", own)).error, hostKeysMessage);
  assert.ok((await saveCampaignConfiguration("seo", { ...own, modelId: "", baseUrl: "", modelKey: "sk-own" })).error);
  // Blank fields keep the workspace's model, so saving or starting a campaign is not refused for the keys.
  assert.notEqual((await saveCampaignConfiguration("seo", { ...own, modelId: "", baseUrl: "" })).error, hostKeysMessage);
  assert.deepEqual(writes.filter((path) => path.includes("/model")), []);
});

test("a failed sign-in never sends the owner to Composio's own pages on a host's Composio", () => {
  assert.equal(signInFallback({ error: "No link." }, "Gmail"), "No link. Composio’s Apps page opened: choose Gmail there.");
  assert.equal(signInFallback({ error: "No link." }, "Gmail", true), "No link.");
  assert.equal(signInFallback({}, "Gmail", true), "OMA couldn’t get a sign-in link. Try again in a moment.");
  assert.equal(signInFallback({ url: "https://connect.composio.dev/link/lk_fixture" }, "Gmail", true), undefined);
});
