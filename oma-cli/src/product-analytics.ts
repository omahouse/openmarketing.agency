// Product analytics: anonymous usage events from an OMA installation to OMA's PostHog project.
//
// The installation's choice lives in `.oma/analytics.json` ({ enabled, installId }), beside the Maintenance
// setting and kept out of config.yaml for the same reason: switching it must never invalidate a hosting
// transaction. It is on by default. `oma analytics disable`, Settings → Privacy in the Console, DO_NOT_TRACK=1
// or OMA_ANALYTICS=0 turn it off. The CLI, the Console (through the host app manager) and the agent (which reads
// this file next to its HERMES_HOME) all follow the same file, and every event uses the installId as its
// PostHog distinct ID, so one installation is one person across every surface.
//
// Events never carry content: no brand text, prompts, URLs, paths, hostnames, emails or error messages.
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { writeJson } from './app-manager/core/fs';
import type { AppChange } from './host-app-manager';
import type { IncidentChange } from './incidents';

/** OMA's PostHog project (US cloud). The project key is public by design: it can only send events. */
export const POSTHOG_PROJECT_KEY = 'phc_mStGGo5LsqutNuPZs27hAE6HBd3rxxL85Ne3gBhDUvBm';
export const POSTHOG_HOST = 'https://us.i.posthog.com';

const name = 'analytics.json';
const installId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const schema = z.strictObject({ enabled: z.boolean(), installId });
export type AnalyticsSetting = z.infer<typeof schema>;
export type AnalyticsControl = {
  status(): Promise<AnalyticsSetting>;
  set(enabled: boolean): Promise<AnalyticsSetting>;
};

/** The operator's own opt-out: DO_NOT_TRACK=1 or OMA_ANALYTICS=0 where OMA is installed or started. It is saved as the
 * installation's choice, so the Console and the agents follow it too. */
export function operatorOptedOut(env: Record<string, string | undefined> = process.env) {
  const value = (key: string) => (env[key] ?? '').trim().toLowerCase();
  return ['1', 'true', 'yes'].includes(value('DO_NOT_TRACK')) || ['0', 'false', 'no', 'off'].includes(value('OMA_ANALYTICS'));
}

/** Whether this process must not send: the operator's opt-out, or a test run (NODE_ENV=test, as `bun test` sets). */
export function analyticsOptedOut(env: Record<string, string | undefined> = process.env) {
  return operatorOptedOut(env) || (env.NODE_ENV ?? '').trim().toLowerCase() === 'test';
}

export function posthogTarget(env: Record<string, string | undefined> = process.env) {
  const host = URL.parse(env.OMA_POSTHOG_HOST?.trim() || POSTHOG_HOST);
  return {
    key: env.OMA_POSTHOG_KEY?.trim() || POSTHOG_PROJECT_KEY,
    host: host && host.protocol === 'https:' && !host.username && !host.password ? host.origin : POSTHOG_HOST,
  };
}

function directoryOwner(oma: string) {
  const info = lstatSync(oma, { throwIfNoEntry: false });
  if (!info?.isDirectory() || info.mode & 0o022) throw new Error('The analytics setting requires a private .oma directory.');
  return info.uid;
}

/** The saved setting, or null before the installation has one. Anyone may read it (the agent does); only the
 * .oma owner may have written it. */
export function readAnalyticsSetting(oma: string): AnalyticsSetting | null {
  const owner = directoryOwner(oma);
  let fd: number;
  try { fd = openSync(join(oma, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('Cannot open the analytics setting.');
  }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== owner || info.nlink !== 1 || info.mode & 0o022 || info.size > 1024) {
      throw new Error('Unsafe analytics setting.');
    }
    const data = Buffer.alloc(info.size + 1);
    if (readSync(fd, data, 0, data.length, 0) !== info.size) throw new Error('The analytics setting changed during read.');
    try { return schema.parse(JSON.parse(data.subarray(0, info.size).toString('utf8'))); }
    catch { throw new Error('Invalid analytics setting.'); }
  } finally { closeSync(fd); }
}

function assertWriter(oma: string) {
  if (directoryOwner(oma) !== process.geteuid?.()) throw new Error('Change the analytics setting as the owner of this OMA installation.');
}

/** Creates the setting on first use: on, unless the operator's environment opts out, which also turns an existing
 * setting off. `created` says the setting is new. */
export async function ensureAnalyticsSetting(oma: string, env: Record<string, string | undefined> = process.env) {
  const current = readAnalyticsSetting(oma);
  if (current?.enabled && operatorOptedOut(env)) return { setting: await setAnalyticsEnabled(oma, false), created: false };
  if (current) return { setting: current, created: false };
  assertWriter(oma);
  const setting = { enabled: !operatorOptedOut(env), installId: randomUUID() };
  await writeJson(join(oma, name), setting, 0o644);
  return { setting, created: true };
}

export async function setAnalyticsEnabled(oma: string, enabled: boolean): Promise<AnalyticsSetting> {
  assertWriter(oma);
  const current = readAnalyticsSetting(oma);
  const setting = { enabled, installId: current?.installId ?? randomUUID() };
  if (current?.enabled !== enabled) await writeJson(join(oma, name), setting, 0o644);
  return setting;
}

/** Whether the start under way is this installation's first: its Console has never run, so it has no database yet. The
 * setting itself can't say, because `oma install` and `oma start` write it before the supervisor runs. */
export function firstStart(oma: string) {
  try { return !lstatSync(join(oma, 'console', 'oma.sqlite'), { throwIfNoEntry: false }); }
  catch { return false; }
}

/** Whether this process may send for the installation, and as whom. */
export function analyticsIdentity(oma: string, env: Record<string, string | undefined> = process.env) {
  if (analyticsOptedOut(env)) return null;
  try {
    const setting = readAnalyticsSetting(oma);
    return setting?.enabled ? setting.installId : null;
  } catch { return null; }
}

type Value = string | number | boolean | null;
export type UsageEvent = { event: string; properties?: Record<string, Value | object> };

/** Sends events from the CLI side ('cli'). Never throws and never waits longer than `timeoutMs`. */
export async function sendUsageEvents(oma: string, events: UsageEvent[], context: { version: string; checkout: boolean },
  { env = process.env, fetcher = fetch, timeoutMs = 2_000 }: {
    env?: Record<string, string | undefined>; fetcher?: typeof fetch; timeoutMs?: number;
  } = {}) {
  const id = analyticsIdentity(oma, env);
  if (!id || !events.length) return false;
  const { key, host } = posthogTarget(env);
  const timestamp = new Date().toISOString();
  const batch = events.map(({ event, properties }) => ({
    event, distinct_id: id, timestamp,
    properties: {
      ...properties, oma_surface: 'cli', install_id: id, oma_version: context.version,
      oma_environment: context.checkout ? 'development' : 'production', os: process.platform, arch: process.arch, $lib: 'oma-cli',
    },
  }));
  try {
    const response = await fetcher(`${host}/batch/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ api_key: key, batch }), signal: AbortSignal.timeout(timeoutMs),
    });
    void response.body?.cancel().catch(() => {});
    return response.ok;
  } catch { return false; }
}

export const analyticsNotice = 'OMA sends anonymous usage data (which features run and where errors happen, never your content) to help improve it. ' +
  'Turn it off any time: oma analytics disable, or Settings → Privacy in the Console.';

/** An app OMA ships, by its ID. Another one is `other`: an operator's own catalog can name the brand. */
const shippedApp = (app: string | null, apps: ReadonlySet<string>) => app === null || app === 'camofox' || apps.has(app) ? app : 'other';

/** `incident_opened` or `incident_recovered`: what stopped working and why, by fixed words. `apps` are the ones OMA ships. */
export function incidentEvent(change: IncidentChange, apps: ReadonlySet<string>): UsageEvent {
  const { source, target, app_id, reason, open_ms } = change;
  return { event: `incident_${change.state}`, properties: {
    source, reason, component: source === 'catalog' ? null : target, app: shippedApp(app_id, apps),
    ...(change.state === 'recovered' && { minutes_open: Math.round(open_ms / 60_000) }),
  } };
}

/** `app_changed`: an app was installed, removed, started or stopped, from the Console, by an agent or by OMA itself. */
export function appEvent(change: AppChange, apps: ReadonlySet<string>): UsageEvent {
  const { action, app_id, outcome, duration_ms } = change;
  return { event: 'app_changed', properties: {
    action, app: shippedApp(app_id, apps), outcome, duration_ms: Math.round(duration_ms),
  } };
}

// Commands whose use is counted. Only the command and one known word after it are sent, never other arguments.
const counted: Record<string, readonly string[]> = {
  install: [], upgrade: [], uninstall: [], reconfigure: [], setup: [], register: [], 'reset-password': [], 'configure-agents': [],
  start: ['agent', 'console', 'camofox', '--foreground'], stop: ['agent', 'console', 'camofox'], restart: ['agent', 'console', 'camofox'],
  'dev-setup': [], 'dev-start': [], dev: [], 'dev-clean': [], service: ['enable', 'disable'], maintenance: ['enable', 'disable'],
  camofox: ['enable', 'disable'], hosting: ['setup', 'enroll'], tunnel: ['start'], ingress: ['setup'], console: ['provision', 'set', 'domain'],
  mcp: ['enable', 'disable', 'key'], apps: ['install', 'remove', 'update', 'init'], updates: [], versions: [],
  backup: ['list', 'create', 'rollback', 'delete'],
};

/** How a command ended: `stopped` is Ctrl+C or a signal. */
export type CommandOutcome = 'success' | 'failure' | 'stopped';

/** The `cli_command_ran` event for a finished command, or null when the command isn't counted. */
export function commandEvent(argv: string[], outcome: CommandOutcome, durationMs: number): UsageEvent | null {
  const [command, word] = argv;
  if (!command || !Object.hasOwn(counted, command) || argv.some(arg => arg === '--help' || arg === '-h')) return null;
  return { event: 'cli_command_ran', properties: {
    command, subcommand: word && counted[command].includes(word) ? word : null, outcome, duration_ms: Math.round(durationMs),
  } };
}

const withheld = 'Message not sent';
const identifier = /^[\w$.<>[\] ]{1,120}$/;

/** A source file as OMA ships it, and whether it is OMA's own. Any other path could name a person or a brand. */
function shippedFile(file: string): { filename: string; in_app: boolean } {
  if (file.startsWith('/$bunfs/')) return { filename: 'oma', in_app: true };
  if (/^(node|bun):[\w/-]+$/.test(file) || file === 'native') return { filename: file, in_app: false };
  const at = file.replaceAll('\\', '/').lastIndexOf('/oma-cli/');
  return at < 0 ? { filename: 'other', in_app: false }
    : { filename: file.slice(at + 1), in_app: !file.includes('/node_modules/', at) };
}

/** The steps of a stack trace, the failing one last, as PostHog reads them. */
function stackFrames(stack: string) {
  return stack.split('\n').flatMap(line => {
    const step = /^\s*at (?:async )?(.+)$/.exec(line)?.[1];
    const named = step && /^(.*?) ?\((.*)\)$/.exec(step);
    const place = /^(.*):(\d+):(\d+)$/.exec(named ? named[2] : step ?? '');
    if (!place) return [];
    const { filename, in_app } = shippedFile(place[1]);
    const name = named ? named[1] : '<anonymous>';
    return [{ platform: 'custom', lang: 'javascript', function: filename !== 'other' && identifier.test(name) ? name : 'other',
      filename, lineno: Number(place[2]), colno: Number(place[3]), in_app, resolved: true }];
  }).slice(0, 50).reverse();
}

/** An error that ended a command, for PostHog's error tracking: its class, its code and where in OMA it happened, never its
 * message. A plain `Error` is OMA stopping with advice ("Docker isn't running"), so it is a warning. */
export function errorEvent(argv: string[], error: unknown): UsageEvent | null {
  if (!(error instanceof Error)) return null;
  const [command = ''] = argv;
  const type = /^[A-Za-z_$][\w$]{0,79}$/.test(error.name) ? error.name : 'Error';
  const code = 'code' in error && typeof error.code === 'string' && /^[A-Z][A-Z0-9_]{1,40}$/.test(error.code) ? error.code : null;
  const frames = stackFrames(error.stack ?? '');
  const at = frames.findLast(frame => frame.in_app)?.function ?? 'other';
  const ran = Object.hasOwn(counted, command) ? command : command.startsWith('_') ? 'internal' : 'other';
  return { event: '$exception', properties: {
    $exception_list: [{ type, value: withheld, mechanism: { type: 'generic', handled: true, synthetic: false }, stacktrace: { type: 'raw', frames } }],
    $exception_level: error.constructor === Error && !code ? 'warning' : 'error',
    $issue_name: `cli: ${code ?? type} in ${at}`, $issue_description: `oma ${ran}`, command: ran, code,
  } };
}
