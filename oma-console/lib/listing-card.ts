/**
 * A directory listing's copy as the card a directory shows: its pitch, its categories and tags as chips, short facts
 * (product type, pricing, status) as labelled tiles, and its website. The copy comes as JSON fields or as
 * "Label: value" lines; anything else stays plain text.
 */

import { submissionData } from "./submission-fields";

export type ListingFact = { label: string; value: string };
export type ListingCard = {
  /** The product's name, when the copy names one. */
  name?: string;
  /** The product's site, from a website or URL field. */
  website?: string;
  /** What the product is, in the listing's own words: a tagline, a description, a note. */
  pitch: string[];
  /** Categories, industries, use cases and tags: each group's label and its values. */
  groups: { label: string; values: string[] }[];
  /** Short single values, such as "Product type: SaaS". */
  facts: ListingFact[];
  /** Longer fields that are none of the above, as written. */
  more: ListingFact[];
  /** Every field sent but the name and the site, in the form's own order. */
  fields: ListingFact[];
};

const nameLabels = /^(name|product( name)?|title|tool( name)?|app( name)?)$/;
const siteLabels = /^((tool|product|app|company|startup|your|project) )?(website|website url|url|homepage|home page|site|link|website link)$/;
const pitchLabels = /^(tagline|short description|one liner|one-liner|pitch|summary|description|long description|about|note|notes|overview|what it does)$/;
const groupLabels = /^(categories|category|industries|industry|use cases?|tags?|keywords|topics|platforms|features|audiences?|target audience)$/;

const humanize = (key: string) => {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
};
const plain = (label: string) => label.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();

const labelled = /^\s*([A-Za-z][\w &/()'-]{0,38}?\??)\s*:\s*(.*)$/;

/** "Label: value" lines, a line without a label carrying on the value before it (a blank line between them starts a new
 * paragraph of it); null when the copy isn't written so. Lines may end in CRLF, as a draft saved before line breaks were
 * kept as one character does. */
function labelledLines(text: string): ListingFact[] | null {
  const facts: ListingFact[] = [];
  let broke = false;
  for (const line of text.split(/\r?\n/)) {
    const match = labelled.exec(line);
    const last = facts[facts.length - 1];
    if (match && !/^https?$/i.test(match[1])) facts.push({ label: match[1].trim(), value: match[2].trim() });
    else if (last && line.trim()) last.value += (last.value ? (broke ? "\n\n" : " ") : "") + line.trim();
    else if (!facts.length && line.trim()) return null;
    broke = !line.trim();
  }
  return facts.length >= 2 ? facts : null;
}

/** A listing written as "Label: value" lines, each line as a field to change in place; null when it isn't written so. */
export const labelledFields = (text: string) => submissionData(text) ? null : labelledLines(text);

/** The copy with one labelled line's value changed (the `index`th field of `labelledFields`), every other line as written.
 * The old value goes whole, every paragraph of it up to the next label; the new one keeps its paragraphs, each on one
 * line, and a paragraph that would read as a label of its own joins the one before it. */
export function withLabelledValue(text: string, index: number, value: string) {
  const paragraphs: string[] = [];
  for (const paragraph of value.split(/\r?\n\s*\r?\n/).map((part) => part.replace(/\s*\r?\n\s*/g, " ").trim()).filter(Boolean)) {
    if (paragraphs.length && labelled.test(paragraph)) paragraphs[paragraphs.length - 1] += " " + paragraph;
    else paragraphs.push(paragraph);
  }
  const out: string[] = [];
  let at = -1;
  let replacing = false;
  let gap = false;
  for (const line of text.split(/\r?\n/)) {
    const match = labelled.exec(line);
    if (match && !/^https?$/i.test(match[1])) {
      at++;
      if (replacing && gap) out.push("");
      replacing = at === index;
      gap = false;
      if (replacing) {
        out.push(`${match[1].trim()}: ${paragraphs.join("\n\n")}`);
        continue;
      }
    } else if (replacing) {
      // The old value's own lines and the blank lines between its paragraphs; one blank before the next label stays.
      gap = !line.trim();
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

/** JSON fields as label and value; lists join with commas, and objects and numbers are left to the full form. */
function jsonFields(text: string): ListingFact[] | null {
  const data = submissionData(text);
  if (!data) return null;
  const facts: ListingFact[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" && value.trim()) facts.push({ label: humanize(key), value: value.trim() });
    else if (Array.isArray(value) && value.length && value.every((part) => typeof part === "string")) {
      facts.push({ label: humanize(key), value: value.join(", ") });
    } else if (typeof value === "boolean" || typeof value === "number") facts.push({ label: humanize(key), value: String(value) });
  }
  return facts.length ? facts : null;
}

/** The listing's copy as its card, or null when it is plain text with no fields to show. */
export function listingCard(text: string): ListingCard | null {
  const fields = jsonFields(text) ?? labelledLines(text);
  if (!fields) return null;
  const card: ListingCard = { pitch: [], groups: [], facts: [], more: [], fields: [] };
  for (const { label, value } of fields) {
    if (!value) continue;
    const key = plain(label);
    if (nameLabels.test(key) && !card.name) {
      card.name = value;
      continue;
    }
    if (siteLabels.test(key) && !card.website && /^https?:\/\/\S+$/.test(value)) {
      card.website = value;
      continue;
    }
    card.fields.push({ label, value });
    if (pitchLabels.test(key)) card.pitch.push(value);
    else if (groupLabels.test(key)) {
      const values = [...new Set(value.split(/\s*[,;|]\s*/).map((part) => part.trim()).filter(Boolean))];
      if (values.length) card.groups.push({ label, values });
    } else if (value.length <= 40 && !value.includes("\n")) card.facts.push({ label, value });
    else card.more.push({ label, value });
  }
  return card;
}
