import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prune } from '../../src/app-manager/backup';
import { Context } from '../../src/app-manager/core/context';
import { Config } from '../../src/app-manager/schemas';

const DAY = 86400000;
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

type Snapshot = { id: string; time: string; host: string; tags: string[]; expired: boolean };
const snapshot = (id: string, ageDays: number, options: { reason?: string; instance?: string; expired?: boolean } = {}): Snapshot => ({
  id, time: new Date(Date.now() - ageDays * DAY).toISOString(), host: options.instance ?? 'mine',
  tags: [`instance:${options.instance ?? 'mine'}`, `reason:${options.reason ?? 'nightly'}`], expired: options.expired ?? false,
});

/** A Docker CLI whose restic treats forget as 0.18.1 does: with IDs it removes exactly those and ignores --keep-*. */
async function fixture(snapshots: Snapshot[]) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'oma-backup-prune-')));
  dirs.push(home);
  const fake = join(home, 'fake-docker.ts'), binary = join(home, 'docker'), store = join(home, 'snapshots.json');
  await writeFile(store, JSON.stringify(snapshots));
  await writeFile(fake, `
    import { readFileSync, writeFileSync } from 'node:fs';
    const args = process.argv.slice(2), store = ${JSON.stringify(store)};
    const at = args.findIndex(arg => arg.startsWith('restic/restic:'));
    if (args[0] !== 'run' || at < 0) process.exit(0);
    const [command, ...rest] = args.slice(at + 1).filter((arg, i, all) => arg !== '--no-lock' && arg !== '--cache-dir' && all[i - 1] !== '--cache-dir');
    let all = JSON.parse(readFileSync(store, 'utf8'));
    const flags = {}, ids = [];
    for (let i = 0; i < rest.length; i++) {
      if (['--json', '--prune', '--dry-run'].includes(rest[i])) flags[rest[i]] = true;
      else if (rest[i].startsWith('--')) flags[rest[i]] = rest[++i];
      else ids.push(rest[i]);
    }
    const picked = all.filter(s => ids.length ? ids.includes(s.id) : (flags['--tag'] ?? '').split(',').filter(Boolean).every(tag => s.tags.includes(tag)));
    if (command === 'snapshots') console.log(JSON.stringify(picked));
    if (command === 'forget') {
      if (!ids.length && !flags['--keep-daily']) process.exit(1);
      const remove = ids.length ? picked : picked.filter(s => s.expired);
      if (!flags['--dry-run']) writeFileSync(store, JSON.stringify(all.filter(s => !remove.includes(s))));
      if (!ids.length && picked.length) console.log(JSON.stringify([{ host: 'mine', remove: remove.length ? remove : null }]));
    }
  `);
  await writeFile(binary, `#!/bin/sh\nexec '${process.execPath}' '${fake}' "$@"\n`, { mode: 0o700 });
  const ctx = new Context({ home, dockerBinary: binary, dockerEnv: { PATH: '/usr/bin:/bin', HOME: home } });
  await ctx.saveConfig(Config.parse({ instance_id: 'mine', base_domain: 'localhost',
    ingress: { http_port: 18080, https_port: 18443, tls: 'off', acme_email: null },
    channel: 'pinned', release_url: 'https://example.invalid', updates: 'off',
    backup: { repository: 's3:example.invalid/backups', policy: 'self-managed', nightly_window: '01:00-05:00' },
    heartbeat: { url: null } }));
  await mkdir(join(home, 'secrets'), { recursive: true });
  await writeFile(join(home, 'secrets/backup.env'), 'RESTIC_PASSWORD=fixture\n', { mode: 0o600 });
  return { ctx, left: async () => (JSON.parse(await readFile(store, 'utf8')) as Snapshot[]).map(s => s.id) };
}

test('prune removes only what the retention policy has expired', async () => {
  const { ctx, left } = await fixture([snapshot('today', 0), snapshot('yesterday', 1), snapshot('last-year', 400, { expired: true })]);
  expect((await prune(ctx)).pruned).toBe(true);
  expect(await left()).toEqual(['today', 'yesterday']);
});

test('prune keeps recent pre-update snapshots and other installations in the same repository', async () => {
  const { ctx, left } = await fixture([
    snapshot('today', 0),
    snapshot('recent-update', 3, { reason: 'pre-update', expired: true }),
    snapshot('old-update', 30, { reason: 'pre-update', expired: true }),
    snapshot('neighbour', 400, { instance: 'other', expired: true }),
  ]);
  expect((await prune(ctx)).pruned).toBe(true);
  expect(await left()).toEqual(['today', 'recent-update', 'neighbour']);
});

test('prune changes nothing when the policy keeps every snapshot', async () => {
  const { ctx, left } = await fixture([snapshot('today', 0), snapshot('yesterday', 1)]);
  expect(await prune(ctx)).toEqual({ pruned: false, output: 'No eligible snapshots' });
  expect(await left()).toEqual(['today', 'yesterday']);
});

test('prune changes nothing in an empty repository', async () => {
  const { ctx } = await fixture([]);
  expect((await prune(ctx)).pruned).toBe(false);
});
