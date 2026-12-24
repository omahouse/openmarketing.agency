import { expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeInterruptedDownloads, removeOldReleases } from '../src/old-releases';
import { withProgressOutput } from '../src/progress';

async function fixture(use: (oma: string, releases: string) => Promise<void>) {
  const oma = mkdtempSync(join(tmpdir(), 'oma-releases-')), releases = join(oma, 'agent-runtime/releases');
  mkdirSync(releases, { recursive: true });
  for (const version of ['1.0.0', '1.1.0', '1.2.0', '1.10.0']) {
    // The published modes: nothing in a release can be written.
    const code = join(releases, version, 'oma-agent/bin');
    mkdirSync(code, { recursive: true });
    writeFileSync(join(code, 'hermes'), version, { mode: 0o555 });
    for (const path of [code, join(releases, version, 'oma-agent'), join(releases, version)]) chmodSync(path, 0o555);
  }
  try { await withProgressOutput(true, () => use(oma, releases)); } finally {
    Bun.spawnSync(['chmod', '-R', 'u+rwx', oma]);
    rmSync(oma, { recursive: true, force: true });
  }
}
const nothingUsed = async () => ({});

test('releases that nothing uses go, with their Console images', () => fixture(async (oma, releases) => {
  const images: string[] = [], asked: string[][] = [];
  const removed = await removeOldReleases(oma, ['1.2.0', '1.10.0'], {
    inUse: async versions => { asked.push(versions.toSorted()); return { '1.1.0': 'an unfinished task' }; },
    removeImage: ref => { images.push(ref); throw new Error('No such image'); },
  });
  expect(asked).toEqual([['1.0.0', '1.1.0']]);
  expect(removed).toEqual(['1.0.0']);
  expect(readdirSync(releases).sort()).toEqual(['1.1.0', '1.10.0', '1.2.0']);
  expect(existsSync(join(releases, '1.1.0/oma-agent/bin/hermes'))).toBe(true);
  expect(images).toEqual(['oma-stack-console:v1.0.0', 'ghcr.io/openmarketing-agency/oma-console:v1.0.0']);
}));

test('nothing goes when the Agent cannot say what is still used', () => fixture(async (oma, releases) => {
  const images: string[] = [];
  await expect(removeOldReleases(oma, ['1.2.0', '1.10.0'], {
    inUse: async () => { throw new Error('a board could not be read'); }, removeImage: ref => images.push(ref),
  })).rejects.toThrow('a board could not be read');
  expect(readdirSync(releases)).toHaveLength(4);
  expect(images).toEqual([]);
}));

test('a download that was killed goes, and the releases stay', () => fixture(async (oma, releases) => {
  const runtime = join(oma, 'agent-runtime');
  mkdirSync(join(runtime, '.release-abc123/payload'), { recursive: true });
  writeFileSync(join(runtime, '.release-abc123/bundle.tar.gz'), 'half a bundle');
  chmodSync(join(runtime, '.release-abc123/payload'), 0o555);
  mkdirSync(join(oma, 'elsewhere'));
  symlinkSync(join(oma, 'elsewhere'), join(runtime, '.release-link'));
  removeInterruptedDownloads(oma);
  expect(readdirSync(runtime).sort()).toEqual(['.release-link', 'releases']);
  expect(readdirSync(releases)).toHaveLength(4);
  expect(existsSync(join(oma, 'elsewhere'))).toBe(true);
}));

test('what an interruption left goes, and anything else in the folder stays', () => fixture(async (oma, releases) => {
  mkdirSync(join(releases, '.removing-0.9.0/oma-agent'), { recursive: true });
  mkdirSync(join(releases, '.release-abc123/oma-agent'), { recursive: true });
  mkdirSync(join(releases, 'development'));
  mkdirSync(join(oma, 'elsewhere'));
  symlinkSync(join(oma, 'elsewhere'), join(releases, '0.8.0'));
  await removeOldReleases(oma, ['1.0.0', '1.1.0', '1.2.0', '1.10.0'], {
    inUse: async () => { throw new Error('there is no old release to ask about'); }, removeImage() {},
  });
  expect(readdirSync(releases).sort()).toEqual(['0.8.0', '1.0.0', '1.1.0', '1.10.0', '1.2.0', 'development']);
  expect(await removeOldReleases(oma, ['1.10.0', '1.2.0'], { inUse: nothingUsed, removeImage() {} })).toHaveLength(2);
  expect(existsSync(join(oma, 'elsewhere'))).toBe(true);
}));
