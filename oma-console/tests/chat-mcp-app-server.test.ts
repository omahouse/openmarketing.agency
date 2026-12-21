/** The Console's proxy for MCP App views: run events, records, lookups, app calls and saved history, against a fake oma-agent. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";

import { projectActivityEvents } from "../lib/server/agent-activity-events";
import { AgentChatError } from "../lib/server/agent-chat";
import { readChatSession } from "../lib/server/chat-history";
import { callMcpAppTool, lookupMcpApps, readMcpApp, readMcpAppResource } from "../lib/server/mcp-apps";

const key = "fixture-gateway-key";
const base = "http://vm:8642/p/default/v1/mcp-apps";

function useGateway(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "oma-mcp-apps-"));
  const environment: Record<string, string | undefined> = {
    OMA_AGENT_URL: "http://vm:8642/p/specialist/v1", OMA_AGENT_API_KEY: key, OMA_AGENT_API_KEY_FILE: undefined, OMA_DATA_DIR: directory,
  };
  const previous = Object.entries(environment).map(([name]) => [name, process.env[name]] as const);
  for (const [name, value] of Object.entries(environment)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.after(() => {
    const scope = globalThis as typeof globalThis & { omaDatabase?: DatabaseSync };
    scope.omaDatabase?.close();
    delete scope.omaDatabase;
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  });
}

const record = {
  version: 1, toolCallId: "call_weather", server: "weather", tool: "get_weather", resourceUri: "ui://weather/dashboard",
  html: "<!doctype html><p>Weather</p>", csp: { connectDomains: ["https://api.weather.example"], resourceDomains: [] },
  permissions: null, prefersBorder: true, toolInput: { location: "Kathmandu" },
  toolResult: { content: [{ type: "text", text: "Sunny, key " + key }], structuredContent: { temperature: 21 } },
  createdAt: "2026-12-21T10:00:00Z",
};

test("a completed tool step carries the app flag only with its call ID", async () => {
  const events = [
    { seq: 1, event: "tool.started", tool: "get_weather", tool_call_id: "call_weather", app: true },
    { seq: 2, event: "tool.completed", tool: "get_weather", tool_call_id: "call_weather", app: true },
    { seq: 3, event: "tool.completed", tool: "get_time", app: true },
    { seq: 4, event: "tool.completed", tool: "get_news", tool_call_id: "call_news", app: "yes" },
  ];
  const source = new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")).body!;
  const lines = (await new Response(projectActivityEvents(source, key, "chat")).text()).split("\n").filter((line) => line.startsWith("data:"));
  assert.deepEqual(lines.map((line) => JSON.parse(line.slice(5)).tool), [
    { id: "call_weather", name: "get_weather", status: "running" },
    { id: "call_weather", name: "get_weather", status: "completed", app: true },
    { name: "get_time", status: "completed" },
    { id: "call_news", name: "get_news", status: "completed" },
  ]);
});

test("reads a kept view from the default profile, redacting the gateway key and checking its call ID", async (t) => {
  useGateway(t);
  let answer: { status: number; body: unknown } = { status: 200, body: record };
  const fetched = t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, base + "/call_weather");
    assert.equal(new Headers(options.headers).get("authorization"), "Bearer " + key);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    return Response.json(answer.body, { status: answer.status });
  });
  const app = await readMcpApp("call_weather");
  assert.equal(app.html, record.html);
  assert.deepEqual(app.toolInput, { location: "Kathmandu" });
  assert.doesNotMatch(JSON.stringify(app), new RegExp(key));
  assert.equal(app.prefersBorder, true);
  assert.equal(app.permissions, null);

  answer = { status: 200, body: { ...record, toolCallId: "call_other" } };
  await assert.rejects(readMcpApp("call_weather"), (error: unknown) => error instanceof AgentChatError && error.status === 502);
  answer = { status: 200, body: { ...record, resourceUri: "https://evil.example" } };
  await assert.rejects(readMcpApp("call_weather"), (error: unknown) => error instanceof AgentChatError && error.status === 502);
  answer = { status: 404, body: { error: "not_found" } };
  await assert.rejects(readMcpApp("call_weather"), (error: unknown) => error instanceof AgentChatError && error.status === 404);
  answer = { status: 401, body: {} };
  await assert.rejects(readMcpApp("call_weather"), (error: unknown) => error instanceof AgentChatError && error.status === 502);

  const calls = fetched.mock.callCount();
  for (const id of ["../runs", "call weather", "x".repeat(129), ""]) {
    await assert.rejects(readMcpApp(id), (error: unknown) => error instanceof AgentChatError && error.status === 404);
  }
  assert.equal(fetched.mock.callCount(), calls, "invalid IDs never reach oma-agent");
});

test("looks up kept views for at most 200 asked IDs and answers none from an agent without app records", async (t) => {
  useGateway(t);
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, base + "/lookup");
    assert.deepEqual(JSON.parse(String(options.body)), { ids: ["call_a", "call_b"] });
    return Response.json(status === 200 ? { ids: ["call_b", "call_unasked"] } : {}, { status });
  });
  assert.deepEqual(await lookupMcpApps({ ids: ["call_a", "call_b", "call_a"] }), { ids: ["call_b"] });
  status = 404;
  assert.deepEqual(await lookupMcpApps({ ids: ["call_a", "call_b"] }), { ids: [] });
  assert.deepEqual(await lookupMcpApps({ ids: [] }), { ids: [] });
  await assert.rejects(lookupMcpApps({ ids: Array.from({ length: 201 }, (_, i) => "call_" + i) }),
    (error: unknown) => error instanceof AgentChatError && error.status === 422);
  await assert.rejects(lookupMcpApps({ ids: ["bad id"] }), (error: unknown) => error instanceof AgentChatError && error.status === 422);
});

test("app tool calls and resource reads relay the agent's answer and refusals for the bridge", async (t) => {
  useGateway(t);
  const bodies: unknown[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: { content: [{ type: "text", text: "ok" }] } };
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.ok(url === base + "/call_weather/tools/call" || url === base + "/call_weather/resources/read", url);
    assert.equal(options.method, "POST");
    bodies.push(JSON.parse(String(options.body)));
    return Response.json(reply.body, { status: reply.status });
  });
  assert.deepEqual(await callMcpAppTool("call_weather", { name: "refresh" }), { status: 200, body: { content: [{ type: "text", text: "ok" }] } });
  assert.deepEqual(bodies.at(-1), { name: "refresh", arguments: {} });
  reply = { status: 409, body: { error: "confirmation_required", tool: "approve", title: "Approve" } };
  assert.deepEqual(await callMcpAppTool("call_weather", { name: "approve", arguments: { id: 1 } }),
    { status: 409, body: { error: "confirmation_required", tool: "approve", title: "Approve" } });
  await callMcpAppTool("call_weather", { name: "approve", arguments: { id: 1 }, confirmed: true });
  assert.deepEqual(bodies.at(-1), { name: "approve", arguments: { id: 1 }, confirmed: true });
  reply = { status: 403, body: { error: "not_app_callable" } };
  assert.equal((await callMcpAppTool("call_weather", { name: "model_only" })).status, 403);
  reply = { status: 500, body: { error: "Traceback with secrets" } };
  const failed = await callMcpAppTool("call_weather", { name: "boom" });
  assert.equal(failed.status, 502);
  assert.doesNotMatch(JSON.stringify(failed.body), /Traceback/);
  await assert.rejects(callMcpAppTool("call_weather", { name: "x", arguments: [1] }),
    (error: unknown) => error instanceof AgentChatError && error.status === 422);
  await assert.rejects(callMcpAppTool("call_weather", { name: "x", server: "other" }),
    (error: unknown) => error instanceof AgentChatError && error.status === 422);

  reply = { status: 200, body: { contents: [{ uri: "ui://weather/other", text: "<p>x</p>" }] } };
  assert.equal((await readMcpAppResource("call_weather", { uri: "ui://weather/other" })).status, 200);
  assert.deepEqual(bodies.at(-1), { uri: "ui://weather/other" });
  await assert.rejects(readMcpAppResource("call_weather", {}), (error: unknown) => error instanceof AgentChatError && error.status === 422);
});

test("saved history marks steps with kept views and names the reply after them", async (t) => {
  useGateway(t);
  const thread = "a6995b9b-29a0-4cad-9aaa-a94329510a35";
  let lookups = 0;
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const endpoint = new URL(url);
    if (endpoint.pathname.endsWith("/oma-activity")) return Response.json({ run_id: null, delegations: [] });
    if (endpoint.pathname.endsWith("/mcp-apps/lookup")) {
      lookups += 1;
      assert.deepEqual(JSON.parse(String(options.body)), { ids: ["call_weather", "call_news"] });
      return Response.json({ ids: ["call_weather"] });
    }
    assert.match(endpoint.pathname, /\/api\/sessions\/[^/]+\/messages$/);
    return Response.json({ data: [
      { id: 1, role: "user", content: "Weather?" },
      { id: 2, role: "assistant", content: "Checking." },
      { id: 3, role: "tool", content: "Sunny", tool_name: "get_weather", tool_call_id: "call_weather" },
      { id: 4, role: "tool", content: "News", tool_name: "get_news", tool_call_id: "call_news" },
      { id: 5, role: "assistant", content: "It is sunny." },
    ] });
  });
  const session = await readChatSession("owner", thread);
  assert.equal(lookups, 1);
  const reply = session.messages.at(-1)!.id;
  assert.deepEqual(session.recordedTools, [
    { id: "call_weather", name: "get_weather", status: "recorded", before: reply, app: true },
    { id: "call_news", name: "get_news", status: "recorded", before: reply },
  ]);
});
