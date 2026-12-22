import { spawnSync, type StdioOptions } from 'node:child_process';
import { progressEnabled } from './progress';
import { operationLockDescriptors } from './file-lock';

export function run(command: string, args: string[], capture = false, env = process.env, timeout?: number): string {
  const streams: StdioOptions = capture ? ['ignore', 'pipe', 'pipe'] : ['inherit', 'inherit', 'inherit'];
  const stdio: StdioOptions = [...streams, ...operationLockDescriptors()];
  const result = spawnSync(command, args, { env, timeout, killSignal: 'SIGKILL', encoding: 'utf8', stdio });
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT') {
    throw new Error(`Docker preflight timed out running ${command} ${args.join(' ')}. Check that the local Docker daemon is responding.`, { cause: result.error });
  }
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ''} failed${capture && result.stderr.trim() ? `: ${result.stderr.trim()}` : ` (${result.signal ?? result.status})`}`);
  return result.stdout ?? '';
}

/** Runs a long command, such as an image pull, with its own output on the terminal. An abort ends it. */
export async function runLong(command: string, args: string[], env = process.env, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  const job = Bun.spawn([command, ...args], { env,
    stdio: ['ignore', progressEnabled() ? 'inherit' : 'ignore', 'inherit', ...operationLockDescriptors()] });
  const stop = () => job.kill();
  signal?.addEventListener('abort', stop, { once: true });
  try { await job.exited; }
  finally { signal?.removeEventListener('abort', stop); }
  signal?.throwIfAborted();
  if (job.exitCode !== 0) throw new Error(`${command} ${args[0] ?? ''} failed (${job.signalCode ?? job.exitCode})`);
}

export const daemonPlatform = () => run('docker', ['version', '--format', '{{.Server.Os}}/{{.Server.Arch}}'], true).trim();
