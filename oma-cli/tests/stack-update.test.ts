import { expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveHostAppManager, type AppManagerBackend } from '../src/host-app-manager';
import { nativeHostPlatform } from '../src/native-stack';
import * as release from '../src/release';
import { createUpdateControl, runQueuedUpdate, type UpdateControl } from '../src/stack-update';

const digest = 'ab'.repeat(32), installed = '1.2.3', next = '1.2.4';
const id = '26fe06fb-4532-42b1-b20e-b346722574b4';

async function fixture(use: (f: { dir: string; oma: string; journal(): any; write(change: object): void; control(options?: object): UpdateControl; launches: string[] }) => Promise<void>) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'oma-update-'))), oma = join(dir, '.oma'), launches: string[] = [];
  mkdirSync(join(oma, 'logs'), { recursive: true, mode: 0o700 });
  const platform = release.nativePlatform(nativeHostPlatform());
  writeFileSync(join(oma, 'oma-native-stack.json'), JSON.stringify({ schema: 2, version: installed, platform,
    images: { console: { ref: release.bundledConsoleRef(installed), id: `sha256:${digest}` }, camofox: `ghcr.io/jo-inc/camofox-browser@sha256:${digest}` },
    agent: { [platform]: { asset: release.nativeAgentAsset(installed, platform), sha256: digest } } }), { mode: 0o600 });
  const path = join(oma, 'update.json');
  try {
    await use({ dir, oma, launches, journal: () => JSON.parse(readFileSync(path, 'utf8')),
      write: change => writeFileSync(path, JSON.stringify({ schema: 1, id, state: 'queued', from: installed, to: next, stage: 'downloading',
        started_at: new Date().toISOString(), ...change }), { mode: 0o600 }),
      control: options => createUpdateControl(dir, { installed, ready: () => true, versions: async () => [next, installed], cliReleases: async () => [],
        launch: async directory => { launches.push(directory); }, ...options }) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('offers a newer release, keeps the answer for an hour, and still answers when the release server does not', () => fixture(async ({ control }) => {
  let calls = 0, down = false, at = 1e12;
  const updates = control({ now: () => at, versions: async () => { calls++; if (down) throw new Error('offline'); return [next, installed]; } });
  expect(await updates.status()).toMatchObject({ installed, latest: next, available: true, check_failed: false, operation: null });
  at += 30 * 60_000;
  await updates.status();
  expect(calls).toBe(1);
  down = true;
  expect(await updates.check()).toMatchObject({ latest: next, available: true, check_failed: true });
  expect(await control({ versions: async () => [installed] }).status()).toMatchObject({ latest: installed, available: false });
}));

test('queues the offered version once, and refuses any other', () => fixture(async ({ control, journal, launches, dir, oma }) => {
  const updates = control();
  await expect(updates.apply('9.9.9')).rejects.toHaveProperty('kind', 'updateStale');
  await expect(updates.apply(installed)).rejects.toHaveProperty('kind', 'updateStale');
  await expect(control({ ready: () => false }).apply(next)).rejects.toHaveProperty('kind', 'busy');
  await expect(control({ versions: async () => { throw new Error('offline'); } }).apply(next)).rejects.toHaveProperty('kind', 'updateCheck');
  expect(launches).toEqual([]);
  expect(await updates.apply(next)).toMatchObject({ operation: { state: 'queued', from: installed, to: next } });
  expect(launches).toEqual([dir]);
  expect(journal()).toMatchObject({ state: 'queued', to: next });
  expect(statSync(join(oma, 'update.json')).mode & 0o777).toBe(0o600);
  await expect(updates.apply(next)).rejects.toHaveProperty('kind', 'busy');
}));

test('an update whose worker died reads as failed and can be tried again', () => fixture(async ({ control, write }) => {
  const updates = control();
  write({ state: 'running', pid: process.pid });
  expect((await updates.status()).operation).toMatchObject({ state: 'running' });
  const gone = Bun.spawn(['/usr/bin/true']);
  await gone.exited;
  write({ state: 'running', pid: gone.pid });
  expect((await updates.status()).operation).toMatchObject({ state: 'failed', message: expect.stringContaining('interrupted') });
  write({ started_at: new Date(Date.now() - 120_000).toISOString() });
  expect((await updates.status()).operation).toMatchObject({ state: 'failed' });
  expect(await updates.apply(next)).toMatchObject({ operation: { state: 'queued' } });
}));

test('the worker updates the CLI first, continues in the new one, and records each stage', () => fixture(async ({ dir, write, journal }) => {
  write({});
  const relaunched: string[] = [], versions: string[] = [], stages: string[] = [];
  const upgrade = async (version: string, onStage: (stage: any) => void) => {
    versions.push(version);
    for (const stage of ['preparing', 'switching'] as const) { onStage(stage); stages.push(journal().stage); }
  };
  await runQueuedUpdate(dir, { upgrade, updateCli: async () => '/new/oma', relaunch: async (_dir, executable) => { relaunched.push(executable); } });
  expect([relaunched, versions]).toEqual([['/new/oma'], []]);
  expect(journal()).toMatchObject({ state: 'queued', cli_checked: true });
  await runQueuedUpdate(dir, { upgrade, updateCli: async () => { throw new Error('checked twice'); } });
  expect([versions, stages]).toEqual([[next], ['preparing', 'switching']]);
  expect(journal()).toMatchObject({ state: 'done', stage: 'switching' });
  await runQueuedUpdate(dir, { upgrade });
  expect(versions).toEqual([next]);
}));

test('a CLI that cannot update does not stop the stack; a failed upgrade reports a safe message', () => fixture(async ({ dir, write, journal }) => {
  const quiet = [spyOn(console, 'error').mockImplementation(() => {}), spyOn(console, 'warn').mockImplementation(() => {})];
  try {
    for (const [error, message] of [['private detail', 'went back to the previous version'], ['private detail; rollback failed: x', 'could not fully go back']]) {
      write({});
      await runQueuedUpdate(dir, { updateCli: async () => { throw new Error('no network'); }, upgrade: async () => { throw new Error(error); } });
      expect(journal()).toMatchObject({ state: 'failed', message: expect.stringContaining(message!) });
      expect(journal().message).not.toContain('private detail');
    }
  } finally { process.exitCode = 0; for (const mock of quiet) mock.mockRestore(); }
}));

test('only the Console operator can read or start updates, and the host can turn them off', () => fixture(async ({ control, launches }) => {
  const operator = 'a'.repeat(64), reader = 'b'.repeat(64);
  let policy = {};
  const server = serveHostAppManager({ port: 0, operatorKey: operator, inventoryKey: reader, adapter: {} as AppManagerBackend, updates: control(), consolePolicy: () => policy });
  const call = (key: string, body?: object) => fetch(`http://127.0.0.1:${server.port}/update`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  try {
    expect((await call(reader)).status).toBe(403);
    expect((await call(reader, { action: 'apply', version: next })).status).toBe(403);
    expect(await (await call(operator)).json()).toMatchObject({ installed, latest: next, available: true });
    expect((await call(operator, { action: 'apply', version: '../../x' })).status).toBe(400);
    policy = { 'settings.updates': false };
    expect(await (await call(operator)).json()).toMatchObject({ editable: false });
    expect((await call(operator, { action: 'apply', version: next })).status).toBe(403);
    expect(launches).toEqual([]);
    policy = {};
    expect((await call(operator, { action: 'apply', version: next })).status).toBe(202);
    expect(launches).toHaveLength(1);
  } finally { await server.close(); }
}));
