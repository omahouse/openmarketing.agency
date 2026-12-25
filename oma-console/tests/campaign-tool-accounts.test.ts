/** Which account of an app a campaign works on: the owner sees its name, and switches when several are signed in. */

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { accountInUse, anotherAccount, choosesAccount, reuseChoices, toolAccounts, toolConnected, toolState, toolStep, toolVia } from "../lib/campaign-tools-view";
import {
  readCampaignToolConnections, requestComposioSignIn, saveCampaignConfiguration, saveCampaignIntegrationConnection,
  type CampaignToolConnections, type ToolIntegration,
} from "../lib/server/agent-workspace";

const revision = "a".repeat(64);
const studio = { id: "instagram_blue-fox", name: "acme.studio" };
const ines = { id: "instagram_red-owl", name: "ines.d" };
const row = (more: Partial<ToolIntegration> = {}): ToolIntegration => ({
  id: "instagram", name: "Instagram", composio: "instagram", local: false, binding: { source: "composio" }, deployments: [],
  local_status: "unsupported", external_endpoints: [], applied: true, accounts: [studio, ines], ...more,
});
const chosen = (account: string, more: Partial<ToolIntegration> = {}) => row({ binding: { source: "composio", account }, ...more });
const status: CampaignToolConnections = { configured: true, connections: { instagram: true }, revision };

test("a connected tool says which account it works on", () => {
  assert.equal(toolVia(row({ accounts: [studio] }), status), "@acme.studio · through Composio");
  assert.equal(toolVia(chosen(ines.id), status), "@ines.d · through Composio");
  assert.equal(toolVia(row(), status), "2 accounts signed in · the agents pick one");
  // An app that doesn't name its account, and an agent from before it sent any.
  for (const accounts of [[{ ...studio, name: null }], [], undefined]) {
    assert.equal(toolVia(row({ accounts }), status), "Connected through Composio");
  }
  // Before the campaign's own plan is written nothing is saved on it, and the account still shows.
  assert.equal(toolVia(row({ binding: null, accounts: [studio] }), { ...status, early: true }), "@acme.studio · through Composio");
  // A tool on the owner's own server doesn't work on the account that is signed in as well.
  assert.equal(accountInUse(row({ accounts: [studio], binding: { source: "external-mcp", endpoint_id: "own" } })), undefined);
});

test("every account to choose has a name of its own", () => {
  const labels = (accounts: ToolIntegration["accounts"]) => toolAccounts({ id: "google-search-console", accounts }).map(({ label }) => label);
  assert.deepEqual(toolAccounts(row()), [{ ...studio, label: "@acme.studio" }, { ...ines, label: "@ines.d" }]);
  assert.equal(toolAccounts(row({ accounts: [{ ...studio, name: "Acme Studio" }] }))[0].label, "Acme Studio", "a name isn't a handle");
  assert.deepEqual(labels([{ ...studio, name: "Acme" }, { ...ines, name: "Acme" }]), ["Acme · blue-fox", "Acme · red-owl"]);
  assert.deepEqual(labels([{ ...studio, name: null }, ines, { id: "google_search_console_new-elk", name: null }, { id: "plain", name: null }]),
    ["Account · blue-fox", "ines.d", "Account · new-elk", "Account · plain"]);
  assert.deepEqual(labels(undefined), []);
});

test("the owner chooses only when there is more than one account to work on", () => {
  assert.equal(choosesAccount(row()), true);
  assert.equal(choosesAccount(chosen(ines.id)), true);
  for (const one of [row({ accounts: [studio] }), row({ accounts: undefined }), row({ binding: null }),
    row({ binding: { source: "external-mcp", endpoint_id: "own" } })]) assert.equal(choosesAccount(one), false);
});

test("a chosen account that signed out needs attention, and another one can take over", () => {
  const gone = chosen("instagram_gone-bat", { accounts: [ines], account_missing: true });
  assert.equal(toolConnected(gone, status), false);
  assert.equal(toolState(gone, status), "attention");
  assert.equal(choosesAccount(gone), true, "one account is enough to choose from");
  assert.deepEqual(toolStep(gone, status, "demo", "connect"), {
    note: "The Instagram account this campaign uses isn’t signed in any more. Choose another one, or sign in again.",
    label: "Sign in with Instagram", composio: true,
  });
  const none = { ...gone, accounts: [] };
  assert.match(toolStep(none, { ...status, connections: { instagram: false } }, "demo", "connect").note, /any more\. Sign in again\.$/);
  assert.equal(choosesAccount(none), false);
  // Composio Instant pays for a tool without an account; it never stands in for the one the owner chose.
  assert.equal(toolConnected({ ...none, composio_instant: true }, status), false);
  assert.equal(toolStep({ ...none, composio_instant: true }, status, "demo", "connect").composio, true);
});

test("reusing an account from another campaign brings that very account, and Composio isn't offered twice", () => {
  const binding = { source: "composio", account: ines.id } as const;
  const shared: CampaignToolConnections = { ...status, elsewhere: [{ id: "instagram", name: "Instagram", composio: "instagram", connections: [
    { binding, account: "ines.d", used_in: ["Founder Posts"], working: true }] }] };
  const unset = row({ binding: null });
  const [choice, ...more] = reuseChoices(shared, "instagram");
  assert.deepEqual([choice.binding, choice.button, more], [binding, "Use ines.d", []]);
  assert.equal(anotherAccount(toolStep(unset, shared, "demo", "connect"), [choice]), undefined);
});

function rowOf(t: import("node:test").TestContext) {
  const require = createRequire(import.meta.url);
  const paths = { actions: require.resolve("../app/actions/workspace.ts"), row: require.resolve("../components/campaign-integration-row.tsx") };
  const fail = () => assert.fail("Rendering must not save or sign in");
  const mocked = new Module(paths.actions);
  mocked.exports = { saveCampaignIntegrationConnectionAction: fail, composioSignInAction: fail, updateCampaignToolAction: fail };
  mocked.loaded = true;
  const original = require.cache[paths.actions], css = require.extensions[".css"];
  require.cache[paths.actions] = mocked;
  require.extensions[".css"] = () => {};
  t.after(() => {
    if (original) require.cache[paths.actions] = original;
    else delete require.cache[paths.actions];
    if (css) require.extensions[".css"] = css;
    else delete require.extensions[".css"];
    delete require.cache[paths.row];
  });
  const { CampaignIntegrationRow } = require(paths.row) as typeof import("../components/campaign-integration-row");
  return (item: ToolIntegration) => renderToStaticMarkup(createElement(CampaignIntegrationRow, {
    row: item, status, campaignId: "demo", revision, disabled: false, refresh() {},
  }));
}

/** What the account menu offers: whether each choice is the one in use, and its name. */
const menu = (html: string) => [...html.matchAll(/role="menuitemradio" aria-checked="(true|false)".*?<b>(.*?)<\/b>/g)].map(([, checked, name]) => [checked, name]);

test("a Tools row shows the account, or a menu to switch between several with the one in use checked", (t) => {
  const render = rowOf(t);
  const one = render(row({ accounts: [studio] }));
  assert.match(one, /<span>@acme\.studio · through Composio<\/span>/);
  assert.doesNotMatch(one, /role="menu"/);

  const several = render(chosen(ines.id));
  assert.match(several, /data-state="connected"/);
  assert.match(several, /aria-label="Instagram account: @ines\.d"/);
  assert.deepEqual(menu(several), [["false", "@acme.studio"], ["true", "@ines.d"], ["false", "Let agents choose"]]);
  assert.doesNotMatch(several, /through Composio/, "the button names the account, so the line doesn't say it again");
  const open = render(row());
  assert.match(open, /aria-label="Instagram account: 2 accounts"/, "nothing chosen yet");
  assert.deepEqual(menu(open), [["false", "@acme.studio"], ["false", "@ines.d"], ["true", "Let agents choose"]]);

  const gone = render(chosen("instagram_gone-bat", { accounts: [ines], account_missing: true }));
  assert.match(gone, />Needs attention</);
  assert.match(gone, /isn’t signed in any more\. Choose another one, or sign in again\./);
  assert.match(gone, /aria-label="Instagram account: Choose another"/);
  assert.deepEqual(menu(gone), [["false", "@ines.d"], ["false", "Let agents choose"]]);
  assert.match(gone, /title="Sign in with Instagram">Reconnect<\/button>/);
});

test("the agent's accounts reach the Console, and the owner's choice reaches the agent", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "oma-"));
  const socket = join(dir, "ws");
  const previous = process.env.OMA_WORKSPACE_SOCKET;
  const configuration = { revision, provider: "", modelId: "", baseUrl: "", hasModelKey: false };
  let integration: Record<string, unknown> = {};
  const writes: { url?: string; body: unknown }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.url === "/workspace") {
      return void res.end(JSON.stringify({ brands: [], playbooks: [], agents: [], skipped: 0, campaigns: [{
        id: "demo", name: "Demo", description: "", playbookId: "", version: "", orchestrator: "", agentIds: [], goals: [], plans: [], board: "", configuration }] }));
    }
    if (req.url?.endsWith("/tool-connections")) return void res.end(JSON.stringify({ ...status, integrations: [integration] }));
    writes.push({ url: req.url, body: JSON.parse(body) });
    res.end(JSON.stringify(req.url?.endsWith("/tool-sign-in") ? { url: "https://connect.composio.dev/link/x" } : configuration));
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
  const read = async () => (await readCampaignToolConnections("demo")).integrations?.[0];

  integration = { ...chosen(ines.id), accounts: [{ ...studio, title: "Acme", picture: "https://cdn.test/a.jpg", person: "7", token: "secret" }, { ...ines, picture: "http://cdn.test/i.jpg" }] };
  const known = await read();
  assert.equal(known?.accounts?.[1].picture, undefined, "only a safe link is shown");
  assert.deepEqual([known?.accounts?.map((account) => JSON.parse(JSON.stringify(account))), known?.binding], [[{ ...studio, title: "Acme", picture: "https://cdn.test/a.jpg" }, ines], { source: "composio", account: ines.id }]);
  // Accounts in a shape this Console doesn't know leave the names out, never the tool.
  integration = { ...row(), accounts: "odd" };
  assert.deepEqual([(await read())?.id, (await read())?.accounts], ["instagram", undefined]);

  const save = (binding: unknown) => saveCampaignIntegrationConnection("demo", { revision, integration_id: "instagram", binding });
  await save({ source: "composio", account: ines.id });
  await save({ source: "composio" });
  await assert.rejects(save({ source: "composio", account: "../x" }), { status: 422 });
  assert.deepEqual(writes.splice(0).map(({ body }) => (body as { binding: unknown }).binding), [{ source: "composio", account: ines.id }, { source: "composio" }]);

  // Signing in to one more account says so; signing in the first time stays the request older agents know.
  await requestComposioSignIn("demo", "instagram");
  await requestComposioSignIn("demo", "instagram", true);
  assert.deepEqual(writes.splice(0).map(({ body }) => body), [{ integration_id: "instagram" }, { integration_id: "instagram", another: true }]);

  integration = chosen("instagram_gone-bat", { accounts: [ines], account_missing: true });
  assert.match((await saveCampaignConfiguration("demo", { ...configuration, modelKey: "" }, true)).error ?? "",
    /^Instagram: The account this campaign uses isn’t signed in any more\. Choose another one in Tools/);
  assert.deepEqual(writes, [], "a blocked start changes nothing");
});
