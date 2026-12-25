/** OMA's own updates, as the host reports them: what is installed, what is on offer, and how an update is going. */

import { z } from "zod";

const version = z.string().regex(/^\d+\.\d+\.\d+$/);
const stages = ["downloading", "preparing", "switching", "console", "finishing"] as const;

export const updateStatus = z.object({
  installed: version, latest: version.nullable(), available: z.boolean(), checked_at: z.string().max(40).nullable(), check_failed: z.boolean(),
  /** The command that updates the CLI, when a package manager installed it and a newer one is out. */
  cli_update: z.string().max(200).optional(),
  /** False when the host operator turned updates from the Console off. */
  editable: z.boolean().optional(),
  operation: z.object({
    id: z.string().max(64), state: z.enum(["queued", "running", "done", "failed"]), from: version, to: version, stage: z.enum(stages),
    started_at: z.string().max(40), finished_at: z.string().max(40).optional(), message: z.string().max(512).optional(),
  }).nullable(),
});
export type UpdateStatus = z.infer<typeof updateStatus>;

export const updateChange = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("check") }), z.strictObject({ action: z.literal("apply"), version }),
]);

export const isUpdating = (status: UpdateStatus | null) => status?.operation?.state === "queued" || status?.operation?.state === "running";

/** The steps a person sees, each with the host's stages it covers and whether OMA keeps working during it. */
export const updateSteps = [
  { title: "Download the new version", detail: "OMA keeps working.", stages: ["downloading"] },
  { title: "Get it ready", detail: "OMA keeps working while its data is copied.", stages: ["preparing"] },
  { title: "Switch your agents", detail: "Agents and chat pause. Pages stay open.", stages: ["switching"] },
  { title: "Switch the Console", detail: "This page reconnects by itself.", stages: ["console", "finishing"] },
] as const;

export function currentStep(stage: (typeof stages)[number]) {
  return updateSteps.findIndex((step) => (step.stages as readonly string[]).includes(stage));
}

export const releaseNotesUrl = (release: string) => `https://github.com/useoma/openmarketing.agency/releases/tag/v${release}`;

const announcedKey = "oma-update-announced";

/** Whether this browser already showed the pop-up for a version. When it can't remember, it says yes, so nothing repeats. */
export function updateAnnounced(version: string) {
  try { return window.localStorage.getItem(announcedKey) === version; } catch { return true; }
}
export function rememberAnnounced(version: string) {
  try { window.localStorage.setItem(announcedKey, version); } catch { /* storage is off, and updateAnnounced says so */ }
}

/** Asks the Console for the host's answer; null while the host or the Console can't answer, as during an update. */
export async function fetchUpdates(change?: z.infer<typeof updateChange>): Promise<{ status: UpdateStatus | null; error?: string; unsupported?: boolean; signedOut?: boolean }> {
  const response = await fetch("/api/settings/updates", {
    method: change ? "POST" : "GET", credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30_000),
    ...(change && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }),
  }).catch(() => null);
  const body: unknown = await response?.json().catch(() => null);
  const parsed = response?.ok ? updateStatus.safeParse(body) : undefined;
  if (parsed?.success) return { status: parsed.data };
  return { status: null, error: body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined,
    unsupported: response?.status === 404, signedOut: response?.status === 401 };
}
