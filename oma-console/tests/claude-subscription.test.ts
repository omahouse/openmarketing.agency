import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ClaudePageLink, ClaudeSubscriptionGuide } from "../components/claude-subscription";
import { acceptsClaudeToken, keyFieldLabel } from "../components/model-picker";
import { claudeKeyReference, claudeSignInUrl, onAgentComputer, type ClaudeSignIn } from "../lib/claude-sign-in";
import type { ModelCatalog } from "../lib/model-catalog";
import { claudeSignInResponse } from "../lib/server/provider-auth-http";

const sessionId = "s".repeat(22);
const waiting: ClaudeSignIn = {
  sessionId, status: "waiting", message: "",
  callbackUrl: "https://claude.com/cai/oauth/authorize?redirect_uri=http%3A%2F%2Flocalhost%3A5000%2Fcallback", codeUrl: "https://claude.ai/oauth/authorize?abc",
};

const row = { signedIn: false, canSignIn: false, models: [], needsBaseUrl: false, baseUrl: "" };
const catalog: ModelCatalog = { providers: [
  { ...row, id: "anthropic", name: "Anthropic", provider: "anthropic", auth: "api_key" },
  { ...row, id: "openrouter", name: "OpenRouter", provider: "openrouter", auth: "api_key" },
] };

test("only Anthropic's key field offers a Claude subscription token", () => {
  const anthropic = { provider: "anthropic", modelId: "claude-sonnet-4-5", baseUrl: "" };
  assert.equal(keyFieldLabel(catalog, anthropic, "Provider API key"), "API key or Claude token");
  assert.equal(keyFieldLabel(catalog, { ...anthropic, provider: "openrouter" }, "Provider API key"), "Provider API key");
  // Before the catalog loads the key field keeps its plain label.
  assert.equal(keyFieldLabel(undefined, anthropic, "Model API key"), "Model API key");
  assert.equal(acceptsClaudeToken(catalog.providers[0]), true);
  assert.equal(acceptsClaudeToken(undefined), false);
});

test("a Claude token is only offered on Anthropic's own endpoint", () => {
  const anthropic = catalog.providers[0];
  assert.equal(acceptsClaudeToken(anthropic, "https://api.anthropic.com"), true);
  // A gateway base URL would receive the token as an API key.
  assert.equal(acceptsClaudeToken(anthropic, "https://gateway.example.com/anthropic"), false);
  assert.equal(acceptsClaudeToken(anthropic, "https://api.anthropic.com.evil.example"), false);
  assert.equal(acceptsClaudeToken(anthropic, "not a url"), false);
  const viaGateway = { provider: "anthropic", modelId: "claude-sonnet-4-5", baseUrl: "https://gateway.example.com" };
  assert.equal(keyFieldLabel(catalog, viaGateway, "Provider API key"), "Provider API key");
});

const guide = (claudeKey = "") => renderToStaticMarkup(createElement(ClaudeSubscriptionGuide, { id: "claude", claudeKey, onClaudeKey() {} }));

test("the Claude guide signs in from Console and keeps the terminal steps as a fallback", () => {
  const html = guide();
  assert.match(html, />Sign in with Claude</);
  assert.match(html, /<dialog class="claude-dialog"/);
  assert.doesNotMatch(html, /<dialog[^>]* open/);
  assert.match(html, /<details><summary>Use a terminal instead<.*claude setup-token/);
  // After a sign-in only saving is left; the reference itself is never shown.
  const signedIn = guide(claudeKeyReference(sessionId));
  assert.match(signedIn, /Signed in with Claude/);
  assert.doesNotMatch(signedIn, /setup-token|claude-sign-in:/);
});

test("the dialog shows Claude's page as a link to copy, once there is one", () => {
  const html = renderToStaticMarkup(createElement(ClaudePageLink, { url: waiting.codeUrl }));
  assert.ok(html.includes(`<code>${waiting.codeUrl}</code>`));
  assert.match(html, /aria-label="Copy the Claude link"[^>]*>Copy</);
  assert.equal(renderToStaticMarkup(createElement(ClaudePageLink, { url: "" })), "");
});

test("a browser on the agent's computer gets the page that finishes by itself, any other one the page with a code", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "console.localhost"]) assert.equal(onAgentComputer(host), true, host);
  for (const host of ["oma.example.com", "192.168.1.5", "localhost.example.com"]) assert.equal(onAgentComputer(host), false, host);
  assert.equal(claudeSignInUrl(waiting, true), waiting.callbackUrl);
  assert.equal(claudeSignInUrl(waiting, false), waiting.codeUrl);
  // Elsewhere the localhost page can't finish, so there is nothing to open until the other one is ready.
  assert.equal(claudeSignInUrl({ ...waiting, codeUrl: "" }, false), "");
  assert.equal(claudeSignInUrl({ ...waiting, callbackUrl: "" }, true), waiting.codeUrl);
});

test("the Claude sign-in route is owner-only, same-origin, and relays only checked shapes", async () => {
  const origin = "http://localhost:3000";
  const request = (body: unknown, source = origin) => new Request(`${origin}/api/agent/claude-sign-in`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: source }, body: JSON.stringify(body),
  });
  const owner = async () => ({ id: "owner" });
  const unexpected = async () => assert.fail("must not contact the agent");
  assert.equal((await claudeSignInResponse(request({ action: "start" }), async () => null, unexpected)).status, 401);
  assert.equal((await claudeSignInResponse(request({ action: "start" }, "https://evil.example.test"), owner, unexpected)).status, 403);
  for (const body of [{ action: "poll" }, { action: "submit", sessionId }, { action: "start", provider: "anthropic" }]) {
    assert.equal((await claudeSignInResponse(request(body), owner, unexpected)).status, 422, JSON.stringify(body));
  }
  const sent: unknown[] = [];
  const submitted = await claudeSignInResponse(request({ action: "submit", sessionId, code: " abc#def " }), owner,
    async (body) => { sent.push(body); return { ...waiting, token: "never-forwarded" }; });
  assert.deepEqual(await submitted.json(), waiting);
  assert.deepEqual(sent, [{ action: "submit", sessionId, code: "abc#def" }]);
  const elsewhere = await claudeSignInResponse(request({ action: "start" }), owner,
    async () => ({ ...waiting, codeUrl: "https://claude.ai.evil.example/oauth" }));
  assert.equal(elsewhere.status, 502);
});
