/** Settings → Updates & backups, the backups: the host bridge behind it and what the page shows in each state. */

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import Module, { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BackupSettings } from "../components/backup-settings";
import { backupStatus, dataSize, fetchBackups, type BackupStatus } from "../lib/backups";
import { backupsResponse, readBackups } from "../lib/server/apps-http";
import { backupsChanged } from "../lib/server/settings-events";

// The sign-in proxy reaches `server-only` modules, which load only on the server under Next.js.
const require = createRequire(import.meta.url);
const serverOnly = new Module(require.resolve("server-only"));
serverOnly.exports = {};
serverOnly.loaded = true;
require.cache[require.resolve("server-only")] = serverOnly;

const origin = "http://localhost:3000", key = "a".repeat(64);
const made = { id: "manual-1.2.3-Ab12cD", kind: "manual", version: "1.2.3", created_at: "2026-01-02T03:04:05.000Z", size: 2_500_000_000, restorable: true, downloads: false } as const;
const older = { ...made, id: "pre-1.2.2-Ef34gH", kind: "automatic", version: "1.2.2", downloads: true } as const;
const failed = { ...made, id: "failed-Ij56kL", kind: "failed", version: null, restorable: false } as const;
const ready: BackupStatus = { installed: "1.2.3", backups: [made, older, failed], free: 9e9, operation: null };
const operation = { id: "x", action: "rollback", backup: older.id, state: "running", from: "1.2.3", to: "1.2.2", stage: "switching", started_at: "2026-01-02T03:04:05.000Z" } as const;

async function host(t: TestContext) {
  const calls: { path?: string; auth?: string; body: unknown }[] = [];
  const answer = { status: 200, body: { ...ready, internal: key } as unknown };
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) text += chunk;
    calls.push({ path: request.url, auth: request.headers.authorization, body: text ? JSON.parse(text) : undefined });
    response.writeHead(answer.status, { "Content-Type": "application/json" }).end(JSON.stringify(answer.body));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const dir = await mkdtemp(join(tmpdir(), "oma-backups-")), before = { ...process.env };
  await writeFile(join(dir, "key"), key);
  process.env.OMA_APP_MANAGER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.OMA_APP_MANAGER_API_KEY_FILE = join(dir, "key");
  t.after(async () => { process.env = before; server.closeAllConnections(); server.close(); await rm(dir, { recursive: true }); });
  return { calls, answer };
}
function ask(body?: unknown, { site = origin, who = async () => ({ id: "owner" }) as { id: string } | null } = {}) {
  return backupsResponse(new Request(`${origin}/api/settings/backups`, body === undefined ? {} : {
    method: "POST", headers: { origin: site, "sec-fetch-site": site === origin ? "same-origin" : "cross-site", "content-type": "application/json" }, body: JSON.stringify(body),
  }), who);
}

test("a signed-in owner reads and changes backups; nobody else reaches the host", async (t) => {
  const { calls, answer } = await host(t);
  const rollback = { action: "rollback", id: older.id };
  assert.equal((await ask(undefined, { who: async () => null })).status, 401);
  assert.equal((await ask(rollback, { site: "https://evil.example" })).status, 403);
  for (const bad of [{ action: "rollback" }, { action: "delete", id: "../agent" }, { action: "create", id: made.id }]) assert.equal((await ask(bad)).status, 422);
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await ask()).json(), ready);
  assert.equal((await ask(rollback)).status, 200);
  assert.deepEqual(calls.map(({ path, auth, body }) => [path, auth, body]), [["/backups", `Bearer ${key}`, undefined], ["/backups", `Bearer ${key}`, rollback]]);
  answer.status = 507;
  answer.body = { error: key };
  const refused = await ask({ action: "create" });
  assert.equal(refused.status, 507);
  assert.match(await refused.text(), /free disk space/);
  assert.equal(await readBackups(), null);
});

test("a signed-out request gets the route's own 401, not the sign-in page", async () => {
  const { proxy } = await import("../proxy");
  assert.equal((await proxy(new NextRequest(origin + "/api/settings/backups"))).headers.get("location"), null);
  assert.match((await proxy(new NextRequest(origin + "/settings/backups"))).headers.get("location") ?? "", /\/login\?next=%2Fsettings%2Fbackups$/);
  const token = `x.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.x`;
  const signedIn = await proxy(new NextRequest(origin + "/settings/backups", { headers: { cookie: `oma_access=${token}` } }));
  assert.equal(signedIn.headers.get("location"), origin + "/settings/updates", "Backups moved to the Updates page");
});

test("only the kind of change is counted, never which backup", () => {
  assert.deepEqual(backupsChanged({ action: "rollback", id: older.id }), ["backups_changed", { action: "rollback" }]);
  assert.equal(backupsChanged({ action: "other" }), null);
});

test("the page offers what each backup allows, and shows the running and the failed operation", () => {
  const page = (initial: BackupStatus | null) => renderToStaticMarkup(createElement(BackupSettings, { initial }));
  const list = page(ready);
  assert.match(list, /Back up now[\s\S]*Made by you · OMA 1\.2\.3 · 2\.5 GB/);
  for (const { id, restorable } of ready.backups) {
    assert.equal(list.includes(`aria-label="Roll back to ${id}"`), restorable, id);
    assert.ok(list.includes(`aria-label="Delete ${id}"`), id);
  }
  assert.doesNotMatch(page({ ...ready, editable: false }), /<button/);
  const running = page({ ...ready, operation });
  assert.match(running, /Going back to OMA 1\.2\.2/);
  assert.doesNotMatch(running, /<button/);
  assert.match(page({ ...ready, operation: { ...operation, state: "failed", message: "It stayed as it was." } }), /Back up now[\s\S]*role="alert">It stayed as it was\./);
  assert.match(page({ ...ready, installed: "1.2.2", operation: { ...operation, state: "done" } }), /campaigns that were running are paused/);
  assert.match(page({ ...ready, backups: [] }), /No backups yet/);
  assert.match(page(null), /isn’t answering/);
  assert.deepEqual([dataSize(10), dataSize(12_400_000), dataSize(2_500_000_000)], ["1 MB", "12 MB", "2.5 GB"]);
});

test("the page notices a Console that has no backups page, as an older version has after a rollback", async (t) => {
  const answers: Record<string, unknown>[] = [
    { status: 404, ok: false, type: "basic", json: async () => { throw new Error("html"); } }, { status: 0, ok: false, type: "opaqueredirect", json: async () => { throw new Error("none"); } },
    { status: 401, ok: false, type: "basic", json: async () => ({ error: "Sign in" }) }, { status: 200, ok: true, type: "basic", json: async () => backupStatus.parse(ready) }];
  t.mock.method(globalThis, "fetch", async () => answers.shift());
  assert.equal((await fetchBackups()).unsupported, true);
  assert.equal((await fetchBackups()).unsupported, true);
  assert.deepEqual([(await fetchBackups()).signedOut, (await fetchBackups()).status], [true, ready]);
});
