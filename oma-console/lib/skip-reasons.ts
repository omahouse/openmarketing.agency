/**
 * Why the owner skips a draft: a few quick reasons and their own words, both optional. oma-agent keeps them with the
 * skipped post, shows them in History, tells the campaign's team lead at once, and its daily review turns a reason that
 * comes back into a change of plan. The keys are oma-agent's; the labels are what the owner reads.
 */

import { platformName } from "./publication-labels";

export const skipReasonKeys = ["off_brand", "weak_facts", "weak_media", "wrong_place", "bad_timing", "too_salesy", "other"] as const;
export type SkipReason = typeof skipReasonKeys[number];
/** The longest the owner's own words can be, as oma-agent keeps them. */
export const maxSkipNote = 500;

const labels: Record<SkipReason, string> = {
  off_brand: "Off-brand", weak_facts: "Wrong or weak facts", weak_media: "The picture or video is weak",
  wrong_place: "Not for this network", bad_timing: "Bad timing", too_salesy: "Too salesy", other: "Other",
};

/** A draft as Skip needs it: what it is, where it goes, and how many pictures or videos it has. */
export type SkippableDraft = { id: string; revision: number; platform: string; media: number };

/** The reasons a draft offers, in order. "Not for LinkedIn" names where it goes, and the picture reason shows only
 * when it has a picture or a video. */
export function skipChoices({ platform, media }: Pick<SkippableDraft, "platform" | "media">) {
  return skipReasonKeys.filter((key) => key !== "weak_media" || media > 0)
    .map((key) => ({ key, label: key === "wrong_place" && platform ? `Not for ${platformName(platform)}` : labels[key] }));
}

/** The form a Skip sends: the draft's revision, the reasons picked and the owner's words. */
export function skipForm(revision: number, why: readonly SkipReason[], note: string) {
  const form = new FormData();
  form.set("operation", "skip");
  form.set("revision", String(revision));
  for (const key of skipReasonKeys) if (why.includes(key)) form.append("why", key);
  if (note.trim()) form.set("note", note.trim());
  return form;
}

/** What the card says once it is skipped: with a reason, that the team hears it. */
export function skippedLine(said: boolean) {
  return said ? "Skipped. OMA tells the team why, so the next drafts change."
    : "Skipped. It won’t go out. You can put it back from History.";
}
