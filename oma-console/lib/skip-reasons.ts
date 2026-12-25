/**
 * Why the owner skips a draft: a few quick reasons and their own words, both optional. oma-agent keeps them with the
 * skipped post, shows them in History, tells the campaign's team lead at once, and its daily review turns a reason that
 * comes back into a change of plan. The keys are oma-agent's; the labels are what the owner reads.
 *
 * "Make a better one" asks the team to make the same work again, once, fixing what the owner said. The new draft waits
 * for the owner like any other and says it was remade after their skip.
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

/** Reasons about the draft itself, where the team can make it again: fix it, move it to a better network, or offer it
 * at a better time. "Other" alone says nothing to fix, so it starts unticked. */
const remakeReasons: readonly SkipReason[] = ["off_brand", "weak_facts", "weak_media", "too_salesy", "wrong_place", "bad_timing"];

/**
 * Whether "Make a better one" starts ticked: for a reason about the draft itself, or when the owner wrote their own
 * words ("very basic video, why the black background?"). The team lead reads the words and makes it again only when
 * they are about how the draft was made, not when they say the idea is unwanted.
 */
export function remakeByDefault(why: readonly SkipReason[], note = "") {
  return why.some((key) => remakeReasons.includes(key)) || Boolean(note.trim());
}

/**
 * A draft as Skip needs it: what it is, where it goes, and how many pictures or videos it has. `remade`: the team made
 * it again after an earlier skip, so it isn't made a third time. `film`: the launch film, whose no says what to change;
 * it is made again each time.
 */
export type SkippableDraft = { id: string; revision: number; platform: string; media: number; remade?: boolean; film?: boolean };

/** Why the owner skipped the draft this one remakes: their reasons and words, as oma-agent kept them. */
export type RemadeAfter = { why: SkipReason[]; note: string };

/** The short line a remade draft shows wherever drafts show: "Remade after your skip: Too salesy". The reasons, or the
 * owner's own words when they gave no reason but "Other". */
export function remadeLine({ why, note }: RemadeAfter) {
  const reasons = why.filter((key) => key !== "other" || !note).map((key) => labels[key]);
  const words = note.length > 80 ? `${note.slice(0, 79).trimEnd()}…` : note;
  const said = reasons.length ? reasons.join(", ") : words ? `“${words}”` : "";
  return said ? `Remade after your skip: ${said}` : "Remade after your skip";
}

/** oma-agent's reasons as Console keys; a reason a newer oma-agent adds is left out, never the draft. */
export function knownReasons(why: readonly string[]): SkipReason[] {
  return skipReasonKeys.filter((key) => why.includes(key));
}

/** The reasons that say something about a launch film; it goes on YouTube only, whenever the owner says yes. */
export const filmReasons: readonly SkipReason[] = ["off_brand", "weak_facts", "too_salesy"];

/** The reasons a draft offers, in order. "Not for LinkedIn" names where it goes, and the picture reason shows only
 * when it has a picture or a video. */
export function skipChoices({ platform, media, film }: Pick<SkippableDraft, "platform" | "media" | "film">) {
  return skipReasonKeys.filter((key) => film ? filmReasons.includes(key) : key !== "weak_media" || media > 0)
    .map((key) => ({ key, label: key === "wrong_place" && platform ? `Not for ${platformName(platform)}` : labels[key] }));
}

/** The form a Skip sends: the draft's revision, the reasons picked, the owner's words, and "Make a better one" when it
 * is ticked and they said why. */
export function skipForm(revision: number, why: readonly SkipReason[], note: string, remake = false) {
  const form = new FormData();
  form.set("operation", "skip");
  form.set("revision", String(revision));
  for (const key of skipReasonKeys) if (why.includes(key)) form.append("why", key);
  if (note.trim()) form.set("note", note.trim());
  if (remake && (why.length > 0 || note.trim())) form.set("remake", "true");
  return form;
}

/** What the card says once it is skipped: with a reason, that the team hears it, and that a better one comes when the
 * team makes it again. */
export function skippedLine(said: boolean, remake = false) {
  if (said && remake) return "Skipped. OMA makes a better one and sends it to you to approve.";
  return said ? "Skipped. OMA tells the team why, so the next drafts change."
    : "Skipped. It won’t go out. You can put it back from History.";
}
