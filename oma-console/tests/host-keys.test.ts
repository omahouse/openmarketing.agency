/** When the hosting service supplies the keys, a campaign can't take its own model, and missing Composio is the host's to add. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

const directory = mkdtempSync(join(tmpdir(), "oma-host-keys-"));
process.env.OMA_DATA_DIR = join(directory, "data");
process.env.OMA_WORKSPACE_SOCKET = join(directory, "ws");

import { getDb } from "../lib/db";
import { readCampaignToolConnections, saveCampaignConfiguration } from "../lib/server/agent-workspace";
import { hostKeysMessage, hostSuppliesKeys, recordHostKeys } from "../lib/server/host-keys";

const revision = "a".repeat(64);
const writes: string[] = [];
const server = createServer((request, response) => {
  if (request.method !== "GET") writes.push(request.url ?? "");
  if (request.url?.endsWith("/tool-connections")) return void response.end(JSON.stringify({ configured: false, connections: {}, integrations: [] }));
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
  recordHostKeys();
  recordHostKeys();
  assert.equal(hostSuppliesKeys(), true);
  assert.equal((await readCampaignToolConnections("seo")).hostKeys, true);
  const own = { revision, provider: "", modelId: "own/model", baseUrl: "https://llm.example.test/v1", modelKey: "" };
  assert.equal((await saveCampaignConfiguration("seo", own)).error, hostKeysMessage);
  assert.ok((await saveCampaignConfiguration("seo", { ...own, modelId: "", baseUrl: "", modelKey: "sk-own" })).error);
  // Blank fields keep the workspace's model, so saving or starting a campaign is not refused for the keys.
  assert.notEqual((await saveCampaignConfiguration("seo", { ...own, modelId: "", baseUrl: "" })).error, hostKeysMessage);
  assert.deepEqual(writes.filter((path) => path.includes("/model")), []);
});
