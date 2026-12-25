/** The campaigns MCP tools: listed with their schemas and scopes, reading and writing through the same lib calls as Console. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import { createMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";
import { readSecretRequest, submitSecretRequest } from "../lib/server/mcp/secret-requests";
import { area } from "../lib/server/mcp/tools/campaigns";

// The agent-setup check the tools load on use is `server-only`; plain Node has no server condition.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.loaded = true;
require.cache[serverOnly.id] = serverOnly;
// Loaded after the stub: the endpoint registers every area, and some import `server-only` modules statically.
type McpServerModule = typeof import("../lib/server/mcp/server");
let handleMcpRequest: McpServerModule["handleMcpRequest"];
let resetMcpRateLimits: McpServerModule["resetMcpRateLimits"];

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-campaigns-"));
const socket = join(directory, "ws");
const previous = { socket: process.env.OMA_WORKSPACE_SOCKET, url: process.env.OMA_WORKSPACE_URL };
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
process.env.OMA_WORKSPACE_SOCKET = socket;
delete process.env.OMA_WORKSPACE_URL;

const revision = "a".repeat(64);
const agentRevision = "c".repeat(64);
const requests: Array<{ method?: string; url?: string; body: unknown }> = [];
let activityFails = false;
let syncFails = false;
let savedRevision = revision;
const inheritedModel = { provider: "", modelId: "", baseUrl: "", hasModelKey: false };
let savedModel = inheritedModel;
function resetCampaign() {
  savedRevision = revision;
  savedModel = inheritedModel;
}
/** Set while a test starts the draft: whether its tool is connected; deploying and resuming move the campaign on. */
let starting: { installationState: string; lifecycleState: string; connected: boolean } | undefined;

const inventory = () => ({
  brands: [{ id: "acme", name: "Acme", description: "", revision: "d".repeat(64), knowledge: "", palette: {}, logos: {}, assets: {} }],
  playbooks: [{ id: "growth", name: "Growth", description: "", revision: "e".repeat(64), brandId: "acme", strategy: "" }],
  agents: [
    { id: "seo__lead", name: "seo__lead", description: "", campaignId: "seo", toolsets: [], jobs: [], revision: agentRevision },
    { id: "seo__writer", name: "Writer", description: "", campaignId: "seo", toolsets: ["web"], revision: agentRevision,
      jobs: [{ id: "daily", name: "Daily post", schedule: "0 9 * * *" }] },
  ],
  skipped: 0,
  campaigns: [{
    id: "seo", name: "Organic Search", description: "Rank for the product", playbookId: "growth", version: "1",
    orchestrator: "seo__lead", agentIds: ["seo__lead", "seo__writer"], goals: ["Rank"], plans: ["Write weekly"], board: "",
    installationState: "", mode: "approve", ...starting,
    configuration: { revision: savedRevision, ...savedModel, mode: "approve", asksBadges: true, badges: null },
  }],
});

const monitoringPlan = { summary: "Can Google find the site?", gaps: [], created_at: new Date().toISOString(), measures: [{
  id: "indexed", label: "Key pages in Google's index", question: "Can Google find the key pages?", source: "google-search-console",
  metric: "key_pages_indexed_share", unit: "ratio", window: "28d", how: "Search Console", headline: true }] };

const instructions = (text: string) => ({ text, revision: "b".repeat(64), savedAt: null, started: false, maxLength: 4000, current: null, versions: [] });

async function body(request: IncomingMessage) {
  let text = "";
  for await (const chunk of request) text += chunk;
  return text ? JSON.parse(text) : undefined;
}

const server = createServer(async (request, response) => {
  const payload = await body(request);
  requests.push({ method: request.method, url: request.url, body: payload });
  const reply = (status: number, value: unknown) => { response.statusCode = status; response.end(JSON.stringify(value)); };
  const route = `${request.method} ${request.url}`;
  if (route === "GET /workspace") return reply(200, inventory());
  if (route === "GET /workspace/onboarding") {
    return reply(200, { state: "ready", cards: [], campaignIds: ["seo"], confirmed: true, provisioningComplete: true, provisioningFailed: false });
  }
  if (starting && request.url === "/workspace/campaigns/seo/tool-connections") {
    return reply(200, { configured: true, connections: { reddit: starting.connected }, revision: savedRevision, integrations: [{
      id: "reddit", name: "Reddit", composio: "reddit", local: false, binding: starting.connected ? { source: "composio" } : null,
      deployments: [], external_endpoints: [], applied: true,
    }] });
  }
  if (starting && route === "POST /workspace/campaigns/seo/deploy") {
    starting.installationState = "installed";
    savedRevision = "8".repeat(64);
    return reply(200, { revision: savedRevision, ...savedModel });
  }
  if (starting && route === "PUT /workspace/campaigns/seo/lifecycle") {
    starting.lifecycleState = (payload as { state: string }).state;
    savedRevision = "7".repeat(64);
    return reply(200, { id: "seo", state: starting.lifecycleState, revision: savedRevision });
  }
  // The dashboard prepared after a start gives up on this answer; without one it polls for minutes and holds the test open.
  if (starting && route === "GET /workspace/campaigns/seo/monitoring") return reply(200, { plan: null, planning: false, error: "No plan in this test." });
  if (route === "GET /workspace/campaigns/seo/tool-connections") {
    return reply(200, { configured: true, connections: {}, revision, integrations: [{
      id: "reddit", name: "Reddit", composio: "reddit", local: false, binding: null, deployments: [], external_endpoints: [], applied: true,
    }] });
  }
  if (route === "GET /workspace/campaigns/seo/monitoring") return reply(200, { plan: monitoringPlan, planning: false });
  if (route.startsWith("GET /workspace/campaigns/seo/analytics?")) {
    return reply(200, { campaign_id: "seo", observations: [], last_collected_at: null, next_cursor: null });
  }
  if (request.url === "/workspace/campaigns/seo/app-login") return reply(200, { ok: true });
  if (request.url === "/workspace/campaigns/seo/config" || request.url === "/workspace/campaigns/seo/sync") {
    if (syncFails && request.url.endsWith("/sync")) return reply(500, { message: "internal detail" });
    savedRevision = "9".repeat(64);
    if (request.url.endsWith("/config")) {
      const { provider, modelId, baseUrl, setModelKey } = payload as typeof inheritedModel & { setModelKey: boolean };
      savedModel = { provider, modelId, baseUrl, hasModelKey: savedModel.hasModelKey || setModelKey };
    }
    return reply(200, { revision: savedRevision, ...savedModel });
  }
  if (route === "PUT /workspace/campaigns/seo/instructions") return reply(200, instructions((payload as { text: string }).text));
  if (route === "PATCH /workspace/campaigns/seo/jobs/seo__writer/daily") {
    const saved = Object.fromEntries(Object.entries(payload as object).filter(([, value]) => value !== null));
    return reply(200, { revision: "f".repeat(64), job: { id: "daily", name: "Daily post", ...saved } });
  }
  if (route === "POST /workspace/campaigns/seo/activity") {
    return activityFails ? reply(500, { message: "internal detail" }) : reply(200, { entries: [], nextOffset: null, partial: false });
  }
  reply(404, { message: "Unknown workspace request." });
});

before(async () => {
  ({ handleMcpRequest, resetMcpRateLimits } = await import("../lib/server/mcp/server"));
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
});
after(() => {
  server.close();
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
  if (previous.socket === undefined) delete process.env.OMA_WORKSPACE_SOCKET; else process.env.OMA_WORKSPACE_SOCKET = previous.socket;
  if (previous.url !== undefined) process.env.OMA_WORKSPACE_URL = previous.url;
});

async function connect(key: string, tools = area.tools) {
  const client = new Client({ name: "oma-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://oma.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init), tools),
  }));
  return client;
}

type Result = Awaited<ReturnType<Client["callTool"]>>;
const text = (result: Result) => (result.content as Array<{ text: string }>)[0].text;
const json = (result: Result) => JSON.parse(text(result));

let ownerKey = "";
let readKey = "";
let ownerId = "";

test("setup: an owner who finished agent setup holds a full and a read-only key", async () => {
  resetMcpRateLimits();
  ownerId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  getDb().prepare("UPDATE users SET agent_setup_complete = 1 WHERE id = ?").run(ownerId);
  setMcpServerEnabled(true);
  ownerKey = createMcpApiKey(ownerId, { name: "Agent" }).key;
  readKey = createMcpApiKey(ownerId, { name: "Reader", scopes: ["oma:read"] }).key;
});

const assigned = [
  "action:app/actions/first-campaign.ts#finishInstructionsAction", "action:app/actions/first-campaign.ts#startCampaignAction",
  ...["changeCampaignRunAction", "saveCampaignPlanAction", "saveCampaignIntegrationConnectionAction", "reuseCampaignToolAction",
    "composioSignInAction", "updateCampaignToolAction", "updateAppLoginAction", "saveCampaignInstructionsAction",
    "undoCampaignInstructionsAction", "applyCampaignInstructionsAction", "loadInstructionsVersionAction", "syncCampaignAgentsAction",
    "syncCampaignToolsAction", "saveCampaignSettingsAction", "saveCampaignModeAction", "saveBadgeChoiceAction", "deployCampaignAction",
  ].map((name) => `action:app/actions/workspace.ts#${name}`),
  "route:app/api/campaigns/[id]/activity/route.ts#GET",
  "route:app/api/campaigns/[id]/analytics/[[...action]]/route.ts#GET",
  "route:app/api/campaigns/[id]/analytics/[[...action]]/route.ts#POST",
  "route:app/api/campaigns/[id]/jobs/[agentId]/route.ts#PATCH",
  "route:app/api/campaigns/[id]/lifecycle/route.ts#GET",
  "route:app/api/campaigns/[id]/monitoring/route.ts#GET",
  "route:app/api/campaigns/[id]/monitoring/route.ts#POST",
  "route:app/api/campaigns/[id]/progress/route.ts#GET",
  "route:app/api/campaigns/[id]/tools/route.ts#GET",
  "route:app/api/campaigns/[id]/tools/route.ts#POST",
  "route:app/api/campaigns/[id]/work/route.ts#GET",
  "route:app/api/campaign-integrations/route.ts#GET",
  "route:app/api/workspace/analytics/campaigns/[id]/route.ts#GET",
  "route:app/api/workspace/analytics/campaigns/[id]/route.ts#POST",
  "page:app/(console)/(workspace)/campaigns/page.tsx",
  "page:app/(console)/(workspace)/campaigns/[id]/page.tsx",
  "page:app/(console)/(workspace)/campaigns/[id]/connect/page.tsx",
  "page:app/(console)/(workspace)/workspace/agents/[id]/page.tsx",
];

test("every campaign entry point is a tool, and the tools cover nothing else", () => {
  const covers = new Set(area.tools.flatMap((tool) => tool.covers));
  assert.deepEqual([...covers].sort(), [...assigned].sort());
  assert.deepEqual(Object.keys(area.excluded ?? {}), []);
});

test("tools list with described schemas; a read-only key sees only the reads", async () => {
  const client = await connect(ownerKey);
  const { tools } = await client.listTools();
  assert.equal(tools.length, area.tools.length);
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  for (const name of ["list_campaigns", "read_campaign", "save_campaign_plan", "deploy_campaign", "read_campaign_activity",
    "update_campaign_job_schedule", "generate_campaign_analytics", "save_campaign_instructions"]) assert.ok(byName.has(name), name);
  assert.deepEqual(byName.get("read_campaign")!.inputSchema.required, ["id"]);
  assert.equal(byName.get("read_campaign")!.annotations?.readOnlyHint, true);
  assert.equal(byName.get("update_campaign_tool")!.annotations?.destructiveHint, true);
  for (const tool of tools) {
    for (const [field, schema] of Object.entries(tool.inputSchema.properties ?? {})) {
      assert.ok((schema as { description?: string }).description, `${tool.name}.${field} needs a description`);
    }
  }
  await client.close();

  const reader = await connect(readKey);
  const visible = (await reader.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(visible, area.tools.filter((tool) => tool.access === "read").map((tool) => tool.name).sort());
  const denied = await reader.callTool({ name: "save_campaign_plan", arguments: { id: "seo", revision, name: "X", description: "", goals: [], plans: [] } });
  assert.equal(denied.isError, true);
  await reader.close();
});

test("list_campaigns and read_campaign read the workspace as the Campaigns pages do", async () => {
  const client = await connect(ownerKey);
  const listed = json(await client.callTool({ name: "list_campaigns", arguments: {} }));
  assert.equal(listed.campaigns.length, 1);
  const [campaign] = listed.campaigns;
  assert.equal(campaign.id, "seo");
  assert.equal(campaign.status, "Draft");
  assert.equal(campaign.revision, revision);
  assert.deepEqual(campaign.team, ["Team lead", "Writer"]);
  assert.deepEqual(campaign.tools, [{ id: "reddit", name: "Reddit", composio: "reddit" }]);
  assert.deepEqual(campaign.brand, { id: "acme", name: "Acme" });

  const read = json(await client.callTool({ name: "read_campaign", arguments: { id: "seo" } }));
  assert.equal(read.revision, revision);
  assert.deepEqual(read.goals, ["Rank"]);
  assert.deepEqual(read.agents.map((agent: { id: string; lead: boolean }) => [agent.id, agent.lead]), [["seo__lead", true], ["seo__writer", false]]);
  assert.equal(read.agents[1].jobs[0].id, "daily");
  assert.deepEqual(read.tools.unconnected, [{ id: "reddit", name: "Reddit" }]);
  assert.deepEqual(read.connectStep, { needed: true, unconnectedTools: 1, needsAppLogin: false, needsBadgeChoice: true });

  const missing = await client.callTool({ name: "read_campaign", arguments: { id: "nope" } });
  assert.equal(missing.isError, true);
  assert.match(text(missing), /Campaign not found/);
  await client.close();
});

test("save_campaign_instructions sends the revision and LF line breaks, as the action does", async () => {
  const client = await connect(ownerKey);
  requests.length = 0;
  const result = await client.callTool({ name: "save_campaign_instructions",
    arguments: { id: "seo", revision: "b".repeat(64), text: "Be brief.\r\nNo emoji.\rThanks" } });
  assert.equal(result.isError, undefined);
  assert.equal(json(result).text, "Be brief.\nNo emoji.\nThanks");
  assert.deepEqual(requests.find((item) => item.method === "PUT")?.body,
    { revision: "b".repeat(64), text: "Be brief.\nNo emoji.\nThanks" });
  await client.close();
});

test("update_campaign_job_schedule saves a draft's schedule through the same lib call", async () => {
  const client = await connect(ownerKey);
  requests.length = 0;
  const result = await client.callTool({ name: "update_campaign_job_schedule", arguments: {
    id: "seo", agentId: "seo__writer", jobId: "daily", revision: agentRevision, schedule: "0 8 * * 1-5", timezone: "Europe/London", repeat: null,
  } });
  assert.equal(result.isError, undefined, text(result));
  assert.equal(json(result).outcome, "staged");
  assert.deepEqual(requests.find((item) => item.method === "PATCH"),
    { method: "PATCH", url: "/workspace/campaigns/seo/jobs/seo__writer/daily", body: { revision: agentRevision, schedule: "0 8 * * 1-5", timezone: "Europe/London", repeat: null } });
  const stale = await client.callTool({ name: "update_campaign_job_schedule", arguments: {
    id: "seo", agentId: "seo__writer", jobId: "daily", revision: "0".repeat(64), schedule: "0 8 * * *", timezone: null, repeat: null,
  } });
  assert.equal(stale.isError, true);
  assert.match(text(stale), /schedules changed/);
  await client.close();
});

test("read_campaign_activity forwards the query with the owner's chat scope and maps failures to Console's copy", async () => {
  const client = await connect(ownerKey);
  requests.length = 0;
  const listed = await client.callTool({ name: "read_campaign_activity", arguments: { id: "seo", agent: "seo__writer", sessions: true } });
  assert.deepEqual(json(listed), { entries: [], nextOffset: null, partial: false });
  const sent = requests.find((item) => item.url === "/workspace/campaigns/seo/activity")?.body as Record<string, unknown>;
  assert.equal(sent.agent, "seo__writer");
  assert.equal(sent.sessions, true);
  assert.equal(sent.offset, 0);
  assert.equal(typeof sent.chatPrefix, "string");

  activityFails = true;
  const failed = await client.callTool({ name: "read_campaign_activity", arguments: { id: "seo" } });
  activityFails = false;
  assert.equal(failed.isError, true);
  assert.match(text(failed), /Couldn’t read campaign activity from oma-agent/);
  assert.doesNotMatch(text(failed), /internal detail/);
  await client.close();
});

test("campaign tools take no model key or product password: the owner enters them on a link", async () => {
  const inputs = Object.fromEntries(area.tools.map((tool) => [tool.name, Object.keys(tool.input)]));
  for (const name of ["save_campaign_settings", "deploy_campaign"]) assert.ok(!inputs[name].includes("modelKey"), name);
  assert.ok(!inputs.update_campaign_app_login.includes("password"));
  const client = await connect(ownerKey);
  requests.length = 0;
  const save = await client.callTool({ name: "update_campaign_app_login", arguments: {
    id: "seo", operation: "save", url: "https://app.example.test/login", identifier: "qa@example.test", password: "product-secret" } });
  assert.equal(json(save).status, "needs_owner", text(save));
  assert.deepEqual(readSecretRequest(ownerId, json(save).request_id)?.fields[0].destination, "https://app.example.test/login");
  await client.callTool({ name: "save_campaign_settings", arguments: { id: "seo", revision, provider: "", modelId: "", baseUrl: "", modelKey: "campaign-secret" } });
  assert.doesNotMatch(JSON.stringify(requests), /product-secret|campaign-secret/);
  resetCampaign();

  assert.equal((await submitSecretRequest(ownerId, json(save).request_id, { password: "owner-secret" })).error, undefined);
  assert.deepEqual(requests.at(-1), { method: "POST", url: "/workspace/campaigns/seo/app-login",
    body: { url: "https://app.example.test/login", identifier: "qa@example.test", password: "owner-secret" } });

  // A campaign's own key: checked first, then saved and synced with the settings once the owner enters it.
  const own = { id: "seo", revision, provider: "", modelId: "own/model", baseUrl: "https://gateway.example.test/v1", askOwnerForKey: true };
  assert.match(text(await client.callTool({ name: "save_campaign_settings", arguments: { ...own, baseUrl: "" } })), /needs a model id/);
  assert.match(text(await client.callTool({ name: "save_campaign_settings", arguments: { ...own, revision: "0".repeat(64) } })), /campaign changed/);
  requests.length = 0;
  const key = json(await client.callTool({ name: "save_campaign_settings", arguments: own }));
  assert.ok(!requests.some(({ method }) => method !== "GET"), "nothing is saved yet");
  assert.equal(readSecretRequest(ownerId, key.request_id)?.fields[0].destination, own.baseUrl);
  // A save that stops partway can be finished on the same link, although it moved the campaign's revision on.
  syncFails = true;
  assert.match((await submitSecretRequest(ownerId, key.request_id, { modelKey: "campaign-secret" })).error ?? "", /could not sync/);
  assert.equal(readSecretRequest(ownerId, key.request_id)?.status, "pending");
  syncFails = false;
  requests.length = 0;
  assert.equal((await submitSecretRequest(ownerId, key.request_id, { modelKey: "campaign-secret" })).error, undefined);
  assert.deepEqual((requests.find(({ url }) => url === "/workspace/campaigns/seo/sync")?.body as { env: object }).env, { HERMES_MODEL_API_KEY: "campaign-secret" });
  assert.deepEqual(readSecretRequest(ownerId, key.request_id)?.result, { revision: savedRevision });
  resetCampaign();
  await client.close();
});

test("deploy_campaign with askOwnerForKey starts a draft only once the owner enters the key", async (t) => {
  const { area: settings } = await import("../lib/server/mcp/tools/settings");
  const client = await connect(ownerKey, [...area.tools, ...settings.tools.filter(({ name }) => name === "check_secret_request")]);
  // Everything the client is told, to look for the key in.
  const seen: string[] = [];
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    seen.push(JSON.stringify(result));
    return result;
  };
  const writes = () => requests.filter(({ method }) => method !== "GET").map(({ method, url }) => `${method} ${url}`);
  const path = "/workspace/campaigns/seo";
  const start = { id: "seo", revision, provider: "", modelId: "own/model", baseUrl: "https://gateway.example.test/v1", askOwnerForKey: true };
  const warn = t.mock.method(console, "warn", () => {});
  starting = { installationState: "", lifecycleState: "", connected: false };
  try {
    // A missing tool is reported to the client, before the owner is asked for a key.
    const early = await call("deploy_campaign", start);
    assert.match(text(early), /Connect Reddit before starting/);
    starting.connected = true;
    requests.length = 0;
    const asked = json(await call("deploy_campaign", start));
    assert.equal(asked.status, "needs_owner");
    assert.equal(readSecretRequest(ownerId, asked.request_id)?.fields[0].destination, start.baseUrl);
    assert.equal(json(await call("check_secret_request", { request_id: asked.request_id })).status, "pending");
    assert.deepEqual(writes(), [], "nothing is saved or started yet");

    // The tool drops out before the owner submits. Connecting it again changes the campaign's revision, and the link still works.
    starting.connected = false;
    assert.match((await submitSecretRequest(ownerId, asked.request_id, { modelKey: "campaign-secret" })).error ?? "", /Connect Reddit before starting/);
    starting.connected = true;
    savedRevision = "6".repeat(64);
    requests.length = 0;
    assert.equal((await submitSecretRequest(ownerId, asked.request_id, { modelKey: "campaign-secret" })).error, undefined);
    assert.deepEqual(writes(), [`POST ${path}/tool-connections`, `PUT ${path}/config`, `POST ${path}/sync`, `POST ${path}/deploy`, `PUT ${path}/lifecycle`]);
    const sent = (name: string) => requests.find(({ method, url }) => method !== "GET" && url === `${path}/${name}`)?.body;
    const env = { HERMES_MODEL_API_KEY: "campaign-secret" };
    assert.deepEqual(sent("config"), { revision: "6".repeat(64), provider: "", modelId: start.modelId, baseUrl: start.baseUrl, setModelKey: true });
    assert.deepEqual(sent("sync"), { revision: "9".repeat(64), env, prepareDeployment: true });
    assert.deepEqual(sent("deploy"), { revision: "9".repeat(64), env });
    assert.deepEqual(sent("lifecycle"), { state: "resumed", revision: "8".repeat(64) });
    assert.deepEqual(requests.filter((item) => JSON.stringify(item).includes("campaign-secret")).map(({ url }) => url), [`${path}/sync`, `${path}/deploy`]);

    const done = json(await call("check_secret_request", { request_id: asked.request_id }));
    assert.equal(done.status, "saved");
    assert.deepEqual(done.result, { revision: savedRevision, state: "resumed" });

    // Running now: a second start is refused instead of asking the owner again.
    requests.length = 0;
    const again = await call("deploy_campaign", { ...start, revision: savedRevision });
    assert.equal(again.isError, true);
    assert.match(text(again), /already running/);
    assert.deepEqual(writes(), []);
    assert.doesNotMatch(seen.join("\n"), /campaign-secret/);
  } finally {
    // Let the background dashboard give up while the fake agent still answers it.
    for (const deadline = Date.now() + 10_000; !warn.mock.callCount() && Date.now() < deadline;) await new Promise((resolve) => setTimeout(resolve, 50));
    starting = undefined;
    resetCampaign();
    await client.close();
  }
  assert.match(String(warn.mock.calls[0]?.arguments[0]), /Dashboard for new campaign seo not prepared/);
});

test("writes check the revision and the agent setup, as Console does", async () => {
  const client = await connect(ownerKey);
  const stale = await client.callTool({ name: "save_campaign_plan", arguments: {
    id: "seo", revision: "0".repeat(64), name: "Organic Search", description: "", goals: ["Rank", " "], plans: ["Write weekly"],
  } });
  assert.equal(stale.isError, true);
  assert.match(text(stale), /This campaign changed\. Reload it and try again\./);
  const invalid = await client.callTool({ name: "set_campaign_run_state", arguments: { id: "seo", revision, state: "stopped" } });
  assert.equal(invalid.isError, true);

  // An owner who hasn't finished agent setup is sent to it, in words, rather than redirected.
  const setup = getDb().prepare("UPDATE users SET agent_setup_complete = ? WHERE id = ?");
  setup.run(0, ownerId);
  requests.length = 0;
  const gated = await client.callTool({ name: "save_campaign_instructions", arguments: { id: "seo", revision, text: "Hi" } });
  setup.run(1, ownerId);
  assert.equal(gated.isError, true);
  assert.match(text(gated), /Finish agent setup/);
  assert.ok(!requests.some((item) => item.method === "PUT"));
  await client.close();
});

test("a read-only key reads Home but never saves a campaign's tool connections", async () => {
  const chat = (await import("../lib/server/mcp/tools/chat")).area.tools;
  const refreshes = async (key: string) => {
    requests.length = 0;
    const client = await connect(key, chat);
    const home = json(await client.callTool({ name: "read_home", arguments: {} }));
    assert.deepEqual(home.session?.campaigns.map(({ id }: { id: string }) => id), ["seo"]);
    await client.close();
    return requests.filter((item) => item.method === "POST" && item.url === "/workspace/campaigns/seo/tool-connections").length;
  };
  assert.equal(await refreshes(readKey), 0);
  assert.equal(await refreshes(ownerKey), 1);
});

test("a read-only key reads the dashboard but never starts the model run that designs one", async () => {
  const designs = () => requests.filter((item) => item.method === "POST" && item.url === "/workspace/analytics").length;
  const settle = async () => { for (let tries = 0; tries < 60 && !designs(); tries++) await new Promise((resolve) => setTimeout(resolve, 5)); };
  requests.length = 0;
  const reader = await connect(readKey);
  assert.deepEqual(json(await reader.callTool({ name: "read_campaign_analytics", arguments: { id: "seo" } })), { report: null, generating: false });
  await settle();
  assert.equal(designs(), 0);
  await reader.close();

  // The owner's full-access key starts the first dashboard, as opening the Results tab does.
  const client = await connect(ownerKey);
  assert.equal(json(await client.callTool({ name: "read_campaign_analytics", arguments: { id: "seo" } })).generating, true);
  await settle();
  assert.ok(designs() > 0);
  await client.close();
});
