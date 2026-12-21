/** The onboarding area's MCP tools: their schemas, the setup guards, and what reaches oma-agent, with its errors. */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";

import { z } from "zod";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import type { ConsoleTool, ToolContext } from "../lib/server/mcp/registry";

const require = createRequire(import.meta.url);
const directory = mkdtempSync(join(tmpdir(), "oma-mcp-onboarding-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
process.env.OMA_WORKSPACE_SOCKET = join(directory, "workspace.sock");
delete process.env.OMA_WORKSPACE_URL;

// `lib/server/agent-setup` is marked server-only; outside Next.js the marker would throw.
const serverOnly = require.resolve("server-only");
const marker = new Module(serverOnly);
marker.exports = {};
marker.loaded = true;
require.cache[serverOnly] = marker;

const { area } = require("../lib/server/mcp/tools/onboarding") as typeof import("../lib/server/mcp/tools/onboarding");
const { McpToolError } = require("../lib/server/mcp/registry") as typeof import("../lib/server/mcp/registry");
const { completeAgentSetup } = require("../lib/server/agent-setup") as typeof import("../lib/server/agent-setup");

type Seen = { method?: string; url?: string; type?: string; body: Buffer };
const seen: Seen[] = [];
let reply: (request: Seen) => { status?: number; body: object } = () => ({ status: 404, body: { message: "Not found" } });

const agent = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  const entry = { method: request.method, url: request.url, type: request.headers["content-type"], body: Buffer.concat(chunks) };
  seen.push(entry);
  const { status = 200, body } = reply(entry);
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
});

let user = { id: "", email: "owner@example.test" };

before(async () => {
  await new Promise<void>((resolve, reject) => agent.once("error", reject).listen(process.env.OMA_WORKSPACE_SOCKET, resolve));
  user = { id: (await registerUser({ email: user.email, password: "Test-Passw0rd!" })).id, email: user.email };
});

beforeEach(() => {
  seen.length = 0;
  reply = () => ({ status: 404, body: { message: "Not found" } });
  getDb().prepare("UPDATE users SET agent_setup_complete = 0, onboarding_state = NULL WHERE id = ?").run(user.id);
});

after(async () => {
  await new Promise<void>((resolve) => agent.close(() => resolve()));
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

function tool(name: string): ConsoleTool {
  const found = area.tools.find((item) => item.name === name);
  assert.ok(found, name);
  return found;
}

const context = (): ToolContext => ({
  principal: { user, scopes: ["oma:read", "oma:write"] } as unknown as ToolContext["principal"],
  user, signal: new AbortController().signal,
});

/** Parse `input` as the MCP server does, then run the tool. */
function call(name: string, input: Record<string, unknown> = {}) {
  const item = tool(name);
  return item.run(z.object(item.input).parse(input) as never, context());
}

function saveProject(state: object) {
  getDb().prepare("UPDATE users SET onboarding_state = ? WHERE id = ?").run(JSON.stringify(state), user.id);
}

const linked = {
  kind: "project-setup", setup: { status: "done", websiteUrl: "https://example.com/", githubUrl: null }, agent: null,
  delivery: { turnId: randomUUID(), boardStarted: true },
};
const json = (request: Seen) => JSON.parse(request.body.toString("utf8"));

test("every onboarding tool describes its input and names its Console entry points", () => {
  assert.equal(new Set(area.tools.map(({ name }) => name)).size, area.tools.length);
  for (const item of area.tools) {
    assert.match(item.name, /^[a-z][a-z0-9_]{2,63}$/);
    assert.ok(item.covers.length > 0, item.name);
    for (const [field, schema] of Object.entries(item.input)) assert.ok((schema as z.ZodType).description, `${item.name}.${field}`);
  }
  assert.equal(tool("read_onboarding_progress").access, "read");
  assert.equal(tool("confirm_onboarding_plan").destructive, true);
  const image = z.object(tool("read_onboarding_post_image").input);
  assert.equal(image.safeParse({ platform: "x", post: "abc", file: "../secret" }).success, false);
  assert.equal(image.safeParse({ platform: "x", post: "abc", file: "media-1.png" }).success, true);
  const upload = z.object(tool("upload_onboarding_file").input);
  assert.equal(upload.safeParse({ name: "a.txt", contentBase64: "not base64!" }).success, false);
  for (const id of Object.keys(area.excluded ?? {})) assert.ok((area.excluded?.[id]?.length ?? 0) >= 10, id);
});

test("before agent setup, status points at agent setup and setup writes are refused", async () => {
  reply = () => ({ status: 503, body: { message: "Workspace unavailable" } });
  const status = await call("read_onboarding_status") as Record<string, unknown>;
  assert.equal(status.needsAgentSetup, true);
  assert.equal(status.next, "/agent-setup");
  assert.equal(status.projectSetup, "not_started");
  assert.equal(status.agentModels, null);
  await assert.rejects(call("start_project_setup", { projectLink: "example.com" }), (error) => {
    assert.ok(error instanceof McpToolError);
    assert.match(error.message, /save_agent_model/);
    assert.deepEqual(error.details, { next: "/agent-setup" });
    return true;
  });
  assert.equal(seen.filter(({ url }) => url?.startsWith("/workspace/onboarding")).length, 0);
});

test("start_project_setup rejects what the Console form rejects, with its copy", async () => {
  completeAgentSetup(user.id);
  await assert.rejects(call("start_project_setup", {}), /Add your website or GitHub link/);
  await assert.rejects(call("start_project_setup", { projectLink: "not a" }), /Tell us a little more/);
  await assert.rejects(call("start_project_setup", { projectLink: "github.com/" }), /web address|GitHub repository/);
  assert.equal(seen.length, 0);
});

test("skip_project_setup saves the skip and says Campaigns is next", async () => {
  completeAgentSetup(user.id);
  assert.deepEqual(await call("skip_project_setup"), { skipped: true, next: "/campaigns" });
  const status = await call("read_onboarding_status") as Record<string, unknown>;
  assert.equal(status.projectSetup, "skipped");
  assert.equal(status.next, "/campaigns");
});

test("plan tools need a project link first", async () => {
  completeAgentSetup(user.id);
  await assert.rejects(call("confirm_onboarding_plan"), /Add your project link first/);
  await assert.rejects(call("read_onboarding_progress"), /Project setup hasn’t started/);
  await assert.rejects(call("read_onboarding_report", { step: "brand" }), /This report was not found/);
});

test("confirm_onboarding_plan sends the campaigns to leave out and maps the agent's refusal", async () => {
  completeAgentSetup(user.id);
  saveProject(linked);
  reply = () => ({ body: {
    state: "ready", cards: [], campaignIds: ["launch-week"], confirmed: true, provisioningComplete: false,
    provisioningFailed: false, startCampaigns: false,
  } });
  assert.deepEqual(await call("confirm_onboarding_plan", { leaveOut: ["search", "search"] }), { confirmed: true, next: "/home" });
  assert.equal(seen[0]?.url, "/workspace/onboarding/confirm");
  assert.equal(seen[0]?.method, "POST");
  assert.deepEqual(json(seen[0]!), { startCampaigns: false, leaveOut: ["search"] });

  await assert.rejects(call("confirm_onboarding_plan", { leaveOut: ["../bad"] }), /Reload and try again/);
  reply = () => ({ status: 409, body: { message: "The plan is still being revised." } });
  await assert.rejects(call("confirm_onboarding_plan"), (error) => {
    assert.ok(error instanceof McpToolError);
    assert.equal(error.message, "The plan is still being revised.");
    assert.deepEqual(error.details, { status: 409 });
    return true;
  });
});

test("plan changes and steering forward the words, and an idle revision says so", async () => {
  completeAgentSetup(user.id);
  saveProject(linked);
  reply = () => ({ body: { ok: true } });
  assert.deepEqual(await call("request_onboarding_plan_changes", { changes: "  Drop TikTok.  " }), { sent: "Drop TikTok." });
  assert.equal(seen[0]?.url, "/workspace/onboarding/changes");
  assert.deepEqual(json(seen[0]!), { text: "Drop TikTok." });
  await assert.rejects(call("request_onboarding_plan_changes", {}), /Say what you’d like to change/);
  await assert.rejects(call("request_onboarding_plan_changes", {
    files: [{ name: "a.pdf", type: "application/pdf", size: 3, path: "/etc/passwd" }],
  }), /Attach them again/);

  reply = () => ({ status: 409, body: { message: "No revision is running." } });
  await assert.rejects(call("steer_onboarding_plan_revision", { text: "Keep LinkedIn." }), (error) => {
    assert.ok(error instanceof McpToolError);
    assert.deepEqual(error.details, { status: 409, idle: true });
    return true;
  });
  await assert.rejects(call("steer_onboarding_plan_revision", {}), /Say how the revision should change/);
});

test("read_onboarding_report reports an unavailable workspace as the route does (503)", async () => {
  completeAgentSetup(user.id);
  saveProject(linked);
  reply = () => ({ status: 503, body: { message: "Workspace unavailable" } });
  await assert.rejects(call("read_onboarding_report", { step: "playbook" }), (error) => {
    assert.ok(error instanceof McpToolError);
    assert.deepEqual(error.details, { status: 503 });
    return true;
  });
});

test("read_onboarding_post_image gives metadata, and base64 only when asked and small", async () => {
  reply = () => ({ body: { mediaType: "image/png", content: Buffer.from("png-bytes").toString("base64") } });
  const meta = await call("read_onboarding_post_image", { platform: "x", post: "p1", file: "media-0.png" }) as Record<string, unknown>;
  assert.equal(seen[0]?.url, "/workspace/onboarding/posts/x/p1/media-0.png");
  assert.deepEqual(meta, { mediaType: "image/png", bytes: 9, path: "/api/onboarding/media/x/p1/media-0.png" });
  const full = await call("read_onboarding_post_image", { platform: "x", post: "p1", file: "media-0.png", includeContent: true });
  assert.equal((full as { contentBase64: string }).contentBase64, Buffer.from("png-bytes").toString("base64"));
  reply = () => ({ status: 404, body: { message: "Gone" } });
  await assert.rejects(call("read_onboarding_post_image", { platform: "x", post: "p1", file: "media-0.png" }), /not found/);
});

test("onboarding files go to the agent as the upload routes send them", async () => {
  await assert.rejects(call("upload_onboarding_file", { name: "a.txt", contentBase64: "aGk=" }), /Connect oma-agent/);
  completeAgentSetup(user.id);
  const id = "0123456789abcdef";
  reply = () => ({ body: { id, path: `/home/oma/oma/uploads/onboarding/${id}/a.txt`, name: "a.txt", size: 2, type: "text/plain" } });
  const saved = await call("upload_onboarding_file", { name: "a.txt", type: "text/plain", contentBase64: "aGk=" });
  assert.equal(seen[0]?.url, "/workspace/onboarding/files");
  assert.deepEqual(json(seen[0]!), { name: "a.txt", type: "text/plain", content: "aGk=" });
  assert.equal((saved as { id: string }).id, id);

  reply = () => ({ body: { path: "/x", name: "a.txt", size: 2, type: "" } });
  await assert.rejects(call("upload_onboarding_file", { name: "a.txt", contentBase64: "aGk=" }), /didn’t confirm the saved file/);

  seen.length = 0;
  reply = () => ({ body: { id, received: 0 } });
  assert.deepEqual(await call("start_onboarding_file_upload", { name: "big.mov", type: "video/quicktime", size: 20_000_000 }), { id, received: 0 });
  assert.deepEqual(json(seen[0]!), { name: "big.mov", type: "video/quicktime", size: 20_000_000 });
  await assert.rejects(call("start_onboarding_file_upload", { name: "huge", size: 2 * 1024 ** 3 }), /up to 1 GB/);

  seen.length = 0;
  reply = () => ({ body: { id, received: 6 } });
  assert.deepEqual(await call("upload_onboarding_file_part", { id, offset: 4, contentBase64: Buffer.from("parts!").toString("base64") }),
    { id, received: 6 });
  assert.equal(seen[0]?.url, `/workspace/onboarding/files/uploads/${id}?offset=4`);
  assert.equal(seen[0]?.method, "PUT");
  assert.equal(seen[0]?.body.toString(), "parts!");
});

test("the agent onboarding backup's skip closes it", async () => {
  completeAgentSetup(user.id);
  assert.deepEqual(await call("read_legacy_onboarding"), { history: [], step: { status: "intro" } });
  assert.deepEqual(await call("skip_legacy_onboarding"), { skipped: true, next: "/campaigns" });
  assert.deepEqual(await call("read_legacy_onboarding"), { history: [], step: { status: "closed" } });
  await assert.rejects(call("answer_legacy_onboarding_question", { id: "q", generation: 0, answer: "Yes" }), /setup question has closed/);
});
