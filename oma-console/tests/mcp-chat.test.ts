/** The chat area's MCP tools: chatting with OMA through a real MCP client, against a stand-in oma-agent gateway. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import Module, { createRequire } from "node:module";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import { createMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";

// Other areas' tools import `server-only` modules, which refuse to load outside React Server Components.
const require = createRequire(import.meta.url);
const serverOnly = require.resolve("server-only");
const marker = new Module(serverOnly);
marker.exports = {};
marker.loaded = true;
require.cache[serverOnly] = marker;
const { handleMcpRequest, resetMcpRateLimits } = require("../lib/server/mcp/server") as typeof import("../lib/server/mcp/server");
const { area } = require("../lib/server/mcp/tools/chat") as typeof import("../lib/server/mcp/tools/chat");

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-chat-test-"));
const gatewayKey = "fixture-gateway-key";
const environment: Record<string, string | undefined> = {
  OMA_DATA_DIR: directory, OMA_CONSOLE_DB_ROLLBACK: "1", OMA_AGENT_URL: "http://vm:8642/p/specialist/v1", OMA_AGENT_API_KEY: gatewayKey,
  OMA_AGENT_API_KEY_FILE: undefined, OMA_WORKSPACE_URL: undefined, OMA_WORKSPACE_SOCKET: undefined,
  OMA_APP_MANAGER_URL: undefined, OMA_INCIDENTS_API_KEY_FILE: undefined,
};
const previous = Object.fromEntries(Object.keys(environment).map((name) => [name, process.env[name]]));
for (const [name, value] of Object.entries(environment)) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
after(() => {
  getDb().close();
  for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(directory, { recursive: true, force: true });
});

let ownerId = "";
let writeKey = "";
let readKey = "";
before(async () => {
  ownerId = (await registerUser({ email: "chat-owner@example.test", password: "Test-Passw0rd!" })).id;
  setMcpServerEnabled(true);
  writeKey = createMcpApiKey(ownerId, { name: "Chat client" }).key;
  readKey = createMcpApiKey(ownerId, { name: "Reader", scopes: ["oma:read"] }).key;
});

async function connect(key: string) {
  resetMcpRateLimits();
  const client = new Client({ name: "oma-chat-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://oma.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init), area.tools),
  }));
  return client;
}

type Call = { url: URL; method: string; headers: Headers; body: unknown };

/** A stand-in oma-agent gateway on the mocked global fetch (the MCP transport uses its own fetch). */
function gateway(t: TestContext, answer: (call: Call, calls: Call[]) => Response) {
  const calls: Call[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
    const call = { url: new URL(String(input)), method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined };
    assert.equal(call.headers.get("authorization"), `Bearer ${gatewayKey}`);
    calls.push(call);
    return answer(call, calls);
  });
  return calls;
}

function result(value: unknown) {
  const reply = value as { isError?: boolean; content: Array<{ text: string }> };
  return { isError: reply.isError, text: reply.content[0].text, json: () => JSON.parse(reply.content[0].text) };
}

function sessionFor(userId: string, thread: string) {
  return "oma_" + createHash("sha256").update(JSON.stringify([userId, null])).digest("hex").slice(0, 32) + "_" + thread;
}

test("chat tools are listed with schemas, and a read-only key sees only the read tools", async () => {
  const client = await connect(writeKey);
  const tools = (await client.listTools()).tools;
  const names = tools.map((tool) => tool.name);
  for (const name of ["send_chat_message", "wait_for_chat_reply", "read_chat_messages", "list_chats", "steer_chat_message",
    "answer_chat_prompt", "sync_campaign_chat_changes", "read_reply_blocks", "read_reply_task", "read_reply_publication", "read_home",
    "save_ground_rules", "close_tip", "read_history", "read_agent_activity", "attach_chat_file", "start_chat_file_upload",
    "upload_chat_file_part", "list_incidents", "read_incident", "read_maintenance_board", "read_maintenance", "set_maintenance",
    "read_maintenance_chat", "send_maintenance_message", "wait_for_maintenance_reply", "stop_maintenance_turn"]) {
    assert.ok(names.includes(name), name);
  }
  const send = tools.find((tool) => tool.name === "send_chat_message")!;
  assert.deepEqual(send.inputSchema.required, ["message"]);
  assert.equal(send.annotations?.readOnlyHint, false);
  const properties = send.inputSchema.properties as Record<string, { description?: string }>;
  for (const field of ["message", "thread_id", "campaign_id", "turn_id", "attachments", "wait_seconds"]) assert.ok(properties[field]?.description, field);
  await client.close();

  const reader = await connect(readKey);
  const readable = (await reader.listTools()).tools;
  assert.ok(readable.every((tool) => tool.annotations?.readOnlyHint === true));
  assert.ok(readable.some((tool) => tool.name === "wait_for_chat_reply"));
  assert.ok(!readable.some((tool) => tool.name === "send_chat_message"));
  await reader.close();
});

test("send_chat_message starts a turn in the owner's thread and waits for the reply", async (t) => {
  let polls = 0;
  const calls = gateway(t, ({ url, method }) => {
    if (method === "POST" && url.pathname === "/p/default/v1/runs") return Response.json({ run_id: "run_hello" }, { status: 202 });
    if (url.pathname === "/p/default/v1/runs/run_hello") {
      polls += 1;
      return Response.json(polls === 1 ? { status: "running", tool: "web_search" } : { status: "completed", output: "Hi! Your campaigns are on track." });
    }
    return Response.json({ error: "unexpected" }, { status: 500 });
  });
  const client = await connect(writeKey);
  const thread = "3f0b6a52-8d0c-4f7e-9a51-2b8a4f3c9e10";
  const turn = "8b2f7a10-4c1d-4a8e-b0f2-6d9e3c1a5b77";
  const reply = result(await client.callTool({ name: "send_chat_message", arguments: {
    message: "How are my campaigns doing?", thread_id: thread, turn_id: turn, wait_seconds: 10,
    attachments: [{ name: "brief.pdf", type: "application/pdf", size: 2048, path: "chat-files/brief.pdf" }],
  } }));
  assert.equal(reply.isError, undefined, reply.text);
  const body = reply.json();
  assert.equal(body.status, "completed");
  assert.equal(body.reply, "Hi! Your campaigns are on track.");
  assert.equal(body.thread_id, thread);
  assert.equal(body.turn_id, turn);
  assert.match(body.handle, /^run_hello\.[A-Za-z0-9_-]{43}$/);

  const start = calls.find((call) => call.method === "POST")!;
  assert.equal(start.headers.get("idempotency-key"), turn);
  assert.equal(start.headers.get("x-oma-console-run"), "1");
  const sent = start.body as { session_id: string; input: string };
  // The turn lands in this owner's own Hermes session namespace, as Console's chat sends it.
  assert.equal(sent.session_id, sessionFor(ownerId, thread));
  assert.match(sent.input, /^How are my campaigns doing\?\n\n/);
  assert.match(sent.input, /brief\.pdf .*: chat-files\/brief\.pdf$/m);
  assert.equal(polls, 2);

  // A new conversation gets its own thread id.
  polls = 0;
  const fresh = result(await client.callTool({ name: "send_chat_message", arguments: { message: "Hello", wait_seconds: 0 } })).json();
  assert.match(fresh.thread_id, /^[0-9a-f-]{36}$/);
  assert.notEqual(fresh.thread_id, thread);
  assert.equal(fresh.status, "running");
  assert.match(fresh.next, /wait_for_chat_reply/);
  await client.close();
});

test("a question from the agent comes back as needs_input and answer_chat_prompt answers it", async (t) => {
  let answered = false;
  const calls = gateway(t, ({ url, method }) => {
    if (method === "POST" && url.pathname.endsWith("/v1/runs")) return Response.json({ run_id: "run_ask" }, { status: 202 });
    if (method === "POST" && url.pathname.endsWith("/runs/run_ask/clarify")) {
      answered = true;
      return new Response(null, { status: 204 });
    }
    if (url.pathname.endsWith("/runs/run_ask")) {
      return Response.json(answered ? { status: "completed", output: "Great, SEO it is." } : {
        status: "running", pending_controls: [{ kind: "clarify", prompt_id: "ask-1", execution_generation: 2,
          question: "Which campaign first?", choices: ["SEO", "Social"], multi_select: false }],
      });
    }
    return Response.json({}, { status: 500 });
  });
  const client = await connect(writeKey);
  const asked = result(await client.callTool({ name: "send_chat_message", arguments: { message: "Start something", wait_seconds: 5 } })).json();
  assert.equal(asked.status, "needs_input");
  assert.deepEqual(asked.prompt, { id: "ask-1", generation: 2, kind: "clarify", question: "Which campaign first?", choices: ["SEO", "Social"], multiSelect: false });

  const done = result(await client.callTool({ name: "answer_chat_prompt", arguments: {
    handle: asked.handle, prompt_id: "ask-1", generation: 2, kind: "clarify", answer: "SEO", wait_seconds: 5,
  } })).json();
  assert.equal(done.status, "completed");
  assert.equal(done.reply, "Great, SEO it is.");
  assert.deepEqual(calls.find((call) => call.url.pathname.endsWith("/clarify"))!.body, { request_id: "ask-1", execution_generation: 2, answer: "SEO" });
  await client.close();
});

test("read_chat_messages reads the owner's transcript and running turn with a read-only key", async (t) => {
  const thread = "5c1e2f3a-4b5d-4c6e-8f70-819a2b3c4d5e";
  const session = sessionFor(ownerId, thread);
  const calls = gateway(t, ({ url }) => {
    if (url.pathname === `/p/default/api/sessions/${session}/messages`) {
      return Response.json({ data: [
        { id: 1, role: "user", content: "What's next?" },
        { id: 2, role: "assistant", content: "Drafting this week's posts." },
      ] });
    }
    if (url.pathname === `/p/default/api/sessions/${session}/oma-activity`) return Response.json({ run_id: "run_live", delegations: [] });
    return Response.json({}, { status: 404 });
  });
  const client = await connect(readKey);
  const page = result(await client.callTool({ name: "read_chat_messages", arguments: { thread_id: thread } }));
  assert.equal(page.isError, undefined, page.text);
  const body = page.json();
  assert.equal(body.thread_id, thread);
  assert.deepEqual(body.messages.map((message: { role: string; text: string }) => [message.role, message.text]),
    [["user", "What's next?"], ["assistant", "Drafting this week's posts."]]);
  assert.match(body.handle, /^run_live\./);
  assert.equal(body.nextOffset, null);
  assert.ok(calls.every((call) => call.method === "GET"));
  await client.close();
});

test("failures reach the client in Console's words", async (t) => {
  gateway(t, () => Response.json({}, { status: 404 }));
  const client = await connect(writeKey);
  const steer = result(await client.callTool({ name: "steer_chat_message", arguments: { handle: "run_x.forged", message: "Focus on SEO" } }));
  assert.equal(steer.isError, true);
  assert.equal(steer.text, "This chat turn is no longer available.");

  const invalid = result(await client.callTool({ name: "send_chat_message", arguments: { message: "Hi", thread_id: "not-a-uuid" } }));
  assert.equal(invalid.isError, true);

  const incidents = result(await client.callTool({ name: "list_incidents", arguments: {} }));
  assert.equal(incidents.isError, true);
  assert.match(incidents.text, /Host incident journal unavailable/);

  // Before oma-agent is connected, chat waits for Agent setup as Console's chat does.
  process.env.OMA_WORKSPACE_URL = "http://workspace.invalid";
  t.after(() => { delete process.env.OMA_WORKSPACE_URL; });
  const blocked = result(await client.callTool({ name: "send_chat_message", arguments: { message: "Hi" } }));
  assert.equal(blocked.isError, true);
  assert.match(blocked.text, /Agent setup/);
  const file = result(await client.callTool({ name: "attach_chat_file", arguments: { name: "a.txt", content_base64: "aGk=" } }));
  assert.match(file.text, /Connect oma-agent before attaching files/);
  await client.close();
});
