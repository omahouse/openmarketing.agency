/** The Approvals MCP tools: schemas, reads and writes forwarded to oma-agent as Console's actions send them. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import { createMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";
import { submitSecretRequest } from "../lib/server/mcp/secret-requests";
import { area } from "../lib/server/mcp/tools/approvals";

// `agent-setup` and `uploads` are `server-only`; the tools load them on use, as Next.js does on the server.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;
// Loaded after the stub: the endpoint registers every area, and some import `server-only` modules statically.
let handleMcpRequest!: typeof import("../lib/server/mcp/server").handleMcpRequest;

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-approvals-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
const socket = join(directory, "workspace.sock");

const id = "a".repeat(32);
const draft = {
  id, revision: 2, approval: null, result: null, task_id: null, created_at: "test", updated_at: "test", status: "pending_approval",
  platform: "x", kind: "post", account: { id: "acct", name: "Fixture" }, content: { text: "Exact text " + "x".repeat(900) },
  scheduled_at: "2035-01-01T09:30:00+00:00", schedule_version: 3, schedule_editable: true, can_post_now: true,
};

const plannedId = "e".repeat(32);

type Call = { method?: string; path?: string; body?: Record<string, unknown> };
const calls: Call[] = [];
const server = createServer(async (request, response) => {
  let text = "";
  for await (const chunk of request) text += chunk;
  const body = text ? JSON.parse(text) as Record<string, unknown> : undefined;
  const path = request.url ?? "";
  calls.push({ method: request.method, path, body });
  const json = (value: unknown, status = 200) => response.writeHead(status).end(JSON.stringify(value));
  if (path === "/workspace") return json({});
  if (path.startsWith("/workspace/campaigns/demo/publications?id=")) return json({ campaign_id: "demo", mode: "approve", publications: [draft] });
  if (path.startsWith("/workspace/calendar?")) {
    return json({ start: "s", end: "e", truncated: false, unavailable_campaigns: [], publications: [{
      campaign_id: "demo", campaign_name: "Demo", id, revision: 2, status: "pending_approval", kind: "post", platform: "x",
      excerpt: "Exact text", media_count: 0, schedule_version: 3, schedule_editable: true,
      calendar_at: "2035-01-01T09:30:00+00:00", calendar_basis: "scheduled",
    }] });
  }
  if (path === `/workspace/campaigns/demo/publications/${id}/edit`) return json({ ...draft, revision: Number(body?.revision) + 1, content: { text: body?.text } });
  if (path === `/workspace/campaigns/demo/publications/${id}/approve`) {
    if (body?.revision !== 2 && body?.revision !== 3) return json({ message: "This publication changed. Review the new revision.", code: "stale_revision" }, 409);
    return json({ ...draft, revision: body.revision, status: "approved", task_id: "fixture-task" });
  }
  if (path === `/workspace/campaigns/demo/publications/${id}/delete`) return json({ id, revision: body?.revision, deleted: true, remake: true });
  if (path === `/workspace/campaigns/demo/publications/${id}/account`) {
    if (request.method === "POST") return json({ ...draft, revision: Number(body?.revision) + 1, task_id: "fixture-task" });
    return json({ publication_id: id, platform: "directory", needs_password: true, account: {
      email: "listing@example.test", password: "directory-secret", origin: "oma", created_at: 1, signed_in: true, reset_pending: false } });
  }
  if (path === "/workspace/tasks/default/t1/runs/3") {
    return json({ runs: [{ id: 3, profile: "launch__writer", status: "done", outcome: "completed", startedAt: 1, endedAt: 2, found: true,
      steps: [{ kind: "thinking", text: "y".repeat(5000), at: 1 }] }] });
  }
  if (path === "/workspace/tasks/default/t1" && request.method === "POST") {
    if (body?.blockEvent === 99) return json({ message: "The task server is down." }, 503);
    return json({ status: "running", answer: "Blue" });
  }
  if (path.startsWith("/workspace/campaigns/demo/planned-posts")) {
    if (body?.version === 9) return json({ message: "This planned post changed. Read it again before you change it." }, 409);
    // OMA plans a post that is under a day away at once, so `plan_at` can carry the clock's microseconds.
    return json({ campaign_id: "demo", id: plannedId, version: Number(body?.version ?? 0) + 1, kind: "post", platform: "x", account: null,
      topic: body?.topic ?? null, go_live_at: "2035-01-03T03:15:00+00:00", plan_at: "2035-01-02T03:15:00.123456+00:00" });
  }
  json({ message: "Unknown workspace request." }, 404);
});

let ownerKey = "";
let readKey = "";
let ownerId = "";

before(async () => {
  ({ handleMcpRequest } = await import("../lib/server/mcp/server"));
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;
  ownerId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  getDb().prepare("UPDATE users SET agent_setup_complete = 1 WHERE id = ?").run(ownerId);
  setMcpServerEnabled(true);
  ownerKey = createMcpApiKey(ownerId, { name: "Agent" }).key;
  readKey = createMcpApiKey(ownerId, { name: "Reader", scopes: ["oma:read"] }).key;
});

after(async () => {
  delete process.env.OMA_WORKSPACE_SOCKET;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

async function connect(key: string) {
  const client = new Client({ name: "oma-test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://oma.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init), area.tools),
  }));
  return client;
}

async function call(client: Client, name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ text: string }>)[0].text;
  return { isError: result.isError === true, text, json: () => JSON.parse(text) };
}

test("every approvals tool has a described schema, honest annotations and a cover", async () => {
  for (const tool of area.tools) {
    z.object(tool.input);
    for (const [field, schema] of Object.entries(tool.input)) assert.ok((schema as unknown as { description?: string }).description, `${tool.name}.${field} needs .describe()`);
    assert.ok(tool.covers.length, tool.name);
  }
  const client = await connect(ownerKey);
  const listed = (await client.listTools()).tools;
  assert.equal(listed.length, area.tools.length);
  const approve = listed.find((tool) => tool.name === "approve_publication")!;
  assert.deepEqual([approve.annotations?.destructiveHint, approve.annotations?.openWorldHint, approve.annotations?.readOnlyHint], [true, true, false]);
  assert.deepEqual(approve.inputSchema.required?.sort(), ["campaign_id", "publication_id", "revision"]);
  assert.equal(listed.find((tool) => tool.name === "list_approvals")!.annotations?.readOnlyHint, true);
  await client.close();

  const reader = await connect(readKey);
  const names = (await reader.listTools()).tools.map((tool) => tool.name);
  assert.ok(names.includes("read_publication") && names.includes("read_publication_calendar"));
  assert.ok(!names.includes("approve_publication") && !names.includes("answer_blocked_task"));
  await reader.close();
});

test("reads return the publication, the calendar and a shortened run trace", async () => {
  const client = await connect(ownerKey);
  const publication = await call(client, "read_publication", { campaign_id: "demo", publication_id: id });
  assert.equal(publication.isError, false, publication.text);
  const item = publication.json();
  assert.deepEqual([item.id, item.revision, item.scheduleVersion, item.campaignId], [id, 2, 3, "demo"]);
  assert.equal(item.consolePath, `/approvals/demo/${id}`);

  const missing = await call(client, "read_publication", { campaign_id: "demo", publication_id: "b".repeat(32) });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /not found/);

  const calendar = await call(client, "read_publication_calendar", { start: "2035-01-01T00:00:00Z", end: "2035-01-08T00:00:00Z", campaign: "demo" });
  assert.equal(calendar.isError, false, calendar.text);
  assert.deepEqual(calendar.json().publications.map((entry: { id: string }) => entry.id), [id]);
  const query = new URLSearchParams(calls.findLast((entry) => entry.path?.startsWith("/workspace/calendar?"))!.path!.split("?")[1]);
  assert.deepEqual([query.get("start"), query.get("end"), query.get("campaign")], ["2035-01-01T00:00:00Z", "2035-01-08T00:00:00Z", "demo"]);
  // Without a range it reads this week, with a day either side, as the Calendar page does.
  assert.equal((await call(client, "read_publication_calendar", {})).isError, false);

  const run = (await call(client, "read_task_run", { board: "default", task_id: "t1", run: 3 })).json();
  assert.equal(run.steps[0].text.length, 1501);
  const full = (await call(client, "read_task_run", { board: "default", task_id: "t1", run: 3, full_steps: true })).json();
  assert.equal(full.steps[0].text.length, 5000);
  await client.close();
});

test("writes forward the reviewed revision with the key's owner as approver and answer with Console's copy", async () => {
  const client = await connect(ownerKey);
  const approved = await call(client, "approve_publication", {
    campaign_id: "demo", publication_id: id, revision: 2, schedule_version: 3, account_id: "acct",
  });
  assert.equal(approved.isError, false, approved.text);
  assert.equal(approved.json().message, "Publisher task saved.");
  assert.deepEqual(calls.at(-1), { method: "POST", path: `/workspace/campaigns/demo/publications/${id}/approve`,
    body: { revision: 2, schedule_version: 3, approver: ownerId, account_id: "acct" } });

  // Save and approve: the approval names the edit's own revision.
  const edited = await call(client, "edit_and_approve_publication", { campaign_id: "demo", publication_id: id, revision: 2, text: "New words" });
  assert.equal(edited.json().message, "Edit saved and approved. Publisher task saved.");
  const [edit, approve] = calls.slice(-2);
  assert.deepEqual(edit.body, { revision: 2, approver: ownerId, text: "New words" });
  assert.deepEqual(approve.body, { revision: 3, schedule_version: 3, approver: ownerId });

  const skipped = await call(client, "skip_publication", {
    campaign_id: "demo", publication_id: id, revision: 2, why: ["too_salesy"], note: "  Less hype  ", remake: true,
  });
  assert.equal(skipped.json().message, "Skipped. OMA makes a better one and sends it to you to approve.");
  assert.deepEqual(calls.at(-1)!.body, { revision: 2, approver: ownerId, skip: { why: ["too_salesy"], note: "Less hype", remake: true } });

  const answered = await call(client, "answer_blocked_task", { board: "default", task_id: "t1", block_event: 7, option: 1 });
  assert.equal(answered.json().message, "Sent. The task continues (In progress).");
  assert.deepEqual(calls.at(-1)!.body, { action: "choose", option: 1, author: "owner@example.test", blockEvent: 7 });
  await client.close();
});

test("planned posts are added, changed and removed, and a stale version keeps oma-agent's words", async () => {
  const client = await connect(ownerKey);
  const path = "/workspace/campaigns/demo/planned-posts";
  const given = { go_live_at: "2035-01-03T09:00:00+05:45", platform: "x", account: { id: "acct" }, topic: "Release notes" };
  const added = await call(client, "add_planned_post", { campaign_id: "demo", ...given });
  assert.equal(added.isError, false, added.text);
  assert.deepEqual([added.json().planned_post.id, added.json().planned_post.version], [plannedId, 1]);
  assert.deepEqual(calls.at(-1), { method: "POST", path, body: given });

  const planned = { campaign_id: "demo", planned_id: plannedId };
  const updated = await call(client, "update_planned_post", { ...planned, version: 1, topic: null, note: "Mention the new API" });
  assert.equal(updated.json().planned_post.version, 2);
  assert.deepEqual(calls.at(-1), { method: "POST", path: `${path}/${plannedId}/update`, body: { version: 1, topic: null, note: "Mention the new API" } });

  const removed = await call(client, "remove_planned_post", { ...planned, version: 2, reason: "Too early" });
  assert.deepEqual(removed.json(), { message: "Planned post removed.", planned_post: { id: plannedId, removed: true } });
  assert.deepEqual(calls.at(-1), { method: "POST", path: `${path}/${plannedId}/remove`, body: { version: 2, reason: "Too early" } });

  const stale = await call(client, "remove_planned_post", { ...planned, version: 9 });
  assert.equal(stale.isError, true);
  assert.match(stale.text, /Read it again before you change it/);
  const sent = calls.length;
  assert.match((await call(client, "update_planned_post", { ...planned, version: 2 })).text, /at least one field/);
  assert.match((await call(client, "add_planned_post", { campaign_id: "demo", platform: "x", go_live_at: "Friday" })).text, /valid time/);
  assert.equal(calls.length, sent, "an invalid change never reaches oma-agent");
  await client.close();
});

test("directory listing accounts: the password is never returned or taken over MCP", async () => {
  const reader = await connect(readKey);
  const read = await call(reader, "read_listing_account", { campaign_id: "demo", publication_id: id });
  assert.equal(read.isError, false, read.text);
  assert.doesNotMatch(read.text, /directory-secret/);
  assert.equal(read.json().account.email, "listing@example.test");
  assert.match(read.json().account.password, /Console/);
  await reader.close();

  const client = await connect(ownerKey);
  calls.length = 0;
  const asked = await call(client, "answer_listing_account", { campaign_id: "demo", publication_id: id, revision: 2, password: "typed-secret" });
  assert.equal(asked.json().status, "needs_owner", asked.text);
  assert.ok(!calls.some(({ method }) => method === "POST"));
  assert.equal((await submitSecretRequest(ownerId, asked.json().request_id, { password: "owner-secret" })).error, undefined);
  assert.deepEqual(calls.at(-1), { method: "POST", path: `/workspace/campaigns/demo/publications/${id}/account`,
    body: { revision: 2, approver: ownerId, password: "owner-secret" } });
  assert.doesNotMatch(JSON.stringify(calls), /typed-secret/);
  assert.match((await call(client, "answer_listing_account", { campaign_id: "demo", publication_id: id, revision: 9 })).text, /changed/);
  const reset = await call(client, "answer_listing_account", { campaign_id: "demo", publication_id: id, revision: 2, reset: true });
  assert.equal(reset.isError, false, reset.text);
  assert.deepEqual(calls.at(-1), { method: "POST", path: `/workspace/campaigns/demo/publications/${id}/account`,
    body: { revision: 2, approver: ownerId, reset: true } });
  await client.close();
});

test("refusals keep oma-agent's words and code; Console's own checks and agent setup still apply", async () => {
  const client = await connect(ownerKey);
  const stale = await call(client, "approve_publication", { campaign_id: "demo", publication_id: id, revision: 5 });
  assert.equal(stale.isError, true);
  assert.match(stale.text, /This publication changed\. Review the new revision\./);
  assert.match(stale.text, /stale_revision/);

  const before = calls.length;
  const neither = await call(client, "answer_blocked_task", { board: "default", task_id: "t1", block_event: 7 });
  assert.match(neither.text, /Pick an answer, or write instructions/);
  const down = await call(client, "answer_blocked_task", { board: "default", task_id: "t1", block_event: 99, instructions: "Use blue" });
  assert.equal(down.isError, true);
  assert.match(down.text, /Couldn’t confirm the task update/);
  assert.equal(calls.length, before + 1, "an invalid answer never reaches oma-agent");

  const invalid = await call(client, "approve_publication", { campaign_id: "demo", publication_id: "not-an-id", revision: 2 });
  assert.equal(invalid.isError, true);


  // Before agent setup, Console sends the owner to /agent-setup; the tool says so instead and sends nothing.
  getDb().prepare("UPDATE users SET agent_setup_complete = 0 WHERE id = ?").run(ownerId);
  const sent = calls.length;
  const blocked = await call(client, "approve_publication", { campaign_id: "demo", publication_id: id, revision: 2 });
  getDb().prepare("UPDATE users SET agent_setup_complete = 1 WHERE id = ?").run(ownerId);
  assert.equal(blocked.isError, true);
  assert.match(blocked.text, /agent setup/);
  assert.equal(calls.length, sent);
  await client.close();
});
