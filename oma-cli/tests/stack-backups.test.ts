import { expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { serveHostAppManager, type AppManagerBackend } from '../src/host-app-manager';
import * as agent from '../src/native-agent';
import { nativeDeploymentSettings } from '../src/native-compose';
import { nativeHostPlatform } from '../src/native-stack';
import * as release from '../src/release';
import { createBackupControl, runQueuedBackup, type BackupControl } from '../src/stack-backups';

const digest = 'ab'.repeat(32), old = '1.2.3', recent = '1.2.4', id = `pre-${old}-Ab12cD`;
const manifest = (version: string) => {
  const platform = release.nativePlatform(nativeHostPlatform());
  return JSON.stringify({ schema: 2, version, platform, images: { console: { ref: release.bundledConsoleRef(version), id: `sha256:${digest}` },
    camofox: `ghcr.io/jo-inc/camofox-browser@sha256:${digest}` }, agent: { [platform]: { asset: release.nativeAgentAsset(version, platform), sha256: digest } } });
};
type Fixture = { dir: string; oma: string; put(files: Record<string, string>): void; get(path: string): string; backups(): string[] };

/** An installed OMA with one backup of another version. */
async function fixture(use: (f: Fixture) => Promise<void>, { installed = recent, backup = id, version = old } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'oma-backups-'))), oma = join(dir, '.oma');
  const put = (files: Record<string, string>) => {
    for (const [name, data] of Object.entries(files)) {
      mkdirSync(dirname(join(oma, name)), { recursive: true, mode: 0o700 });
      writeFileSync(join(oma, name), data, { mode: 0o600 });
    }
  };
  const identity = agent.nativeCallerIdentity();
  const pin = JSON.stringify({ schema: 1, agentUser: String(identity.uid), identity, consoleIdentity: identity, settings: nativeDeploymentSettings(dir, false) });
  const campaign = 'agent/oma/campaigns/launch/config.yaml', running = 'installation_state: installed\nlifecycle_state: resumed\n';
  put({ 'oma-native-stack.json': manifest(installed), 'native-install.json': pin, 'compose.native.yaml': 'installed compose', 'config.yaml': 'ports: {}\n',
    'agent/work': 'now', [campaign]: running, 'console/fixture': 'now', 'catalog-apps/omactl.yml': '', 'logs/none': '',
    [`agent-runtime/releases/${version}/x`]: '', [`agent-runtime/releases/${installed}/x`]: '' });
  put(Object.fromEntries(Object.entries({ 'oma-native-stack.json': manifest(version), 'native-install.json': pin, 'config.yaml': 'ports: {console: 1}\n',
    'agent/work': 'then', [campaign]: running, 'console/fixture': 'then' }).map(([name, data]) => [`backups/${backup}/${name}`, data])));
  try { await use({ dir, oma, put, get: path => readFileSync(join(oma, path), 'utf8'), backups: () => readdirSync(join(oma, 'backups')).sort() }); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

const cli = new URL('./fixtures/interrupted-upgrade.ts', import.meta.url).pathname;
/** Runs the real command against a fixture Agent and Docker. Ctrl+C comes when the fixture holds at `interruptAt`. */
async function oma({ dir }: Fixture, args: string[], interruptAt = '') {
  const child = Bun.spawn([process.execPath, cli, ...args], { cwd: dir, detached: true, env: { ...process.env, HOLD_UPGRADE: interruptAt }, stdout: 'pipe', stderr: 'pipe' });
  const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  if (interruptAt) {
    for (let i = 0; i < 500 && !existsSync(join(dir, 'held')) && child.exitCode === null; i++) await Bun.sleep(20);
    process.kill(-child.pid, 'SIGINT');
    await Bun.sleep(100);
    writeFileSync(join(dir, 'resume'), '');
  }
  await child.exited;
  return { code: child.exitCode, output: (await output).join('') };
}
const unlessRoot = test.skipIf(process.geteuid?.() === 0);

unlessRoot('oma backup rollback goes back to the data and release of a backup, and can itself be undone', () => fixture(async f => {
  writeFileSync(join(f.dir, 'supervisor-version'), recent);
  writeFileSync(join(f.dir, 'console-running'), '');
  const back = await oma(f, ['backup', 'rollback', id]);
  expect(back.code, back.output).toBe(0);
  expect(back.output).toContain(`OMA is back on ${old}`);
  expect([f.get('agent/work'), f.get('console/fixture'), JSON.parse(f.get('oma-native-stack.json')).version]).toEqual(['then', 'then', old]);
  expect(f.get('agent/oma/campaigns/launch/config.yaml')).toContain('lifecycle_state: pausing');
  expect(f.get('config.yaml')).toBe('ports: {}\n');
  expect(readFileSync(join(f.dir, 'supervisor-version'), 'utf8')).toBe(old);
  expect(existsSync(join(f.dir, 'console-running'))).toBe(true);
  const undo = f.backups().find(name => name !== id)!;
  expect(f.backups()).toEqual([id, undo].sort());
  expect(undo).toStartWith(`pre-${recent}-`);
  const forward = await oma(f, ['backup', 'rollback', undo]);
  expect(forward.code, forward.output).toBe(0);
  expect([f.get('agent/work'), f.get('console/fixture'), JSON.parse(f.get('oma-native-stack.json')).version]).toEqual(['now', 'now', recent]);
}), 30_000);

for (const step of ['configure', 'start']) {
  unlessRoot(`Ctrl+C during the ${step} step of a rollback puts everything back`, () => fixture(async f => {
    writeFileSync(join(f.dir, 'supervisor-version'), old);
    writeFileSync(join(f.dir, 'console-running'), '');
    const names = ['oma-native-stack.json', 'native-install.json', 'compose.native.yaml', 'config.yaml', 'agent/work', 'console/fixture', 'agent/oma/campaigns/launch/config.yaml'];
    const before = names.map(f.get);
    const { code, output } = await oma(f, ['backup', 'rollback', `manual-${recent}-Ab12cD`], step);
    expect(code, output).toBe(130);
    expect(names.map(f.get)).toEqual(before);
    expect(readFileSync(join(f.dir, 'supervisor-version'), 'utf8')).toBe(old);
    expect(existsSync(join(f.dir, 'console-running'))).toBe(true);
    expect(f.backups().filter(name => name.startsWith('.'))).toEqual([]);
    expect(f.get(`backups/manual-${recent}-Ab12cD/agent/work`)).toBe('then');
  }, { installed: old, backup: `manual-${recent}-Ab12cD`, version: recent }), 30_000);
}

unlessRoot('oma backup create, list and delete; a stopped OMA stays stopped', () => fixture(async f => {
  const created = await oma(f, ['backup', 'create', '--output', 'json']);
  expect(created.code, created.output).toBe(0);
  const made = f.backups().find(name => name.startsWith('manual-'))!;
  expect(made).toStartWith(`manual-${recent}-`);
  expect(f.get(`backups/${made}/agent/work`)).toBe('now');
  expect(existsSync(join(f.dir, 'supervisor-version'))).toBe(false);
  expect((await oma(f, ['backup', 'list'])).output).toMatch(new RegExp(`${made}.*made by you`));
  expect((await oma(f, ['backup', 'delete', made])).code).toBe(0);
  expect(f.backups()).toEqual([id]);
  for (const args of [['delete', '../agent'], ['rollback', made], ['rollback'], ['nonsense']]) expect((await oma(f, ['backup', ...args])).code).not.toBe(0);
  expect(f.get('agent/work')).toBe('now');
}), 30_000);

const control = (f: Fixture, launches: string[] = [], options = {}) => createBackupControl(f.dir, { installed: recent, ready: () => true,
  checkSpace: async () => {}, launch: async dir => { launches.push(dir); }, ...options });

test('the Console sees each backup with its size, and queues one operation at a time', () => fixture(async f => {
  f.put({ 'backups/pre-fresh-Zz99/agent/x': '', 'backups/pre-1.0.0-Ab12/agent/x': '', 'backups/pre-1.0.0-Ab12/console/x': '',
    'backups/pre-1.0.0-Ab12/oma-native-stack.json': '{}', 'backups/pre-1.0.0-Ab12/native-install.json': '{}' });
  const launches: string[] = [], backups = control(f, launches);
  const { backups: found, free, operation } = await backups.status();
  const by = (name: string) => found.find(backup => backup.id === name);
  expect(by(id)).toMatchObject({ kind: 'automatic', version: old, restorable: true, downloads: false, size: expect.any(Number) });
  expect(by('pre-fresh-Zz99')).toMatchObject({ version: null, restorable: false });
  expect(by('pre-1.0.0-Ab12')).toMatchObject({ restorable: true, downloads: true });
  expect([free > 0, operation]).toEqual([true, null]);
  for (const [input, kind] of [[{ action: 'rollback', id: 'pre-9.9.9-none' }, 'backupMissing'], [{ action: 'rollback', id: 'pre-fresh-Zz99' }, 'backupIncomplete'],
    [{ action: 'delete', id: 'pre-9.9.9-none' }, 'backupMissing']] as const) await expect(backups.change(input)).rejects.toHaveProperty('kind', kind);
  await expect(control(f, launches, { checkSpace: undefined, ready: () => false }).change({ action: 'create' })).rejects.toHaveProperty('kind', 'busy');
  expect(launches).toEqual([]);
  expect((await backups.change({ action: 'rollback', id })).operation).toMatchObject({ state: 'queued', action: 'rollback', backup: id, from: recent, to: old });
  expect(statSync(join(f.oma, 'backup-operation.json')).mode & 0o777).toBe(0o600);
  expect(launches).toEqual([f.dir]);
  // The backup in use can't be deleted under the operation that waits for it.
  for (const input of [{ action: 'create' }, { action: 'delete', id }] as const) await expect(backups.change(input)).rejects.toHaveProperty('kind', 'busy');
}));

test('the worker records its stages and a message without private details', () => fixture(async f => {
  const quiet = spyOn(console, 'error').mockImplementation(() => {}), log = spyOn(console, 'log').mockImplementation(() => {});
  const operation = async () => (await control(f).status()).operation;
  const queue = (action: 'create' | 'rollback') => control(f).change(action === 'create' ? { action } : { action, id });
  try {
    await queue('create');
    await runQueuedBackup(f.dir, { create: async onStage => { onStage('switching'); return `manual-${recent}-Ef34`; }, rollBack: async () => {} });
    expect(await operation()).toMatchObject({ state: 'done', stage: 'switching', backup: `manual-${recent}-Ef34` });
    for (const [error, message] of [['private detail', 'back as it was before'], ['private detail; rollback failed: x', 'could not fully go back']]) {
      await queue('rollback');
      await runQueuedBackup(f.dir, { create: async () => '', rollBack: async () => { throw new Error(error); } });
      const { state, message: shown } = (await operation())!;
      expect([state, shown]).toEqual(['failed', expect.stringContaining(message!)]);
      expect(shown).not.toContain('private detail');
    }
  } finally { process.exitCode = 0; quiet.mockRestore(); log.mockRestore(); }
}));

test('only the Console operator can manage backups, and the host can turn that off', () => fixture(async f => {
  const operator = 'a'.repeat(64), reader = 'b'.repeat(64);
  let policy = {};
  const backups: BackupControl = control(f);
  const server = serveHostAppManager({ port: 0, operatorKey: operator, inventoryKey: reader, adapter: {} as AppManagerBackend, backups, consolePolicy: () => policy });
  const call = async (key: string, body?: object) => (await fetch(`http://127.0.0.1:${server.port}/backups`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) })).status;
  try {
    expect([await call(reader), await call(reader, { action: 'delete', id })]).toEqual([403, 403]);
    expect(await call(operator)).toBe(200);
    for (const bad of [{ action: 'delete', id: '../../agent' }, { action: 'create', id }, { action: 'rollback' }]) expect(await call(operator, bad)).toBe(400);
    policy = { 'settings.backups': false };
    expect(await call(operator, { action: 'delete', id })).toBe(403);
    expect(f.backups()).toEqual([id]);
    policy = {};
    expect(await call(operator, { action: 'delete', id })).toBe(200);
    expect(f.backups()).not.toContain(id);
  } finally { await server.close(); }
}));
