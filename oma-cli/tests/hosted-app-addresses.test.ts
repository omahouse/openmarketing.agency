import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Context } from '../src/app-manager/core/context';
import { changeDomains } from '../src/app-manager/apps/domains';
import { Manifest, type InstalledApp } from '../src/app-manager/schemas';
import { addressHostedApps, runHostedAppAddresses } from '../src/hosted-app-addresses';
import { enrollHosting, hostingRequest } from '../src/hosting-enrollment';

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const provisioningUrl = 'https://provision.example.test';
const route = { name: 'web', host: '{appId}.{base_domain}', port: 8080 };
const hostOf = (id: string) => `${id}-k3x9.apps.example.test`;
const ready = (...ids: string[]) => ({ status: 'ready', apps: ids.map(id => ({ app: id, hostname: hostOf(id) })) });

async function installApp(ctx: Context, id: string, extra: Partial<InstalledApp> = {}, privateRoute = false) {
  const hook = { service: id, script: 'hooks/verify.sh' };
  await ctx.saveApp({
    id, deployment_id: randomUUID(), version: '1', catalog: 'fixture', fingerprint: 'fixture',
    manifest: Manifest.parse({ id, name: id, version: '1', description: '', main_service: id, resources: { memory_mb: 0, disk_mb: 0 },
      routes: [{ service: id, ...route, ...(privateRoute ? { private: true } : {}) }], hooks: { setup: hook, verify: hook } }),
    desired_state: 'running', state: 'running', links: {}, domains: {}, outputs: [], installed_at: '2026-01-01T00:00:00.000Z', updated_at: '',
    last_verify: { ok: true, at: 'before' }, last_backup: null, ...extra,
  });
}

/** An enrolled installation with WordPress installed and no address for it yet. */
async function fixture({ enrolled = true } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'oma-app-addresses-')));
  dirs.push(root);
  const oma = join(root, '.oma'), home = join(oma, 'catalog-apps');
  await mkdir(home, { recursive: true });
  await chmod(oma, 0o700);
  const dockerBinary = join(home, 'docker-fixture');
  await writeFile(dockerBinary, `#!/bin/sh
case "$1 $2" in
  'volume inspect') printf '[{"Options":{"device":"%s/volumes/traefik_dynamic","type":"none","o":"bind"}}]\\n' "\${0%/*}";;
  'run --rm') /bin/cat > /dev/null;;
esac
`, { mode: 0o700 });
  const docker = { dockerBinary }, ctx = new Context({ home, ...docker, quiet: true });
  await ctx.saveConfig({
    instance_id: 'inst_addresses', base_domain: 'localhost',
    ingress: { http_port: 18080, https_port: 18443, private_port: 18090, tls: 'off', acme_email: null },
    channel: 'pinned', release_url: 'https://example.test', updates: 'off',
    backup: { repository: null, policy: 'self-managed', nightly_window: '01:00-05:00' }, heartbeat: { url: null },
  });
  if (enrolled) {
    await enrollHosting(oma, provisioningUrl, 'inst_a', 'fixture-bootstrap',
      (async () => Response.json({ installationId: 'inst_a', installationToken: 'fixture-installation', connectorToken: 'fixture-connector' })) as unknown as typeof fetch);
  }
  await installApp(ctx, 'wordpress');
  return { oma, ctx, docker, domains: async (id: string) => (await ctx.app(id)).domains };
}

/** A controller that answers each request in turn, repeating its last answer. */
function controller(...answers: unknown[]) {
  const asked: string[][] = [];
  return { asked, request: async (body: { apps: string[] }) => {
    asked.push(body.apps);
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    if (answer instanceof Error) throw answer;
    return answer;
  } };
}

test('an app gets the address its controller published, and only once the controller says it is ready', async () => {
  const { oma, ctx, docker, domains } = await fixture();
  let during: unknown;
  const { asked, request } = controller({ status: 'pending' }, { status: 'pending' }, ready('wordpress'));
  const watching = async (body: { apps: string[] }) => { during = await domains('wordpress'); return request(body); };
  expect(await addressHostedApps(oma, { docker, request: watching, pollMs: 1 })).toEqual({ wordpress: hostOf('wordpress') });
  expect(asked).toEqual([['wordpress'], ['wordpress'], ['wordpress']]);
  expect(during).toEqual({});
  expect(await domains('wordpress')).toEqual({ web: [hostOf('wordpress')] });
  expect(await readFile(ctx.p('system', 'traefik', 'dynamic', 'wordpress.yml'), 'utf8')).toContain(hostOf('wordpress'));
  // Nothing left to name: the controller isn't asked again.
  expect(await addressHostedApps(oma, { docker, request })).toEqual({});
  expect(asked).toHaveLength(3);
});

test('an address the owner removed stays removed, and a new install of the app gets one again', async () => {
  const { oma, ctx, docker, domains } = await fixture();
  const { asked, request } = controller(ready('wordpress'));
  await addressHostedApps(oma, { docker, request });
  await changeDomains(ctx, 'wordpress', 'remove', hostOf('wordpress'), 'web');
  expect(await addressHostedApps(oma, { docker, request })).toEqual({});
  expect(await domains('wordpress')).toEqual({ web: [] });
  expect(asked).toHaveLength(1);
  await installApp(ctx, 'wordpress', { installed_at: '2026-02-01T00:00:00.000Z' });
  expect(await addressHostedApps(oma, { docker, request })).toEqual({ wordpress: hostOf('wordpress') });
});

test('only running apps with a public route and no address of their own are asked for', async () => {
  const { oma, ctx, docker } = await fixture();
  await installApp(ctx, 'ghost');
  await installApp(ctx, 'stopped', { desired_state: 'stopped' });
  await installApp(ctx, 'hidden', {}, true);
  await installApp(ctx, 'named', { domains: { web: ['blog.example.test'] } });
  await installApp(ctx, 'quick', { tunnel: { url: 'https://some-words.trycloudflare.com', configured: true } });
  const all = controller(ready('ghost', 'wordpress'));
  expect(await addressHostedApps(oma, { docker, request: all.request, only: 'missing' })).toEqual({});
  expect(all.asked).toEqual([]);
  await addressHostedApps(oma, { docker, request: all.request });
  expect(all.asked).toEqual([['ghost', 'wordpress']]);
});

test('a controller that is slow, refuses, or answers with something else changes nothing', async () => {
  const { oma, docker, domains } = await fixture();
  const host = (hostname: string) => ({ status: 'ready', apps: [{ app: 'wordpress', hostname }] });
  for (const answer of [{ status: 'pending' }, new Error('refused'), {}, ready('ghost'), ready('wordpress', 'ghost'), { status: 'ready', apps: [] },
    host('wordpress.localhost'), host('192.0.2.1'), host('https://blog.example.test'), host('*.example.test')]) {
    const { request } = controller(answer);
    await expect(addressHostedApps(oma, { docker, request, waitMs: 5, pollMs: 2 }), JSON.stringify(answer)).rejects.toThrow();
    expect(await domains('wordpress')).toEqual({});
  }
});

test('the request goes to the enrolled controller with the installation credential', async () => {
  const { oma } = await fixture();
  const calls: Request[] = [];
  const transport = (async (url: string, init: RequestInit) => { calls.push(new Request(url, init)); return Response.json({ status: 'pending' }, { status: 202 }); }) as typeof fetch;
  expect(await hostingRequest(oma, 'prepare-apps', { apps: ['wordpress'] }, transport)).toEqual({ status: 'pending' });
  expect(calls[0].url).toBe(`${provisioningUrl}/v1/installations/inst_a/apps/prepare`);
  expect(calls[0].headers.get('authorization')).toBe('Bearer fixture-installation');
  expect(await calls[0].json()).toEqual({ apps: ['wordpress'] });
});

test('the background pass waits for other stack work, asks less often while refused, and stops with the stack', async () => {
  const { oma } = await fixture();
  const stop = new AbortController(), warnings: string[] = [], at: number[] = [];
  let busy = 2;
  await runHostedAppAddresses({ oma, signal: stop.signal, blocked: () => busy-- > 0, warn: message => warnings.push(message), intervalMs: 10, maxIntervalMs: 40,
    give: async () => {
      at.push(performance.now());
      if (at.length === 4) stop.abort();
      throw new Error('refused');
    } });
  expect(busy).toBeLessThan(0);
  expect(at).toHaveLength(4);
  expect(at[3] - at[2]).toBeGreaterThan(at[1] - at[0]);
  expect(warnings).toEqual(['Could not give apps a public address yet: refused']);
});

test('an installation that is not enrolled is left alone', async () => {
  const { oma } = await fixture({ enrolled: false });
  let asked = 0;
  await runHostedAppAddresses({ oma, signal: new AbortController().signal, blocked: () => false, warn: () => {}, give: async () => { asked++; return {}; } });
  expect(asked).toBe(0);
});
