// Updates OMA from the Console. The supervisor answers the Console and queues the update; a detached worker runs it,
// because the update replaces the supervisor itself.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { version as cliVersion } from '../package.json';
import { AppBridgeError } from './host-app-manager';
import { installedBaseEnv } from './native-docker';
import { installedNative, nativeHostPlatform, upgradeStages, type UpgradeStage } from './native-stack';
import { warning } from './progress';
import { cliVersions, compare, nativeVersions } from './release';
import { managedCliForUpgrade, packageManagerUpgrade, upgradeCli } from './self-update';
import { stackOperationRunning } from './stack-operation';

const journalName = 'update.json';
const release = z.string().regex(/^\d+\.\d+\.\d+$/);
const journalSchema = z.strictObject({
  schema: z.literal(1), id: z.uuid(), state: z.enum(['queued', 'running', 'done', 'failed']), from: release, to: release,
  stage: z.enum(upgradeStages), started_at: z.iso.datetime(), finished_at: z.iso.datetime().optional(),
  pid: z.number().int().positive().optional(), cli_checked: z.boolean().optional(), message: z.string().max(512).optional(),
});
type Journal = z.infer<typeof journalSchema>;
export type UpdateOperation = Pick<Journal, 'id' | 'state' | 'from' | 'to' | 'stage' | 'started_at' | 'finished_at' | 'message'>;
export type UpdateStatus = {
  installed: string; latest: string | null; available: boolean; checked_at: string | null; check_failed: boolean;
  /** Only when a package manager installed the CLI and a newer one is out: the command that updates it. */
  cli_update?: string;
  operation: UpdateOperation | null;
};
export const updateChange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check') }), z.strictObject({ action: z.literal('apply'), version: release }),
]);
export type UpdateControl = { status(): Promise<UpdateStatus>; check(): Promise<UpdateStatus>; apply(version: string): Promise<UpdateStatus> };

const checkEvery = 60 * 60_000, startWithin = 60_000;
const logName = 'oma-update.log';
const failedMessage = `The update failed, and OMA went back to the previous version. The host's .oma/logs/${logName} has the details.`;
const brokenMessage = `The update failed and OMA could not fully go back. Run oma doctor on the host; .oma/logs/${logName} has the details.`;
const interruptedMessage = 'The update was interrupted. Run oma status on the host to check OMA.';

const readJournal = (oma: string) => readRecord(join(oma, journalName), journalSchema);
const save = (oma: string, journal: Journal) => saveRecord(join(oma, journalName), journal);

/** A private record of one detached operation; one this CLI can't read counts as none. */
export function readRecord<T>(path: string, schema: z.ZodType<T>): T | undefined {
  let fd: number;
  try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return; throw error; }
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.geteuid?.() || info.size > 8192 || info.mode & 0o077) throw new Error(`Unsafe OMA record: ${path}`);
    return schema.safeParse(JSON.parse(readFileSync(fd, 'utf8'))).data;
  } finally { closeSync(fd); }
}
export function saveRecord(path: string, record: object) {
  const stage = `${path}.${randomUUID()}`;
  try { writeFileSync(stage, `${JSON.stringify(record)}\n`, { flag: 'wx', mode: 0o600 }); renameSync(stage, path); }
  finally { rmSync(stage, { force: true }); }
}

export const alive = (pid: number) => {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
};
type Progress = { state: string; pid?: number; started_at: string };
export const unfinished = (journal: Progress) => journal.state === 'queued' || journal.state === 'running';
/** Whether an unfinished operation has no worker left to finish it. */
export const workerLost = (journal: Progress) => unfinished(journal)
  && (journal.pid ? !alive(journal.pid) : Date.now() - Date.parse(journal.started_at) > startWithin);

/** The last update, reporting one whose worker died as failed. */
function lastUpdate(oma: string): Journal | null {
  const journal = readJournal(oma);
  if (!journal) return null;
  return workerLost(journal) ? { ...journal, state: 'failed', message: interruptedMessage } : journal;
}

const launchWorker = (directory: string, executable = process.execPath) => launchDetached(directory, '_update-apply', logName, executable);

/** Run a hidden oma command that outlives this supervisor, which the command stops. */
export async function launchDetached(directory: string, command: string, log: string, executable = process.execPath) {
  const entry = process.argv[1];
  const args = [...(entry.startsWith('/$bunfs/') ? [] : [entry]), command];
  const path = join(directory, '.oma', 'logs', log);
  const fd = openSync(path, constants.O_CREAT | constants.O_APPEND | constants.O_WRONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.uid !== process.geteuid?.() || info.nlink !== 1 || info.mode & 0o077) throw new Error(`Unsafe OMA log: ${log}`);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, args, { cwd: directory, detached: true, stdio: ['ignore', fd, fd], env: installedBaseEnv });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
  } finally { closeSync(fd); }
}

/** Whether this process can replace its own CLI, or which command does. */
function cliUpgrade(): { managed: true } | { managed: false; command?: string } {
  try { managedCliForUpgrade(); return { managed: true }; }
  catch { return { managed: false, command: packageManagerUpgrade(process.execPath) }; }
}

export function createUpdateControl(directory: string, { installed, ready, versions = () => nativeVersions(nativeHostPlatform()),
  cliReleases = () => cliVersions(nativeHostPlatform()), launch = launchWorker, now = Date.now }: {
  installed: string; ready(): boolean; versions?(): Promise<string[]>; cliReleases?(): Promise<string[]>;
  launch?(directory: string): Promise<void>; now?(): number;
}): UpdateControl {
  const oma = join(directory, '.oma');
  let found: { latest: string | null; cliUpdate?: string } | undefined, checkedAt: number | undefined, triedAt = 0, failed = false;
  let checking: Promise<void> | undefined;
  const check = () => checking ??= (async () => {
    triedAt = now();
    try {
      const [stack, cli] = await Promise.all([versions(), cliReleases().catch(() => [])]);
      const own = cli[0] && compare(cli[0], cliVersion) > 0 ? cliUpgrade() : undefined;
      found = { latest: stack[0] ?? null, cliUpdate: own && !own.managed ? own.command : undefined };
      checkedAt = now();
      failed = false;
    } catch { failed = true; }
  })().finally(() => { checking = undefined; });
  const status = (): UpdateStatus => {
    const journal = lastUpdate(oma);
    const operation = journal && { id: journal.id, state: journal.state, from: journal.from, to: journal.to, stage: journal.stage,
      started_at: journal.started_at, finished_at: journal.finished_at, message: journal.message };
    const latest = found?.latest ?? null;
    return { installed, latest, available: latest !== null && compare(latest, installed) > 0,
      checked_at: checkedAt === undefined ? null : new Date(checkedAt).toISOString(), check_failed: failed,
      ...(found?.cliUpdate ? { cli_update: found.cliUpdate } : {}), operation };
  };
  return {
    async status() {
      // Every Console page asks, so an hourly check never holds one up for long.
      if (now() - triedAt > (failed ? 5 * 60_000 : checkEvery)) void check();
      if (!found && checking) await Promise.race([checking, Bun.sleep(3_000)]);
      return status();
    },
    async check() { await check(); return status(); },
    async apply(version) {
      if (!ready() || stackOperationRunning(oma)) throw new AppBridgeError('busy');
      const running = lastUpdate(oma);
      if (running && unfinished(running)) throw new AppBridgeError('busy');
      if (installedNative(oma)?.version !== installed) throw new AppBridgeError('updateStale');
      let offered: string[];
      try { offered = await versions(); } catch { throw new AppBridgeError('updateCheck'); }
      if (!offered.includes(version) || compare(version, installed) <= 0) throw new AppBridgeError('updateStale');
      save(oma, { schema: 1, id: randomUUID(), state: 'queued', from: installed, to: version, stage: 'downloading', started_at: new Date().toISOString() });
      try { await launch(directory); }
      catch { rmSync(join(oma, journalName), { force: true }); throw new AppBridgeError('unavailable'); }
      return status();
    },
  };
}

/** The detached worker. Updates a CLI that `oma cli install` manages first, as `oma cli upgrade` does, then the stack. */
export async function runQueuedUpdate(directory: string, { upgrade, updateCli = updateManagedCli, relaunch = launchWorker }: {
  upgrade(version: string, onStage: (stage: UpgradeStage) => void): Promise<unknown>;
  updateCli?(): Promise<string | undefined>; relaunch?(directory: string, executable: string): Promise<void>;
}) {
  const oma = join(directory, '.oma');
  if (!lstatSync(oma).isDirectory()) return;
  let journal = readJournal(oma);
  if (!journal || !unfinished(journal) || journal.pid && journal.pid !== process.pid && alive(journal.pid)) return;
  const update = (change: Partial<Journal>) => save(oma, journal = { ...journal!, ...change });
  update({ state: 'running', pid: process.pid });
  console.log(`${new Date().toISOString()} Updating OMA ${journal.from} to ${journal.to}`);
  if (!journal.cli_checked) {
    update({ cli_checked: true });
    let executable: string | undefined;
    // The CLI and the stack update separately, so an outdated CLI never stops the stack's update.
    try { executable = await updateCli(); }
    catch (error) { warning(`Could not update the oma CLI: ${error instanceof Error ? error.message : String(error)}`); }
    if (executable) {
      update({ state: 'queued', pid: undefined });
      try { return await relaunch(directory, executable); }
      catch (error) {
        warning(`Could not start the updated oma CLI: ${error instanceof Error ? error.message : String(error)}`);
        update({ state: 'running', pid: process.pid });
      }
    }
  }
  try {
    await upgrade(journal.to, stage => update({ stage }));
    update({ state: 'done', finished_at: new Date().toISOString() });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`oma: ${detail}`);
    update({ state: 'failed', finished_at: new Date().toISOString(), message: detail.includes('rollback failed') ? brokenMessage : failedMessage });
    process.exitCode = 1;
  }
}

/** Returns the executable to continue with after replacing the CLI, or nothing when it stays as it is. */
async function updateManagedCli() {
  if (!cliUpgrade().managed) return;
  const [latest] = await cliVersions(nativeHostPlatform());
  if (!latest || compare(latest, cliVersion) <= 0) return;
  const { cliPath } = managedCliForUpgrade();
  await upgradeCli(latest);
  return cliPath;
}
