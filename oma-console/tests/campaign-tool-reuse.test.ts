import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { anotherAccount, askedTools, connectParam, reuseChoices, toolStep, usedIn, type ToolStep } from "../lib/campaign-tools-view";
import { campaignToolsPath } from "../lib/console-links";
import { addCampaignToolWithConnection, readCampaignToolConnections, type CampaignToolConnections, type ToolIntegration } from "../lib/server/agent-workspace";

const revision = "a".repeat(64);
const endpoint = "workspace_" + "b".repeat(32);
const wordpress: ToolIntegration = {
  id: "wordpress", name: "WordPress", local: true, composio: "wordpress_com", binding: null, explicit: false,
  deployments: [], local_status: "missing", external_endpoints: [{ id: endpoint, name: "Acme blog" }], applied: true,
};
// WordPress runs through an External MCP in Search Content; GitHub is signed in to Composio and used in Technical SEO.
const status: CampaignToolConnections = {
  configured: true, connections: { wordpress_com: false, github: true }, revision, integrations: [wordpress],
  elsewhere: [
    { id: "wordpress", name: "WordPress", composio: "wordpress_com", connections: [
      { binding: { source: "external-mcp", endpoint_id: endpoint }, account: "Acme blog", used_in: ["Search Content"], working: true },
      { binding: { source: "composio" }, account: null, used_in: ["Old Blog"], working: false },
    ] },
    { id: "github", name: "GitHub", composio: "github", connections: [
      { binding: { source: "composio" }, account: "surajbeston", used_in: ["Technical SEO", "OMA"], working: true },
    ] },
  ],
};

test("a tool connected elsewhere is offered by its account and where it is used, only while it works", () => {
  assert.equal(usedIn(["Search Content"]), "used in Search Content");
  assert.equal(usedIn(["OMA"]), "used by OMA");
  assert.equal(usedIn(["Search Content", "Technical SEO", "OMA"]), "used in Search Content and Technical SEO and by OMA");

  assert.deepEqual(reuseChoices(status, "wordpress"), [{
    binding: { source: "external-mcp", endpoint_id: endpoint }, button: "Use Acme blog",
    label: "Use Acme blog (used in Search Content)", note: "WordPress · Acme blog is connected and used in Search Content.",
  }]);
  assert.equal(reuseChoices(status, "github")[0].label, "Use surajbeston (used in Technical SEO and by OMA)");
  // The campaign already uses that connection, or nothing elsewhere has the tool: nothing to offer.
  assert.deepEqual(reuseChoices(status, "wordpress", { source: "external-mcp", endpoint_id: endpoint }), []);
  assert.deepEqual(reuseChoices(status, "notion"), []);
  assert.deepEqual(reuseChoices({ elsewhere: undefined }, "github"), []);
  // An account without a name is offered by the tool's name.
  const managed = { ...status, elsewhere: [{ id: "wordpress", name: "WordPress", composio: null, connections: [{ binding: {
    source: "oma-managed", instance_id: "inst_0123456789ab", app_id: "wordpress", deployment_id: "site-1" } as const,
  account: null, used_in: ["OMA"], working: true }] }] };
  assert.equal(reuseChoices(managed, "wordpress")[0].label, "Use that WordPress (used by OMA)");
});

test("connect another account is the row's own way, unless it only saves the same connection again", () => {
  const choices = reuseChoices(status, "wordpress");
  // WordPress isn't signed in to Composio: another account is Composio's sign-in.
  const signIn = toolStep(wordpress, status, "demo", "connect");
  assert.equal(signIn.composio, true);
  assert.equal(anotherAccount(signIn, choices), signIn);
  // GitHub is signed in to Composio: reusing it brings the choice among its accounts, so its step is the reuse choice itself.
  const github: ToolIntegration = { ...wordpress, id: "github", name: "GitHub", local: false, composio: "github" };
  const signedIn = toolStep(github, status, "demo", "connect");
  assert.deepEqual(signedIn.binding, { source: "composio" });
  assert.equal(anotherAccount(signedIn, reuseChoices(status, "github")), undefined);
  const check: ToolStep = { note: "Starting.", label: "Check again", check: true };
  assert.equal(anotherAccount(check, choices), undefined);
  assert.equal(anotherAccount(signIn, []), undefined);
  const install: ToolStep = { note: "Install.", label: "Install WordPress", href: "/apps?app=wordpress" };
  assert.equal(anotherAccount(install, choices), install);
});

test("a card's Tools link names the tools it waits for, and Tools offers the ones the campaign lacks", () => {
  assert.equal(campaignToolsPath("demo", ["github", "wordpress"]), "/campaigns/demo?view=tools&connect=github%2Cwordpress");
  assert.equal(campaignToolsPath("demo"), "/campaigns/demo?view=tools");
  assert.deepEqual(connectParam("github, wordpress,../x,,GitHub"), ["github", "wordpress"]);
  assert.deepEqual(connectParam(null), []);
  // WordPress has its own row; GitHub isn't added yet; Notion isn't connected anywhere, so the picker adds it.
  const asked = askedTools(status, ["wordpress", "github", "notion", "github"]);
  assert.deepEqual(asked.map(({ id, name, composioReuse }) => ({ id, name, composioReuse })),
    [{ id: "github", name: "GitHub", composioReuse: true }]);
  assert.equal(asked[0].choices[0].button, "Use surajbeston");
});

function withActions(t: import("node:test").TestContext, actions: Record<string, unknown>) {
  const require = createRequire(import.meta.url);
  const actionsPath = require.resolve("../app/actions/workspace.ts");
  const paths = ["../components/campaign-integration-row.tsx", "../components/campaign-tools.tsx"].map((path) => require.resolve(path));
  const original = require.cache[actionsPath];
  const mocked = new Module(actionsPath);
  mocked.exports = actions;
  mocked.loaded = true;
  require.cache[actionsPath] = mocked;
  const css = require.extensions[".css"];
  require.extensions[".css"] = () => {};
  t.after(() => {
    if (original) require.cache[actionsPath] = original;
    else delete require.cache[actionsPath];
    if (css) require.extensions[".css"] = css;
    else delete require.extensions[".css"];
    for (const path of paths) delete require.cache[path];
  });
  return require;
}

test("a Tools row offers the connection used elsewhere beside connecting another account, and saves nothing by itself", (t) => {
  const fail = () => assert.fail("Rendering must not save or sign in");
  const require = withActions(t, { saveCampaignIntegrationConnectionAction: fail, composioSignInAction: fail,
    reuseCampaignToolAction: fail, updateCampaignToolAction: fail });
  const { CampaignIntegrationRow } = require("../components/campaign-integration-row.tsx") as typeof import("../components/campaign-integration-row");
  const html = renderToStaticMarkup(createElement(CampaignIntegrationRow, {
    row: wordpress, status, campaignId: "demo", revision, disabled: false, refresh() {} }));
  assert.match(html, /<span>WordPress · Acme blog is connected and used in Search Content\. <button[^>]*title="Sign in with WordPress">Connect another account<\/button>/);
  assert.match(html, /aria-label="Use Acme blog \(used in Search Content\)"[^>]*>Use Acme blog<\/button>/);
  assert.match(html, />Other ways to connect<\/button>/);
  // The row's own Connect button gives way to the choice.
  assert.doesNotMatch(html, />Connect<\/button>/);

  // Without a connection elsewhere the row is as before.
  const plain = renderToStaticMarkup(createElement(CampaignIntegrationRow, {
    row: wordpress, status: { ...status, elsewhere: undefined }, campaignId: "demo", revision, disabled: false, refresh() {} }));
  assert.doesNotMatch(plain, /Connect another account|Use Acme blog/);
  assert.match(plain, /title="Sign in with WordPress">Connect<\/button>/);
});

test("the workspace answer keeps the tools when a connection elsewhere has a shape this Console doesn't know", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oma-"));
  const socket = join(dir, "ws");
  const previous = process.env.OMA_WORKSPACE_SOCKET;
  let returned: unknown;
  const writes: { url?: string; body: unknown }[] = [];
  const answer = { refuse: 0 };
  const server = createServer(async (req, res) => {
    if (req.method === "GET") return void res.end(JSON.stringify(returned));
    let body = "";
    for await (const chunk of req) body += chunk;
    writes.push({ url: req.url, body: JSON.parse(body) });
    if (req.url?.endsWith("/integration-connection") && answer.refuse) {
      return void res.writeHead(answer.refuse).end(JSON.stringify({ message: "upstream detail" }));
    }
    res.end(JSON.stringify({ revision: (req.url?.endsWith("/integrations") ? "c" : "d").repeat(64) }));
  });
  t.after(async () => {
    if (previous === undefined) delete process.env.OMA_WORKSPACE_SOCKET;
    else process.env.OMA_WORKSPACE_SOCKET = previous;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(dir, { recursive: true, force: true });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(socket, resolve));
  process.env.OMA_WORKSPACE_SOCKET = socket;

  returned = { ...status, elsewhere: [{ id: "github", name: "GitHub", composio: "github", connections: [{
    binding: { source: "composio" }, account: "surajbeston", used_in: ["Technical SEO"], working: true, url: "https://secret" }] }] };
  const read = await readCampaignToolConnections("demo");
  assert.deepEqual(read.elsewhere?.[0].connections, [
    { binding: { source: "composio" }, account: "surajbeston", used_in: ["Technical SEO"], working: true }]);
  returned = { ...status, elsewhere: [{ id: "github", name: "GitHub", connections: [{ binding: { source: "future" } }] }] };
  const unknown = await readCampaignToolConnections("demo");
  assert.equal(unknown.elsewhere, undefined);
  assert.deepEqual(unknown.integrations?.map(({ id }) => id), ["wordpress"]);

  // Reusing adds the tool, then saves the chosen connection against the revision the add returned.
  assert.deepEqual(await addCampaignToolWithConnection("demo", {
    revision, integration_id: "github", binding: { source: "composio" } }), { staged: true });
  assert.deepEqual(writes.splice(0), [
    { url: "/workspace/campaigns/demo/integrations", body: { revision, integration_id: "github", action: "add" } },
    { url: "/workspace/campaigns/demo/integration-connection",
      body: { revision: "c".repeat(64), integration_id: "github", binding: { source: "composio" } } },
  ]);
  answer.refuse = 422;
  await assert.rejects(addCampaignToolWithConnection("demo", { revision, integration_id: "github", binding: { source: "composio" } }),
    { status: 422, message: "The tool was added, but this connection wasn’t saved: Couldn’t verify the selected connection. Check its setup and status, then retry." });
  await assert.rejects(addCampaignToolWithConnection("demo", { revision, integration_id: "github", binding: null }), { status: 422 });
});
