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
 * Old names that browsers still report (Chrome gives `Asia/Katmandu` for Nepal), mapped to the current
 * IANA names. OMA reads these and more old names the same way (oma-agent/cron/zone_names.py).
 */
const renamedTimeZones: Readonly<Record<string, string>> = {
  "Africa/Asmera": "Africa/Asmara",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Catamarca": "America/Argentina/Catamarca",
  "America/Coral_Harbour": "America/Atikokan",
  "America/Cordoba": "America/Argentina/Cordoba",
  "America/Godthab": "America/Nuuk",
  "America/Indianapolis": "America/Indiana/Indianapolis",
  "America/Jujuy": "America/Argentina/Jujuy",
  "America/Louisville": "America/Kentucky/Louisville",
  "America/Mendoza": "America/Argentina/Mendoza",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
  "Pacific/Ponape": "Pacific/Pohnpei",
  "Pacific/Truk": "Pacific/Chuuk",
};

/** The current IANA name for an old one such as `Asia/Calcutta`; any other name as it is. */
export function currentTimeZoneName(zone: string): string {
  return Object.hasOwn(renamedTimeZones, zone) ? renamedTimeZones[zone] : zone;
}

/**
 * The browser's zone as a first guess, or undefined when it tells nothing: privacy modes report UTC,
 * so a UTC browser leaves the setting empty and OMA asks the owner instead.
 */
export function browserTimeZone(resolve = () => Intl.DateTimeFormat().resolvedOptions().timeZone): string | undefined {
  let zone: string | undefined;
  try { zone = resolve(); } catch { return undefined; }
  if (!zone || !timeZoneName.safeParse(zone).success) return undefined;
  if (zone === "UTC" || zone.startsWith("Etc/")) return undefined;
  return currentTimeZoneName(zone);
}

/**
 * Whether OMA settled the first guess, so the Console stops sending it: OMA saved it (or kept a saved zone),
 * or refused this zone for good (422). A stack that is still starting (5xx) gets it on the next visit.
 */
export function firstGuessSettled(status: number): boolean {
  return (status >= 200 && status < 300) || status === 422;
}

/**
 * Zones to pick from: the browser's list under current names, with the saved zone kept even when the
 * browser doesn't list it.
 */
export function timeZoneChoices(saved: string, supported: () => string[] = () => Intl.supportedValuesOf("timeZone")): string[] {
  let zones: string[];
  try { zones = supported(); } catch { zones = []; }
  return [...new Set([...zones.map(currentTimeZoneName), "UTC", ...(saved ? [saved] : [])])].sort((a, b) => a.localeCompare(b));
}
