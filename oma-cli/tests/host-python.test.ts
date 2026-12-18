import { expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probePython, selectExtractorPython, untrustedPythonReason, type PythonFileSystem, type PythonProbe, type PythonVersion } from '../src/host-python';

const probeOf = (versions: Record<string, PythonVersion | string>) => {
  const calls: string[] = [];
  const probe: PythonProbe = command => { calls.push(command); return versions[command]; };
  return { probe, calls };
};

type Entry = { uid?: number; mode?: number; dir?: boolean; link?: string };
function fakeFs(entries: Record<string, Entry>): PythonFileSystem {
  const base: Record<string, Entry> = { '/': { dir: true }, '/usr': { dir: true }, '/usr/bin': { dir: true },
    '/usr/local': { dir: true }, '/usr/local/bin': { dir: true }, '/bin': { link: '/usr/bin' } };
  const all = { ...base, ...entries };
  const realpath = (path: string): string => {
    const entry = all[path];
    if (!entry) throw new Error(`ENOENT ${path}`);
    return entry.link ? realpath(entry.link) : path;
  };
  return {
    realpath,
    lstat: path => {
      const entry = all[path];
      if (!entry) return undefined;
      return { uid: entry.uid ?? 0, mode: entry.mode ?? (entry.dir ? 0o40755 : 0o100755),
        isFile: () => !entry.dir && !entry.link, isDirectory: () => !!entry.dir };
    },
  };
}

test('Linux user: skips python3 3.11 for python3.12 on PATH (Debian 12)', () => {
  const { probe, calls } = probeOf({ python3: [3, 11], 'python3.12': [3, 12] });
  const selected = selectExtractorPython({ platform: 'linux', admin: false, path: '/home/node/bin:/usr/bin', probe });
  expect(selected.command).toBe('python3.12');
  expect(selected.env).toEqual({ PATH: '/home/node/bin:/usr/bin', LC_ALL: 'C' });
  expect(calls).toEqual(['python3.14', 'python3.13', 'python3.12']);
});

test('Linux user: plain python3 qualifies when it is new enough', () => {
  const { probe } = probeOf({ python3: [3, 13] });
  expect(selectExtractorPython({ platform: 'linux', admin: false, path: '/usr/bin', probe }).command).toBe('python3');
});

test('Linux user: only 3.11 names what was found and suggests python3.12', () => {
  const { probe } = probeOf({ python3: [3, 11], 'python3.13': 'exited with 1' });
  expect(() => selectExtractorPython({ platform: 'linux', admin: false, path: '/usr/bin', probe }))
    .toThrow(/requires host Python 3\.12 or newer\. Found on PATH: python3\.13 \(failed: exited with 1\); python3 3\.11\. Install python3\.12/);
  expect(() => selectExtractorPython({ platform: 'linux', admin: false, path: '/usr/bin', probe: () => undefined }))
    .toThrow(/Found on PATH: no Python 3 interpreter/);
});

test('Linux root: picks a trusted absolute interpreter and keeps the restricted PATH', () => {
  const fs = fakeFs({ '/usr/bin/python3': { link: '/usr/bin/python3.11' }, '/usr/bin/python3.11': {},
    '/usr/local/bin/python3.12': {} });
  const { probe, calls } = probeOf({ '/usr/bin/python3.11': [3, 11], '/usr/local/bin/python3.12': [3, 12] });
  const selected = selectExtractorPython({ platform: 'linux', admin: true, path: '/attacker', probe, fs });
  expect(selected).toEqual({ command: '/usr/local/bin/python3.12', env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
  expect(calls).toEqual(['/usr/local/bin/python3.12']);
});

test('Linux root: rejects an interpreter in a writable directory or not owned by root', () => {
  const fs = fakeFs({ '/usr/local/bin': { dir: true, mode: 0o42775 }, '/usr/local/bin/python3.12': {},
    '/usr/bin/python3.13': { uid: 1000 }, '/usr/bin/python3': { link: '/usr/bin/python3.11' }, '/usr/bin/python3.11': {},
    '/bin/python3': { link: '/usr/bin/python3.11' } });
  expect(untrustedPythonReason('/usr/local/bin/python3.12', fs)).toBe('/usr/local/bin is group- or world-writable');
  expect(untrustedPythonReason('/bin/python3', fs)).toBeUndefined();
  const { probe, calls } = probeOf({ '/usr/bin/python3.11': [3, 11], '/usr/local/bin/python3.12': [3, 12], '/usr/bin/python3.13': [3, 13] });
  expect(() => selectExtractorPython({ platform: 'linux', admin: true, probe, fs })).toThrow(
    'Found in /usr/bin, /usr/local/bin, /bin: /usr/bin/python3.13 (rejected: /usr/bin/python3.13 is not owned by root); '
    + '/usr/local/bin/python3.12 (rejected: /usr/local/bin is group- or world-writable); /usr/bin/python3 -> /usr/bin/python3.11 3.11.');
  // Untrusted candidates are never executed; /bin/python3 is the same file as /usr/bin/python3.
  expect(calls).toEqual(['/usr/bin/python3.11']);
});

test('Linux root: rejects a link into a user-writable directory', () => {
  const fs = fakeFs({ '/home': { dir: true }, '/home/node': { dir: true, uid: 1000 }, '/home/node/python3.12': { uid: 1000 },
    '/usr/local/bin/python3.12': { link: '/home/node/python3.12' } });
  expect(untrustedPythonReason('/usr/local/bin/python3.12', fs)).toBe('/home/node/python3.12 is not owned by root');
  const ownedDir = fakeFs({ '/opt': { dir: true, mode: 0o40777 }, '/opt/python3.12': {}, '/usr/local/bin/python3.12': { link: '/opt/python3.12' } });
  expect(untrustedPythonReason('/usr/local/bin/python3.12', ownedDir)).toBe('/opt is group- or world-writable');
});

test('macOS behaviour is unchanged: CLT /usr/bin/python3 for root, python3 for users, no probing', () => {
  const probe: PythonProbe = () => { throw new Error('darwin must not probe'); };
  expect(selectExtractorPython({ platform: 'darwin', admin: true, path: '/opt/homebrew/bin', probe }))
    .toEqual({ command: '/usr/bin/python3', env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
  expect(selectExtractorPython({ platform: 'darwin', admin: false, path: '/opt/homebrew/bin:/usr/bin', probe }))
    .toEqual({ command: 'python3', env: { PATH: '/opt/homebrew/bin:/usr/bin', LC_ALL: 'C' } });
});

test('probePython reads a real interpreter version and reports absent or failing ones', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'oma-python-probe-')));
  try {
    writeFileSync(join(dir, 'python3.12'), '#!/bin/sh\necho "3 12"\n', { mode: 0o755 });
    writeFileSync(join(dir, 'python3'), '#!/bin/sh\necho "boom" >&2\nexit 3\n', { mode: 0o755 });
    const env = { PATH: dir };
    expect(probePython('python3.12', env)).toEqual([3, 12]);
    expect(probePython('python3', env)).toBe('boom');
    expect(probePython('python3.14', env)).toBeUndefined();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
