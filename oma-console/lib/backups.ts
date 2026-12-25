/** Backups of OMA's own data, as the host reports them: what there is, and how a backup or a rollback is going. */

import { z } from "zod";

const version = z.string().regex(/^\d+\.\d+\.\d+$/);
const id = z.string().regex(/^(?:pre-(?:fresh|\d+\.\d+\.\d+)|manual-\d+\.\d+\.\d+|failed)-[A-Za-z0-9]{1,32}$/);
const time = z.string().max(40);

const backup = z.object({
  id, kind: z.enum(["automatic", "manual", "failed"]), version: version.nullable(), created_at: time,
  /** Bytes; null until the host has measured it. */
  size: z.number().nonnegative().nullable(),
  restorable: z.boolean(),
  /** The host no longer has its OMA version, so going back downloads that first. */
  downloads: z.boolean(),
});
export type Backup = z.infer<typeof backup>;

export const backupStatus = z.object({
  installed: version, backups: z.array(backup).max(1000), free: z.number().nonnegative(),
  /** False when the host operator turned backup changes from the Console off. */
  editable: z.boolean().optional(),
  operation: z.object({
    id: z.string().max(64), action: z.enum(["create", "rollback"]), backup: id.optional(), state: z.enum(["queued", "running", "done", "failed"]),
    from: version, to: version, stage: z.enum(["downloading", "copying", "switching", "starting"]),
    started_at: time, finished_at: time.optional(), message: z.string().max(512).optional(),
  }).nullable(),
});
export type BackupStatus = z.infer<typeof backupStatus>;

export const backupChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("create") }), z.strictObject({ action: z.literal("rollback"), id }), z.strictObject({ action: z.literal("delete"), id }),
]);
export type BackupChange = z.infer<typeof backupChange>;

export const isBackingUp = (status: BackupStatus | null) => status?.operation?.state === "queued" || status?.operation?.state === "running";

/** What a person reads while the host works. */
export function backupProgress({ action, stage, to }: NonNullable<BackupStatus["operation"]>) {
  if (stage === "downloading") return `Downloading OMA ${to}. OMA keeps working.`;
  if (stage === "copying") return "Copying your data. OMA keeps working.";
  if (stage === "switching") return action === "create" ? "Copying the last changes. Your agents and the Console pause for a moment." : "Saving today’s data, then putting the backup in place. Your agents and the Console are paused.";
  return "Starting OMA again. This page reconnects by itself.";
}

export function dataSize(bytes: number) {
  const megabytes = bytes / 1e6;
  return megabytes >= 1000 ? `${(megabytes / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(megabytes))} MB`;
}

export type BackupAnswer = { status: BackupStatus | null; error?: string; signedOut?: boolean;
  /** This Console has no backups page: it is an older one, or its host is. */
  unsupported?: boolean };

/** Asks the Console for the host's answer; null while the host or the Console can't answer, as during a rollback. */
export async function fetchBackups(change?: BackupChange): Promise<BackupAnswer> {
  const response = await fetch("/api/settings/backups", {
    // An older Console sends a signed-out request for a page it doesn't know to its sign-in page.
    method: change ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(65_000),
    ...(change && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }),
  }).catch(() => null);
  const body: unknown = await response?.json().catch(() => null);
  const parsed = response?.ok ? backupStatus.safeParse(body) : undefined;
  if (parsed?.success) return { status: parsed.data };
  return { status: null, error: body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined,
    unsupported: !change && (response?.status === 404 || response?.type === "opaqueredirect"), signedOut: response?.status === 401 };
}
