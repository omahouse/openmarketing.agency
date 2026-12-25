/** OMA's MCP Apps widgets: tool `_meta.ui`, `ui://oma/*` resources, `structuredContent`, and self-contained widget pages. */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext, Script } from "node:vm";
import { after, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";

import { getDb } from "../lib/db";
import { registerUser } from "../lib/server/identity/users";
import {
  consoleOrigin, UI_EXTENSION, UI_MIME_TYPE, widgetHtml, widgetNames, widgetResourceMeta, widgetSource, widgetUri, type WidgetName,
} from "../lib/server/mcp/apps";
import { BASE_CSS, RUNTIME_JS } from "../lib/server/mcp/apps/runtime";
import { createMcpApiKey, setMcpServerEnabled } from "../lib/server/mcp/keys";
import { defineTool, withImages, type ConsoleTool } from "../lib/server/mcp/registry";
import { handleMcpRequest, structuredResult } from "../lib/server/mcp/server";
import { allTools } from "../lib/server/mcp/tools";

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-apps-test-"));
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
after(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

const fixture = { id: "abc", revision: 2, status: "pending_approval", content: { text: "Hello" } };
const tools: ConsoleTool[] = [
  defineTool({
    name: "read_widget_thing", title: "Read widget thing", description: "Reads a publication for the MCP Apps tests.", access: "read",
    input: { id: z.string() }, covers: [], app: "publication",
    run: async (input) => ({ ...fixture, id: input.id }),
  }),
  defineTool({
    name: "list_widget_things", title: "List widget things", description: "Lists things as an array for the MCP Apps tests.", access: "read",
    input: {}, covers: [], app: "campaigns",
    run: async () => [{ id: "one" }, { id: "two" }],
  }),
  defineTool({
    name: "picture_widget_thing", title: "Picture widget thing", description: "Returns a picture and a widget for the MCP Apps tests.",
    access: "read", input: {}, covers: [], app: "assets",
    run: async () => withImages({ name: "shot" }, ["data:image/png;base64,iVBORw0KGgo="]),
  }),
  defineTool({
    name: "plain_thing", title: "Plain thing", description: "A tool without a widget for the MCP Apps tests.", access: "read",
    input: {}, covers: [],
    run: async () => ({ plain: true }),
  }),
  defineTool({
    name: "refresh_helper", title: "Refresh helper", description: "An app-only helper tool for the MCP Apps tests.", access: "read",
    input: {}, covers: [], appVisibility: ["app"],
    run: async () => ({ refreshed: true }),
  }),
  defineTool({
    name: "approve_widget_thing", title: "Approve widget thing", description: "A write tool a widget calls in the MCP Apps tests.",
    access: "write", input: { id: z.string() }, covers: [], app: "tasks",
    run: async (input) => ({ message: "Approved.", id: input.id }),
  }),
] as ConsoleTool[];

async function connect(key: string) {
  const client = new Client({ name: "oma-apps-test", version: "1.0.0" },
    { capabilities: { extensions: { [UI_EXTENSION]: { mimeTypes: [UI_MIME_TYPE] } } } as never });
  const transport = new StreamableHTTPClientTransport(new URL("http://oma.test/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${key}` } },
    fetch: (url, init) => handleMcpRequest(new Request(url, init), tools),
  });
  await client.connect(transport);
  return client;
}

let ownerId = "";
async function key(scopes?: string[]) {
  if (!ownerId) {
    ownerId = (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
    setMcpServerEnabled(true);
  }
  return createMcpApiKey(ownerId, { name: `Apps ${Math.random()}`, ...(scopes && { scopes }) }).key;
}

type Ui = { ui?: { resourceUri?: string; visibility?: string[] } };

test("the server declares the MCP Apps extension and links widget tools to ui://oma resources", async () => {
  const client = await connect(await key());
  const capabilities = client.getServerCapabilities() as { extensions?: Record<string, { mimeTypes?: string[] }>; resources?: unknown };
  assert.deepEqual(capabilities.extensions?.[UI_EXTENSION], { mimeTypes: [UI_MIME_TYPE] });
  assert.ok(capabilities.resources);

  const listed = (await client.listTools()).tools;
  const meta = (name: string) => listed.find((tool) => tool.name === name)?._meta as Ui | undefined;
  assert.deepEqual(meta("read_widget_thing"), { ui: { resourceUri: "ui://oma/publication" } });
  assert.deepEqual(meta("list_widget_things"), { ui: { resourceUri: "ui://oma/campaigns" } });
  assert.deepEqual(meta("refresh_helper"), { ui: { visibility: ["app"] } });
  assert.equal(meta("plain_thing"), undefined);

  const resources = (await client.listResources()).resources;
  assert.deepEqual(resources.map((resource) => resource.uri).sort(),
    ["ui://oma/assets", "ui://oma/campaigns", "ui://oma/publication", "ui://oma/tasks"]);
  assert.ok(resources.every((resource) => resource.mimeType === UI_MIME_TYPE));

  const read = await client.readResource({ uri: "ui://oma/publication" });
  assert.equal(read.contents.length, 1);
  const [content] = read.contents as Array<{ uri: string; mimeType: string; text: string; _meta?: { ui?: { prefersBorder?: boolean; csp?: unknown } } }>;
  assert.equal(content.uri, "ui://oma/publication");
  assert.equal(content.mimeType, "text/html;profile=mcp-app");
  assert.match(content.text, /^<!doctype html>/);
  assert.match(content.text, /"canWrite":true/);
  assert.equal(content._meta?.ui?.prefersBorder, true);
  assert.equal(content._meta?.ui?.csp, undefined);
  await client.close();
});

test("widget tools also return structuredContent; other tools keep their text only", async () => {
  const client = await connect(await key());
  const one = await client.callTool({ name: "read_widget_thing", arguments: { id: "xyz" } });
  assert.deepEqual(one.structuredContent, { ...fixture, id: "xyz" });
  assert.deepEqual(JSON.parse((one.content as Array<{ text: string }>)[0].text), { ...fixture, id: "xyz" });

  const many = await client.callTool({ name: "list_widget_things", arguments: {} });
  assert.deepEqual(many.structuredContent, { items: [{ id: "one" }, { id: "two" }] });
  assert.deepEqual(JSON.parse((many.content as Array<{ text: string }>)[0].text), [{ id: "one" }, { id: "two" }]);

  const picture = await client.callTool({ name: "picture_widget_thing", arguments: {} });
  assert.deepEqual(picture.structuredContent, { name: "shot" });
  assert.deepEqual((picture.content as Array<{ type: string }>).map((item) => item.type), ["text", "image"]);

  const plain = await client.callTool({ name: "plain_thing", arguments: {} });
  assert.equal(plain.structuredContent, undefined);
  assert.deepEqual(plain.content, [{ type: "text", text: JSON.stringify({ plain: true }, null, 2) }]);
  await client.close();

  assert.deepEqual(structuredResult("done"), { value: "done" });
  assert.equal(structuredResult(undefined), undefined);
});

test("a read-only key gets widgets that know it can't write, and the widget's write call is refused", async () => {
  const client = await connect(await key(["oma:read"]));
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  assert.ok(!names.includes("approve_widget_thing"));
  // The tasks widget is only used by a write tool, so a read-only key isn't offered it.
  assert.ok(!(await client.listResources()).resources.some((resource) => resource.uri === "ui://oma/tasks"));
  const read = await client.readResource({ uri: "ui://oma/publication" });
  assert.match((read.contents[0] as { text: string }).text, /"canWrite":false/);
  const denied = await client.callTool({ name: "approve_widget_thing", arguments: { id: "x" } });
  assert.equal(denied.isError, true);
  // The widget runtime recognises this refusal and hides its write buttons.
  assert.match((denied.content as Array<{ text: string }>)[0].text, /tool [a-z0-9_]+ not found/i);
  await client.close();
});

test("widgets may load pictures from the Console's own address, and nothing else", () => {
  assert.equal(consoleOrigin({ OMA_APP_URL: "https://oma.example.com/some/path" }), "https://oma.example.com");
  assert.equal(consoleOrigin({ OMA_APP_URL: "javascript:alert(1)" }), undefined);
  assert.equal(consoleOrigin({}), undefined);
  assert.deepEqual(widgetResourceMeta("assets", { consoleOrigin: "https://oma.example.com" }).ui.csp,
    { connectDomains: [], resourceDomains: ["https://oma.example.com"], frameDomains: [], baseUriDomains: [] });
  assert.equal(widgetResourceMeta("assets", {}).ui.csp, undefined);
  assert.deepEqual(widgetResourceMeta("calendar", { consoleOrigin: "https://oma.example.com" }).ui.csp?.resourceDomains, ["https://oma.example.com"]);
  // Only the secret form may send anything, and only to Console.
  assert.deepEqual(widgetNames.filter((name) => widgetResourceMeta(name, { consoleOrigin: "https://oma.example.com" }).ui.csp?.connectDomains.length), ["secret"]);
  assert.deepEqual(widgetResourceMeta("secret", { consoleOrigin: "https://oma.example.com" }).ui.csp?.connectDomains, ["https://oma.example.com"]);
  const html = widgetHtml("assets", { canWrite: true, consoleOrigin: "https://oma.example.com</script><script>alert(1)//" });
  assert.ok(!html.includes("</script><script>alert(1)"));
});

const expected: Record<string, WidgetName> = {
  read_publication: "publication", list_approvals: "publication", read_reply_publication: "publication",
  list_campaigns: "campaigns", read_campaign_analytics: "analytics", read_campaign_progress: "analytics",
  read_publication_calendar: "calendar", list_kanban_tasks: "tasks", read_kanban_task: "tasks", list_asset_library: "assets",
  read_campaign_tools: "tool-connections", refresh_campaign_tools: "tool-connections",
  save_agent_model: "secret", request_agent_keys: "secret", save_channel_connection: "secret", register_external_mcp: "secret",
  add_mcp_integration: "secret", update_mcp_integration: "secret", save_app_settings: "secret", plan_app_change: "secret",
  save_campaign_settings: "secret", deploy_campaign: "secret", update_campaign_app_login: "secret", answer_listing_account: "secret",
};

test("OMA's tools name the planned widgets, and every tool a widget calls exists", () => {
  const all = allTools();
  const byName = new Map(all.map((tool) => [tool.name, tool]));
  for (const [name, widget] of Object.entries(expected)) assert.equal(byName.get(name)?.app, widget, name);
  assert.deepEqual(all.filter((tool) => tool.app && !(tool.name in expected)).map((tool) => tool.name), []);
  for (const widget of widgetNames) {
    const called = [...widgetSource(widget).script.matchAll(/callTool\("([a-z_]+)"/g)].map((match) => match[1]);
    for (const name of called) assert.ok(byName.has(name), `${widget} calls ${name}, which is not a tool`);
  }
  // The approval widget sends exactly the ids and versions these tools take.
  const inputs = (name: string) => Object.keys(byName.get(name)!.input).sort();
  assert.deepEqual(inputs("approve_publication"), ["account_id", "campaign_id", "publication_id", "revision", "schedule_version"]);
  assert.deepEqual(inputs("schedule_publication"), ["campaign_id", "publication_id", "revision", "schedule_version", "scheduled_at", "status"]);
  assert.deepEqual(inputs("request_composio_sign_in"), ["another", "id", "integrationId"]);
  assert.deepEqual(inputs("answer_blocked_task"), ["block_event", "board", "instructions", "option", "task_id"]);
});

test("each widget is a self-contained HTML5 page with the shared runtime and scripts that parse", () => {
  for (const name of widgetNames) {
    const html = widgetHtml(name, { canWrite: true });
    assert.match(html, /^<!doctype html>\n<html lang="en">/, name);
    assert.ok(html.trimEnd().endsWith("</html>"), name);
    assert.equal(widgetUri(name), `ui://oma/${name}`);
    assert.ok(html.includes("window.OMA = {") && html.includes("\"ui/initialize\"") && html.includes("ui/notifications/size-changed"), name);
    assert.ok(html.includes(`OMA.start("${name}"`) || html.includes(`O.start("${name}"`), name);
    // No external code, styles, frames or fetches; the SVG namespace is a name, not a URL that loads.
    const urls = [...html.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"')]*/gi)].map((match) => match[0])
      .filter((url) => url !== "http://www.w3.org/2000/svg");
    assert.deepEqual(urls, [], name);
    assert.ok(!/<link\b|<iframe\b|@import|\bsrc=["']http|XMLHttpRequest|WebSocket|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(html), name);
    assert.equal(/fetch\(/.test(html), name === "secret", `${name}: only the secret form contacts Console itself`);
    const scripts = [...html.matchAll(/<script(?: type="application\/json" id="oma-config")?>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    assert.equal(scripts.length, 3, name);
    JSON.parse(scripts[0]);
    for (const source of scripts.slice(1)) assert.doesNotThrow(() => new Script(source, { filename: `${name}.js` }), name);
    // Tags balance: one document, head and body.
    for (const tag of ["html", "head", "body", "style"]) {
      assert.equal(html.split(`<${tag}`).length - 1, html.split(`</${tag}>`).length - 1, `${name} <${tag}>`);
    }
  }
});

/** Just enough of a page for the shared runtime: elements, attributes, clicks, and the host's message channel. */
class PageElement {
  attributes = new Map<string, string>(); children: PageElement[] = []; listeners = new Map<string, () => void>();
  disabled = false; nodeType = 1; style = {}; className = ""; id = "";
  constructor(readonly tag: string) {}
  get firstChild() { return this.children[0]; }
  appendChild(child: PageElement) { this.children.push(child); return child; }
  removeChild(child: PageElement) { this.children.splice(this.children.indexOf(child), 1); }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); if (name === "id") this.id = value; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, listener: () => void) { this.listeners.set(type, listener); }
  click() { if (!this.disabled) this.listeners.get("click")?.(); }
  all(): PageElement[] { return [this, ...this.children.flatMap((child) => child.all())]; }
}

type Host = { id: number; method: string; params: { name?: string; url?: string } };
type Runtime = {
  h: (tag: string, props: Record<string, unknown>, children?: unknown) => PageElement;
  start: (name: string, draw: () => unknown) => void; render: () => void;
  callTool: (name: string) => Promise<unknown>; hold: (key: string, work: Promise<unknown>) => Promise<unknown>;
};

function widgetPage() {
  const body = new PageElement("body"), sent: Host[] = [];
  let receive: (event: unknown) => void = () => {};
  const parent = { postMessage: (message: Host) => { if (message.id) sent.push(message); } };
  const document = {
    body, documentElement: Object.assign(new PageElement("html"), { classList: { add() {} } }), activeElement: body,
    createElement: (tag: string) => new PageElement(tag), createTextNode: () => new PageElement("#text"),
    getElementById: (id: string) => body.all().find((node) => node.id === id) ?? null,
    querySelectorAll: () => body.all().filter((node) => node.tag === "button" && node.attributes.has("data-busy")),
  };
  const timers: Array<{ run: () => void; after: number }> = [];
  const window = { parent, document, addEventListener: (type: string, listener: (event: unknown) => void) => { if (type === "message") receive = listener; } };
  runInContext(RUNTIME_JS, createContext({ window, document, setTimeout: (run: () => void, after: number) => { if (after) timers.push({ run, after }); } }));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const tell = async (message: object) => { receive({ source: parent, data: { jsonrpc: "2.0", ...message } }); await settle(); };
  return {
    root: document.documentElement as PageElement, oma: (window as unknown as { OMA: Runtime }).OMA, sent: (method: string) => sent.filter((message) => message.method === method), timers, settle, tell,
    /** The button on the page now; a render makes a new one. */
    button: (key: string) => document.querySelectorAll().find((node) => node.getAttribute("data-busy") === key)!,
  };
}

test("a widget's whole page is white and light in a dark host too", async () => {
  assert.match(BASE_CSS, /html, body \{[^}]*background: #fff;/);
  assert.match(BASE_CSS, /:root \{\s*color-scheme: light;/);
  // A dark variant in a widget would put pale text on the white page.
  const darkStyle = /light-dark\(|prefers-color-scheme|color-scheme: (?:light )?dark/;
  assert.deepEqual(widgetNames.filter((name) => darkStyle.test(widgetHtml(name, { canWrite: true }))), []);

  const variables = { "--color-text-primary": "#faf9f5", "--font-sans": "Host Sans" };
  for (const [theme, applied] of [["dark", ["--font-sans"]], ["light", ["--color-text-primary", "--font-sans"]]] as const) {
    const page = widgetPage(), set: string[] = [];
    page.root.style = { setProperty: (name: string) => { set.push(name); } };
    page.oma.start("test", () => null);
    await page.tell({ id: page.sent("ui/initialize")[0].id, result: { hostContext: { theme, styles: { variables } } } });
    assert.deepEqual(set, applied, theme);
  }
});

test("a pressed widget button stays disabled and busy until its work ends, through redraws", async () => {
  const page = widgetPage(), { oma } = page;
  const press = (key: string) => () => { oma.hold(key, oma.callTool("approve_publication").then(() => oma.render(), () => oma.render())); oma.render(); };
  oma.start("test", () => ["post/1#approve", "post/1#edit", "post/2#approve"].map((key) => oma.h("button", { busy: key, onClick: press(key) }))
    .concat(oma.h("button", { opens: "https://oma.example.com/a" })));
  await page.tell({ method: "ui/notifications/tool-result", params: { structuredContent: {} } });
  const state = (key: string) => [page.button(key).disabled, page.button(key).getAttribute("aria-busy")];

  for (const answer of [{ result: { content: [] } }, { error: { code: -1, message: "Refused" } }]) {
    const pressed = page.button("post/1#approve"), before = page.sent("tools/call").length;
    pressed.click();
    assert.notEqual(page.button("post/1#approve"), pressed, "the press redraws the widget");
    assert.deepEqual(state("post/1#approve"), [true, "true"]);
    assert.deepEqual(state("post/1#edit"), [true, null], "the same post's other buttons wait");
    assert.deepEqual(state("post/2#approve"), [false, null], "another post's don't");
    page.button("post/1#approve").click();
    assert.equal(page.sent("tools/call").length, before + 1, "a second press sends nothing");
    await page.tell({ id: page.sent("tools/call").at(-1)!.id, ...answer });
    assert.deepEqual(state("post/1#approve"), [false, null]);
    assert.deepEqual(state("post/1#edit"), [false, null]);
  }

  // A link button is busy until the host answers, or for ten seconds when it never does.
  page.button("https://oma.example.com/a").click();
  assert.deepEqual(state("https://oma.example.com/a"), [true, "true"]);
  assert.equal(page.sent("ui/open-link")[0].params.url, "https://oma.example.com/a");
  assert.deepEqual(page.timers.map(({ after }) => after), [10000]);
  page.timers[0].run();
  await page.settle();
  assert.deepEqual(state("https://oma.example.com/a"), [false, null]);
});

test("widget buttons that only open a page use `opens`, which gives them their busy state", () => {
  for (const name of widgetNames) assert.doesNotMatch(widgetSource(name).script, /h\("button"[^\n]*onClick: function \(\) \{ O\.openLink\(/, name);
});

test("a widget's functions have one definition each: a second one silently replaces the first", () => {
  for (const name of widgetNames) {
    const named = [...widgetSource(name).script.matchAll(/^  function (\w+)\(/gm)].map((match) => match[1]);
    assert.deepEqual(named.filter((fn, index) => named.indexOf(fn) !== index), [], name);
  }
});
