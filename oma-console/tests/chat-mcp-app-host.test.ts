/** The Console's MCP Apps host: the view's policy, its host context and the JSON-RPC bridge, without a browser. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { splitAppContext, withAppContext } from "../lib/mcp-app-context";
import {
  buildCsp, cspSources, hostContext, hostStyleVariables, McpAppBridge, mcpAppsProtocolVersion, messageText, modelContext,
  openableLink, withCsp, type JsonRpcMessage, type McpAppBridgeOptions, type McpAppConfirmation,
} from "../lib/mcp-app-host";

const record = {
  toolCallId: "call_fixture", server: "weather", tool: "get_weather", csp: null,
  toolInput: { location: "Kathmandu" },
  toolResult: { content: [{ type: "text", text: "Sunny" }], structuredContent: { temperature: 21 } },
};

function harness(overrides: Partial<McpAppBridgeOptions> = {}) {
  const sent: JsonRpcMessage[] = [];
  const asked: McpAppConfirmation[] = [];
  const requests: Array<{ kind: string; body: Record<string, unknown> }> = [];
  const effects: Record<string, unknown[]> = { links: [], messages: [], contexts: [], modes: [], sizes: [], logs: [] };
  let mode: "inline" | "fullscreen" = "inline";
  const bridge = new McpAppBridge({
    record,
    post: (message) => sent.push(message),
    request: async (kind, body) => { requests.push({ kind, body }); return { status: 200, body: { content: [] } }; },
    confirm: async (prompt) => { asked.push(prompt); return true; },
    openLink: (url) => effects.links.push(url),
    sendMessage: (text) => { effects.messages.push(text); return true; },
    updateModelContext: (context) => effects.contexts.push(context),
    setDisplayMode: (next) => { mode = next; effects.modes.push(next); },
    resize: (size) => effects.sizes.push(size),
    context: () => hostContext({ displayMode: mode, width: 640, maxHeight: 640, locale: "en-US", timeZone: "Asia/Kathmandu" }),
    log: (entry) => effects.logs.push(entry),
    ...overrides,
  });
  const call = async (id: number, method: string, params?: unknown) => {
    await bridge.handle({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    return sent.findLast((message) => "id" in message && message.id === id && !("method" in message));
  };
  return { bridge, sent, asked, requests, effects, call };
}

test("the policy is the spec's restrictive default without declared domains, and never looser than declared", () => {
  const fallback = buildCsp(null);
  assert.match(fallback, /^default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'/);
  assert.match(fallback, /frame-src 'none'/);
  assert.match(fallback, /object-src 'none'/);

  const declared = buildCsp({
    connectDomains: ["https://api.weather.example/", "wss://live.weather.example", "*", "https:", "'unsafe-eval'", "https://a.example; script-src *"],
    resourceDomains: ["https://*.cdn.example", "data:", "javascript:alert(1)"],
    frameDomains: ["https://www.youtube.com"],
  }, ["http://console.local:3000"]);
  assert.match(declared, /connect-src https:\/\/api\.weather\.example wss:\/\/live\.weather\.example;/);
  assert.match(declared, /script-src 'self' 'unsafe-inline' https:\/\/\*\.cdn\.example;/);
  assert.match(declared, /frame-src https:\/\/www\.youtube\.com;/);
  assert.match(declared, /base-uri 'self'/);
  assert.doesNotMatch(declared, /unsafe-eval|javascript:|\s\*\s|connect-src 'self'/);
  assert.deepEqual(cspSources(["http://console.local:3000", "https://ok.example"], ["http://console.local:3000"]), ["https://ok.example"]);
});

test("the policy is the first thing the view's document parses, after its doctype", () => {
  const policy = buildCsp(null);
  const withDoctype = withCsp("<!doctype html><html><head><script>1</script></head></html>", policy);
  assert.ok(withDoctype.startsWith("<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';"));
  assert.ok(withCsp("<script>1</script>", policy).startsWith("<meta http-equiv=\"Content-Security-Policy\""));
  assert.doesNotMatch(withCsp("<p>x</p>", "a\"><script>"), /"><script>/);
});

test("the host context carries the theme, modes, size, locale and the spec's theme variables", () => {
  const variables = hostStyleVariables((token) => ({ "--ds-ink": "#0a2530", "--ds-paper": "var(--brand-white)" })[token] ?? "");
  assert.equal(variables["--color-text-primary"], "#0a2530");
  assert.equal(variables["--color-background-primary"], "#fff", "a value naming another variable falls back");
  assert.ok(variables["--font-sans"] && variables["--border-radius-md"] && variables["--shadow-lg"]);
  const inline = hostContext({ displayMode: "inline", width: 612.4, maxHeight: 640, locale: "en-US", timeZone: "Asia/Kathmandu", styles: variables });
  assert.deepEqual(inline.containerDimensions, { width: 612, maxHeight: 640 });
  assert.deepEqual(inline.availableDisplayModes, ["inline", "fullscreen"]);
  assert.equal(inline.platform, "web");
  assert.equal(inline.theme, "light");
  assert.equal(inline.styles?.variables?.["--color-text-primary"], "#0a2530");
  const full = hostContext({ displayMode: "fullscreen", width: 1200, height: 800, maxHeight: 640 });
  assert.deepEqual(full.containerDimensions, { width: 1200, height: 800 });
});

test("initialize answers with the host's version, info, capabilities and context, then sends the tool input and result once", async () => {
  const { sent, call, bridge } = harness();
  const answer = await call(1, "ui/initialize", { protocolVersion: mcpAppsProtocolVersion, appInfo: { name: "w", version: "1" }, appCapabilities: {} });
  assert.ok(answer && "result" in answer);
  const result = answer.result as Record<string, Record<string, unknown>> & { protocolVersion: string };
  assert.equal(result.protocolVersion, "2026-01-26");
  assert.deepEqual(result.hostInfo, { name: "oma-console", version: "1.0.0" });
  assert.deepEqual(Object.keys(result.hostCapabilities).sort(), ["logging", "openLinks", "sandbox", "serverResources", "serverTools"]);
  const context = result.hostContext as Record<string, unknown>;
  assert.equal(context.displayMode, "inline");
  assert.equal(context.timeZone, "Asia/Kathmandu");
  assert.deepEqual(context.toolInfo, { id: "call_fixture", tool: { name: "get_weather", inputSchema: { type: "object" } } });
  // Nothing reaches the view before it says it is initialized.
  bridge.setHostContext({ theme: "light" });
  assert.equal(sent.length, 1);

  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
  assert.deepEqual(sent.slice(1), [
    { jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { location: "Kathmandu" } } },
    { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: record.toolResult },
  ]);
  assert.deepEqual(await call(2, "ping"), { jsonrpc: "2.0", id: 2, result: {} });
  assert.deepEqual(await call(3, "sampling/createMessage"), { jsonrpc: "2.0", id: 3, error: { code: -32601, message: "Method not found" } });
  // Malformed traffic gets no answer, or an invalid-request one when it can be addressed.
  await bridge.handle("hello");
  await bridge.handle({ jsonrpc: "1.0", id: 4, method: "ping" });
  assert.equal(sent.filter((message) => "id" in message && message.id === 4).length, 0);
  await bridge.handle({ jsonrpc: "2.0", id: 5, method: 7 });
  assert.deepEqual(sent.at(-1), { jsonrpc: "2.0", id: 5, error: { code: -32600, message: "Invalid request" } });
});

test("a write is confirmed by the owner and retried with confirmed, and a refusal reaches the view as an error", async () => {
  let attempt = 0;
  const confirmed = harness({
    request: async (_kind, body) => {
      attempt += 1;
      if (!body.confirmed) return { status: 409, body: { error: "confirmation_required", tool: "approve", title: "Approve the post" } };
      return { status: 200, body: { content: [{ type: "text", text: "Approved" }], structuredContent: { ok: true } } };
    },
  });
  const done = await confirmed.call(1, "tools/call", { name: "approve", arguments: { id: "p1" } });
  assert.deepEqual(confirmed.asked, [{ kind: "tool", name: "approve", title: "Approve the post" }]);
  assert.equal(attempt, 2);
  assert.deepEqual(done, { jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "Approved" }], structuredContent: { ok: true } } });

  const declined = harness({
    request: async () => ({ status: 409, body: { error: "confirmation_required", tool: "approve", title: "Approve" } }),
    confirm: async () => false,
  });
  assert.deepEqual(await declined.call(2, "tools/call", { name: "approve" }),
    { jsonrpc: "2.0", id: 2, error: { code: -32000, message: "Tool call denied by user" } });

  const hidden = harness({ request: async () => ({ status: 403, body: { error: "not_app_callable" } }) });
  assert.equal(((await hidden.call(3, "tools/call", { name: "model_only" })) as { error: { code: number } }).error.code, -32000);
  const plain = harness();
  assert.deepEqual(await plain.call(4, "tools/call", { name: "" }), { jsonrpc: "2.0", id: 4, error: { code: -32602, message: "Invalid tool name" } });
  assert.deepEqual(await plain.call(5, "tools/call", { name: "x", arguments: [1] }),
    { jsonrpc: "2.0", id: 5, error: { code: -32602, message: "Invalid tool arguments" } });
  await plain.call(6, "tools/call", { name: "refresh" });
  assert.deepEqual(plain.requests.at(-1), { kind: "tools/call", body: { name: "refresh", arguments: {} } });
  await plain.call(7, "resources/read", { uri: "ui://weather/other" });
  assert.deepEqual(plain.requests.at(-1), { kind: "resources/read", body: { uri: "ui://weather/other" } });
});

test("links open only after the owner agrees, and only for http and https", async () => {
  const { call, asked, effects } = harness();
  assert.deepEqual(await call(1, "ui/open-link", { url: "https://example.com/a?b=1" }), { jsonrpc: "2.0", id: 1, result: {} });
  assert.deepEqual(asked, [{ kind: "link", url: "https://example.com/a?b=1" }]);
  assert.deepEqual(effects.links, ["https://example.com/a?b=1"]);
  assert.deepEqual(await call(2, "ui/open-link", { url: "javascript:alert(1)" }), { jsonrpc: "2.0", id: 2, error: { code: -32000, message: "Invalid URL" } });
  const refused = harness({ confirm: async () => false });
  assert.deepEqual(await refused.call(3, "ui/open-link", { url: "https://example.com" }),
    { jsonrpc: "2.0", id: 3, error: { code: -32000, message: "Link opening denied by user" } });
  assert.deepEqual(refused.effects.links, []);
  assert.equal(openableLink("https://user:pass@example.com"), undefined);
});

test("messages, model context, display modes, sizes and logs reach the chat", async () => {
  const { call, effects, bridge, sent } = harness();
  assert.deepEqual(await call(1, "ui/message", { role: "user", content: { type: "text", text: "Show Pokhara too" } }), { jsonrpc: "2.0", id: 1, result: {} });
  assert.deepEqual(effects.messages, ["Show Pokhara too"]);
  assert.equal(messageText({ role: "assistant", content: { type: "text", text: "x" } }), undefined);
  assert.equal(messageText({ role: "user", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }] }), "a\n\nb");
  const busy = harness({ sendMessage: () => false });
  assert.deepEqual(await busy.call(2, "ui/message", { role: "user", content: { type: "text", text: "x" } }),
    { jsonrpc: "2.0", id: 2, error: { code: -32000, message: "Message sending denied" } });

  await call(3, "ui/update-model-context", { content: [{ type: "text", text: "Selected Pokhara" }], structuredContent: { city: "Pokhara" } });
  await call(4, "ui/update-model-context", {});
  assert.deepEqual(effects.contexts, [{ content: [{ type: "text", text: "Selected Pokhara" }], structuredContent: { city: "Pokhara" } }, null]);
  assert.equal(modelContext({ content: [{ type: "text", text: "x".repeat(20_000) }] }), undefined);

  await call(5, "ui/initialize", { appCapabilities: { availableDisplayModes: ["inline", "fullscreen"] } });
  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
  assert.deepEqual(await call(6, "ui/request-display-mode", { mode: "pip" }), { jsonrpc: "2.0", id: 6, result: { mode: "inline" } });
  assert.deepEqual(await call(7, "ui/request-display-mode", { mode: "fullscreen" }), { jsonrpc: "2.0", id: 7, result: { mode: "fullscreen" } });
  assert.deepEqual(effects.modes, ["fullscreen"]);
  const inlineOnly = harness();
  await inlineOnly.call(8, "ui/initialize", { appCapabilities: { availableDisplayModes: ["inline"] } });
  assert.deepEqual(await inlineOnly.call(9, "ui/request-display-mode", { mode: "fullscreen" }), { jsonrpc: "2.0", id: 9, result: { mode: "inline" } });

  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { width: 600.2, height: 333.7 } });
  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/size-changed", params: { height: "tall" } });
  assert.deepEqual(effects.sizes, [{ width: 601, height: 334 }]);
  await bridge.handle({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info", data: { ready: true } } });
  assert.deepEqual(effects.logs, [{ level: "info", data: { ready: true } }]);

  bridge.setHostContext({ displayMode: "fullscreen" });
  assert.deepEqual(sent.at(-1), { jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { displayMode: "fullscreen" } });
});

test("teardown asks an initialized view and waits for its answer, then the bridge goes quiet", async () => {
  const { bridge, sent } = harness();
  await bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
  const closing = bridge.teardown("The chat closed this view.", 5000);
  const request = sent.at(-1) as { id: string; method: string; params: unknown };
  assert.equal(request.method, "ui/resource-teardown");
  assert.deepEqual(request.params, { reason: "The chat closed this view." });
  await bridge.handle({ jsonrpc: "2.0", id: request.id, result: {} });
  await closing;
  const before = sent.length;
  await bridge.handle({ jsonrpc: "2.0", id: 9, method: "ping" });
  assert.equal(sent.length, before);

  // A view that never initialized is not sent anything; one that never answers is not waited on forever.
  const quiet = harness();
  await quiet.bridge.teardown("gone");
  assert.equal(quiet.sent.length, 0);
  const silent = harness();
  await silent.bridge.handle({ jsonrpc: "2.0", method: "ui/notifications/initialized" });
  await silent.bridge.teardown("gone", 10);
});

test("app context rides at the end of the next message within the length limit, and the transcript hides it", () => {
  const entries = [
    { server: "weather", tool: "get_weather", context: { content: [{ type: "text", text: "Picked Pokhara" }, { type: "image", data: "…" }] } },
    { server: "oma", tool: "list_campaigns", context: { structuredContent: { selected: "launch" } } },
  ];
  const sent = withAppContext("What should I pack?", entries, 16_000);
  assert.match(sent, /^What should I pack\?\n\n\[OMA_MCP_APP_CONTEXT_V1\]\n\{"apps":\[/);
  assert.doesNotMatch(sent, /image/);
  assert.deepEqual(splitAppContext(sent), { text: "What should I pack?", apps: ["get_weather", "list_campaigns"] });
  // Over the limit, the older context is left out first, then all of it.
  const tight = withAppContext("Hi", entries, withAppContext("Hi", entries.slice(1), 16_000).length);
  assert.deepEqual(splitAppContext(tight).apps, ["list_campaigns"]);
  assert.equal(withAppContext("Hi", entries, 10), "Hi");
  assert.deepEqual(splitAppContext("Plain words"), { text: "Plain words", apps: [] });
});
