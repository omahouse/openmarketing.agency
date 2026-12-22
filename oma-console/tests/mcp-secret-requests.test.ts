/** Secrets an MCP client needs: the client gets a link, the signed-in owner enters them in Console, and the client reads only the status. */

import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { getDb } from "../lib/db";
import { signInReturnPath } from "../lib/secret-links";
import { registerUser } from "../lib/server/identity/users";
import { createMcpApiKey, revokeMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";
import { readSecretRequest, resetSecretRequests, SECRET_REQUEST_TTL_MS, secretFormToken, submitSecretRequest } from "../lib/server/mcp/secret-requests";
import { secretFormPreflight, secretFormSubmit } from "../lib/server/mcp/secret-form-http";
import { handleMcpRequest } from "../lib/server/mcp/server";

// `agent-setup` is `server-only`; the tools load it on use, as Next.js does on the server.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-secrets-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";

const hex = (character: string) => character.repeat(64);
const MODEL_KEY = "fixture-model-key";
const COMPOSIO_KEY = "ck_fixture-composio";
const COMPOSIO_URL = "https://connect.composio.dev/mcp";
const blank = { provider: "openrouter", modelId: "old/model", baseUrl: "", reasoningEffort: "", speed: "" };
let models = { revision: hex("1"), default: { ...blank }, maintenance: { ...blank }, composioUrl: "", hasComposioKey: false };
let failSync = false;
const bodies: Array<{ path: string; body: Record<string, unknown> }> = [];
const agent = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const path = request.url ?? "";
  const body = (text ? JSON.parse(text) : {}) as Record<string, unknown>;
  bodies.push({ path, body });
  const json = (value: unknown, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));
  if (path === "/workspace") return json({ brands: [], playbooks: [], campaigns: [], agents: [], skipped: 0, standaloneModels: models });
  if (path === "/workspace/agents/model-catalog") {
    return json({ providers: [{ id: "openrouter", name: "OpenRouter", provider: "openrouter", auth: "api_key", signedIn: false, canSignIn: false,
      models: ["new/model"], needsBaseUrl: false, baseUrl: "" }] });
  }
  if (path === "/workspace/agents/model") {
    if (body.revision !== models.revision) return json({ message: "An agent configuration changed. Reload the page and try again." }, 409);
    const { provider, modelId, baseUrl, reasoningEffort, speed } = body as typeof blank;
    const selection = { provider, modelId, baseUrl, reasoningEffort, speed: speed ?? "" };
    models = { revision: hex(models.revision[0] === "1" ? "2" : "3"), default: selection, maintenance: selection,
      composioUrl: String(body.composioUrl ?? models.composioUrl), hasComposioKey: models.hasComposioKey || Boolean(body.setComposioKey) };
    return json({ revisions: { default: hex("d"), maintenance: hex("e") } });
  }
  if (path === "/workspace/agents/default/sync") return failSync ? json({ message: "Could not sync the agent." }, 422) : json({ id: "default", revision: hex("d") });
  if (path === "/workspace/agents/maintenance/sync") return json({ id: "maintenance", revision: hex("e") });
  return json({ message: "Not found" }, 404);
});

let ownerId = "";
let client: Client;

/** Call a tool as a real MCP client does, keeping everything the client could see. */
const seen: string[] = [];
async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text: string }>)[0].text;
  seen.push(JSON.stringify(result));
  assert.ok(!result.isError, text);
  return JSON.parse(text) as Record<string, string> & { asks_for: string[] };
}

before(async () => {
  agent.listen(0, "127.0.0.1");
  await once(agent, "listening");
  const address = agent.address();
  assert.ok(address && typeof address !== "string");
  process.env.OMA_WORKSPACE_URL = `http://127.0.0.1:${address.port}`;
  process.env.OMA_WORKSPACE_API_KEY = hex("a");
  delete process.env.OMA_APP_URL;
  ownerId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  setMcpServerEnabled(true);
  const { key } = createMcpApiKey(ownerId, { name: "Client" });
  client = new Client({ name: "oma-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://oma.test:3000/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init)),
  }));
});

beforeEach(() => {
  resetSecretRequests();
  models = { revision: hex("1"), default: { ...blank }, maintenance: { ...blank }, composioUrl: "", hasComposioKey: false };
  getDb().prepare("UPDATE users SET agent_setup_complete = 0").run();
  failSync = false;
  bodies.length = seen.length = 0;
});

after(async () => {
  await client.close();
  agent.close();
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

const start = () => call("save_agent_model", { revision: hex("1"), provider: "openrouter", model_id: "new/model" });
const setupComplete = () => getDb().prepare("SELECT agent_setup_complete FROM users").get()?.agent_setup_complete === 1;

test("first setup: the client gets a link, the owner's keys reach the agents once, and the client never sees them", async () => {
  const asked = await start();
  assert.equal(asked.status, "needs_owner");
  assert.deepEqual(asked.asks_for, ["OpenRouter API key", "Composio API key"]);
  assert.equal(asked.url, "http://oma.test:3000/secrets/" + asked.request_id);
  assert.ok(!bodies.some(({ path }) => path === "/workspace/agents/model"), "nothing is saved before the keys are in");
  assert.equal((await call("check_secret_request", { request_id: asked.request_id })).status, "pending");

  // The page names where each key goes.
  const shown = readSecretRequest(ownerId, asked.request_id);
  assert.deepEqual(shown?.fields.map(({ destination, hint }) => [destination, hint]), [["OpenRouter", "For new/model."], [COMPOSIO_URL, "Starts with ck_ or ak_."]]);

  assert.match((await submitSecretRequest(ownerId, asked.request_id, { model: MODEL_KEY })).error ?? "", /Enter the Composio API key/);
  const [first, second] = await Promise.all([1, 2].map(() => submitSecretRequest(ownerId, asked.request_id, { model: MODEL_KEY, composio: COMPOSIO_KEY })));
  assert.deepEqual(first, { refresh: ["/settings", "/campaigns"] });
  assert.match(second.error ?? "", /already being saved/);
  assert.deepEqual(bodies.filter(({ path }) => path === "/workspace/agents/default/sync").map(({ body }) => body.env),
    [{ HERMES_MODEL_API_KEY: MODEL_KEY, COMPOSIO_API_KEY: COMPOSIO_KEY }]);
  assert.equal(models.default.modelId, "new/model");
  assert.ok(setupComplete());

  assert.equal((await call("check_secret_request", { request_id: asked.request_id })).status, "saved");
  assert.match((await submitSecretRequest(ownerId, asked.request_id, { model: "other", composio: COMPOSIO_KEY })).error ?? "", /already used/);
  assert.doesNotMatch(seen.join(""), new RegExp(`${MODEL_KEY}|${COMPOSIO_KEY}`));
});

test("a link works only for its owner and only until it expires", async () => {
  const { request_id: id } = await start();
  assert.equal(readSecretRequest("someone-else", id), undefined);
  assert.match((await submitSecretRequest("someone-else", id, { model: MODEL_KEY, composio: COMPOSIO_KEY })).error ?? "", /expired/);
  const later = Date.now() + SECRET_REQUEST_TTL_MS;
  assert.equal(readSecretRequest(ownerId, id, later)?.status, "expired");
  assert.match((await submitSecretRequest(ownerId, id, { model: MODEL_KEY, composio: COMPOSIO_KEY }, later)).error ?? "", /expired/);
  assert.equal((await call("check_secret_request", { request_id: "x".repeat(32) })).status, "expired");
  assert.ok(!bodies.some(({ path }) => path === "/workspace/agents/model"));
  assert.ok(!setupComplete());
});

test("a failed sync can be retried on the same link, but settings changed elsewhere need a new one", async () => {
  const { request_id: id } = await start();
  failSync = true;
  assert.ok((await submitSecretRequest(ownerId, id, { model: MODEL_KEY, composio: COMPOSIO_KEY })).error);
  assert.equal(readSecretRequest(ownerId, id)?.status, "pending");
  assert.ok(!setupComplete());
  failSync = false;
  assert.equal((await submitSecretRequest(ownerId, id, { model: MODEL_KEY, composio: COMPOSIO_KEY })).error, undefined);

  models = { ...models, revision: hex("1") };
  getDb().prepare("UPDATE users SET agent_setup_complete = 0").run();
  const { request_id: stale } = await start();
  const other = { ...blank, modelId: "someone/elses" };
  models = { ...models, revision: hex("7"), default: other, maintenance: other };
  assert.match((await submitSecretRequest(ownerId, stale, { model: MODEL_KEY })).error ?? "", /settings changed after this link/);
  assert.equal(models.default.modelId, "someone/elses");
});

test("after setup, request_agent_keys replaces only the key asked for and keeps the saved model", async () => {
  getDb().prepare("UPDATE users SET agent_setup_complete = 1").run();
  models = { ...models, composioUrl: COMPOSIO_URL, hasComposioKey: true };
  const asked = await call("request_agent_keys", { keys: ["composio"] });
  assert.deepEqual(asked.asks_for, ["Composio API key"]);
  assert.equal((await submitSecretRequest(ownerId, asked.request_id, { composio: COMPOSIO_KEY, model: "ignored" })).error, undefined);
  assert.deepEqual(bodies.find(({ path }) => path === "/workspace/agents/default/sync")?.body.env, { COMPOSIO_API_KEY: COMPOSIO_KEY });
  assert.equal(models.default.modelId, "old/model");
});

test("the form in the chat posts straight to Console with a token that submits only its own request", async () => {
  const { request_id: id } = await start();
  const { request_id: otherId } = await start();
  const form = await call("open_secret_form", { request_id: id }) as Record<string, string>;
  assert.equal(form.submit_url, "http://oma.test:3000/api/secrets/" + id);
  const { token: otherToken } = await call("open_secret_form", { request_id: otherId });
  const resource = (await client.readResource({ uri: "ui://oma/secret" })).contents[0] as { _meta?: { ui?: { csp?: { connectDomains?: string[] } } } };
  assert.deepEqual(resource._meta?.ui?.csp?.connectDomains, ["http://oma.test:3000"]);

  const values = { model: MODEL_KEY, composio: COMPOSIO_KEY };
  const send = async (body: unknown, request = id) => {
    const response = await secretFormSubmit(new Request(form.submit_url, { method: "POST", headers: { Origin: "null", "Content-Type": "application/json" },
      body: JSON.stringify(body) }), request);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
    const last = JSON.parse((await response.text()).trim().split("\n").at(-1)!);
    return (last.type === "result" ? last.body : last) as { saved?: boolean; error?: string };
  };
  assert.match((await send({ token: "wrong", values })).error ?? "", /expired/);
  assert.match((await send({ token: otherToken, values })).error ?? "", /expired/);
  assert.match((await send({ values })).error ?? "", /Check what you entered/);
  assert.match((await send({ token: form.token, values: { model: MODEL_KEY } })).error ?? "", /Enter the Composio API key/);
  setMcpServerEnabled(false);
  assert.match((await send({ token: form.token, values })).error ?? "", /turned off/);
  setMcpServerEnabled(true);
  // Revoking the key that opened the form, as a new owner password does, ends the form too.
  const revoked = createMcpApiKey(ownerId, { name: "Revoked" }).record.id;
  assert.equal(secretFormToken(ownerId, id, revoked), form.token);
  revokeMcpApiKey(ownerId, revoked);
  assert.match((await send({ token: form.token, values })).error ?? "", /expired/);
  assert.ok(!bodies.some(({ path }) => path === "/workspace/agents/model"));

  await call("open_secret_form", { request_id: id });
  assert.deepEqual(await send({ token: form.token, values }), { saved: true });
  assert.ok(setupComplete());
  assert.match((await send({ token: form.token, values })).error ?? "", /already used/);
  const after = await call("open_secret_form", { request_id: id });
  assert.deepEqual([after.status, "token" in after, "submit_url" in after], ["saved", false, false]);
  assert.doesNotMatch(seen.join(""), new RegExp(`${MODEL_KEY}|${COMPOSIO_KEY}`));
  assert.equal(secretFormPreflight().headers.get("access-control-allow-origin"), "*");

  // A read-only key is never handed a token, and the model is told the tool isn't for it.
  const listed = (await client.listTools()).tools.find(({ name }) => name === "open_secret_form");
  assert.deepEqual(listed?._meta, { ui: { visibility: ["app"] } });
  assert.equal(listed?.annotations?.readOnlyHint, false);
});

test("sign-in returns only to a secret request link", () => {
  const path = "/secrets/" + "a".repeat(32);
  assert.equal(signInReturnPath(path), path);
  for (const next of [null, "", "/campaigns", "//evil.test", "https://evil.test" + path, path + "/../../x", path + "?x=1", "/secrets/short", "/secrets//evil.test"]) {
    assert.equal(signInReturnPath(next), undefined, String(next));
  }
});
