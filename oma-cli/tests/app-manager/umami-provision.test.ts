import { afterEach, expect, spyOn, test } from 'bun:test';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Context } from '../../src/app-manager/core/context';
import { writeJson } from '../../src/app-manager/core/fs';
import { loadManifest } from '../../src/app-manager/catalog';
import { renderApp } from '../../src/app-manager/apps/render';
import { provisionUmami } from '../../src/app-manager/umami-provision';

const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true }); });
async function temporary(prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

async function manager() {
  const ctx = new Context({ home: await temporary('umami-provision-') });
  await fs.cp('catalog', ctx.p('catalog'), { recursive: true });
  await ctx.saveConfig({
    instance_id: 'inst_test', base_domain: 'example.test',
    ingress: { http_port: 18080, https_port: 18443, private_port: 18090, tls: 'acme', acme_email: 'ops@example.test' },
    channel: 'pinned', release_url: 'https://example.test', updates: 'off',
    backup: { repository: null, policy: 'self-managed', nightly_window: '01:00-05:00' },
    heartbeat: { url: null },
  });
  await writeJson(ctx.p('state', 'catalog.lock.json'), { version: '1.0', channel: 'pinned', sha256: '', signature: false });
  return ctx;
}

// Docker that lists the given Compose services and answers the key recipe with `reply`.
async function docker(rows: { Service: string; State: string; Health: string }[], reply = '', status = 0) {
  const dir = await temporary('umami-docker-');
  await fs.writeFile(path.join(dir, 'rows'), rows.map(row => JSON.stringify({ ...row, Labels: '' })).join('\n'));
  await fs.writeFile(path.join(dir, 'reply'), reply);
  await fs.writeFile(path.join(dir, 'docker'), `#!/bin/sh
case " $* " in
  *' ps --all --format json '*) cat '${dir}/rows' ;;
  *' exec -T umami node '*) cat '${dir}/reply'; exit ${status} ;;
esac
exit 0
`, { mode: 0o700 });
  const spawn = Bun.spawn.bind(Bun);
  return spyOn(Bun, 'spawn').mockImplementation(((argv: string[], options: any) => {
    if (Array.isArray(argv) && argv[0] === 'docker') argv = [path.join(dir, 'docker'), ...argv.slice(1)];
    return spawn(argv, options);
  }) as typeof Bun.spawn);
}

const healthy = [{ Service: 'umami', State: 'running', Health: 'healthy' }, { Service: 'db', State: 'running', Health: 'healthy' }];
const key = `umami_${'a1B2'.repeat(8)}`;

test('Umami provisioning issues a key only for the exact, healthy deployment', async () => {
  const ctx = await manager();
  let mock = await docker([]);
  let app;
  try { app = await renderApp(ctx, await loadManifest(ctx.p('catalog'), 'umami')); } finally { mock.mockRestore(); }
  const target = { instance_id: 'inst_test', app_id: 'umami' as const, deployment_id: app.deployment_id! };

  mock = await docker(healthy, JSON.stringify({ api_key: key }));
  try {
    expect(await provisionUmami(ctx, target)).toEqual({ api_key: key });
    await expect(provisionUmami(ctx, { ...target, deployment_id: '70ac0e92-590e-49a9-a815-d24a52a7b1fc' }))
      .rejects.toMatchObject({ code: 'UMAMI_TARGET_CHANGED' });
    await expect(provisionUmami(ctx, { ...target, instance_id: 'inst_other' })).rejects.toMatchObject({ code: 'UMAMI_TARGET_CHANGED' });
  } finally { mock.mockRestore(); }

  const cases: [Parameters<typeof docker>, string][] = [
    [[healthy, '"sign-in"'], 'UMAMI_SETUP_REQUIRED'],
    [[healthy, '{"api_key":"short"}'], 'UMAMI_PROVISION_UNAVAILABLE'],
    [[healthy, 'x'.repeat(600)], 'UMAMI_PROVISION_UNAVAILABLE'],
    [[healthy, '', 1], 'UMAMI_PROVISION_UNAVAILABLE'],
    [[[healthy[0], { ...healthy[1], Health: 'starting' }], JSON.stringify({ api_key: key })], 'UMAMI_PROVISION_UNAVAILABLE'],
    [[[healthy[0]], JSON.stringify({ api_key: key })], 'UMAMI_PROVISION_UNAVAILABLE'],
  ];
  for (const [input, code] of cases) {
    mock = await docker(...input);
    try { await expect(provisionUmami(ctx, target)).rejects.toMatchObject({ code }); } finally { mock.mockRestore(); }
  }
}, 30_000);
