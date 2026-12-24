import { expect, test } from 'bun:test';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { run } from '../src/docker';
import { addToSnapshot, discardLiveCopy, discardStagedBackup, finishLiveCopy, listNativeBackups, nativeBackup, pruneNativeSnapshots, restoreNativeState, retireBackup, snapshotNativeState, stageBackup, startLiveCopy, useStagedBackup } from '../src/native-backup';

function fixture(use: (home: string) => void) {
  const home = mkdtempSync(join(tmpdir(), 'oma-native-backup-'));
  try { use(home); }
  finally { run("/bin/chmod", ["-R", "--", "u+rwx", home], true); rmSync(home, { recursive: true, force: true }); }
}

test('restores stopped writers, keys and exact manifest without rewriting snapshot or catalog', () => fixture(home => {
  for (const dir of ['agent', 'console', 'keys', 'catalog-apps', 'connector-private', 'app-inventory-private']) mkdirSync(join(home, dir));
  const put = (path: string, value: string) => writeFileSync(join(home, path), value);
  const old = { 'agent/.env': 'synthetic service key', 'console/oma.sqlite': 'old database', 'console/oma.sqlite-wal': 'committed WAL', 'console/.integration-key': 'old encryption key', 'keys/gateway.key': 'old export', 'keys/app-manager.key': 'old console fixture', 'connector-private/wordpress.json': 'old connector fixture', 'app-inventory-private/inventory.key': 'old inventory fixture', 'camofox.key': 'old sidecar key', 'oma-native-stack.json': 'old version' };
  for (const [path, value] of Object.entries(old)) put(path, value);
  mkdirSync(join(home, 'app-provision-private'), { mode: 0o700 });
  put('app-provision-private/provision.key', 'old provision fixture');
  put('catalog-apps/version', 'keep catalog online');
  const snapshot = snapshotNativeState(home, '1.0.0');
  expect(statSync(snapshot).mode & 0o777).toBe(0o700);
  expect(existsSync(join(snapshot, 'catalog-apps/version'))).toBe(false);
  for (const path of Object.keys(old)) put(path, 'candidate overwrite');
  put('catalog-apps/version', 'catalog changed outside the stack');
  put('app-provision-private/provision.key', 'candidate provision fixture');
  restoreNativeState(home, snapshot);
  for (const [path, value] of Object.entries(old)) {
    expect(readFileSync(join(home, path), 'utf8')).toBe(value);
    expect(readFileSync(join(snapshot, path), 'utf8')).toBe(value);
  }
  expect(readFileSync(join(home, 'catalog-apps/version'), 'utf8')).toBe('catalog changed outside the stack');
  expect(readFileSync(join(home, 'app-provision-private/provision.key'), 'utf8')).toBe('old provision fixture');
  expect(statSync(join(home, 'app-provision-private')).mode & 0o777).toBe(0o700);
}));

test('fresh rollback parks candidate files without creating a previous manifest', () => fixture(home => {
  const snapshot = snapshotNativeState(home, 'fresh');
  mkdirSync(join(home, 'agent'));
  writeFileSync(join(home, 'agent/.env'), 'candidate fixture');
  restoreNativeState(home, snapshot);
  expect(existsSync(join(home, 'agent'))).toBe(false);
  expect(existsSync(join(home, 'oma-native-stack.json'))).toBe(false);
}));

test('reject a symlinked managed copy or backup root', () => fixture(home => {
  symlinkSync('.', join(home, 'agent'));
  expect(() => snapshotNativeState(home, 'fresh')).toThrow(/agent/);
  rmSync(join(home, 'agent'));
  symlinkSync('.', join(home, 'backups'));
  expect(() => snapshotNativeState(home, 'fresh')).toThrow(/backups/);
}));

test('snapshots skip the uv package cache but keep other Agent data, and rollback reuses the candidate cache', () => fixture(home => {
  mkdirSync(join(home, 'agent/cache/uv/archive'), { recursive: true });
  mkdirSync(join(home, 'agent/cache/oma-brand'), { recursive: true });
  writeFileSync(join(home, 'agent/cache/uv/archive/wheel'), 'large package cache');
  writeFileSync(join(home, 'agent/cache/oma-brand/logo.svg'), 'brand asset');
  writeFileSync(join(home, 'agent/.env'), 'old agent');
  const snapshot = snapshotNativeState(home, '1.0.0');
  expect(existsSync(join(snapshot, 'agent/cache/uv'))).toBe(false);
  expect(readFileSync(join(snapshot, 'agent/cache/oma-brand/logo.svg'), 'utf8')).toBe('brand asset');
  expect(statSync(join(snapshot, 'agent')).mode & 0o777).toBe(statSync(join(home, 'agent')).mode & 0o777);
  writeFileSync(join(home, 'agent/.env'), 'candidate agent');
  restoreNativeState(home, snapshot);
  expect(readFileSync(join(home, 'agent/.env'), 'utf8')).toBe('old agent');
  expect(readFileSync(join(home, 'agent/cache/uv/archive/wheel'), 'utf8')).toBe('large package cache');
}));

test('pruning keeps the newest snapshots and failed candidate and removes interrupted staging', () => fixture(home => {
  const root = join(home, 'backups');
  mkdirSync(root, { mode: 0o700 });
  const names = ['pre-1.0.0-a', 'pre-1.1.0-b', 'pre-1.2.0-c', 'failed-x', 'failed-y', '.staging-1.3.0-z', '.restore-q'];
  names.forEach(name => mkdirSync(join(root, name)));
  mkdirSync(join(root, 'pre-1.0.0-a/agent/ro'), { recursive: true });
  writeFileSync(join(root, 'pre-1.0.0-a/agent/ro/file'), 'x');
  chmodSync(join(root, 'pre-1.0.0-a/agent/ro'), 0o555);
  names.forEach((name, i) => utimesSync(join(root, name), 1_000 + i, 1_000 + i));
  writeFileSync(join(root, 'notes.txt'), 'operator file');
  expect(pruneNativeSnapshots(home).sort()).toEqual(['.restore-q', '.staging-1.3.0-z', 'failed-x', 'pre-1.0.0-a']);
  expect(readdirSync(root).sort()).toEqual(['failed-y', 'notes.txt', 'pre-1.1.0-b', 'pre-1.2.0-c']);
  expect(pruneNativeSnapshots(join(home, 'missing'))).toEqual([]);
}));

test('snapshots keep hard links, timestamps and modes inside the Agent home while leaving out the uv cache', () => fixture(home => {
  mkdirSync(join(home, 'agent/a'), { recursive: true }); mkdirSync(join(home, 'agent/b')); mkdirSync(join(home, 'agent/cache/uv'), { recursive: true });
  writeFileSync(join(home, 'agent/a/model.bin'), 'shared bytes'); linkSync(join(home, 'agent/a/model.bin'), join(home, 'agent/b/model.bin'));
  writeFileSync(join(home, 'agent/cache/uv/wheel'), 'cache');
  chmodSync(join(home, 'agent/b'), 0o750);
  utimesSync(join(home, 'agent/cache'), 1_000_000, 1_000_000); utimesSync(join(home, 'agent/a'), 2_000_000, 2_000_000);
  const snapshot = snapshotNativeState(home, '1.0.0');
  const a = statSync(join(snapshot, 'agent/a/model.bin')), b = statSync(join(snapshot, 'agent/b/model.bin'));
  expect(a.ino).toBe(b.ino);
  expect(statSync(join(snapshot, 'agent/a')).mtimeMs).toBe(2_000_000_000);
  expect(statSync(join(snapshot, 'agent/b')).mode & 0o777).toBe(0o750);
  expect(existsSync(join(snapshot, 'agent/cache'))).toBe(true);
  expect(existsSync(join(snapshot, 'agent/cache/uv'))).toBe(false);
  expect(readFileSync(join(home, 'agent/cache/uv/wheel'), 'utf8')).toBe('cache');
  expect(readdirSync(join(home, 'backups')).filter(n => n.startsWith('.'))).toEqual([]);
}));

test('a cache left parked by an interrupted snapshot goes back before the next one', () => fixture(home => {
  mkdirSync(join(home, 'agent/cache'), { recursive: true });
  mkdirSync(join(home, 'backups/.parked-agent-cache-uv'), { recursive: true, mode: 0o700 });
  chmodSync(join(home, 'backups'), 0o700);
  writeFileSync(join(home, 'backups/.parked-agent-cache-uv/wheel'), 'stranded cache');
  const snapshot = snapshotNativeState(home, '1.0.0');
  expect(readFileSync(join(home, 'agent/cache/uv/wheel'), 'utf8')).toBe('stranded cache');
  expect(existsSync(join(snapshot, 'agent/cache/uv'))).toBe(false);
  expect(existsSync(join(home, 'backups/.parked-agent-cache-uv'))).toBe(false);
}));

/** Every path under a folder with its kind, mode, time and content, leaving out the uv cache. */
function tree(root: string, path = ''): Record<string, unknown> {
  return Object.fromEntries(readdirSync(join(root, path)).sort().flatMap(name => {
    const key = join(path, name), info = lstatSync(join(root, key));
    if (key === 'cache/uv') return [];
    if (info.isSymbolicLink()) return [[key, readlinkSync(join(root, key))]];
    const own = [key, { mode: info.mode, at: Math.floor(info.mtimeMs), ...(info.isFile() ? { data: readFileSync(join(root, key), 'utf8') } : {}) }];
    return info.isDirectory() ? [own, ...Object.entries(tree(root, key))] : [own];
  }));
}

test('a live copy brought up to date matches the stopped Agent exactly', () => fixture(home => {
  const agent = join(home, 'agent'), put = (path: string, data: string) => writeFileSync(join(agent, path), data);
  for (const dir of ['same', 'gone', 'cache/uv', 'cache/other', 'becomes-file', 'locked']) mkdirSync(join(agent, dir), { recursive: true });
  for (const path of ['same/kept', 'same/edited', 'same/same-size', 'gone/file', 'cache/uv/wheel', 'cache/other/asset', 'becomes-file/x', 'becomes-dir', 'removed', 'moded', 'locked/file']) put(path, 'before');
  symlinkSync('same/kept', join(agent, 'link'));
  chmodSync(join(agent, 'locked'), 0o500);
  mkdirSync(join(home, 'console'));
  writeFileSync(join(home, 'console/oma.sqlite'), 'rows');
  const past = new Date('2026-01-02T03:04:05Z');
  utimesSync(join(agent, 'same/same-size'), past, past);

  const copy = startLiveCopy(home, '1.0.0');
  expect(readdirSync(join(home, 'backups')).every(name => name.startsWith('.staging-'))).toBe(true);
  put('same/edited', 'after, and longer');
  // Same size and the same old modification time: only the change time tells.
  put('same/same-size', 'AFTER!');
  utimesSync(join(agent, 'same/same-size'), past, past);
  put('same/added', 'new');
  mkdirSync(join(agent, 'new/deep'), { recursive: true });
  put('new/deep/file', 'new');
  rmSync(join(agent, 'gone'), { recursive: true });
  rmSync(join(agent, 'removed'));
  rmSync(join(agent, 'becomes-file'), { recursive: true });
  put('becomes-file', 'file now');
  rmSync(join(agent, 'becomes-dir'));
  mkdirSync(join(agent, 'becomes-dir'));
  chmodSync(join(agent, 'moded'), 0o600);
  rmSync(join(agent, 'link'));
  symlinkSync('same/edited', join(agent, 'link'));

  const snapshot = finishLiveCopy(home, copy, ['console']);
  expect(tree(join(snapshot, 'agent'))).toEqual(tree(agent));
  expect(existsSync(join(snapshot, 'agent/cache/uv'))).toBe(false);
  expect(existsSync(join(snapshot, 'console'))).toBe(false);
  addToSnapshot(home, snapshot, 'console');
  expect(readFileSync(join(snapshot, 'console/oma.sqlite'), 'utf8')).toBe('rows');
  expect(readdirSync(join(home, 'backups'))).toEqual([basename(snapshot)]);
}));

test('a rollback leaves untouched state alone, and an abandoned live copy leaves nothing', () => fixture(home => {
  for (const dir of ['agent', 'console']) mkdirSync(join(home, dir));
  writeFileSync(join(home, 'agent/data'), 'old');
  writeFileSync(join(home, 'console/data'), 'old');
  const snapshot = snapshotNativeState(home, '1.0.0', ['console']);
  writeFileSync(join(home, 'agent/data'), 'candidate');
  writeFileSync(join(home, 'console/data'), 'written during the switch');
  restoreNativeState(home, snapshot, ['console']);
  expect(readFileSync(join(home, 'agent/data'), 'utf8')).toBe('old');
  expect(readFileSync(join(home, 'console/data'), 'utf8')).toBe('written during the switch');
  const before = readdirSync(join(home, 'backups'));
  discardLiveCopy(startLiveCopy(home, '1.0.0'));
  expect(readdirSync(join(home, 'backups'))).toEqual(before);
}));

function installation(home: string) {
  for (const dir of ['agent/cache/uv', 'console', 'keys']) mkdirSync(join(home, dir), { recursive: true });
  const put = (path: string, value: string) => { mkdirSync(join(home, path, '..'), { recursive: true }); writeFileSync(join(home, path), value); };
  for (const name of ['oma-native-stack.json', 'native-install.json', 'config.yaml', 'agent/data', 'console/oma.sqlite', 'keys/gateway.key']) put(name, 'then');
  return { put, get: (path: string) => readFileSync(join(home, path), 'utf8') };
}

test('a backup brings back data and keys, pauses its running campaigns, and leaves host settings and itself alone', () => fixture(home => {
  const { put, get } = installation(home);
  const config = (id: string) => `agent/oma/campaigns/${id}/config.yaml`;
  put(config('running'), 'id: running\n# owner note\ninstallation_state: installed\nlifecycle_state: resumed\nnotes:\n  lifecycle_state: resumed\n');
  put(config('implicit'), 'id: implicit\ninstallation_state: installed');
  const untouched = { stopped: 'installation_state: installed\nlifecycle_state: paused\n', draft: 'installation_state: draft\n', broken: 'a: [\n' };
  for (const [id, text] of Object.entries(untouched)) put(config(id), text);
  chmodSync(join(home, config('running')), 0o600);
  const id = basename(snapshotNativeState(home, '1.2.3', [], 'manual'));
  expect(id).toMatch(/^manual-1\.2\.3-/);
  for (const path of ['agent/data', 'console/oma.sqlite', 'keys/gateway.key', 'config.yaml', 'native-install.json', 'oma-native-stack.json']) put(path, 'now');
  put('agent/later', 'made since');
  put('agent/cache/uv/wheel', 'cached');
  const staged = stageBackup(home, id);
  expect(get('agent/data')).toBe('now');
  useStagedBackup(home, staged);
  discardStagedBackup(staged);
  for (const path of ['agent/data', 'console/oma.sqlite', 'keys/gateway.key']) expect(get(path)).toBe('then');
  for (const path of ['config.yaml', 'native-install.json', 'oma-native-stack.json']) expect(get(path)).toBe('now');
  expect(existsSync(join(home, 'agent/later'))).toBe(false);
  expect(get('agent/cache/uv/wheel')).toBe('cached');
  expect(get(config('running'))).toBe('id: running\n# owner note\ninstallation_state: installed\nlifecycle_state: pausing\nnotes:\n  lifecycle_state: resumed\n');
  expect(get(config('implicit'))).toBe('id: implicit\ninstallation_state: installed\nlifecycle_state: pausing\n');
  for (const [campaign, text] of Object.entries(untouched)) expect(get(config(campaign))).toBe(text);
  expect(statSync(join(home, config('running'))).mode & 0o777).toBe(0o600);
  expect(get(`backups/${id}/${config('running')}`)).toContain('installed\nlifecycle_state: resumed');
  expect(readdirSync(join(home, 'backups'))).toEqual([id]);
}));

test('a campaign that is a symlink out of the backup is never followed', () => fixture(home => {
  const { put, get } = installation(home);
  put('outside/config.yaml', 'installation_state: installed\n');
  mkdirSync(join(home, 'agent/oma/campaigns/file'), { recursive: true });
  symlinkSync(join(home, 'outside'), join(home, 'agent/oma/campaigns/folder'));
  symlinkSync(join(home, 'outside/config.yaml'), join(home, 'agent/oma/campaigns/file/config.yaml'));
  useStagedBackup(home, stageBackup(home, basename(snapshotNativeState(home, '1.2.3'))));
  expect(get('outside/config.yaml')).toBe('installation_state: installed\n');
}));

test('lists what can be rolled back to; pruning spares manual backups and the one in use', () => fixture(home => {
  installation(home);
  const at = (id: string, day: number) => utimesSync(join(home, 'backups', id), day, day);
  const manual = basename(snapshotNativeState(home, '1.0.0', [], 'manual')), partial = basename(snapshotNativeState(home, '1.0.0', ['console']));
  const automatic = ['1.0.1', '1.0.2', '1.0.3'].map(version => basename(snapshotNativeState(home, version)));
  mkdirSync(join(home, 'backups/failed-Ab12cD'));
  mkdirSync(join(home, 'backups/something-else'));
  [manual, partial, ...automatic, 'failed-Ab12cD'].forEach((id, index) => at(id, 1000 + index));
  expect(listNativeBackups(home).map(({ id, kind, version, complete }) => [id, kind, version, complete])).toEqual([
    ['failed-Ab12cD', 'failed', null, false], [automatic[2], 'automatic', '1.0.3', true], [automatic[1], 'automatic', '1.0.2', true],
    [automatic[0], 'automatic', '1.0.1', true], [partial, 'automatic', '1.0.0', false], [manual, 'manual', '1.0.0', true]]);
  expect(() => stageBackup(home, partial)).toThrow('can not be restored');
  for (const id of ['../agent', 'something-else', '.staging-1.0.0-x', '']) expect(nativeBackup(home, id)).toBeUndefined();
  expect(pruneNativeSnapshots(home, { snapshots: 2, failed: 1, id: automatic[0] })).toEqual([partial]);
  expect(retireBackup(home, manual)).toBe(join(home, 'backups', `.staging-deleted-${manual}`));
  expect(nativeBackup(home, manual)).toBeUndefined();
  expect(retireBackup(home, manual)).toBeUndefined();
  pruneNativeSnapshots(home);
  expect(readdirSync(join(home, 'backups')).sort()).toEqual([automatic[1], automatic[2], 'failed-Ab12cD', 'something-else'].sort() as string[]);
}));
