/** The Settings MCP tools: agent model, provider sign-in, channels, hosting, default tools, external MCPs, apps, account and health. */

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { z } from "zod";

import { getDb } from "../lib/db";
import { hostKeysMessage, recordHostKeys } from "../lib/server/host-keys";
import { registerUser } from "../lib/server/identity/users";
import type { ConsoleTool, ToolContext } from "../lib/server/mcp/registry";
import { readSecretRequest, submitSecretRequest } from "../lib/server/mcp/secret-requests";
import { area, qrText } from "../lib/server/mcp/tools/settings";

// `agent-setup` is `server-only`; the tools load it on use, as Next.js does on the server.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;
let toolFailure!: typeof import("../lib/server/mcp/server").toolFailure;

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-settings-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
process.env.OMA_INTEGRATION_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64").replaceAll("+", "-").replaceAll("/", "_");

const hex = (character: string) => character.repeat(64);
const MODEL_KEY = "sk-model-secret-value";
const COMPOSIO_KEY = "ak_composio_secret";
const BOT_TOKEN = "123:telegram-bot-secret";
const HEADER_SECRET = "upstream-header-secret";
const INSTALL_SECRET = "wordpress-admin-secret";
const externalId = "workspace_" + "a".repeat(32);
const selection = { provider: "openrouter", modelId: "old/model", baseUrl: "", reasoningEffort: "low", speed: "" };
const models = { revision: hex("1"), default: { ...selection }, maintenance: { ...selection }, composioUrl: "https://mcp.composio.dev/x", hasComposioKey: true };
const catalog = { providers: [
  { id: "openrouter", name: "OpenRouter", provider: "openrouter", auth: "api_key", signedIn: false, canSignIn: false, models: ["new/model"], needsBaseUrl: false, baseUrl: "" },
  { id: "openai-codex", name: "Codex", provider: "openai-codex", auth: "account", signedIn: false, canSignIn: true, models: ["gpt"], needsBaseUrl: false, baseUrl: "" },
] };
const connection = { configured: true, disabled: false, state: "connected", allowedUsers: "42", savedFields: ["botToken"] };
const channelState = {
  connections: { telegram: connection, whatsapp_cloud: { ...connection, configured: false, savedFields: [] }, whatsapp: { ...connection, savedFields: [] } },
  phoneNumberId: "", routes: [], chats: { telegram: [{ id: "1", name: "Owner" }], whatsapp_cloud: [], whatsapp: [] },
  profiles: ["default"], gatewayRunning: true, servedProfiles: null,
};
const qr = Array.from({ length: 29 }, (_, y) => Array.from({ length: 29 }, (_, x) => (x + y) % 2 ? "1" : "0").join(""));
const tools = { revision: hex("7"), available: true, apps: [{ id: "wordpress", name: "WordPress", connected: false, status: "ready", deployments: [] }] };
const endpoint = { id: externalId, name: "Docs", url: "https://mcp.example.test/mcp", has_headers: true, status: "not-tested", auth: "headers", authorized: false };
const hosting = { mode: "local", consoleUrl: "http://localhost:3000", managed: false, applied: true };

type Call = { method?: string; path: string; body?: Record<string, unknown>; headers: Record<string, unknown> };
const calls: Call[] = [];
const server = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const path = request.url ?? "";
  const body = text ? JSON.parse(text) as Record<string, unknown> : undefined;
  calls.push({ method: request.method, path, body, headers: request.headers });
  const json = (value: unknown, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  // oma-agent's workspace API
  if (path === "/workspace") return json({ brands: [], playbooks: [], campaigns: [{ id: "launch", name: "Launch", description: "", playbookId: "p",
    version: "1", orchestrator: "lead", agentIds: [], goals: [], plans: [], board: "", requiredIntegrations: [{ id: "wordpress", name: "WordPress", slug: null }] }],
  agents: [], skipped: 0, standaloneModels: models });
  if (path.startsWith("/workspace/agents/model-catalog")) return json(catalog);
  if (path === "/workspace/agents/model") {
    const { provider, modelId, baseUrl, reasoningEffort, speed } = body as typeof selection;
    models.default = models.maintenance = { provider, modelId, baseUrl, reasoningEffort, speed: speed ?? "" };
    if (body?.composioUrl) models.composioUrl = String(body.composioUrl);
    return json({ revisions: { default: hex("2"), maintenance: hex("3") } });
  }
  if (path === "/workspace/agents/default/sync") return json({ id: "default", revision: hex("2") });
  if (path === "/workspace/agents/maintenance/sync") return json({ id: "maintenance", revision: hex("3") });
  if (path === "/workspace/agents/provider-auth") {
    if (body?.action === "start") return json({ sessionId: "s".repeat(20), userCode: "ABCD-1234", verificationUrl: "https://auth.example.test/device", expiresIn: 900, pollInterval: 5 });
    return json({ status: body?.action === "poll" ? "pending" : "cancelled", message: "Waiting." });
  }
  if (path === "/workspace/channels") return json(channelState);
  if (path === "/workspace/channels/whatsapp") {
    if (body?.action === "start" || body?.action === "status") return json({ pairingId: "p".repeat(22), state: "waiting", qr, error: null });
    return json({ ok: true });
  }
  if (path === "/workspace/agents/default/tools") return json(request.method === "POST" ? { tools: { ...tools, revision: hex("8") } } : tools);
  if (path === "/workspace/external-mcps") {
    if (body?.action === "authorize") return json({ available: true, endpoints: [endpoint], flow: { flow_id: "f".repeat(32), status: "authorization_required", authorization_url: "https://idp.example.test/authorize" } });
    return json({ available: true, endpoints: [endpoint] });
  }
  if (path === "/workspace/apps/wordpress/brand") {
    return json({ brand: { name: "Acme" }, logo: "data:image/png;base64," + Buffer.alloc(300).toString("base64"), icon: false, warnings: [], deployment: null });
  }
  // The host app manager
  if (path === "/apps") return json({ instance_id: "i", initialized: true, apps: [{ app_id: "wordpress", name: "WordPress", description: "Blog", version: "6",
    installable: true, settings: [{ name: "ADMIN_PASSWORD", required: true, secret: true, default: "default-secret" }], deployment: null }] });
  if (path === "/apps/camofox") return json({ enabled: true, running: false, healthy: false });
  if (path === "/apps/plan") return json({ plan_id: "bridge-plan", steps: ["Pull images", `Set password ${INSTALL_SECRET}`] });
  if (path === "/apps/operations") return json({ operation_id: "op-1", status: "queued" });
  if (path === "/apps/operations/op-1") return json({ operation_id: "op-1", status: "failed", error: "raw host diagnostic /var/secret" });
  if (path === "/apps/wordpress/config") {
    return json({ deployment_id: "dep-1", fields: [
      { name: "SMTP_HOST", label: "Host", type: "text", required: false, set: true, value: "smtp.example.test" },
      { name: "SMTP_PASSWORD", label: "Password", type: "password", required: false, set: true, value: "smtp-secret" },
    ], last_config: null });
  }
  if (path === "/apps/wordpress/domains") return json({ routes: [{ name: "web", host: "wordpress.localhost", domains: [] }], editable: true });
  if (path === "/console/domain") return json({ url: "https://oma.example.test", applied: true });
  if (path === "/console/hosting") {
    if (request.method === "GET") return json(hosting);
    return json({ ...hosting, mode: "direct", consoleUrl: "https://oma.example.test", applied: false, appDomains: [], dnsRequired: true });
  }
  return json({ message: "Not found" }, 404);
});

const user = { id: "", email: "owner@example.test" };
const context = (): ToolContext => ({ user, principal: { credentialId: "k", scopes: ["oma:read", "oma:write"], user } as never, signal: new AbortController().signal, consoleOrigin: "https://console.example.test" });

function tool(name: string) {
  const found = area.tools.find((item) => item.name === name);
  assert.ok(found, name);
  return found as ConsoleTool;
}

async function call(name: string, input: Record<string, unknown> = {}) {
  const found = tool(name);
  return found.run(z.object(found.input).parse(input) as never, context()) as Promise<Record<string, unknown>>;
}

async function failure(name: string, input: Record<string, unknown> = {}) {
  try {
    await call(name, input);
  } catch (error) {
    return (toolFailure(error).content[0] as { text: string }).text;
  }
  assert.fail(`${name} should fail`);
}

/** Open the link a tool returned as the owner, enter the secrets, and read what the client then sees. */
async function answer(asked: Record<string, unknown>, values: Record<string, string>) {
  assert.equal(asked.status, "needs_owner", JSON.stringify(asked));
  const id = String(asked.request_id);
  const destinations = readSecretRequest(user.id, id)?.fields.map(({ destination }) => destination);
  const { error } = await submitSecretRequest(user.id, id, values);
  const seen = await call("check_secret_request", { request_id: id });
  for (const value of Object.values(values)) assert.ok(!JSON.stringify([asked, seen]).includes(value), "the client never sees the secret");
  return { error, destinations, status: seen.status, result: seen.result as Record<string, unknown> | undefined };
}

const last = (path: string) => calls.findLast((item) => item.path === path);

before(async () => {
  ({ toolFailure } = await import("../lib/server/mcp/server"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  process.env.OMA_WORKSPACE_URL = origin;
  process.env.OMA_WORKSPACE_API_KEY = hex("a");
  process.env.OMA_APP_MANAGER_URL = origin;
  process.env.OMA_APP_MANAGER_API_KEY_FILE = join(directory, "app-manager.key");
  writeFileSync(process.env.OMA_APP_MANAGER_API_KEY_FILE, hex("b"));
  process.env.OMA_EXTERNAL_MCP_ADMIN_KEY_FILE = join(directory, "external-mcp.key");
  writeFileSync(process.env.OMA_EXTERNAL_MCP_ADMIN_KEY_FILE, hex("c"));
  delete process.env.OMA_APP_URL;
  user.id = (await registerUser({ email: user.email, password: "Test-Passw0rd!" })).id;
});

after(() => {
  server.close();
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

test("every settings tool has a described schema and honest annotations", () => {
  for (const item of area.tools) {
    for (const [field, schema] of Object.entries(item.input)) assert.ok((schema as z.ZodType).description, `${item.name}.${field} needs a description`);
    if (item.access === "read") assert.ok(!item.destructive, item.name);
  }
  for (const name of ["revoke_external_mcp", "confirm_app_change", "remove_mcp_integration", "disconnect_provider", "change_hosting"]) {
    assert.equal(tool(name).destructive, true, name);
  }
  for (const name of ["start_provider_sign_in", "start_external_mcp_oauth", "change_hosting"]) assert.equal(tool(name).openWorld, true, name);
});

test("agent model: never takes keys over MCP, links to Console while setup needs one, then changes the model and keeps saved keys", async () => {
  const read = await call("read_agent_model");
  assert.equal(read.hasComposioKey, true);
  assert.match(JSON.stringify(await call("read_model_catalog", { refresh: true })), /openai-codex/);
  assert.equal(calls.at(-1)?.path, "/workspace/agents/model-catalog?refresh=1");

  assert.deepEqual(Object.keys(tool("save_agent_model").input).filter((field) => /key/.test(field)), []);
  const input = { revision: hex("1"), provider: "openrouter", model_id: "new/model" };
  const setup = await call("save_agent_model", input);
  assert.equal(setup.status, "needs_owner");
  assert.deepEqual(setup.asks_for, ["OpenRouter API key"]);
  assert.match(String(setup.url), /^https:\/\/console\.example\.test\/secrets\/[A-Za-z0-9_-]{32}$/);
  assert.match(await failure("save_agent_model", { ...input, revision: hex("9") }), /changed\. Read them again/);
  // A key in the arguments is not part of the schema, so it never reaches the agents.
  calls.length = 0;
  await call("save_agent_model", { ...input, model_key: MODEL_KEY, composio_key: COMPOSIO_KEY });
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(`${MODEL_KEY}|${COMPOSIO_KEY}`));
  assert.match(await failure("save_agent_model", { ...input, provider: "openai-codex", model_id: "gpt" }), /Sign in to Codex first/);

  // The owner saved the keys in Console, which finished setup; MCP then changes the model and the saved keys stay.
  getDb().prepare("UPDATE users SET agent_setup_complete = 1 WHERE id = ?").run(user.id);
  calls.length = 0;
  const saved = await call("save_agent_model", { ...input, reasoning_effort: "high" });
  assert.equal((saved.default as { modelId: string }).modelId, "new/model");
  const model = last("/workspace/agents/model")?.body ?? {};
  assert.ok(!("setModelKey" in model) && !("setComposioKey" in model), JSON.stringify(model));
  assert.deepEqual(last("/workspace/agents/default/sync")?.body, { revision: hex("2") });
});

test("agent model: a host that supplies the keys keeps its model, and no key is asked for", async () => {
  recordHostKeys();
  try {
    calls.length = 0;
    assert.equal(await failure("save_agent_model", { revision: hex("1"), provider: "openrouter", model_id: "own/model" }), hostKeysMessage);
    assert.equal(await failure("request_agent_keys", { keys: ["model", "composio"] }), hostKeysMessage);
    assert.equal(last("/workspace/agents/model"), undefined);
  } finally {
    getDb().exec("DELETE FROM host_keys");
  }
});

test("provider sign-in returns the device URL and code and forwards poll, cancel and disconnect", async () => {
  const started = await call("start_provider_sign_in", { provider: "openai-codex" });
  assert.equal(started.verificationUrl, "https://auth.example.test/device");
  assert.equal(started.userCode, "ABCD-1234");
  const session = "s".repeat(20);
  assert.deepEqual(await call("check_provider_sign_in", { provider: "openai-codex", session_id: session }), { status: "pending", message: "Waiting." });
  assert.deepEqual(last("/workspace/agents/provider-auth")?.body, { action: "poll", provider: "openai-codex", sessionId: session });
  await call("cancel_provider_sign_in", { session_id: session });
  assert.deepEqual(last("/workspace/agents/provider-auth")?.body, { action: "cancel", sessionId: session });
  await call("disconnect_provider", { provider: "openai-codex" });
  assert.deepEqual(last("/workspace/agents/provider-auth")?.body, { action: "disconnect", provider: "openai-codex" });
});

test("channels forward the Console's updates, never echo saved secrets, and link WhatsApp with a text QR code", async () => {
  assert.deepEqual((await call("read_channels")).profiles, ["default"]);
  calls.length = 0;
  for (const values of [{ botToken: BOT_TOKEN }, { appToken: BOT_TOKEN }, { serviceAccountJson: BOT_TOKEN }]) {
    assert.match(await failure("save_channel_connection", { platform: "telegram", allowed_users: "42", values }), /channel tokens or secrets.*ask_owner_for/);
  }
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(BOT_TOKEN));
  await call("save_channel_connection", { platform: "telegram", allowed_users: "42" });
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "connection", platform: "telegram", values: { allowedUsers: "42" } });
  await call("save_channel_connection", { platform: "signal", allowed_users: "+15550100", values: { httpUrl: "http://signal:8080", account: "+15550100" } });
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "connection", platform: "signal",
    values: { httpUrl: "http://signal:8080", account: "+15550100", allowedUsers: "+15550100" } });
  // A channel with no saved token, or one the owner wants to replace, asks on a link and saves nothing before that.
  calls.length = 0;
  const slack = await call("save_channel_connection", { platform: "slack", allowed_users: "U1" });
  assert.deepEqual(slack.asks_for, ["App-Level Token", "Bot User OAuth Token"]);
  assert.ok(!calls.some(({ body }) => body), "nothing is saved yet");
  assert.deepEqual(await answer(slack, { appToken: "xapp-secret", botToken: "xoxb-secret" }), { error: undefined, destinations: ["Slack", "Slack"], status: "saved", result: undefined });
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "connection", platform: "slack", values: { allowedUsers: "U1", appToken: "xapp-secret", botToken: "xoxb-secret" } });
  const replaced = await call("save_channel_connection", { platform: "telegram", allowed_users: "42", ask_owner_for: ["botToken"] });
  assert.equal((await answer(replaced, { botToken: BOT_TOKEN })).status, "saved");
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "connection", platform: "telegram", values: { allowedUsers: "42", botToken: BOT_TOKEN } });
  assert.match(await failure("save_channel_connection", { platform: "telegram", allowed_users: "42", ask_owner_for: ["appToken"] }), /doesn't use that secret/);
  await call("set_channel_enabled", { platform: "slack", enabled: false });
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "enabled", platform: "slack", enabled: false });
  await call("set_chat_route", { platform: "telegram", chat_id: "1", expected_profile: null, profile: "default" });
  assert.deepEqual(last("/workspace/channels")?.body, { kind: "route", platform: "telegram", chatId: "1", expectedProfile: null, profile: "default" });

  const link = await call("start_whatsapp_link", { reset: true });
  assert.deepEqual(last("/workspace/channels/whatsapp")?.body, { action: "start", reset: true });
  assert.equal(link.qrCode, qrText(qr));
  assert.equal(String(link.qrCode).split("\n").length, 15);
  assert.ok(!("qr" in link));
  assert.equal((await call("read_whatsapp_link", { pairing_id: "p".repeat(22) })).state, "waiting");
  assert.deepEqual(await call("finish_whatsapp_link", { pairing_id: "p".repeat(22), action: "apply" }), { ok: true });
});

test("hosting and Console URL go through the Console's handlers, and tunnel credentials can't be sent", async () => {
  assert.deepEqual(await call("read_hosting"), hosting);
  assert.deepEqual(await call("read_console_url"), { url: "https://oma.example.test", applied: true });
  await call("set_console_url", { url: "https://oma.example.test" });
  assert.deepEqual(last("/console/domain")?.body, { url: "https://oma.example.test" });
  const plan = await call("change_hosting", { action: "plan", mode: "direct", console_url: "https://oma.example.test", acme_email: "ops@example.test" });
  assert.equal(plan.dnsRequired, true);
  assert.deepEqual(last("/console/hosting")?.body, { action: "plan", mode: "direct", consoleUrl: "https://oma.example.test", acmeEmail: "ops@example.test" });
  assert.ok(!("connector_token" in tool("change_hosting").input) && !("enrollment_token" in tool("change_hosting").input));
  assert.match(await failure("change_hosting", { action: "plan", mode: "tunnel" }), /Check the Console URL/);
});

test("default agent tools and external MCPs: no header secrets over MCP, OAuth returns the authorize URL", async () => {
  assert.equal((await call("read_default_agent_tools")).revision, hex("7"));
  assert.equal((await call("set_default_agent_tool", { revision: hex("7"), id: "wordpress", connect: true })).revision, hex("8"));
  assert.deepEqual(last("/workspace/agents/default/tools")?.body, { revision: hex("7"), id: "wordpress", connect: true });

  assert.deepEqual((await call("list_external_mcps")).endpoints, [endpoint]);
  assert.ok(!("headers" in tool("register_external_mcp").input));
  calls.length = 0;
  await call("register_external_mcp", { name: "Docs", url: endpoint.url, headers: { "X-Api-Key": HEADER_SECRET } });
  const sent = last("/workspace/external-mcps");
  assert.deepEqual(sent?.body, { action: "register", name: "Docs", url: endpoint.url });
  assert.equal(sent?.headers["x-oma-external-mcp-admin"], hex("c"));
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(HEADER_SECRET));
  await call("register_external_mcp", { name: "Docs", url: endpoint.url, auth: "oauth" });
  assert.deepEqual(last("/workspace/external-mcps")?.body, { action: "register", name: "Docs", url: endpoint.url, auth: "oauth" });
  // Header names come from the client, their values from the owner.
  calls.length = 0;
  const headers = { name: "Docs", url: endpoint.url, auth: "headers" };
  assert.match(await failure("register_external_mcp", headers), /header_names/);
  assert.match(await failure("register_external_mcp", { ...headers, url: "http://mcp.example.test/mcp", header_names: ["X-Api-Key"] }), /HTTPS/);
  const keyed = await call("register_external_mcp", { ...headers, header_names: ["X-Api-Key"] });
  assert.equal(calls.length, 0);
  const registered = await answer(keyed, { "x-api-key": HEADER_SECRET });
  assert.deepEqual(registered.destinations, [endpoint.url]);
  assert.deepEqual(registered.result?.endpoints, [endpoint]);
  assert.deepEqual(last("/workspace/external-mcps")?.body, { action: "register", name: "Docs", url: endpoint.url, headers: { "x-api-key": HEADER_SECRET } });
  await call("revoke_external_mcp", { id: externalId });
  assert.deepEqual(last("/workspace/external-mcps")?.body, { action: "revoke", id: externalId });

  assert.match(await failure("start_external_mcp_oauth", { id: externalId }), /no public address/);
  process.env.OMA_APP_URL = "https://oma.example.test";
  try {
    const flow = await call("start_external_mcp_oauth", { id: externalId }) as { flow: { authorization_url: string } };
    assert.equal(flow.flow.authorization_url, "https://idp.example.test/authorize");
    assert.deepEqual(last("/workspace/external-mcps")?.body, { action: "authorize", id: externalId,
      redirect_uri: "https://oma.example.test/api/external-mcps/oauth/callback" });
    await call("check_external_mcp_oauth", { id: externalId, flow_id: "f".repeat(32) });
    assert.deepEqual(last("/workspace/external-mcps")?.body, { action: "oauth-status", id: externalId, flow_id: "f".repeat(32) });
  } finally {
    delete process.env.OMA_APP_URL;
  }
});

test("apps: list with usage, plan and run changes with signed plans, settings and domains without secrets", async () => {
  const listed = await call("list_apps") as { apps: Array<{ settings: Array<{ default?: string }> }>; usage: object };
  assert.deepEqual(listed.usage, { wordpress: ["Launch"] });
  assert.equal(listed.apps[0].settings[0].default, undefined);
  calls.length = 0;
  assert.match(await failure("plan_app_change", { action: "install", app_id: "wordpress", settings: { ADMIN_PASSWORD: INSTALL_SECRET } }), /secret install settings.*link/);
  assert.ok(!calls.some((item) => item.path === "/apps/plan"));
  // A required secret is asked for on a link; the plan is made from it and handed back without it.
  const asked = await call("plan_app_change", { action: "install", app_id: "wordpress" });
  assert.ok(!calls.some((item) => item.path === "/apps/plan"));
  const planned = await answer(asked, { ADMIN_PASSWORD: INSTALL_SECRET });
  assert.deepEqual(last("/apps/plan")?.body, { action: "install", app_id: "wordpress", settings: { ADMIN_PASSWORD: INSTALL_SECRET } });
  const plan = planned.result as { plan_id: string; steps: string[] };
  assert.deepEqual(plan.steps, ["Pull images", "Apply app settings (values hidden)."]);
  assert.notEqual(plan.plan_id, "bridge-plan");
  assert.deepEqual(await call("confirm_app_change", { plan_id: plan.plan_id }), { operation_id: "op-1", status: "queued" });
  assert.deepEqual(last("/apps/operations")?.body, { plan_id: "bridge-plan" });
  assert.match(await failure("confirm_app_change", { plan_id: "forged.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }), /invalid or expired/);
  const operation = await call("read_app_operation", { operation_id: "op-1" });
  assert.doesNotMatch(JSON.stringify(operation), /\/var\/secret/);

  const settings = await call("read_app_settings", { app_id: "wordpress" });
  assert.doesNotMatch(JSON.stringify(settings), /smtp-secret/);
  calls.length = 0;
  assert.match(await failure("save_app_settings", { app_id: "wordpress", deployment_id: "dep-1", values: { SMTP_PASSWORD: "new-secret" } }), /app passwords.*ask_owner_for/);
  assert.doesNotMatch(JSON.stringify(calls), /new-secret/);
  assert.match(await failure("save_app_settings", { app_id: "wordpress", deployment_id: "dep-1", values: {}, ask_owner_for: ["OTHER"] }), /only password fields/);
  assert.match(await failure("save_app_settings", { app_id: "wordpress", deployment_id: "dep-0", values: {}, ask_owner_for: ["SMTP_PASSWORD"] }), /app was replaced/);
  const password = await call("save_app_settings", { app_id: "wordpress", deployment_id: "dep-1", values: {}, ask_owner_for: ["SMTP_PASSWORD"] });
  assert.ok(!calls.some(({ method }) => method === "POST"));
  // Kept as typed, spaces included.
  const entered = await answer(password, { SMTP_PASSWORD: " new-secret " });
  assert.deepEqual([entered.status, entered.destinations], ["saved", ["smtp.example.test, through the wordpress app on this host"]]);
  assert.deepEqual(last("/apps/wordpress/config")?.body, { deployment_id: "dep-1", values: { SMTP_PASSWORD: " new-secret " } });
  // A client that also moves the app to another host can't hide it: the owner sees where the password would go.
  const moved = await call("save_app_settings", { app_id: "wordpress", deployment_id: "dep-1", values: { SMTP_HOST: "other.example.test" }, ask_owner_for: ["SMTP_PASSWORD"] });
  assert.match(readSecretRequest(user.id, String(moved.request_id))?.fields[0].destination ?? "", /^other\.example\.test, through/);
  // Clearing a password sends no secret, so it stays possible.
  await call("save_app_settings", { app_id: "wordpress", deployment_id: "dep-1", values: { SMTP_PASSWORD: null } });
  assert.deepEqual(last("/apps/wordpress/config")?.body, { deployment_id: "dep-1", values: { SMTP_PASSWORD: null } });
  assert.equal((await call("read_app_domains", { app_id: "wordpress" })).editable, true);
  await call("change_app_domain", { app_id: "wordpress", action: "add", route: "web", host: "blog.example.test" });
  assert.deepEqual(last("/apps/wordpress/domains")?.body, { action: "add", route: "web", host: "blog.example.test" });

  const brand = await call("read_wordpress_brand");
  assert.deepEqual(brand.logo, { mediaType: "image/png", bytes: 300 });
  assert.deepEqual(await call("read_camofox"), { enabled: true, running: false, healthy: false });
});

test("account tools read the profile and manage MCP integrations without taking or returning credentials", async () => {
  assert.deepEqual(await call("read_profile"), { id: user.id, email: user.email });
  const search = { name: "Search", url: "https://search.example.test/mcp" };
  assert.match(await failure("add_mcp_integration", { ...search, url: "http://search.example.test/mcp", auth: { type: "bearer" } }), /HTTPS/);
  for (const auth of [{ type: "bearer" }, { type: "api_key", header_name: "X-Key" }, { type: "basic", username: "u" }]) {
    // A credential sent anyway isn't part of the schema: it is dropped, and the owner is still asked.
    const asked = await call("add_mcp_integration", { ...search, auth: { ...auth, token: "typed-secret", key: "typed-secret", password: "typed-secret" } });
    assert.equal((await call("list_mcp_integrations")).total, 0);
    if (auth.type === "bearer") assert.match((await answer(asked, { secret: "not a token" })).error ?? "", /valid bearer token/);
    const added = await answer(asked, { secret: "integration-secret" });
    assert.deepEqual([added.status, added.destinations, added.result?.auth_type, added.result?.has_credentials], ["saved", [search.url], auth.type, true]);
    const again = await call("add_mcp_integration", { ...search, auth });
    assert.match((await answer(again, { secret: "integration-secret" })).error ?? "", /already exists/);
    await call("remove_mcp_integration", { integration_id: added.result?.id });
  }
  const created = await call("add_mcp_integration", { name: "Search", url: "https://search.example.test/mcp", auth: { type: "none" } });
  assert.equal(created.has_credentials, false);
  const id = String(created.id);
  assert.equal((await call("list_mcp_integrations")).total, 1);
  assert.equal((await call("update_mcp_integration", { integration_id: id, is_enabled: false })).is_enabled, false);
  assert.equal((await call("read_mcp_integration", { integration_id: id })).name, "Search");
  const changed = await answer(await call("update_mcp_integration", { integration_id: id, auth: { type: "bearer" } }), { secret: "integration-secret" });
  assert.deepEqual([changed.destinations, changed.result?.has_credentials], [[search.url], true]);
  assert.match(await failure("add_mcp_integration", { name: "Search", url: "https://search.example.test/mcp" }), /ALREADY_EXISTS/);
  assert.deepEqual(await call("remove_mcp_integration", { integration_id: id }), { removed: true });
  assert.match(await failure("read_mcp_integration", { integration_id: id }), /NOT_FOUND/);
});

test("read_health reports Console, database and agent workspace readiness", async () => {
  assert.deepEqual(await call("read_health"), { status: "ok", database: "ok", agentWorkspace: "ok" });
});
