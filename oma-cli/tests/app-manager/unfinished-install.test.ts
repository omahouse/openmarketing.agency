import { afterEach, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from '../../src/app-manager/core/context';
import { acquireLock } from '../../src/app-manager/core/lock';
import { writeJson } from '../../src/app-manager/core/fs';
import { Operation, planFor } from '../../src/app-manager/core/operation';
import { untar } from '../../src/app-manager/core/tar';
import { loadManifest } from '../../src/app-manager/catalog';
import { installOne, verify } from '../../src/app-manager/apps';
import { renderApp } from '../../src/app-manager/apps/render';
import { syncRoutes } from '../../src/app-manager/routing';
import { inventory, migrateDeployments, perform } from '../../src/app-manager/workspace-apps';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });

/** Umami signs in as admin/umami until its setup hook has run. */
async function manager() {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'unfinished-install-'));
  dirs.push(home);
  const dockerBinary = path.join(home, 'docker-fixture');
  await fs.writeFile(dockerBinary, `#!/bin/sh
cd "$(dirname "$0")"
case " $* " in
  *'/tmp/routes'*) cat > published.tar;;
  ' compose '*' ps '*) printf '%s\\n' '[{"Service":"umami","State":"running","Health":"healthy"}]';;
  *' sh -s '*) input=$(cat); hook=$(printf '%s' "$input" | sed -n "s/^export OMA_HOOK='\\(.*\\)'$/\\1/p"); echo "$hook" >> hooks.log
    [ ! -f "$hook-fails" ] || exit 1
    [ "$hook" != setup ] || rm -f needs-setup
    [ "$hook" != verify ] || [ ! -f needs-setup ] || exit 1;;
  ' run '*) cat > /dev/null;;
esac
`, { mode: 0o700 });
  const ctx = new Context({ home, dockerBinary, quiet: true });
  await fs.cp('catalog', ctx.p('catalog'), { recursive: true });
  await ctx.saveConfig({
    instance_id: 'inst_test', base_domain: 'example.test',
    ingress: { http_port: 18080, https_port: 18443, private_port: 18090, tls: 'off', acme_email: null },
    channel: 'pinned', release_url: 'https://example.test', updates: 'off',
    backup: { repository: null, policy: 'self-managed', nightly_window: '01:00-05:00' }, heartbeat: { url: null },
  });
  await writeJson(ctx.p('state', 'catalog.lock.json'), { version: '1.0', channel: 'pinned', sha256: '', signature: false });
  const umami = await loadManifest(ctx.p('catalog'), 'umami');
  return {
    ctx, umami,
    install: () => installOne(ctx, umami, new Operation(ctx, planFor('install', ['umami'], []), {})),
    /** What a kill between the render and the setup hook leaves behind. */
    interrupt: () => renderApp(ctx, umami, { installing: true }),
    hooks: async () => (await fs.readFile(ctx.p('hooks.log'), 'utf8').catch(() => '')).split('\n').filter(Boolean),
    published: async () => {
      await syncRoutes(ctx, false); // any later app change publishes every route
      return Object.keys(untar(await fs.readFile(ctx.p('published.tar'))));
    },
  };
}

test('an app gets its route only after its setup ran', async () => {
  const { ctx, install, hooks, published } = await manager();
  await install();
  expect(await hooks()).toEqual(['setup', 'verify']);
  expect(await published()).toEqual(['umami.yml']);
  expect(await ctx.app('umami')).not.toHaveProperty('setup_pending');
  expect(await install()).toMatchObject({ skipped: true });
});

test('an install that was cut short stays unpublished, and installing again finishes it', async () => {
  const { interrupt, install, hooks, published } = await manager();
  await interrupt();
  expect(await published()).toEqual([]);
  expect(await install()).toEqual({ app: 'umami', ok: true });
  expect(await hooks()).toEqual(['setup', 'verify']);
  expect(await published()).toEqual(['umami.yml']);
});

test('an app whose setup failed stays unpublished until a later install succeeds', async () => {
  const { ctx, install, published } = await manager();
  await fs.writeFile(ctx.p('setup-fails'), '');
  await expect(install()).rejects.toMatchObject({ code: 'HOOK_FAILED' });
  expect((await ctx.app('umami')).state).toBe('failed');
  expect(await published()).toEqual([]);
  await fs.rm(ctx.p('setup-fails'));
  await install();
  expect(await published()).toEqual(['umami.yml']);
});

test('installing a failed app again keeps the route it already had', async () => {
  const { ctx, install, published } = await manager();
  await install();
  await ctx.saveApp({ ...await ctx.app('umami'), state: 'failed' });
  await fs.writeFile(ctx.p('setup-fails'), '');
  await expect(install()).rejects.toMatchObject({ code: 'HOOK_FAILED' });
  expect(await published()).toEqual(['umami.yml']);
});

test('an install cut short before this record existed is finished, not skipped', async () => {
  const { ctx, interrupt, install, hooks } = await manager();
  const { setup_pending, ...older } = await interrupt();
  await ctx.saveApp(older);
  expect(await install()).not.toHaveProperty('skipped');
  expect(await hooks()).toEqual(['setup', 'verify']);
});

test('an update withdraws the route of an app that an older version left unfinished, and Restart finishes it', async () => {
  const { ctx, interrupt, install, hooks, published } = await manager();
  const { setup_pending, ...older } = await interrupt();
  await ctx.saveApp(older);
  expect(await published()).toEqual(['umami.yml']);
  await migrateDeployments(ctx);
  expect(Object.keys(untar(await fs.readFile(ctx.p('published.tar'))))).toEqual([]);
  const { deployment_id } = await ctx.app('umami');
  await perform(ctx, { action: 'restart', instance_id: 'inst_test', app_id: 'umami', deployment_id: deployment_id! });
  expect(await hooks()).toContain('setup');
  expect(await published()).toEqual(['umami.yml']);

  // An app whose check ran, even one that failed it, had finished its setup.
  await fs.writeFile(ctx.p('verify-fails'), '');
  await ctx.saveApp({ ...await ctx.app('umami'), state: 'failed' });
  await expect(install()).rejects.toThrow('umami verify failed');
  await migrateDeployments(ctx);
  expect(await published()).toEqual(['umami.yml']);
});

test('a repair that runs the setup publishes the app', async () => {
  const { ctx, interrupt, hooks, published } = await manager();
  await interrupt();
  // The first check fails because the setup never ran.
  await fs.writeFile(ctx.p('needs-setup'), '');
  await verify(ctx, ['umami'], { repair: true });
  expect(await hooks()).toEqual(['verify', 'setup', 'verify']);
  expect(await published()).toEqual(['umami.yml']);
});

test('installing an unfinished app that was stopped starts it', async () => {
  const { ctx, interrupt, install, published } = await manager();
  await ctx.saveApp({ ...await interrupt(), desired_state: 'stopped', state: 'stopped' });
  await install();
  expect(await ctx.app('umami')).toMatchObject({ desired_state: 'running', state: 'running' });
  expect(await published()).toEqual(['umami.yml']);
});

test('the Console shows an install that was cut short as failed, and Restart finishes it', async () => {
  const { ctx, interrupt, hooks, published } = await manager();
  const { deployment_id } = await interrupt();
  await ctx.saveApp({ ...await ctx.app('umami'), deployment_id: deployment_id ?? randomUUID() });
  const state = async () => (await inventory(ctx)).apps.find(app => app.app_id === 'umami')!.deployment!.state;
  expect(await state()).toBe('failed');
  const release = await acquireLock(ctx.home, { pid: process.pid, opId: 'test', command: 'install', started_at: 'now' }, 100);
  try { expect(await state()).toBe('starting'); } finally { await release(); }
  await perform(ctx, { action: 'restart', instance_id: 'inst_test', app_id: 'umami', deployment_id: deployment_id! });
  expect(await hooks()).toContain('setup');
  expect(await published()).toEqual(['umami.yml']);
  expect(await state()).toBe('running');
});
