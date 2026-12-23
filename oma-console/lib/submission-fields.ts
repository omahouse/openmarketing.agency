/**
 * A launch's or directory listing's copy as fields a reviewer can edit. The draft keeps the board's fields as JSON in
 * its text; this turns them into labelled fields (in the board's own order, with its limits, for launch boards) and
 * back into the same JSON, leaving every field it doesn't edit (makers, flags, numbers) exactly as drafted.
 */

import type { Field } from "@/components/launch-preview";

type Data = Record<string, unknown>;

export interface EditField {
  key: string;
  label: string;
  /** `line` and `long` edit a string, `list` a list of strings (one per line), `choice` one of the board's options. */
  kind: "line" | "long" | "list" | "choice";
  value: string;
  required?: boolean;
  limit?: [number, number];
  options?: [string, string][];
  hint?: string;
}

/** The product name, kept in the draft's title rather than its fields. */
export const nameKey = "$name";

const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const humanize = (key: string) => {
  const words = key.replace(/_url(s?)$/, " link$1").replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
};
const longText = (key: string, value: string) => value.length > 90 || value.includes("\n") || /description|summary|comment|about|what|who/.test(key);

/** The draft's fields as JSON, or null when its copy is plain text. */
export function submissionData(text: string): Data | null {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Data : null;
  } catch {
    return null;
  }
}

function fromBoard(field: Field, value: unknown): EditField | undefined {
  const base = { key: field.key, label: field.label, required: field.required, limit: field.limit, hint: field.hint };
  switch (field.kind) {
    case "text": case "link": case "image": case "date":
      return value === undefined || typeof value === "string" ? { ...base, kind: "line", value: value ?? "" } : undefined;
    case "long":
      return value === undefined || typeof value === "string" ? { ...base, kind: "long", value: value ?? "" } : undefined;
    case "chips": case "links": case "gallery":
      // Some boards (SaaS Page) take a comma-separated string; those stay one line.
      if (typeof value === "string") return { ...base, kind: "line", value };
      return value === undefined || strings(value) ? { ...base, kind: "list", value: value?.join("\n") ?? "" } : undefined;
    case "choice": {
      const options = (field.options ?? []).filter((option): option is [string, string] => typeof option[0] === "string");
      return options.length && (value === undefined || typeof value === "string")
        ? { ...base, kind: "choice", value: value ?? "", options } : undefined;
    }
    default:
      return undefined;
  }
}

function fromValue(key: string, value: unknown): EditField | undefined {
  if (typeof value === "string") return { key, label: humanize(key), kind: longText(key, value) ? "long" : "line", value };
  return strings(value) ? { key, label: humanize(key), kind: "list", value: value.join("\n") } : undefined;
}

/**
 * The fields a reviewer edits: the name first, then the board's form fields (for a launch board) and any other text the
 * draft holds. Null when the copy is plain text, which is edited as one block instead.
 */
export function submissionFields(title: string | undefined, text: string, board?: Field[]): EditField[] | null {
  const data = submissionData(text);
  if (!data) return null;
  const nameField = board?.find(({ key }) => key === nameKey);
  const fields: EditField[] = [{ key: nameKey, label: nameField?.label ?? "Name", kind: "line", value: title ?? "",
    required: true, limit: nameField?.limit }];
  const seen = new Set([nameKey, "$url", "$text"]);
  for (const field of board ?? []) {
    if (seen.has(field.key)) continue;
    seen.add(field.key);
    const edit = fromBoard(field, data[field.key]);
    if (edit) fields.push(edit);
  }
  for (const [key, value] of Object.entries(data)) {
    if (seen.has(key)) continue;
    const edit = fromValue(key, value);
    if (edit) fields.push(edit);
  }
  return fields;
}

/** The draft's JSON with the edited values: a cleared field is left out, a list keeps its non-empty lines. `typing` keeps
 * the spaces around a value, for an editor that rebuilds the JSON on every key; `tidySubmission` trims them at save. */
export function submissionText(text: string, fields: EditField[], values: Record<string, string>, typing = false): string {
  const next: Data = { ...submissionData(text) };
  for (const { key, kind } of fields) {
    if (key === nameKey || !(key in values)) continue;
    const value = values[key];
    const items = value.split(/\r?\n/).map((item) => typing ? item : item.trim()).filter((item) => item.trim());
    if (kind === "list" ? !items.length : !value.trim()) delete next[key];
    else next[key] = kind === "list" ? items : typing ? value : value.trim();
  }
  return JSON.stringify(next);
}

/** A launch's or listing's JSON with the spaces around its words trimmed, as it is saved; any other copy as it is. */
export function tidySubmission(text: string) {
  const data = submissionData(text);
  if (!data) return text;
  const tidy = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, typeof value === "string" ? value.trim()
    : strings(value) ? value.map((item) => item.trim()).filter(Boolean) : value]));
  return JSON.stringify(tidy);
}

/** Characters used against a field's limit, and whether the value is outside it. */
export function fieldCount(field: EditField, value: string) {
  if (!field.limit || field.kind === "list" || field.kind === "choice") return undefined;
  const used = [...value.trim()].length;
  return { used, max: field.limit[1], bad: used > field.limit[1] || (used > 0 && used < field.limit[0]) };
}

/** Each field's value in the draft as it reads now, for an editor whose fields stay those the draft opened with. */
export function submissionValues(fields: EditField[], title: string, text: string): Record<string, string> {
  const data = submissionData(text) ?? {};
  return Object.fromEntries(fields.map(({ key }) => {
    if (key === nameKey) return [key, title];
    const value = data[key];
    return [key, typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value)
      : strings(value) ? value.join("\n") : ""];
  }));
}
