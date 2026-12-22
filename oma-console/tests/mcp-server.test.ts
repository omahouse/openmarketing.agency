/** OMA's MCP endpoint: API key auth, scopes, origin checks and a real MCP client round trip. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import { createMcpApiKey, listMcpApiKeys, mcpServerEnabled, revokeMcpApiKey, setMcpServerEnabled, verifyMcpApiKey } from "../lib/server/mcp/keys";
import { mcpKeysResponse } from "../lib/server/mcp/keys-http";
import { defineTool, McpToolError, withImages, type ConsoleTool } from "../lib/server/mcp/registry";
import { handleMcpRequest, resetMcpRateLimits } from "../lib/server/mcp/server";
import { rememberAnalytics } from "../lib/server/product-analytics";

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-test-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
after(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

const calls: Array<{ tool: string; input: unknown; user: string }> = [];
const tools: ConsoleTool[] = [
  defineTool({
    name: "read_thing", title: "Read thing", description: "Reads a thing for the MCP endpoint tests.", access: "read",
    input: { id: z.string() }, covers: [],
    run: async (input, context) => { calls.push({ tool: "read_thing", input, user: context.user.id }); return { id: input.id, ok: true }; },
  }),
  defineTool({
    name: "picture_thing", title: "Picture thing", description: "Returns a screenshot for the MCP endpoint tests.", access: "read",
    input: {}, covers: [],
    run: async () => withImages({ page: "https://example.test" }, ["data:image/png;base64,iVBORw0KGgo=", "not an image"]),
  }),
  defineTool({
    name: "change_thing", title: "Change thing", description: "Changes a thing for the MCP endpoint tests.", access: "write",
    input: { value: z.number().int() }, covers: [],
    run: async (input) => {
      if (input.value < 0) throw new McpToolError("The value must not be negative.");
      calls.push({ tool: "change_thing", input, user: "" });
      return { saved: input.value };
    },
  }),
] as ConsoleTool[];

/** Tools that wait, as the chat's do, until their signal aborts or `release` is called. */
const waiting: { name: string; signal: AbortSignal; release: () => void }[] = [];
const waitingTools = (["read", "write"] as const).map((access) => defineTool({
  name: `${access}_and_wait`, title: "Wait", description: "Waits for the MCP endpoint tests.", access, input: {}, covers: [],
  run: (_input, { signal }) => new Promise((resolve) => {
    const release = () => resolve({ done: true });
    signal.addEventListener("abort", release, { once: true });
    waiting.push({ name: access, signal, release });
  }),
})) as ConsoleTool[];

async function connect(key: string | undefined, origin?: string) {
  const client = new Client({ name: "oma-test", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("http://oma.test/mcp"), {
    requestInit: { headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(origin && { Origin: origin }) } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init), tools),
  });
  await client.connect(transport);
  return client;
}

function post(headers: Record<string, string>) {
  return handleMcpRequest(new Request("http://oma.test/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }), tools);
}

let ownerId = "";

test("the MCP server is off by default and refuses every request, even with a valid key, until turned on", async () => {
  ownerId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  assert.equal(mcpServerEnabled(), false);
  const { key } = createMcpApiKey(ownerId, { name: "Before on" });
  for (const authorization of [`Bearer ${key}`, "Bearer oma_mcp_short", undefined]) {
    const response = await post(authorization ? { Authorization: authorization } : {});
    assert.equal(response.status, 403);
    assert.match(JSON.stringify(await response.json()), /turned off/);
  }
  setMcpServerEnabled(true);
  assert.equal((await post({ Authorization: `Bearer ${key}` })).status, 200);
  setMcpServerEnabled(false);
  assert.equal((await post({ Authorization: `Bearer ${key}` })).status, 403);
  setMcpServerEnabled(true);
});

test("an owner key lists and calls tools through a real MCP client", async () => {
  const { key, record } = createMcpApiKey(ownerId, { name: "Claude Code" });
  assert.deepEqual(record.scopes, ["oma:read", "oma:write"]);
  assert.match(key, /^sk-oma-[a-z0-9]{16}-[A-Za-z0-9_-]{43}$/);
  assert.equal(record.expiresAt, null);
  const stored = getDb().prepare("SELECT secret_hash FROM mcp_api_keys WHERE id = ?").get(record.id) as { secret_hash: string };
  assert.ok(!key.includes(stored.secret_hash));

  const client = await connect(key);
  const listed = await client.listTools();
  assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), ["change_thing", "picture_thing", "read_thing"]);
  const picture = await client.callTool({ name: "picture_thing", arguments: {} });
  assert.deepEqual((picture.content as Array<{ type: string; mimeType?: string; data?: string }>).map((item) => item.type), ["text", "image"]);
  assert.deepEqual((picture.content as Array<{ mimeType?: string; data?: string }>)[1], { type: "image", mimeType: "image/png", data: "iVBORw0KGgo=" });
  const read = listed.tools.find((tool) => tool.name === "read_thing")!;
  assert.equal(read.annotations?.readOnlyHint, true);
  assert.deepEqual(read.inputSchema.required, ["id"]);

  const result = await client.callTool({ name: "read_thing", arguments: { id: "abc" } });
  assert.equal(result.isError, undefined);
  assert.deepEqual(JSON.parse((result.content as Array<{ text: string }>)[0].text), { id: "abc", ok: true });
  assert.deepEqual(calls.at(-1), { tool: "read_thing", input: { id: "abc" }, user: ownerId });

  const failed = await client.callTool({ name: "change_thing", arguments: { value: -1 } });
  assert.equal(failed.isError, true);
  assert.match((failed.content as Array<{ text: string }>)[0].text, /must not be negative/);
  const invalid = await client.callTool({ name: "change_thing", arguments: { value: "x" } });
  assert.equal(invalid.isError, true);
  await client.close();
  assert.ok(listMcpApiKeys(ownerId)[0].lastUsedAt);
});

test("initialize reports the stack release from OMA_VERSION, or dev from a checkout", async () => {
  const { key } = createMcpApiKey(ownerId, { name: "Version check" });
  const previous = process.env.OMA_VERSION;
  try {
    for (const [value, expected] of [["0.2.28", "0.2.28"], [undefined, "dev"], ["", "dev"]] as const) {
      if (value === undefined) delete process.env.OMA_VERSION;
      else process.env.OMA_VERSION = value;
      const client = await connect(key);
      assert.deepEqual(client.getServerVersion(), { name: "oma", title: "Open Marketing Agency", version: expected });
      await client.close();
    }
  } finally {
    if (previous === undefined) delete process.env.OMA_VERSION;
    else process.env.OMA_VERSION = previous;
  }
});

test("a read-only key never sees or runs write tools", async () => {
  const { key } = createMcpApiKey(ownerId, { name: "Dashboard", scopes: ["oma:read"] });
  const client = await connect(key);
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), ["picture_thing", "read_thing"]);
  const denied = await client.callTool({ name: "change_thing", arguments: { value: 1 } });
  assert.equal(denied.isError, true);
  assert.ok(!calls.some((call) => call.tool === "change_thing" && (call.input as { value: number }).value === 1));
  await client.close();
});

test("missing, malformed, revoked and Console session tokens are refused with a protocol 401", async () => {
  const { key, record } = createMcpApiKey(ownerId, { name: "Revoked" });
  assert.equal((await post({ Authorization: `Bearer ${key}` })).status, 200);
  assert.ok(revokeMcpApiKey(ownerId, record.id));
  assert.equal(verifyMcpApiKey(key), null);
  for (const authorization of [undefined, `Bearer ${key}`, "Bearer oma_mcp_short", `Bearer ${key.slice(0, -1)}A`, "Bearer eyJhbGciOiJIUzI1NiJ9.e30.x"]) {
    const response = await post(authorization ? { Authorization: authorization } : {});
    assert.equal(response.status, 401, authorization);
    assert.match(response.headers.get("www-authenticate") ?? "", /^Bearer /);
  }
});

test("keys made with the old oma_mcp_ prefix keep working", async () => {
  const { key, record } = createMcpApiKey(ownerId, { name: "Old format" });
  const secret = key.slice(`sk-oma-${record.id}-`.length);
  assert.equal(verifyMcpApiKey(`oma_mcp_${record.id}_${secret}`)?.credentialId, record.id);
  assert.equal(verifyMcpApiKey(`oma_mcp_${record.id}-${secret}`), null);
  assert.equal(verifyMcpApiKey(`sk-oma-${record.id}_${secret}`), null);
});

test("a key with an expiry works until it expires, then gets a protocol 401", async () => {
  const { key, record } = createMcpApiKey(ownerId, { name: "Expiring", expiresInDays: 30 });
  const days = (Date.parse(record.expiresAt!) - Date.parse(record.createdAt)) / 86_400_000;
  assert.equal(days, 30);
  assert.equal((await post({ Authorization: `Bearer ${key}` })).status, 200);
  getDb().prepare("UPDATE mcp_api_keys SET expires_at = ? WHERE id = ?").run(Date.now() - 1, record.id);
  assert.equal(verifyMcpApiKey(key), null);
  const response = await post({ Authorization: `Bearer ${key}` });
  assert.equal(response.status, 401);
  assert.match(JSON.stringify(await response.json()), /expired/);
  // An expired key stays listed, marked by its date, until it is revoked.
  const listed = listMcpApiKeys(ownerId).find((item) => item.id === record.id);
  assert.ok(listed?.expiresAt && Date.parse(listed.expiresAt) <= Date.now());
  assert.ok(revokeMcpApiKey(ownerId, record.id));
  for (const expiresInDays of [0, 1, 31, -7, "30", 1e9]) {
    assert.throws(() => createMcpApiKey(ownerId, { name: "Bad expiry", expiresInDays }), /Choose an expiry/);
  }
  assert.equal(createMcpApiKey(ownerId, { name: "No expiry", expiresInDays: null }).record.expiresAt, null);
});

test("expired keys don't count against the 50 active keys", () => {
  const db = getDb();
  const active = () => (db.prepare("SELECT count(*) AS count FROM mcp_api_keys WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)").get(ownerId, Date.now()) as { count: number }).count;
  const made: string[] = [];
  while (active() < 50) made.push(createMcpApiKey(ownerId, { name: `Filler ${made.length}` }).record.id);
  assert.throws(() => createMcpApiKey(ownerId, { name: "One too many" }), /at most 50 keys/);
  db.prepare("UPDATE mcp_api_keys SET expires_at = ? WHERE id = ?").run(Date.now() - 1, made[0]);
  const fresh = createMcpApiKey(ownerId, { name: "After expiry" }).record.id;
  for (const id of [...made, fresh]) revokeMcpApiKey(ownerId, id);
});

test("browser origins other than this Console or loopback are refused; GET has no stream", async () => {
  const { key } = createMcpApiKey(ownerId, { name: "Origins" });
  assert.equal((await post({ Authorization: `Bearer ${key}`, Origin: "https://evil.example" })).status, 403);
  assert.equal((await post({ Authorization: `Bearer ${key}`, Origin: "http://localhost:6274" })).status, 200);
  assert.equal((await post({ Authorization: `Bearer ${key}`, Origin: "http://oma.test" })).status, 200);
  const stream = await handleMcpRequest(new Request("http://oma.test/mcp", { headers: { Authorization: `Bearer ${key}` } }), tools);
  assert.equal(stream.status, 405);
});

test("a key's calls are rate limited per minute", async () => {
  resetMcpRateLimits();
  const { key } = createMcpApiKey(ownerId, { name: "Busy" });
  let last = 0;
  for (let index = 0; index < 301; index += 1) last = (await post({ Authorization: `Bearer ${key}` })).status;
  assert.equal(last, 429);
  resetMcpRateLimits();
});

test("Settings manages keys for the signed-in owner only, same-origin", async () => {
  const owner = async () => ({ id: ownerId });
  const url = "http://oma.test/api/settings/mcp-keys";
  assert.equal((await mcpKeysResponse(new Request(url), async () => null)).status, 401);
  const crossSite = await mcpKeysResponse(new Request(url, { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" }), owner);
  assert.equal(crossSite.status, 403);
  const headers = { Origin: "http://oma.test", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  const blank = await mcpKeysResponse(new Request(url, { method: "POST", headers, body: JSON.stringify({ name: " " }) }), owner);
  assert.equal(blank.status, 422);
  const badExpiry = await mcpKeysResponse(new Request(url, { method: "POST", headers, body: JSON.stringify({ name: "Cursor", expiresInDays: 45 }) }), owner);
  assert.equal(badExpiry.status, 422);
  const before = listMcpApiKeys((await owner())!.id).length;
  const sessions = [await owner(), null]; // The password changed while the request was still arriving.
  const late = await mcpKeysResponse(new Request(url, { method: "POST", headers, body: JSON.stringify({ name: "Late" }) }), async () => sessions.shift() ?? null);
  assert.equal(late.status, 401);
  assert.equal(listMcpApiKeys((await owner())!.id).length, before);
  const created = await mcpKeysResponse(new Request(url, { method: "POST", headers, body: JSON.stringify({ name: "Cursor", scopes: ["oma:read"], expiresInDays: 90 }) }), owner);
  assert.equal(created.status, 201);
  const body = await created.json() as { key: string; record: { id: string; scopes: string[]; expiresAt: string | null }; endpoint: string };
  assert.deepEqual(body.record.scopes, ["oma:read"]);
  assert.ok(body.record.expiresAt);
  assert.equal(body.endpoint, "http://oma.test/mcp");
  const listed = await (await mcpKeysResponse(new Request(url), owner)).json() as { keys: Array<{ id: string; secret_hash?: string }> };
  assert.ok(listed.keys.some((item) => item.id === body.record.id));
  assert.ok(listed.keys.every((item) => !("secret_hash" in item) && !JSON.stringify(item).includes(body.key)));
  const toggle = (enabled: unknown) => mcpKeysResponse(new Request(url, { method: "PUT", headers, body: JSON.stringify({ enabled }) }), owner);
  assert.equal((await toggle("yes")).status, 422);
  assert.deepEqual(await (await toggle(false)).json(), { enabled: false });
  assert.equal((await (await mcpKeysResponse(new Request(url), owner)).json() as { enabled: boolean }).enabled, false);
  assert.deepEqual(await (await toggle(true)).json(), { enabled: true });
  const crossSiteToggle = await mcpKeysResponse(new Request(url, { method: "PUT", headers: { Origin: "https://evil.example", "Content-Type": "application/json" }, body: JSON.stringify({ enabled: false }) }), owner);
  assert.equal(crossSiteToggle.status, 403);
  assert.equal(mcpServerEnabled(), true);
  const revoked = await mcpKeysResponse(new Request(`${url}?id=${body.record.id}`, { method: "DELETE", headers }), owner);
  assert.equal(revoked.status, 200);
  assert.equal(verifyMcpApiKey(body.key), null);
  assert.equal((await mcpKeysResponse(new Request(`${url}?id=${body.record.id}`, { method: "DELETE", headers }), owner)).status, 404);
});

test("a tool that only reads stops when its client leaves, and one that changes something finishes", async () => {
  resetMcpRateLimits();
  const { key } = createMcpApiKey(ownerId, { name: "Leaves early" });
  const gone = new AbortController();
  for (const name of ["read_and_wait", "write_and_wait"]) {
    await handleMcpRequest(new Request("http://oma.test/mcp", {
      method: "POST", signal: gone.signal,
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
    }), waitingTools);
  }
  while (waiting.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  gone.abort();
  assert.deepEqual(waiting.map(({ name, signal }) => [name, signal.aborted]), [["read", true], ["write", false]]);
  for (const { release } of waiting) release();
});

test("each tool call is counted by the tool's name and how it ended, never its input, answer or error", async (t) => {
  const events: Array<{ event: string; properties: Record<string, unknown> }> = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    events.push(...JSON.parse(String(init.body)).batch);
    return new Response("{}");
  });
  rememberAnalytics({ enabled: true, installId: "0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11" });
  t.after(() => rememberAnalytics(null));
  resetMcpRateLimits();
  setMcpServerEnabled(true);
  const { key } = createMcpApiKey(ownerId, { name: "Acme laptop" });
  const client = await connect(key);
  await client.callTool({ name: "read_thing", arguments: { id: "acme-secret" } });
  const refused = await client.callTool({ name: "change_thing", arguments: { value: -1 } });
  assert.equal(refused.isError, true);
  await client.close();
  await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(events.map(({ event, properties: { tool, access, outcome } }) => [event, tool, access, outcome]), [
    ["mcp_tool_called", "read_thing", "read", "success"], ["mcp_tool_called", "change_thing", "write", "failure"],
  ]);
  assert.doesNotMatch(JSON.stringify(events), /acme|negative|owner@/i);
});
