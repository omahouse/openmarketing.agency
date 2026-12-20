/** A tool sync reaches a running campaign without pausing it; the owner's Pause still stops the campaign. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { changeCampaignRunState, syncCampaignTools } from "../lib/server/agent-workspace";

const campaignId = "example";
const campaignPath = `/workspace/campaigns/${campaignId}`;
const savedRevision = "c".repeat(64);
const syncedRevision = "f".repeat(64);
const pausedRevision = "e".repeat(64);

async function campaignWorkspace(t: TestContext, lifecycleState?: "paused" | "resumed") {
  const directory = await mkdtemp(join(tmpdir(), "oma-campaign-tool-sync-"));
  const socket = join(directory, "workspace.sock");
  const previous = process.env.OMA_WORKSPACE_SOCKET;
  const calls: { method: string | undefined; path: string | undefined; body: unknown }[] = [];
  const state = { lifecycleState, revision: savedRevision };
  const configuration = () => ({ revision: state.revision, modelId: "", provider: "", baseUrl: "", hasModelKey: false });
  const server = createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/workspace") {
      response.end(JSON.stringify({
        brands: [], playbooks: [], skipped: 0, agents: [],
        campaigns: [{
          id: campaignId, name: "Example", description: "", playbookId: "", version: "", orchestrator: "example__lead",
          agentIds: [], goals: [], plans: [], board: "", installationState: "installed",
          lifecycleState: state.lifecycleState, configuration: configuration(),
        }],
      }));
      return;
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const input = body ? JSON.parse(body) : undefined;
    calls.push({ method: request.method, path: request.url, body: input });
    if (request.url === `${campaignPath}/sync`) {
      state.revision = syncedRevision;
      response.end(JSON.stringify(configuration()));
    } else if (request.url === `${campaignPath}/lifecycle`) {
      state.lifecycleState = input.state;
      state.revision = pausedRevision;
      response.end(JSON.stringify({ id: campaignId, state: state.lifecycleState, revision: state.revision }));
    } else {
      response.writeHead(404).end(JSON.stringify({ message: "Unknown fixture route." }));
    }
  });
  t.after(async () => {
    if (previous === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = previous;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;
  return { calls, state };
}

for (const lifecycleState of ["resumed", undefined] as const) {
  test(`a tool sync reaches a ${lifecycleState ?? "default running"} campaign without pausing its work`, async (t) => {
    const { calls, state } = await campaignWorkspace(t, lifecycleState);
    const result = await syncCampaignTools(campaignId, savedRevision);
    assert.deepEqual(calls, [{ method: "POST", path: `${campaignPath}/sync`, body: { revision: savedRevision, live: true } }]);
    assert.equal(result.state, "resumed");
    assert.equal(result.configuration?.revision, syncedRevision);
    assert.equal(state.lifecycleState, lifecycleState);
  });
}

test("a tool sync of a stopped campaign syncs it and leaves it stopped", async (t) => {
  const { calls, state } = await campaignWorkspace(t, "paused");
  const result = await syncCampaignTools(campaignId, savedRevision);
  assert.deepEqual(calls, [{ method: "POST", path: `${campaignPath}/sync`, body: { revision: savedRevision } }]);
  assert.equal(result.state, "paused");
  assert.equal(state.lifecycleState, "paused");
});

test("the owner's Pause still stops a running campaign", async (t) => {
  const { calls, state } = await campaignWorkspace(t, "resumed");
  const result = await changeCampaignRunState(campaignId, { revision: savedRevision, state: "paused" });
  assert.deepEqual(calls, [{ method: "PUT", path: `${campaignPath}/lifecycle`, body: { state: "paused", revision: savedRevision } }]);
  assert.equal(result.state, "paused");
  assert.equal(state.lifecycleState, "paused");
});
