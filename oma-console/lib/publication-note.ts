/**
 * OMA's note on a post it published in another form than approved, such as "LinkedIn refused the PDF, so the 6 pages
 * went out as pictures." The publisher writes it for the owner; a note that reads like a log (code, an ID, a link, a
 * stack trace) is never shown, and a long one shows its start with the rest behind "More".
 */

import { z } from "zod";

/** The note as oma-agent sends it: a bad value drops the note, never the post. */
export const publicationNoteField = z.string().nullish().catch(undefined);

/** How much of a note one line shows before "More". */
export const noteLineLength = 120;

const technical = [
  // JSON, markup, code and shell
  /[{}[\]<>`|\\]|=>|::|==|&&|\$\(|\w\(\)/,
  // identifiers such as provider_id or LINKEDIN_UPLOAD_DOCUMENT
  /_/,
  // links, file paths and file names
  /\bhttps?:|\bwww\.|(?:^|\s)~?\.{0,2}\/\w|\b\w+\.(?:py|ts|tsx|js|mjs|json|ya?ml|sh|log|txt)\b/i,
  // IDs: long hex or digit runs, UUIDs, URNs and other colon-joined names
  /\b[a-f0-9]{12,}\b|\d{10,}|\b[a-f0-9]{8}-[a-f0-9]{4}-|\burn:|\b\w+:\w+:\w+/i,
  // stack traces and log lines
  /\btraceback\b|\bstack ?trace\b|\bFile "[^"]*", line \d|\bat \S+ \(?\S+:\d+:\d+/i,
  /\b\w*(?:Error|Exception)\b(?:\s*:|\s*\()/,
  /^\s*(?:error|warning|fatal|debug|info|exception)\s*[:[]|\b(?:errno|stderr|stdout|null|undefined|NaN)\b/i,
  // HTTP and API codes
  /\b(?:HTTP|status(?: code)?|error(?: code)?|code)\s*:?\s*[1-5]\d\d\b/i,
];

/** The note in plain words, on one line; empty when there is none or it reads like a log. */
export function ownerNote(value: string | null | undefined): string {
  if (typeof value !== "string" || value.split(/\r?\n/).filter((line) => line.trim()).length > 2) return "";
  const note = value.replace(/\s+/g, " ").trim();
  if (!note || technical.some((pattern) => pattern.test(note))) return "";
  const letters = note.match(/\p{L}/gu)?.length ?? 0;
  return letters >= 3 && letters / note.length >= 0.6 ? note : "";
}

/** The note of a post that went out, as a field of its view; none for any other post. */
export function publishedNote(wentOut: boolean, value: string | null | undefined): { note?: string } {
  const note = wentOut ? ownerNote(value) : "";
  return note ? { note } : {};
}

/** The start of a long note, cut at a word, for one line. */
export function shortNote(note: string, max = noteLineLength): string {
  if (note.length <= max) return note;
  const cut = note.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, "") + "…";
}
