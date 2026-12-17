/** The Instructions tab: the owner's standing instructions, saved through the workspace and applied by the team lead. */

import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { instructionsStatus } from "../lib/campaign-instructions";
import { readCampaignInstructions, saveCampaignInstructions, type CampaignInstructions } from "../lib/server/agent-workspace";

const revision = "a".repeat(64);
const next = "b".repeat(64);
const saved: CampaignInstructions = {
  text: "Never mention pricing.", revision, applied: null, pending: true,
  card: { id: "t_1", status: "todo" }, started: true, maxLength: 8000,
};

test("the status follows what the team lead applied and its card", () => {
  assert.equal(instructionsStatus({ ...saved, text: "", applied: null, card: null }), null);
  assert.equal(instructionsStatus(saved)?.label, "Waiting for the team lead");
  assert.equal(instructionsStatus({ ...saved, card: { status: "running" } })?.label, "Applying");
  assert.equal(instructionsStatus({ ...saved, applied: { revision } })?.label, "Applied");
  // Text cleared after it was applied: the team lead still has to take it out of the SOULs.
  assert.equal(instructionsStatus({ ...saved, text: "", revision: next, applied: { revision } })?.label, "Waiting for the team lead");
  assert.match(instructionsStatus({ ...saved, card: null, started: false })?.note ?? "", /when the campaign starts/);
});

test("reads and saves the instructions with their revision, passing conflicts through", async (t) => {
  const requests: [string | undefined, string | undefined, unknown][] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: saved };
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    requests.push([req.method, req.url, body ? JSON.parse(body) : undefined]);
    res.writeHead(reply.status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(reply.body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const previous = { url: process.env.OMA_WORKSPACE_URL, key: process.env.OMA_WORKSPACE_API_KEY };
  t.after(() => {
    server.close();
    if (previous.url === undefined) delete process.env.OMA_WORKSPACE_URL; else process.env.OMA_WORKSPACE_URL = previous.url;
    if (previous.key === undefined) delete process.env.OMA_WORKSPACE_API_KEY; else process.env.OMA_WORKSPACE_API_KEY = previous.key;
  });
  process.env.OMA_WORKSPACE_URL = `http://127.0.0.1:${address.port}`;
  process.env.OMA_WORKSPACE_API_KEY = "c".repeat(64);

  assert.deepEqual(await readCampaignInstructions("demo"), saved);
  assert.deepEqual(await saveCampaignInstructions("demo", { revision, text: "Post weekly." }), saved);
  assert.deepEqual(requests, [
    ["GET", "/workspace/campaigns/demo/instructions", undefined],
    ["PUT", "/workspace/campaigns/demo/instructions", { revision, text: "Post weekly." }],
  ]);

  // Nothing reaches the agent without a revision, past the limit, or for a bad campaign ID.
  await assert.rejects(saveCampaignInstructions("demo", { text: "x" }), { status: 422 });
  await assert.rejects(saveCampaignInstructions("demo", { revision, text: "x".repeat(8001) }), { status: 422 });
  await assert.rejects(saveCampaignInstructions("../x", { revision, text: "x" }), { status: 422 });
  assert.equal(requests.length, 2);

  reply = { status: 409, body: { message: "The instructions changed since you opened them. Reload them and try again." } };
  await assert.rejects(saveCampaignInstructions("demo", { revision, text: "x" }), { status: 409, message: /changed since you opened them/ });
  reply = { status: 404, body: { message: "Unknown workspace request." } };
  await assert.rejects(readCampaignInstructions("demo"), { status: 404, message: /Update oma-agent/ });
  reply = { status: 200, body: { ...saved, revision: "not-a-revision" } };
  await assert.rejects(readCampaignInstructions("demo"), { status: 502 });
});

test("the tab shows the text, its limit, where it stands and that secrets don't belong there", (t) => {
  const require = createRequire(import.meta.url);
  const actionsPath = require.resolve("../app/actions/workspace.ts");
  const componentPath = require.resolve("../components/campaign-instructions.tsx");
  const original = require.cache[actionsPath];
  const actions = new Module(actionsPath);
  actions.exports = { saveCampaignInstructionsAction: () => { assert.fail("Rendering must not save"); } };
  actions.loaded = true;
  require.cache[actionsPath] = actions;
  t.after(() => {
    if (original) require.cache[actionsPath] = original;
    else delete require.cache[actionsPath];
    delete require.cache[componentPath];
  });
  const { CampaignInstructions } = require(componentPath) as typeof import("../components/campaign-instructions");

  const html = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", instructions: saved }));
  assert.match(html, /<textarea[^>]*name="text"[^>]*>Never mention pricing\.<\/textarea>/);
  assert.match(html, new RegExp(`<input type="hidden" name="revision" value="${revision}"/>`));
  assert.match(html, /22 \/ 8,000 characters/);
  assert.match(html, /Waiting for the team lead/);
  assert.match(html, /Don’t put passwords, API keys or other secrets here/);

  const applied = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", instructions: {
    ...saved, pending: false, applied: { revision, at: "2026-12-17T10:00:00+00:00", summary: "Writer: no pricing." } } }));
  assert.match(applied, /data-state="connected"><i aria-hidden="true"><\/i>Applied/);
  assert.match(applied, /Last applied: Writer: no pricing\./);

  const failed = renderToStaticMarkup(createElement(CampaignInstructions, { campaignId: "demo", error: "Update oma-agent to write campaign instructions." }));
  assert.match(failed, /role="alert">Update oma-agent to write campaign instructions\./);
});
