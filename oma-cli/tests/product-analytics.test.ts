import { expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundledCatalogApps } from '../src/app-manager/catalog/bundled';
import { serveHostAppManager, type AppChange, type AppManagerBackend } from '../src/host-app-manager';
import { incidentJournal, type IncidentChange } from '../src/incidents';
import {
  analyticsIdentity, analyticsOptedOut, appEvent, commandEvent, ensureAnalyticsSetting, errorEvent, firstStart, incidentEvent, readAnalyticsSetting,
  sendUsageEvents, setAnalyticsEnabled,
} from '../src/product-analytics';

const operator = 'a'.repeat(64), reader = 'b'.repeat(64);
const backend: AppManagerBackend = {
  inventory: async () => ({ instance_id: null, initialized: false, apps: [] }),
  preview: async () => ({ steps: [], revision: 'baseline' }), execute: async () => {},
};
async function withOma(use: (oma: string) => Promise<void>) {
  const oma = await mkdtemp(join(tmpdir(), 'oma-analytics-'));
  try { await chmod(oma, 0o700); await use(oma); } finally { await rm(oma, { recursive: true, force: true }); }
}
const live = {};  // An operator environment without any opt-out.

test('analytics is on by default, with one anonymous installation ID that survives switching it off and on', () => withOma(async oma => {
  expect(readAnalyticsSetting(oma)).toBeNull();
  const first = await ensureAnalyticsSetting(oma, live);
  expect(first.created).toBe(true);
  expect(first.setting.enabled).toBe(true);
  expect(first.setting.installId).toMatch(/^[0-9a-f-]{36}$/);
  // The agent runs as another account on administrator installs, so the file is readable but only the owner writes it.
  expect((await stat(join(oma, 'analytics.json'))).mode & 0o777).toBe(0o644);
  expect(await ensureAnalyticsSetting(oma, live)).toEqual({ setting: first.setting, created: false });
  expect(await setAnalyticsEnabled(oma, false)).toEqual({ enabled: false, installId: first.setting.installId });
  expect(analyticsIdentity(oma, live)).toBeNull();
  await setAnalyticsEnabled(oma, true);
  expect(analyticsIdentity(oma, live)).toBe(first.setting.installId);
}));

test('the first start is the one before the Console has a database, even though the setting is written earlier', () => withOma(async oma => {
  await ensureAnalyticsSetting(oma, live);  // As `oma install` and `oma start` do before the supervisor runs.
  await mkdir(join(oma, 'console'));
  expect(firstStart(oma)).toBe(true);
  await writeFile(join(oma, 'console', 'oma.sqlite'), '');
  expect(firstStart(oma)).toBe(false);
}));

test('the operator environment opts out: DO_NOT_TRACK, OMA_ANALYTICS=0 and test runs', () => withOma(async oma => {
  expect(analyticsOptedOut({ DO_NOT_TRACK: '1' })).toBe(true);
  expect(analyticsOptedOut({ OMA_ANALYTICS: 'off' })).toBe(true);
  expect(analyticsOptedOut({ NODE_ENV: 'test' })).toBe(true);
  expect(analyticsOptedOut({ DO_NOT_TRACK: '0', OMA_ANALYTICS: '1' })).toBe(false);
  // A first start under DO_NOT_TRACK saves the choice as off, so the Console and agent follow it too.
  expect((await ensureAnalyticsSetting(oma, { DO_NOT_TRACK: '1' })).setting.enabled).toBe(false);
  // So does a later start under it; without it, the saved choice stands.
  await setAnalyticsEnabled(oma, true);
  expect((await ensureAnalyticsSetting(oma, live)).setting.enabled).toBe(true);
  expect((await ensureAnalyticsSetting(oma, { OMA_ANALYTICS: '0' })).setting.enabled).toBe(false);
  expect(readAnalyticsSetting(oma)?.enabled).toBe(false);
}));

test('a setting another account could have written, or an invalid one, means no events', () => withOma(async oma => {
  const file = join(oma, 'analytics.json');
  await writeFile(file, JSON.stringify({ enabled: true, installId: '0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11' }), { mode: 0o666 });
  await chmod(file, 0o666);
  expect(() => readAnalyticsSetting(oma)).toThrow('Unsafe analytics setting.');
  expect(analyticsIdentity(oma, live)).toBeNull();
  await rm(file);
  await writeFile(file, '{"enabled": "yes"}', { mode: 0o644 });
  expect(() => readAnalyticsSetting(oma)).toThrow('Invalid analytics setting.');
  expect(analyticsIdentity(oma, live)).toBeNull();
}));

test('CLI events go to the PostHog batch API as the installation, labelled with their surface', () => withOma(async oma => {
  const { setting } = await ensureAnalyticsSetting(oma, live);
  const sent: { url: string; body: any }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return new Response('{}');
  }) as unknown as typeof fetch;
  expect(await sendUsageEvents(oma, [{ event: 'stack_started', properties: { first_start: true } }], { version: '1.2.3', checkout: false },
    { env: live, fetcher })).toBe(true);
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toBe('https://us.i.posthog.com/batch/');
  expect(sent[0].body.api_key).toMatch(/^phc_/);
  const [event] = sent[0].body.batch;
  expect(event).toMatchObject({ event: 'stack_started', distinct_id: setting.installId, properties: {
    first_start: true, oma_surface: 'cli', install_id: setting.installId, oma_version: '1.2.3', oma_environment: 'production', $lib: 'oma-cli',
  } });
  // Off, or opted out by the environment: nothing leaves the machine.
  expect(await sendUsageEvents(oma, [{ event: 'x' }], { version: '1', checkout: true }, { env: { DO_NOT_TRACK: '1' }, fetcher })).toBe(false);
  await setAnalyticsEnabled(oma, false);
  expect(await sendUsageEvents(oma, [{ event: 'x' }], { version: '1', checkout: true }, { env: live, fetcher })).toBe(false);
  expect(sent).toHaveLength(1);
}));

test('a failing PostHog request never fails the caller', () => withOma(async oma => {
  await ensureAnalyticsSetting(oma, live);
  const fetcher = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
  expect(await sendUsageEvents(oma, [{ event: 'x' }], { version: '1', checkout: false }, { env: live, fetcher })).toBe(false);
}));

test('a command event names the command and one known word, never other arguments', () => {
  expect(commandEvent(['start', 'console'], 'success', 1234.4)).toEqual({ event: 'cli_command_ran',
    properties: { command: 'start', subcommand: 'console', outcome: 'success', duration_ms: 1234 } });
  expect(commandEvent(['hosting', 'setup', '--mode', 'direct', '--console', 'https://brand.example'], 'failure', 5)?.properties)
    .toEqual({ command: 'hosting', subcommand: 'setup', outcome: 'failure', duration_ms: 5 });
  expect(commandEvent(['upgrade', '1.4.0'], 'success', 1)?.properties?.subcommand).toBeNull();
  expect(commandEvent(['register', 'owner@brand.example'], 'success', 1)?.properties?.subcommand).toBeNull();
  expect(commandEvent(['dev', 'oma-agent:dev'], 'stopped', 9)?.properties).toMatchObject({ command: 'dev', outcome: 'stopped' });
  expect(commandEvent(['start', '--help'], 'success', 1)).toBeNull();
  expect(commandEvent(['_agent-supervisor', 'x'], 'success', 1)).toBeNull();
  expect(commandEvent(['analytics', 'disable'], 'success', 1)).toBeNull();
});

test('an incident is counted when it opens and when it recovers, not on each repeat, and names only apps OMA ships', () => withOma(async oma => {
  const changes: IncidentChange[] = [];
  const journal = incidentJournal(oma, change => { changes.push(change); });
  const app = (app_id: string) => ({ source: 'catalog', target: app_id, app_id, instance_id: 'i1',
    deployment_id: '0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11' } as const);
  try {
    for (const at of [0, 60_000]) journal.record({ ...app('listmonk'), evidence: { reason: 'unhealthy' } }, at);
    for (const at of [600_000, 660_000]) journal.recover(app('listmonk'), at);
  } finally { journal.close(); }
  const apps = await bundledCatalogApps();
  expect(changes.map(change => incidentEvent(change, apps))).toEqual([
    { event: 'incident_opened', properties: { source: 'catalog', reason: 'unhealthy', component: null, app: 'listmonk' } },
    { event: 'incident_recovered', properties: { source: 'catalog', reason: 'unhealthy', component: null, app: 'listmonk', minutes_open: 10 } },
  ]);
  expect(incidentEvent({ ...changes[0], target: 'acme-crm', app_id: 'acme-crm' }, apps).properties?.app).toBe('other');
  expect(JSON.stringify(incidentEvent({ ...changes[0], target: 'acme-crm', app_id: 'acme-crm' }, apps))).not.toContain('acme');
}));

test('an app operation is counted once it ends, with how it ended and never its settings', async () => {
  const changes: AppChange[] = [];
  let works = true;
  const server = serveHostAppManager({ port: 0, operatorKey: operator, inventoryKey: reader, appChanged: change => { changes.push(change); },
    adapter: { ...backend, execute: async () => { if (!works) throw new Error('smtp password acme-secret refused'); } } });
  const post = async (path: string, body: unknown) => (await fetch(`http://127.0.0.1:${server.port}${path}`, { method: 'POST',
    headers: { Authorization: `Bearer ${operator}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const run = async () => {
    const before = changes.length;
    const { plan_id } = await post('/apps/plan', { action: 'install', app_id: 'listmonk', settings: { SMTP_PASSWORD: 'acme-secret' } });
    await post('/apps/operations', { plan_id });
    while (changes.length === before) await Bun.sleep(5);
  };
  try { await run(); works = false; await run(); } finally { await server.close(); }
  const apps = await bundledCatalogApps();
  expect(changes.map(change => appEvent({ ...change, duration_ms: 1.6 }, apps))).toEqual(['success', 'failure'].map(outcome => (
    { event: 'app_changed', properties: { action: 'install', app: 'listmonk', outcome, duration_ms: 2 } })));
  expect(JSON.stringify(changes)).not.toContain('acme');
  const browser = { action: 'enable', app_id: 'camofox', outcome: 'success', duration_ms: 1 } as const;
  expect([browser, { ...browser, app_id: 'acme-crm' }].map(change => appEvent(change, apps).properties?.app)).toEqual(['camofox', 'other']);
});

test('an error report has the class, the code and the place in OMA, never the message', () => {
  const failure = Object.assign(new TypeError('/home/acme/launch.md is missing'), { code: 'ENOENT' });
  failure.stack = `TypeError: /home/acme/launch.md is missing
    at readPlan (/home/acme/oma-cli/src/plan.ts:12:9)
    at async start (/$bunfs/root/oma:4100:22)
    at acmeScript (/home/acme/scripts/acme.ts:3:1)
    at node:internal/process:9:3`;
  const report = errorEvent(['start', 'acme'], failure);
  const properties = report?.properties as { $exception_list: Array<{ type: string; value: string; stacktrace: { frames: Array<Record<string, unknown>> } }> };
  expect(report).toMatchObject({ event: '$exception', properties: { command: 'start', code: 'ENOENT', $exception_level: 'error', $issue_name: 'cli: ENOENT in readPlan' } });
  expect(properties.$exception_list[0]).toMatchObject({ type: 'TypeError', value: 'Message not sent' });
  expect(properties.$exception_list[0].stacktrace.frames.map(({ function: name, filename, in_app }) => [name, filename, in_app])).toEqual([
    ['<anonymous>', 'node:internal/process', false], ['other', 'other', false], ['start', 'oma', true], ['readPlan', 'oma-cli/src/plan.ts', true],
  ]);
  expect(JSON.stringify(report).toLowerCase()).not.toContain('acme');
  // OMA's own advice is a warning, an unknown word after `oma` isn't sent, and no error means no report.
  expect(errorEvent(['acme'], new Error('OMA is not installed.'))?.properties).toMatchObject({ $exception_level: 'warning', command: 'other', code: null });
  expect(errorEvent(['start'], undefined)).toBeNull();
});

test('the host bridge reads and switches analytics only with the operator credential', () => withOma(async oma => {
  const { setting } = await ensureAnalyticsSetting(oma, live);
  const server = serveHostAppManager({ port: 0, operatorKey: operator, inventoryKey: reader, adapter: backend,
    analytics: { status: async () => readAnalyticsSetting(oma) ?? setting, set: enabled => setAnalyticsEnabled(oma, enabled) } });
  const request = (body?: unknown, key = operator) => fetch(`http://127.0.0.1:${server.port}/analytics`, {
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}),
  });
  try {
    expect((await request(undefined, reader)).status).toBe(403);
    expect(await (await request()).json()).toEqual(setting);
    expect((await request({ enabled: 'false' })).status).toBe(400);
    expect((await request({ enabled: false, installId: 'x' })).status).toBe(400);
    expect((await request({ enabled: false }, reader)).status).toBe(403);
    expect(await (await request({ enabled: false })).json()).toEqual({ ...setting, enabled: false });
    expect(JSON.parse(await readFile(join(oma, 'analytics.json'), 'utf8'))).toEqual({ ...setting, enabled: false });
  } finally { await server.close(); }
}));
