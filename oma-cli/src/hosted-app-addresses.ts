/**
 * Public addresses for the apps of an enrolled installation. Only its hosting controller can route a hostname to this
 * machine, so the controller also picks the name: OMA says which apps need one, waits until the controller has
 * published it, then saves it as the app's alias. Without this an app keeps its private `<app>.localhost` address.
 */
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { Context, type DockerOptions } from './app-manager/core/context';
import { fs, writeJson } from './app-manager/core/fs';
import { hostingRequest, readHostingEnrollment } from './hosting-enrollment';
import { nameApps, unnamedApps } from './managed-tunnel';
import { tunnelHost } from './managed-tunnel-command';

const reply = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('ready'), apps: z.array(z.object({ app: z.string(), hostname: z.string().max(253) })).max(128) }),
]);
const savedSchema = z.object({ version: z.literal(1), apps: z.record(z.string(), z.string()) });
/** Which install of each app already got its address, so one the owner removed in Apps → Domains stays removed. */
const recordPath = (oma: string) => join(oma, 'cloud', 'app-addresses.json');

async function readRecord(oma: string): Promise<z.infer<typeof savedSchema>> {
  const raw = await fs.readFile(recordPath(oma), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  return raw === null ? { version: 1, apps: {} } : savedSchema.parse(JSON.parse(raw));
}

type Options = {
  docker?: DockerOptions; signal?: AbortSignal;
  /** Just this app; every app that needs an address when left out. */
  only?: string;
  /** How long to wait for the controller to publish the names, and how often to ask. */
  waitMs?: number; pollMs?: number;
  request?: (body: { apps: string[] }) => Promise<unknown>;
};

let last: Promise<unknown> = Promise.resolve();

/** Give each running public app without an address its own. Returns the new ones: `{ wordpress: 'wordpress-….example.com' }`. */
export function addressHostedApps(oma: string, options: Options = {}): Promise<Record<string, string>> {
  // An install and the background pass can want the same app: one at a time.
  const run = last.then(() => address(oma, options));
  last = run.catch(() => {});
  return run;
}

async function address(oma: string, { docker, signal, only, waitMs = 60_000, pollMs = 3_000,
  request = body => hostingRequest(oma, 'prepare-apps', body) }: Options) {
  const ctx = new Context({ home: join(oma, 'catalog-apps'), ...docker, quiet: true });
  const record = await readRecord(oma);
  // A Quick Tunnel is an address someone chose for that app, so it stays.
  const apps = (await unnamedApps(ctx)).filter(app => (only === undefined || app.id === only) && !app.tunnel && record.apps[app.id] !== app.installed_at);
  if (!apps.length) return {};
  const ids = apps.map(app => app.id).sort();
  const deadline = Date.now() + waitMs;
  let answer = reply.parse(await request({ apps: ids }));
  while (answer.status === 'pending') {
    if (Date.now() + pollMs > deadline) throw new Error('The hosting controller is still publishing the app addresses.');
    await delay(pollMs, undefined, { signal });
    answer = reply.parse(await request({ apps: ids }));
  }
  const names = Object.fromEntries(answer.apps.map(({ app, hostname }) => [app, tunnelHost(hostname)]));
  if (answer.apps.length !== ids.length || !ids.every(id => Object.hasOwn(names, id)) || new Set(Object.values(names)).size !== ids.length) {
    throw new Error('Invalid app addresses from the hosting controller.');
  }
  for (const app of apps) {
    signal?.throwIfAborted();
    await nameApps(ctx, { [app.id]: names[app.id] });
    record.apps[app.id] = app.installed_at;
    await writeJson(recordPath(oma), record, 0o600);
  }
  return names;
}

/**
 * The same for apps an install couldn't finish: ones installed before the controller offered this, or while it was
 * down. Runs with the stack; an installation that isn't enrolled has nothing to do here.
 */
export async function runHostedAppAddresses({ oma, docker, signal, blocked, warn, intervalMs = 60_000, maxIntervalMs = 3_600_000, give = addressHostedApps }: {
  oma: string; docker?: DockerOptions; signal: AbortSignal; blocked: () => boolean; warn: (message: string) => void;
  intervalMs?: number; maxIntervalMs?: number; give?: typeof addressHostedApps;
}) {
  try { if (!readHostingEnrollment(oma)) return; } catch { return; } // Hosting commands report damaged enrollment state.
  let wait = intervalMs, reported = '';
  while (!signal.aborted) {
    if (!blocked()) {
      try {
        await give(oma, { docker, signal });
        wait = intervalMs;
        reported = '';
      } catch (error) {
        if (signal.aborted) return;
        // An older controller refuses every time, so ask less and less often, and say it once.
        wait = Math.min(wait * 2, maxIntervalMs);
        const message = error instanceof Error ? error.message : 'unknown error';
        if (message !== reported) warn(`Could not give apps a public address yet: ${message}`);
        reported = message;
      }
    }
    await delay(wait, undefined, { signal, ref: false }).catch(() => {});
  }
}
