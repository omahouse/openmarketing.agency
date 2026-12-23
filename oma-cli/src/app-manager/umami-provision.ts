import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppCredentialTarget } from '../host-app-manager';
import type { Context } from './core/context';
import { EXIT, OmaError } from './core/errors';
import { now } from './core/fs';
import { acquireLock } from './core/lock';
import { composeArgs, containers, spawnDocker } from './docker';

/** An Umami API key: it reads and creates websites, and Umami refuses it on the user and admin routes. */
export const umamiCredentialSchema = z.strictObject({ api_key: z.string().regex(/^umami_[A-Za-z0-9]{32}$/) });
export type UmamiCredentials = z.infer<typeof umamiCredentialSchema>;

const stale = () => new OmaError('UMAMI_TARGET_CHANGED', 'The selected Umami deployment changed', EXIT.PRECONDITION);
const signIn = () => new OmaError('UMAMI_SETUP_REQUIRED', 'Umami refused its saved administrator password', EXIT.PRECONDITION,
  'Set UMAMI_ADMIN_PASSWORD to the password used in the Umami dashboard, then retry Connect.');
const unavailable = () => new OmaError('UMAMI_PROVISION_UNAVAILABLE', 'Umami is not running and healthy', EXIT.PRECONDITION,
  'Start Umami in Apps, wait until it is healthy, then retry Connect.');

/**
 * Owner-only host adapter: issue the API key Workspace uses for exactly this deployment and revoke
 * the one it replaces. The administrator password never leaves the container.
 */
export async function provisionUmami(ctx: Context, target: AppCredentialTarget<'umami'>): Promise<UmamiCredentials> {
  const release = await acquireLock(ctx.home, {
    pid: process.pid, opId: randomUUID(), command: 'umami-provision', started_at: now(),
  }, Number(ctx.opts.lockTimeout ?? 5) * 1000);
  const provision = async () => {
    if ((await ctx.config()).instance_id !== target.instance_id) throw stale();
    const app = await ctx.appOrNull('umami');
    if (!app || app.deployment_id !== target.deployment_id) throw stale();
    if (app.manifest.id !== 'umami' || app.manifest.main_service !== 'umami' ||
        app.desired_state !== 'running' || app.state !== 'running') throw unavailable();
    const rows = (await containers(ctx, 'umami')).filter(row => !row.Labels?.includes('com.docker.compose.oneoff=True'));
    for (const service of ['umami', 'db']) {
      const matches = rows.filter(row => row.Service === service);
      if (matches.length !== 1 || matches[0].State !== 'running' || matches[0].Health !== 'healthy') throw unavailable();
    }
    const child = spawnDocker(ctx, [...await composeArgs(ctx, 'umami'), 'exec', '-T', 'umami',
      'node', '--input-type=module', '-e', keyRecipe], {
      cwd: ctx.appDir('umami'), stdin: 'ignore', stdout: 'pipe', stderr: 'ignore', timeout: 20_000,
    });
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for await (const chunk of child.stdout) {
        size += chunk.length;
        if (size > 512) throw unavailable();
        chunks.push(chunk);
      }
      if (await child.exited !== 0) throw unavailable();
      const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (result === 'sign-in') throw signIn();
      const credentials = umamiCredentialSchema.safeParse(result);
      if (!credentials.success) throw unavailable();
      return credentials.data;
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
      await child.exited;
    }
  };
  try { return await release.run(provision); }
  catch (error) {
    if (error instanceof OmaError && ['UMAMI_TARGET_CHANGED', 'UMAMI_SETUP_REQUIRED'].includes(error.code)) throw error;
    throw unavailable();
  } finally { await release(); }
}

// Umami shows a key only once, when it makes it, so each Connect that needs one makes a new key
// first and then revokes the older keys of the same name.
const keyRecipe = String.raw`
const base = 'http://127.0.0.1:3000/api', name = 'OMA Workspace';
let token;
const call = (path, method = 'GET', body) => fetch(base + path, {
  method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000),
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
});
const read = async response => { if (!response.ok) throw new Error(); return response.json(); };
async function issue() {
  const login = await call('/auth/login', 'POST', { username: 'admin', password: process.env.UMAMI_ADMIN_PASSWORD });
  if (login.status === 401) return 'sign-in';
  token = (await read(login)).token;
  // With two-factor sign-in on, the password alone gives no session.
  if (!token) return 'sign-in';
  const older = (await read(await call('/me/api-keys'))).filter(key => key.name === name);
  const { key } = await read(await call('/me/api-keys', 'POST', { name }));
  for (const { id } of older) await read(await call('/me/api-keys/' + id, 'DELETE'));
  return { api_key: key };
}
issue().then(result => process.stdout.write(JSON.stringify(result))).catch(() => { process.exitCode = 1; });
`;
