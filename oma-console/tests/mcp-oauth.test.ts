/** OAuth for the MCP endpoint: a real MCP client signs in, refreshes and signs out, and what must be refused is. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire, Module } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";

import { auth, UnauthorizedError, type OAuthClientProvider } from "@modelcontextprotocol/sdk/client/auth.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OAuthClientInformationMixed, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

import { NextRequest } from "next/server";

import { getDb } from "../lib/db";
import { signInReturnPath } from "../lib/secret-links";
import { registerUser, resetOwnerPassword } from "../lib/server/identity/users";
import { mcpCredentialActive, verifyMcpCredential } from "../lib/server/mcp/credentials";
import { createMcpApiKey, setMcpServerEnabled, type McpScope } from "../lib/server/mcp/keys";
import { mcpKeysResponse } from "../lib/server/mcp/keys-http";
import { approvedAddress, authorizeParams, checkAuthorize, connectionName, deniedAddress } from "../lib/server/mcp/oauth/authorize";
import { isPublicAddress, metadataDocumentUrl } from "../lib/server/mcp/oauth/client-metadata";
import { findClient, redirectUriRegistered, registerClient, resetClientRegistrations, type OAuthClient } from "../lib/server/mcp/oauth/clients";
import {
  ACCESS_TOKEN_MS, createCode, listMcpGrants, redeemCode, REFRESH_REUSE_GRACE_MS, REFRESH_TOKEN_MS, refreshTokens, revokeMcpGrant,
  verifyMcpAccessToken,
} from "../lib/server/mcp/oauth/grants";
import { authorizationServerMetadata, protectedResourceMetadata, registerResponse, revokeResponse, tokenResponse } from "../lib/server/mcp/oauth/http";
import { defineTool, type ConsoleTool } from "../lib/server/mcp/registry";
import { handleMcpRequest, resetMcpRateLimits } from "../lib/server/mcp/server";

// The proxy is `server-only`; it is loaded in its test, as Next.js does on the server.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;

const directory = mkdtempSync(join(tmpdir(), "oma-mcp-oauth-"));
const ORIGIN = "https://oma.example.test";
const RESOURCE = ORIGIN + "/mcp";
const CALLBACK = "https://app.example.test/callback";
process.env.OMA_DATA_DIR = directory;
process.env.OMA_CONSOLE_DB_ROLLBACK = "1";
process.env.OMA_APP_URL = ORIGIN;
after(() => {
  getDb().close();
  rmSync(directory, { recursive: true, force: true });
});

const tools = (["read", "write"] as const).map((access) => defineTool({
  name: `${access}_thing`, title: "Thing", description: "A tool for the MCP OAuth tests.", access, input: {}, covers: [], run: async () => ({ ok: true }),
})) as ConsoleTool[];

let owner = "";
beforeEach(async () => {
  owner ||= (await registerUser({ email: "owner@example.test", password: "Test-Passw0rd!" })).id;
  setMcpServerEnabled(true);
  resetMcpRateLimits();
  resetClientRegistrations();
});

/** The Console's routes, as a client on the internet reaches them. */
async function consoleFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  const { origin, pathname } = new URL(request.url);
  assert.equal(origin, ORIGIN);
  const post = request.method === "POST";
  if (pathname === "/mcp") return handleMcpRequest(request, tools);
  if (pathname === "/.well-known/oauth-protected-resource/mcp") return protectedResourceMetadata(request);
  if (pathname === "/.well-known/oauth-authorization-server") return authorizationServerMetadata(request);
  if (post && pathname === "/oauth/register") return registerResponse(request);
  if (post && pathname === "/oauth/token") return tokenResponse(request);
  if (post && pathname === "/oauth/revoke") return revokeResponse(request);
  return new Response("Not found", { status: 404 });
}

/** What the connect page's action does when the owner presses Allow. */
async function allow(url: URL, access: McpScope[] = ["oma:read", "oma:write"], find?: (id: string) => Promise<OAuthClient | null>): Promise<URL> {
  const check = await checkAuthorize(authorizeParams(Object.fromEntries(url.searchParams)), ORIGIN, find);
  assert.ok(check.ok, check.ok ? "" : check.message);
  const { client, redirectUri, codeChallenge, resource } = check.request;
  const code = createCode({ userId: owner, clientId: client.id, clientName: connectionName(check.request), redirectUri, codeChallenge, resource,
    scopes: check.request.scopes.filter((scope) => access.includes(scope)) });
  return new URL(approvedAddress(check.request, ORIGIN, code));
}

class Provider implements OAuthClientProvider {
  client?: OAuthClientInformationMixed;
  saved?: OAuthTokens;
  verifier = "";
  asked?: URL;
  redirectUrl = CALLBACK;
  clientMetadata = { client_name: "Test app", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" };
  state() { return "state-1"; }
  clientInformation() { return this.client; }
  saveClientInformation(client: OAuthClientInformationMixed) { this.client = client; }
  tokens() { return this.saved; }
  saveTokens(tokens: OAuthTokens) { this.saved = tokens; }
  redirectToAuthorization(url: URL) { this.asked = url; }
  saveCodeVerifier(verifier: string) { this.verifier = verifier; }
  codeVerifier() { return this.verifier; }
}

const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");

function codeFor(client: OAuthClient, scopes: McpScope[] = ["oma:read", "oma:write"], now?: number) {
  return createCode({ userId: owner, clientId: client.id, clientName: "Test app", redirectUri: CALLBACK, codeChallenge: challenge, scopes, resource: RESOURCE }, now);
}
function connected(scopes?: McpScope[], now?: number) {
  const client = registerClient({ client_name: "Test app", redirect_uris: [CALLBACK] });
  return { client, tokens: redeemCode({ code: codeFor(client, scopes, now), clientId: client.id, verifier }, now) };
}
const oauthCode = (code: string) => (error: unknown) => (error as { code?: string }).code === code;

test("a real MCP client discovers OAuth from the 401, signs in, calls tools, refreshes and signs out", async () => {
  const provider = new Provider();
  const transport = () => new StreamableHTTPClientTransport(new URL(RESOURCE), { authProvider: provider, fetch: consoleFetch });
  const first = transport();
  await assert.rejects(new Client({ name: "t", version: "1" }).connect(first), UnauthorizedError);
  assert.equal(provider.asked?.origin + provider.asked!.pathname, ORIGIN + "/oauth/authorize");
  assert.equal(provider.asked?.searchParams.get("resource"), RESOURCE);
  assert.equal(provider.asked?.searchParams.get("scope"), "oma:read oma:write");

  const back = await allow(provider.asked!);
  assert.equal(back.origin + back.pathname, CALLBACK);
  assert.deepEqual([back.searchParams.get("state"), back.searchParams.get("iss")], ["state-1", ORIGIN]);
  await first.finishAuth(back.searchParams.get("code")!);
  assert.equal(provider.saved?.expires_in, ACCESS_TOKEN_MS / 1000);

  const client = new Client({ name: "t", version: "1" });
  await client.connect(transport());
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ["read_thing", "write_thing"]);
  assert.equal((await client.callTool({ name: "write_thing", arguments: {} })).isError, undefined);
  await client.close();
  const [grant] = listMcpGrants(owner);
  assert.equal(grant.clientName, "Test app (app.example.test)");
  assert.ok(grant.lastUsedAt);

  const before = provider.saved!;
  assert.equal(await auth(provider, { serverUrl: RESOURCE, fetchFn: consoleFetch }), "AUTHORIZED");
  assert.notEqual(provider.saved!.access_token, before.access_token);
  assert.notEqual(provider.saved!.refresh_token, before.refresh_token);
  assert.ok(verifyMcpCredential(provider.saved!.access_token, RESOURCE));

  const stored = JSON.stringify(["codes", "grants", "tokens"].map((name) => getDb().prepare(`SELECT * FROM mcp_oauth_${name}`).all()));
  for (const token of [before.access_token, before.refresh_token!, provider.saved!.access_token]) assert.ok(!stored.includes(token));

  const out = await consoleFetch(ORIGIN + "/oauth/revoke", { method: "POST", body: new URLSearchParams({ token: provider.saved!.refresh_token! }) });
  assert.equal(out.status, 200);
  assert.equal(verifyMcpCredential(provider.saved!.access_token, RESOURCE), null);
  assert.equal((await consoleFetch(ORIGIN + "/oauth/revoke", { method: "POST", body: new URLSearchParams({ token: "unknown" }) })).status, 200);
});

test("the owner can allow less than the app asked for, and refusing sends the app access_denied", async () => {
  const app = registerClient({ redirect_uris: [CALLBACK] });
  const url = new URL(ORIGIN + "/oauth/authorize?" + new URLSearchParams({
    response_type: "code", client_id: app.id, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: "S256", state: "s", resource: RESOURCE,
  }));
  const code = (await allow(url, ["oma:read"])).searchParams.get("code")!;
  const response = await consoleFetch(ORIGIN + "/oauth/token", { method: "POST", body: new URLSearchParams({
    grant_type: "authorization_code", code, client_id: app.id, redirect_uri: CALLBACK, code_verifier: verifier, resource: RESOURCE,
  }) });
  assert.equal(response.headers.get("cache-control"), "no-store");
  const tokens = await response.json() as { scope: string; access_token: string };
  assert.equal(tokens.scope, "oma:read");
  const listed = await handleMcpRequest(new Request(RESOURCE, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${tokens.access_token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }), tools);
  const body = await listed.text();
  assert.match(body, /read_thing/);
  assert.doesNotMatch(body, /write_thing/);

  const check = await checkAuthorize(authorizeParams(Object.fromEntries(url.searchParams)), ORIGIN);
  assert.ok(check.ok);
  const denied = new URL(deniedAddress(check.request, ORIGIN));
  assert.deepEqual(Object.fromEntries(denied.searchParams), { error: "access_denied", state: "s", iss: ORIGIN });
});

test("an app's request is refused without a way back until its address is known to be its own", async () => {
  const app = registerClient({ redirect_uris: [CALLBACK] });
  const good = { response_type: "code", client_id: app.id, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: "S256" };
  assert.ok((await checkAuthorize(good, ORIGIN)).ok);
  for (const bad of [
    { ...good, client_id: "oma-client-unknown" }, { ...good, redirect_uri: "https://evil.test/callback" }, { ...good, redirect_uri: CALLBACK + "/x" },
    { ...good, redirect_uri: undefined }, null,
  ]) {
    const check = await checkAuthorize(bad, ORIGIN);
    assert.ok(!check.ok && !check.returnTo, JSON.stringify(bad));
  }
  for (const [bad, error] of [
    [{ ...good, response_type: "token" }, "unsupported_response_type"], [{ ...good, code_challenge: undefined }, "invalid_request"],
    [{ ...good, code_challenge_method: "plain" }, "invalid_request"], [{ ...good, resource: "https://other.test/mcp" }, "invalid_target"],
    [{ ...good, scope: "admin" }, "invalid_scope"],
  ] as const) {
    const check = await checkAuthorize(bad, ORIGIN);
    assert.ok(!check.ok && check.returnTo?.startsWith(CALLBACK), error);
    assert.equal(new URL(check.returnTo!).searchParams.get("error"), error);
  }
  assert.equal(authorizeParams({ client_id: ["a", "b"] }), null, "a repeated parameter");
  setMcpServerEnabled(false);
  assert.match(JSON.stringify(await checkAuthorize(good, ORIGIN)), /turned off/);
});

test("a code works once, for its own client, verifier and address, and using it again ends the connection", () => {
  const app = registerClient({ redirect_uris: [CALLBACK] });
  const other = registerClient({ redirect_uris: [CALLBACK] });
  const exchange = (change: object, code = codeFor(app)) => () => redeemCode({ code, clientId: app.id, redirectUri: CALLBACK, verifier, resource: RESOURCE, ...change });
  assert.throws(exchange({ verifier: "w".repeat(43) }), oauthCode("invalid_grant"));
  assert.throws(exchange({ clientId: other.id }), oauthCode("invalid_grant"));
  assert.throws(exchange({ redirectUri: CALLBACK + "2" }), oauthCode("invalid_grant"));
  assert.throws(exchange({ resource: "https://other.test/mcp" }), oauthCode("invalid_target"));
  assert.throws(exchange({}, codeFor(app, undefined, Date.now() - 6 * 60_000)), oauthCode("invalid_grant"));
  const code = codeFor(app);
  const tokens = exchange({}, code)();
  assert.ok(verifyMcpAccessToken(tokens.accessToken, RESOURCE));
  assert.throws(exchange({}, code), oauthCode("invalid_grant"));
  assert.equal(verifyMcpAccessToken(tokens.accessToken, RESOURCE), null);
});

test("access tokens expire, and only work for the address they were made for", () => {
  const { tokens } = connected();
  const now = Date.now();
  assert.equal(verifyMcpAccessToken(tokens.accessToken, RESOURCE, now)?.kind, "oauth");
  assert.equal(verifyMcpAccessToken(tokens.accessToken, "https://moved.test/mcp", now), null);
  assert.equal(verifyMcpAccessToken(tokens.accessToken, RESOURCE, now + ACCESS_TOKEN_MS + 1000), null);
  assert.equal(verifyMcpCredential(tokens.refreshToken, RESOURCE), null, "a refresh token is no access token");
});

test("a refresh token is replaced on use; a retry works, and a later reuse ends the connection", () => {
  const { client, tokens } = connected();
  const now = Date.now();
  const refresh = (token: string, at: number, clientId = client.id) => refreshTokens({ token, clientId }, at);
  assert.throws(() => refresh(tokens.refreshToken, now, "oma-client-other"), oauthCode("invalid_grant"));
  assert.throws(() => refresh(tokens.accessToken, now), oauthCode("invalid_grant"));
  const next = refresh(tokens.refreshToken, now);
  const retried = refresh(tokens.refreshToken, now + REFRESH_REUSE_GRACE_MS - 1);
  assert.ok(verifyMcpAccessToken(next.accessToken, RESOURCE, now) && verifyMcpAccessToken(retried.accessToken, RESOURCE, now));
  assert.throws(() => refresh(tokens.refreshToken, now + REFRESH_REUSE_GRACE_MS + 1000), oauthCode("invalid_grant"));
  assert.equal(verifyMcpAccessToken(next.accessToken, RESOURCE, now), null);
  assert.throws(() => refresh(next.refreshToken, now + REFRESH_REUSE_GRACE_MS + 1000), oauthCode("invalid_grant"));

  const idle = connected();
  assert.throws(() => refreshTokens({ token: idle.tokens.refreshToken, clientId: idle.client.id }, now + REFRESH_TOKEN_MS + 60_000), oauthCode("invalid_grant"));
});

test("disconnecting an app or changing the password ends its connection, and turning the server off pauses it", async () => {
  const { client, tokens } = connected();
  const id = verifyMcpAccessToken(tokens.accessToken, RESOURCE)!.credentialId;
  assert.ok(mcpCredentialActive(id));
  const form = () => ({ method: "POST", body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: tokens.refreshToken, client_id: client.id }) });
  setMcpServerEnabled(false);
  assert.equal((await consoleFetch(ORIGIN + "/oauth/token", form())).status, 503);
  assert.equal((await consoleFetch(ORIGIN + "/.well-known/oauth-authorization-server")).status, 404);
  setMcpServerEnabled(true);
  assert.equal((await consoleFetch(ORIGIN + "/oauth/token", form())).status, 200);

  const url = `${ORIGIN}/api/settings/mcp-keys`;
  const headers = { Origin: ORIGIN };
  const settings = await (await mcpKeysResponse(new Request(url), async () => ({ id: owner }))).json() as { oauth: boolean; connections: { id: string }[] };
  assert.ok(settings.oauth && settings.connections.some((item) => item.id === id));
  assert.equal(revokeMcpGrant("someone-else", id), false);
  const remove = () => mcpKeysResponse(new Request(`${url}?connection=${id}`, { method: "DELETE", headers }), async () => ({ id: owner }));
  assert.deepEqual([(await remove()).status, (await remove()).status], [200, 404]);
  assert.equal(verifyMcpAccessToken(tokens.accessToken, RESOURCE), null);
  assert.equal(mcpCredentialActive(id), false);

  const second = connected();
  const pending = codeFor(second.client);
  await resetOwnerPassword("Another-Passw0rd!");
  assert.equal(verifyMcpAccessToken(second.tokens.accessToken, RESOURCE), null);
  assert.throws(() => redeemCode({ code: pending, clientId: second.client.id, verifier }), oauthCode("invalid_grant"));
  assert.deepEqual(listMcpGrants(owner), []);
});

test("registration keeps the addresses OMA can use and refuses an app without one", async () => {
  const register = (body: object) => consoleFetch(ORIGIN + "/oauth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  // What Cursor sends.
  const cursor = await register({ client_name: "Cursor\u202e\n", redirect_uris: ["cursor://anysphere.cursor-mcp/oauth/callback", "https://www.cursor.com/agents/mcp/oauth/callback", "http://localhost:8787/callback"] });
  assert.equal(cursor.status, 201);
  const client = await cursor.json() as { client_id: string; client_name: string; redirect_uris: string[]; client_secret?: string };
  assert.deepEqual([client.client_name, client.redirect_uris, client.client_secret],
    ["Cursor", ["https://www.cursor.com/agents/mcp/oauth/callback", "http://localhost:8787/callback"], undefined]);
  for (const uri of ["http://evil.test/cb", "javascript:alert(1)", "https://user:pw@app.test/cb", "https://app.test/cb#x", "/cb"]) {
    const refused = await register({ redirect_uris: [uri] });
    assert.deepEqual([refused.status, (await refused.json() as { error: string }).error], [400, "invalid_redirect_uri"], uri);
  }
  let status = 201;
  for (let i = 0; i < 70 && status !== 429; i++) status = (await register({ redirect_uris: [CALLBACK] })).status;
  assert.equal(status, 429);
});

test("a metadata document names the app, and an app on this computer may use any port", async () => {
  // What Claude Code publishes.
  const id = "https://claude.ai/oauth/claude-code-client-metadata";
  const document = { client_id: id, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"] };
  const find = (clientId: string) => findClient(clientId, async () => document);
  const app = (await find(id))!;
  assert.equal(app.host, "claude.ai");
  assert.ok(redirectUriRegistered(app, "http://localhost:3118/callback") && redirectUriRegistered(app, "http://127.0.0.1:9/callback"));
  for (const uri of ["http://localhost:3118/other", "https://localhost:3118/callback", "http://evil.test/callback", "http://localhost.evil.test/callback"]) {
    assert.equal(redirectUriRegistered(app, uri), false, uri);
  }
  const url = new URL(ORIGIN + "/oauth/authorize?" + new URLSearchParams({
    response_type: "code", client_id: id, redirect_uri: "http://localhost:3118/callback", code_challenge: challenge, code_challenge_method: "S256",
  }));
  const code = (await allow(url, undefined, find)).searchParams.get("code")!;
  redeemCode({ code, clientId: id, redirectUri: "http://localhost:3118/callback", verifier });
  assert.equal(listMcpGrants(owner)[0].clientName, "Claude Code (on this computer)", "a local app isn't shown as claude.ai");

  assert.equal(await findClient(id, async () => ({ ...document, client_id: "https://other.test/x" })), null, "another client's document");
  assert.equal(await findClient(id, async () => { throw new Error("unreachable"); }), null);
});

test("metadata documents are read only from public https addresses", () => {
  assert.ok(metadataDocumentUrl("https://claude.ai/oauth/mcp-oauth-client-metadata"));
  for (const id of ["http://claude.ai/x", "https://claude.ai", "https://claude.ai/", "https://claude.ai:8443/x", "https://127.0.0.1/x", "https://[::1]/x",
    "https://2130706433/x", "https://localhost/x", "https://u:p@claude.ai/x", "https://claude.ai/x#y", "https://claude.ai/a/../x"]) {
    assert.equal(metadataDocumentUrl(id), null, id);
  }
  for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.2", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "::ffff:10.0.0.1", "fe80::1", "fd00::1", "64:ff9b::a00:1", "2002:a00:1::", "2001:db8::1"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["160.79.104.10", "8.8.8.8", "2606:4700::6810:1"]) assert.equal(isPublicAddress(address), true, address);
});

test("over plain http OAuth isn't offered but keys work; the Console's own computer is the exception", async (t) => {
  t.after(() => { process.env.OMA_APP_URL = ORIGIN; });
  const challengeAt = async (origin: string) => {
    process.env.OMA_APP_URL = origin;
    const response = await handleMcpRequest(new Request(origin + "/mcp", { method: "POST" }), tools);
    assert.equal(response.status, 401);
    return response.headers.get("www-authenticate") ?? "";
  };
  assert.match(await challengeAt("http://localhost:3000"), /resource_metadata="http:\/\/localhost:3000\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.doesNotMatch(await challengeAt("http://oma.example.test"), /resource_metadata/);
  assert.equal(authorizationServerMetadata(new Request("http://oma.example.test/x")).status, 404);
  assert.ok(verifyMcpCredential(createMcpApiKey(owner, { name: "Key" }).key, "http://oma.example.test/mcp"));
});

test("a signed-out owner signs in and returns to the whole request, and the app's own calls skip sign-in", async () => {
  const { proxy } = await import("../proxy");
  const asked = "/oauth/authorize?client_id=https%3A%2F%2Fclaude.ai%2Fx&state=a%26b";
  const login = new URL((await proxy(new NextRequest(ORIGIN + asked))).headers.get("location")!);
  assert.equal(login.pathname, "/login");
  assert.equal(signInReturnPath(login.searchParams.get("next")), asked);
  for (const path of ["/oauth/token", "/oauth/register", "/oauth/revoke", "/.well-known/oauth-authorization-server", "/.well-known/oauth-protected-resource/mcp"]) {
    assert.equal((await proxy(new NextRequest(ORIGIN + path))).headers.get("location"), null, path);
  }
});

test("signing in returns to the app's request and nowhere else", () => {
  const path = "/oauth/authorize?client_id=https%3A%2F%2Fclaude.ai%2Fx&state=a%26b";
  assert.equal(signInReturnPath(path), path);
  for (const next of ["/oauth/authorize", "/oauth/authorizer?x=1", "//evil.test/oauth/authorize?x=1", "https://evil.test/oauth/authorize?x=1", "/oauth/token?x=1"]) {
    assert.equal(signInReturnPath(next), undefined, next);
  }
});
