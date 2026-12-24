import { chmodSync, chownSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readlinkSync, renameSync, rmSync, utimesSync, type BigIntStats } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { run } from './docker';
import { operatorConfigName } from './operator-config';

const state = ['agent', 'console', 'keys', 'connector-private', 'app-inventory-private', 'app-provision-private', 'camofox.key', 'oma-native-stack.json', 'native-install.json', 'compose.native.yaml', operatorConfigName] as const;
const directories = new Set(['agent', 'console', 'keys', 'connector-private', 'app-inventory-private', 'app-provision-private']);
const regular = (path: string, directory: boolean) => {
  try {
    const info = lstatSync(path);
    if (directory ? !info.isDirectory() : !info.isFile()) throw new Error(`Unsafe managed path: ${path}`);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
};
// macOS cp copies hard-linked files as separate files; ditto keeps the links, modes,
// timestamps, extended attributes and ACLs.
const copy = (source: string, dest: string) => process.platform === 'linux'
  ? run('/bin/cp', ['--reflink=auto', '-a', '--', source, dest], true)
  : run('/usr/bin/ditto', ['--', source, dest], true);

/**
 * Regenerable caches left out of snapshots. The uv package cache alone can be
 * gigabytes; the Agent refills it from the release payload or the network. Brand
 * assets, creatives and runtime environments elsewhere under the Agent stay included.
 */
const snapshotExclusions: Record<string, string[][]> = { agent: [['cache', 'uv']] };

const parkedName = (name: string, path: string[]) => `.parked-${[name, ...path].join('-')}`;

/**
 * Move excluded caches into the private backups directory for the length of the copy,
 * so each state entry can be copied in one pass that keeps ownership, timestamps,
 * extended attributes and hard links. A rename within one filesystem is instant; if it
 * can't be done (another filesystem), the cache is simply included in the snapshot.
 */
function parkExcluded(home: string, root: string) {
  const parked: { from: string; to: string }[] = [];
  for (const [name, paths] of Object.entries(snapshotExclusions)) {
    for (const path of paths) {
      const from = join(home, name, ...path), to = join(root, parkedName(name, path));
      if (!regular(from, true) || lstatSync(to, { throwIfNoEntry: false })) continue;
      try { renameSync(from, to); parked.push({ from, to }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error; }
    }
  }
  return parked;
}

/** Put caches back, including any left parked by an interrupted earlier snapshot. */
function unparkExcluded(home: string, root: string) {
  for (const [name, paths] of Object.entries(snapshotExclusions)) {
    for (const path of paths) {
      const from = join(home, name, ...path), to = join(root, parkedName(name, path));
      if (!regular(to, true)) continue;
      if (!lstatSync(from, { throwIfNoEntry: false }) && regular(dirname(from), true)) renameSync(to, from);
      else removeTree(to);
    }
  }
}

/** Remove a tree even when it holds read-only directories, as package caches can. */
export function removeTree(path: string) {
  try { rmSync(path, { recursive: true, force: true }); }
  catch (error) {
    // Bun 1.4 reports a read-only child directory as ENOTEMPTY on macOS rather than EACCES.
    if (!['EACCES', 'EPERM', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    // `--` must precede the mode: macOS 26 chmod reads a later `--` as a file name.
    run('/bin/chmod', ['-R', '--', 'u+rwx', path], true);
    rmSync(path, { recursive: true, force: true });
  }
}

type StateName = typeof state[number];
const presentState = (home: string, skip: readonly StateName[] = []) =>
  state.filter(name => regular(join(home, name), directories.has(name)) && !skip.includes(name));

function backupsRoot(home: string, prior: string) {
  if (!/^(?:fresh|\d+\.\d+\.\d+)$/.test(prior) || !regular(home, true)) throw new Error('Invalid OMA snapshot source.');
  const root = join(home, 'backups');
  if (!regular(root, true)) mkdirSync(root, { mode: 0o700 });
  const mode = lstatSync(root);
  if ((mode.mode & 0o077) !== 0 || mode.uid !== process.getuid?.()) throw new Error('OMA backups must be in a private directory owned by the installer.');
  unparkExcluded(home, root);
  return root;
}

const publish = (root: string, staged: string) => {
  const snapshot = join(root, basename(staged).replace('.staging-', 'pre-'));
  renameSync(staged, snapshot);
  return snapshot;
};

/** Caller holds the installation lock with all selected writers stopped. */
export function snapshotNativeState(home: string, prior: string, skip: readonly StateName[] = []) {
  const present = presentState(home, skip);
  const root = backupsRoot(home, prior);
  const staged = mkdtempSync(join(root, `.staging-${prior}-`));
  try {
    parkExcluded(home, root);
    try { for (const name of present) copy(join(home, name), join(staged, name)); }
    finally { unparkExcluded(home, root); }
    return publish(root, staged);
  } finally { removeTree(staged); }
}

const entry = (path: string) => lstatSync(path, { bigint: true, throwIfNoEntry: false });
const excluded = (path: string) => Object.entries(snapshotExclusions).some(([name, paths]) => paths.some(rest => join(name, ...rest) === path));
const holdsExcluded = (path: string) => Object.entries(snapshotExclusions).some(([name, paths]) => paths.some(rest => join(name, ...rest).startsWith(`${path}/`)));
// Any write, rename or metadata change moves the change time, which programs can't set back.
const stamp = (info: BigIntStats) => `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
const micros = (ns: bigint) => ns / 1000n;

function sameCopy(source: string, info: BigIntStats, dest: string, held: BigIntStats) {
  if (info.isSymbolicLink()) return held.isSymbolicLink() && readlinkSync(source) === readlinkSync(dest);
  return held.isFile() && held.size === info.size && micros(held.mtimeNs) === micros(info.mtimeNs) && held.mode === info.mode;
}

function recordStamps(source: string, path: string, seen: Map<string, string>) {
  const info = entry(source);
  if (!info || excluded(path)) return;
  if (!info.isDirectory()) { seen.set(path, stamp(info)); return; }
  let names: string[];
  try { names = readdirSync(source); } catch { return; } // Removed meanwhile, or not readable yet: copied after the stop.
  for (const name of names) recordStamps(join(source, name), join(path, name), seen);
}

/** Copy `names` from one directory into another. A live source can lose a file halfway; the later pass repairs that. */
function copyInto(source: string, names: string[], dest: string, live: boolean) {
  const attempt = (work: () => void) => { try { work(); } catch (error) { if (!live) throw error; } };
  const folders = process.platform === 'linux' ? [] : names.filter(name => entry(join(source, name))?.isDirectory());
  for (const name of folders) attempt(() => copy(join(source, name), join(dest, name)));
  const files = names.filter(name => !folders.includes(name));
  for (let i = 0; i < files.length; i += 200) {
    const batch = files.slice(i, i + 200).map(name => join(source, name));
    attempt(() => process.platform === 'linux' ? run('/bin/cp', ['--reflink=auto', '-a', '--', ...batch, `${dest}/`], true)
      : run('/bin/cp', ['-cpPR', '--', ...batch, `${dest}/`], true));
  }
}

/** Make `dest` match `source`, copying only what is missing or changed since `seen`. */
function updateTree(source: string, dest: string, path: string, seen: Map<string, string>, live: boolean) {
  const own = entry(source);
  if (!own?.isDirectory()) { if (live) return; throw new Error(`Unsafe managed path: ${source}`); }
  chmodSync(dest, 0o700);
  let names: string[];
  try { names = readdirSync(source).filter(name => !excluded(join(path, name))); }
  catch (error) { if (live) return; throw error; }
  const kept = new Set(names), missing: string[] = [];
  for (const name of readdirSync(dest)) if (!kept.has(name)) removeTree(join(dest, name));
  for (const name of names) {
    const from = join(source, name), to = join(dest, name), key = join(path, name);
    const info = entry(from), held = entry(to);
    if (!info || info.isSocket() || info.isFIFO()) { if (held) removeTree(to); continue; }
    if (info.isDirectory()) {
      if (held && !held.isDirectory()) removeTree(to);
      if (!held?.isDirectory()) {
        if (!holdsExcluded(key)) { missing.push(name); continue; }
        mkdirSync(to, { mode: 0o700 });
      }
      updateTree(from, to, key, seen, live);
    } else if (!held || seen.get(key) !== stamp(info) || !sameCopy(from, info, to, held)) {
      if (held) removeTree(to);
      missing.push(name);
    }
  }
  copyInto(source, missing, dest, live);
  const target = lstatSync(dest);
  if (BigInt(target.uid) !== own.uid || BigInt(target.gid) !== own.gid) chownSync(dest, Number(own.uid), Number(own.gid));
  chmodSync(dest, Number(own.mode & 0o7777n));
  utimesSync(dest, Number(own.atimeNs) / 1e9, Number(own.mtimeNs) / 1e9);
}

export type LiveCopy = { root: string; staged: string; seen: Map<string, string> };

/**
 * Copy the Agent's data while it still runs, so the copy after the stop is short. This copy alone is not a snapshot:
 * files can change under it. `finishLiveCopy` brings it up to date once the writers have stopped.
 */
export function startLiveCopy(home: string, prior: string): LiveCopy {
  const root = backupsRoot(home, prior);
  const staged = mkdtempSync(join(root, `.staging-${prior}-`)), seen = new Map<string, string>();
  try {
    if (regular(join(home, 'agent'), true)) {
      recordStamps(join(home, 'agent'), 'agent', seen);
      mkdirSync(join(staged, 'agent'), { mode: 0o700 });
      updateTree(join(home, 'agent'), join(staged, 'agent'), 'agent', seen, true);
    }
    return { root, staged, seen };
  } catch (error) { removeTree(staged); throw error; }
}

export const discardLiveCopy = (copy: LiveCopy) => removeTree(copy.staged);

/** Caller holds the installation lock with the writers of all state but `skip` stopped. */
export function finishLiveCopy(home: string, { root, staged, seen }: LiveCopy, skip: readonly StateName[] = []) {
  try {
    const present = presentState(home, skip);
    if (!present.includes('agent')) removeTree(join(staged, 'agent'));
    for (const name of present) {
      if (name !== 'agent') { copy(join(home, name), join(staged, name)); continue; }
      if (!entry(join(staged, name))) mkdirSync(join(staged, name), { mode: 0o700 });
      updateTree(join(home, name), join(staged, name), name, seen, false);
    }
    return publish(root, staged);
  } finally { removeTree(staged); }
}

/** Add state that kept its writer during the first part of an upgrade, once that writer has stopped. */
export function addToSnapshot(home: string, snapshot: string, name: StateName) {
  if (!regular(join(home, name), directories.has(name))) return;
  // Never leave half a copy under its own name: a rollback would restore it.
  const part = join(snapshot, `.part-${name}`);
  try { copy(join(home, name), part); renameSync(part, join(snapshot, name)); }
  finally { removeTree(part); }
}

/** Copy from, never mutate, the saved snapshot. Keep candidate files parked for diagnosis. `untouched` state stays as it is. */
export function restoreNativeState(home: string, snapshot: string, untouched: readonly StateName[] = []) {
  const root = join(home, 'backups');
  if (dirname(snapshot) !== root || !/^pre-/.test(basename(snapshot)) || !regular(root, true) || !regular(snapshot, true)) {
    throw new Error('Invalid OMA rollback snapshot.');
  }
  const candidate = mkdtempSync(join(root, 'failed-'));
  const restored = mkdtempSync(join(root, '.restore-'));
  const names = state.filter(name => !untouched.includes(name));
  try {
    for (const name of names) {
      const source = join(snapshot, name);
      if (regular(source, directories.has(name))) copy(source, join(restored, name));
    }
    for (const name of names) {
      const path = join(home, name);
      if (regular(path, directories.has(name))) renameSync(path, join(candidate, name));
      const replacement = join(restored, name);
      if (regular(replacement, directories.has(name))) renameSync(replacement, path);
    }
    // Move excluded caches back from the parked candidate instead of refilling them.
    for (const [name, paths] of Object.entries(snapshotExclusions)) {
      for (const path of paths) {
        const cache = join(candidate, name, ...path), target = join(home, name, ...path);
        if (!regular(cache, true) || lstatSync(target, { throwIfNoEntry: false }) || !regular(dirname(target), true)) continue;
        renameSync(cache, target);
      }
    }
  } finally { removeTree(restored); }
}

/**
 * Keep the newest upgrade snapshots and failed candidates; delete older ones and
 * staging leftovers from interrupted operations. Caller holds the installation lock.
 */
export function pruneNativeSnapshots(home: string, keep = { snapshots: 2, failed: 1 }) {
  const root = join(home, 'backups');
  if (!regular(root, true)) return [];
  const entries = readdirSync(root).map(name => ({ name, info: lstatSync(join(root, name)) }))
    .filter(entry => entry.info.isDirectory());
  const newest = (prefix: string) => entries.filter(entry => entry.name.startsWith(prefix))
    .sort((a, b) => b.info.mtimeMs - a.info.mtimeMs || b.name.localeCompare(a.name));
  const stale = [...newest('pre-').slice(keep.snapshots), ...newest('failed-').slice(keep.failed),
    ...entries.filter(entry => /^\.(?:staging|restore)-/.test(entry.name))];
  for (const entry of stale) removeTree(join(root, entry.name));
  return stale.map(entry => entry.name);
}
