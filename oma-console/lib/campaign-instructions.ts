/** Where the owner's campaign instructions stand: OMA adds them, as written, to every role's instructions. */

import { relativeTime } from "@/lib/relative-time";

export type InstructionsState = { text: string; savedAt: string | null; started: boolean };

export type InstructionsStatus = { label: "Active for every role" | "Added when the campaign starts"; note: string | null };

/** Nothing to show for a campaign whose owner never wrote instructions, or cleared them. */
export function instructionsStatus({ text, savedAt, started }: InstructionsState, now = Date.now()): InstructionsStatus | null {
  if (!text.trim()) return null;
  const saved = savedAt ? new Date(savedAt) : null;
  const note = saved && !Number.isNaN(saved.getTime()) ? `Saved ${relativeTime(saved, now)}` : null;
  return { label: started ? "Active for every role" : "Added when the campaign starts", note };
}
