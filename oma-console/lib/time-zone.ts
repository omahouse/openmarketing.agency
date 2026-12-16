/** The owner's time zone: one IANA name that OMA, every campaign role and their schedules use. */

import { z } from "zod";

/** An IANA name such as `Europe/Berlin`; the agent checks that it is a real zone. */
export const timeZoneName = z.string().trim().min(1).max(64).regex(/^[A-Za-z][A-Za-z0-9_+\-/]*$/);

export const timeZoneUpdate = z.strictObject({ timezone: timeZoneName, onlyIfEmpty: z.boolean().optional() });
export type TimeZoneUpdate = z.infer<typeof timeZoneUpdate>;

/** Saved zone, `""` when none is saved. `rolesPending`: saved, but a busy campaign takes it at its next sync. */
export const savedTimeZone = z.object({ timezone: z.string(), rolesPending: z.boolean().optional() });
export type SavedTimeZone = z.infer<typeof savedTimeZone>;

/**
 * The browser's zone as a first guess, or undefined when it tells nothing: privacy modes report UTC,
 * so a UTC browser leaves the setting empty and OMA asks the owner instead.
 */
export function browserTimeZone(resolve = () => Intl.DateTimeFormat().resolvedOptions().timeZone): string | undefined {
  let zone: string | undefined;
  try { zone = resolve(); } catch { return undefined; }
  if (!zone || !timeZoneName.safeParse(zone).success) return undefined;
  if (zone === "UTC" || zone.startsWith("Etc/")) return undefined;
  return zone;
}

/** Zones to pick from: the browser's list, with the saved zone kept even when the browser doesn't list it. */
export function timeZoneChoices(saved: string, supported: () => string[] = () => Intl.supportedValuesOf("timeZone")): string[] {
  let zones: string[];
  try { zones = supported(); } catch { zones = []; }
  return [...new Set([...zones, "UTC", ...(saved ? [saved] : [])])].sort((a, b) => a.localeCompare(b));
}
