// Backups of OMA's own data: listing and deleting them, making one, and going back to one. The Console's requests run in a
// detached worker, as its updates do, because both stop the supervisor that answers the Console.
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { lstatSync, rmSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { AppBridgeError } from './host-app-manager';
import { listNativeBackups, nativeBackup, removeTree, retireBackup, validBackupId } from './native-backup';
import { backupStages, installedNative, type BackupStage } from './native-stack';
import { warning } from './progress';
import { stackOperationRunning, withStackOperation } from './stack-operation';
import { alive, launchDetached, readRecord, saveRecord, unfinished, workerLost } from './stack-update';

const release = z.string().regex(/^\d+\.\d+\.\d+$/), backupId = z.string().max(80).refine(validBackupId);
const journalSchema = z.strictObject({
  schema: z.literal(1), id: z.uuid(), action: z.enum(['create', 'rollback']), backup: backupId.optional(),
  state: z.enum(['queued', 'running', 'done', 'failed']), from: release, to: release, stage: z.enum(backupStages),
  started_at: z.iso.datetime(), finished_at: z.iso.datetime().optional(), pid: z.number().int().positive().optional(), message: z.string().max(512).optional(),
});
type Journal = z.infer<typeof journalSchema>;
export type Backup = {
  id: string; kind: 'automatic' | 'manual' | 'failed'; version: string | null; created_at: string;
  /** Null until it has been measured. */
  size: number | null;
  restorable: boolean;
  /** Its release is no longer on this host, so going back downloads it first. */
  downloads: boolean;
};
export type BackupStatus = { installed: string; backups: Backup[]; free: number;
  operation: Omit<Journal, 'schema' | 'pid'> | null };
export const backupChange = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create') }), z.strictObject({ action: z.literal('rollback'), id: backupId }),
  z.strictObject({ action: z.literal('delete'), id: backupId }),
]);
export type BackupControl = { status(): Promise<BackupStatus>; change(input: z.infer<typeof backupChange>): Promise<BackupStatus> };

const logName = 'oma-backup.log', journalPath = (oma: string) => join(oma, 'backup-operation.json');
const details = `The host's .oma/logs/${logName} has the details.`;
const failedMessages = { create: `The backup failed, and OMA is running again. ${details}`, rollback: `The rollback failed, and OMA is back as it was before. ${details}` };
const brokenMessage = `The rollback failed and OMA could not fully go back. Run oma doctor on the host; .oma/logs/${logName} has the details.`;
const interruptedMessage = 'This was interrupted. Run oma status on the host to check OMA.';

function lastOperation(oma: string): Journal | null {
  const journal = readRecord(journalPath(oma), journalSchema);
  return !journal ? null : workerLost(journal) ? { ...journal, state: 'failed', message: interruptedMessage } : journal;
}

/** Bytes on disk, or null when some of it can't be read. */
async function measure(path: string) {
  const job = Bun.spawn(['/usr/bin/du', '-sk', path], { stdio: ['ignore', 'pipe', 'ignore'] });
  const kilobytes = Number.parseInt(await new Response(job.stdout).text(), 10);
  return await job.exited === 0 && Number.isSafeInteger(kilobytes) ? kilobytes * 1024 : null;
}
const freeBytes = (oma: string) => { const { bavail, bsize } = statfsSync(oma); return bavail * bsize; };

/** A new copy of today's data has to fit, with some room left to run in. A rollback also copies the backup itself. */
export async function requireSpace(oma: string, backup?: string) {
  const extra = backup ? await measure(join(oma, 'backups', backup)) ?? 0 : 0;
  const sizes = await Promise.all(['agent', 'console'].map(name => measure(join(oma, name))));
  const needed = sizes.reduce<number>((sum, size) => sum + (size ?? 0), extra) + 512 * 1024 ** 2;
  if (freeBytes(oma) < needed) throw new AppBridgeError('backupSpace');
}

export function listBackups(oma: string, sizes?: ReadonlyMap<string, number | null>): Backup[] {
  return listNativeBackups(oma).map(({ id, kind, version, createdAt, complete }) => ({
    id, kind, version, created_at: createdAt.toISOString(), size: sizes?.get(id) ?? null, restorable: complete,
    downloads: complete && !lstatSync(join(oma, 'agent-runtime', 'releases', version!), { throwIfNoEntry: false })?.isDirectory(),
  }));
}

export async function measuredBackups(oma: string) {
  const sizes = new Map(await Promise.all(listNativeBackups(oma).map(async ({ id }) => [id, await measure(join(oma, 'backups', id))] as const)));
  return listBackups(oma, sizes);
}

/** Hides the backup at once, then deletes it without blocking: it can hold hundreds of thousands of files. */
export async function deleteBackup(oma: string, id: string, bridge = false) {
  const retired = await withStackOperation(oma, () => {
    if (!nativeBackup(oma, id)) throw bridge ? new AppBridgeError('backupMissing') : new Error(`No backup ${id}. Run oma backup list.`);
    return retireBackup(oma, id)!;
  }, bridge);
  return { removed: rm(retired, { recursive: true, force: true }).catch(() => removeTree(retired)) };
}

export function createBackupControl(directory: string, { installed, ready, launch = dir => launchDetached(dir, '_backup-apply', logName), checkSpace = requireSpace }: {
  installed: string; ready(): boolean; launch?(directory: string): Promise<void>; checkSpace?(oma: string, backup?: string): Promise<void>;
}): BackupControl {
  const oma = join(directory, '.oma'), sizes = new Map<string, number | null>();
  let measuring: Promise<void> | undefined;
  const measureNew = () => measuring ??= (async () => {
    const present = listNativeBackups(oma).map(({ id }) => id);
    for (const id of sizes.keys()) if (!present.includes(id)) sizes.delete(id);
    for (const id of present) if (!sizes.has(id)) sizes.set(id, await measure(join(oma, 'backups', id)));
  })().catch(() => {}).finally(() => { measuring = undefined; });
  const status = async (): Promise<BackupStatus> => {
    const journal = lastOperation(oma);
    // Walking gigabytes can take a while; the page asks again for the sizes that are missing.
    await Promise.race([measureNew(), Bun.sleep(1_000)]);
    const operation = journal && { id: journal.id, action: journal.action, backup: journal.backup, state: journal.state, from: journal.from, to: journal.to,
      stage: journal.stage, started_at: journal.started_at, finished_at: journal.finished_at, message: journal.message };
    return { installed, backups: listBackups(oma, sizes), free: freeBytes(oma), operation };
  };
  return {
    status,
    async change(input) {
      const last = lastOperation(oma);
      if (!ready() || stackOperationRunning(oma) || last && unfinished(last)) throw new AppBridgeError('busy');
      if (input.action === 'delete') {
        void (await deleteBackup(oma, input.id, true)).removed.catch(() => warning(`Could not delete all of OMA backup ${input.id}.`));
        return status();
      }
      if (installedNative(oma)?.version !== installed) throw new AppBridgeError('stale');
      const backup = input.action === 'rollback' ? nativeBackup(oma, input.id) : undefined;
      if (input.action === 'rollback' && !backup) throw new AppBridgeError('backupMissing');
      if (backup && !backup.complete) throw new AppBridgeError('backupIncomplete');
      await checkSpace(oma, backup?.id);
      saveRecord(journalPath(oma), { schema: 1, id: randomUUID(), action: input.action, ...(backup ? { backup: backup.id } : {}), state: 'queued',
        from: installed, to: backup?.version ?? installed, stage: 'copying', started_at: new Date().toISOString() } satisfies Journal);
      try { await launch(directory); }
      catch { rmSync(journalPath(oma), { force: true }); throw new AppBridgeError('unavailable'); }
      return status();
    },
  };
}

/** The detached worker. */
export async function runQueuedBackup(directory: string, { create, rollBack }: {
  create(onStage: (stage: BackupStage) => void): Promise<string>; rollBack(id: string, onStage: (stage: BackupStage) => void): Promise<unknown>;
}) {
  const oma = join(directory, '.oma');
  if (!lstatSync(oma).isDirectory()) return;
  let journal = readRecord(journalPath(oma), journalSchema);
  if (!journal || !unfinished(journal) || journal.pid && journal.pid !== process.pid && alive(journal.pid)) return;
  const update = (change: Partial<Journal>) => saveRecord(journalPath(oma), journal = { ...journal!, ...change });
  update({ state: 'running', pid: process.pid });
  console.log(`${new Date().toISOString()} ${journal.action === 'create' ? 'Backing up OMA' : `Going back to ${journal.backup}`}`);
  try {
    if (journal.action === 'create') update({ backup: await create(stage => update({ stage })) });
    else await rollBack(journal.backup!, stage => update({ stage }));
    update({ state: 'done', finished_at: new Date().toISOString() });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`oma: ${detail}`);
    update({ state: 'failed', finished_at: new Date().toISOString(), message: detail.includes('rollback failed') ? brokenMessage : failedMessages[journal.action] });
    process.exitCode = 1;
  }
}
