/**
 * View helpers for the Instructions tab: where the owner's instructions stand, each saved version in the history, and
 * the line diffs that show what a version changed in the instructions and in each teammate's own instructions. The
 * team lead gets the owner's text as written and updates the teammates it affects; every version is recorded.
 */

import { relativeTime } from "@/lib/relative-time";
import type { CampaignInstructions, DiffHunk, InstructionsVersion } from "@/lib/server/agent-workspace";

export type Tone = "good" | "working" | "attention" | "idle";

/** The team lead's card, in the words the owner sees: "queued", "in progress", "needs you", "in review", "done". */
export function cardStatus(status: string): string {
  if (["triage", "todo", "scheduled", "ready"].includes(status)) return "queued";
  if (status === "running") return "in progress";
  if (status === "blocked") return "needs you";
  if (status === "review") return "in review";
  if (status === "done") return "done";
  return status.replaceAll(/[-_]+/g, " ");
}

function ago(verb: string, at: string | null | undefined, now: number): string | null {
  const date = at ? new Date(at) : null;
  return date && !Number.isNaN(date.getTime()) ? `${verb} ${relativeTime(date, now)}` : null;
}

export type InstructionsStatus = { label: string; tone: Tone; note: string | null; summary: string | null };

type StatusInput = Pick<CampaignInstructions, "text" | "savedAt" | "started" | "current" | "versions">;

/** Where the instructions in effect stand. Nothing to show while the owner has never written any. */
export function instructionsStatus(data: StatusInput, now = Date.now()): InstructionsStatus | null {
  const current = data.versions.find(({ version }) => version === data.current);
  if (!current) {
    if (data.text.trim()) {
      return { label: data.started ? "With the team lead" : "Applied when the campaign starts", tone: "idle",
        note: ago("Saved", data.savedAt, now), summary: null };
    }
    return data.versions.length ? { label: "No instructions in effect", tone: "idle", note: null, summary: null } : null;
  }
  const n = current.version;
  if (current.state === "applied") {
    return { label: `Version ${n} in effect`, tone: "good", note: ago("Applied", current.appliedAt ?? current.savedAt, now),
      summary: current.summary?.trim() || null };
  }
  const saved = ago("Saved", current.savedAt, now);
  if (!data.started) return { label: "Applied when the campaign starts", tone: "idle", note: saved, summary: null };
  const card = current.card ? cardStatus(current.card.status) : null;
  if (card === "needs you") {
    return { label: `Version ${n} is waiting on you`, tone: "attention",
      note: "The team lead’s card has a question for you", summary: null };
  }
  return { label: `The team lead is applying version ${n}`, tone: "working",
    note: [saved, card && `card ${card}`].filter(Boolean).join(" · ") || null, summary: null };
}

/** A version's place in the history, as a short label. */
export function versionState(version: Pick<InstructionsVersion, "version" | "state" | "card">,
  { current, started }: { current: number | null; started: boolean }): { label: string; tone: Tone } {
  if (version.version === current) {
    if (version.state === "applied") return { label: "In effect", tone: "good" };
    if (!started) return { label: "Applies at start", tone: "idle" };
    if (version.card && cardStatus(version.card.status) === "needs you") return { label: "Needs you", tone: "attention" };
    return { label: "Applying", tone: "working" };
  }
  if (version.state === "undone") return { label: "Undone", tone: "idle" };
  if (version.state === "superseded") return { label: "Not applied", tone: "idle" };
  if (version.state === "applied") return { label: "Replaced", tone: "idle" };
  return { label: "Waiting", tone: "idle" };
}

/** Where a version came from and what happened to it since, such as "Restored version 2 · Saved 1 h ago · Undone just now". */
export function versionMeta(version: Pick<InstructionsVersion, "source" | "restores" | "savedAt" | "state" | "appliedAt" | "undoneAt">,
  now = Date.now()): string {
  return [
    version.source === "restore" && version.restores ? `Restored version ${version.restores}` : null,
    ago("Saved", version.savedAt, now),
    version.appliedAt ? ago("applied", version.appliedAt, now) : null,
    version.state === "undone" ? ago("undone", version.undoneAt, now) ?? "undone" : null,
    version.state === "superseded" ? "saved over before it was applied" : null,
  ].filter(Boolean).join(" · ");
}

/** The text on one line, cut short; null for a version that cleared the instructions. */
export function textPreview(text: string, max = 160): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + "…" : flat;
}

const lines = (count: number) => `${count} ${count === 1 ? "line" : "lines"}`;

/** Line counts, short ("+3 −1") for the eye and spoken ("3 lines added, 1 line removed") for screen readers. */
export function changeCounts({ added, removed }: { added: number; removed: number }): { short: string; spoken: string } {
  const short = [added ? `+${added}` : "", removed ? `−${removed}` : ""].filter(Boolean).join(" ");
  const spoken = [added ? `${lines(added)} added` : "", removed ? `${lines(removed)} removed` : ""].filter(Boolean).join(", ");
  return { short: short || "±0", spoken: spoken || "no lines changed" };
}

/** Lines added and removed by a diff; a replaced line counts once each way. */
export function hunkCounts(hunks: DiffHunk[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const hunk of hunks) {
    if (hunk.op === "equal") continue;
    added += hunk.after.length;
    removed += hunk.before.length;
  }
  return { added, removed };
}

// ---------- Word-level highlighting inside replaced lines ----------

export type Segment = { text: string; changed: boolean };

const tokenPattern = /\n|[^\S\n]+|[\p{L}\p{N}_'’]+|[^\s\p{L}\p{N}_'’]/gu;
/** Past this many token pairs a block is too big to compare word by word; its lines show as replaced whole. */
const maxPairs = 250_000;

function tokens(text: string): string[] {
  return text.match(tokenPattern) ?? [];
}

const isSpace = (token: string) => /^[^\S\n]+$/.test(token);

/**
 * Which of two equal spaces the comparison kept is arbitrary, so a changed run can start or end on a space. Those
 * spaces go back to unchanged, then spaces between two changed tokens join them, so "in public posts" reads as one.
 */
function tidy(marks: boolean[], items: string[]) {
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 0; i < items.length; i++) {
      if (marks[i] && isSpace(items[i]) && (!marks[i - 1] || !marks[i + 1])) { marks[i] = false; moved = true; }
    }
  }
  for (let i = 1; i < items.length - 1; i++) {
    if (!marks[i] && isSpace(items[i]) && marks[i - 1] && marks[i + 1]) marks[i] = true;
  }
}

function toLines(items: string[], marks: boolean[]): Segment[][] {
  const result: Segment[][] = [[]];
  items.forEach((text, index) => {
    if (text === "\n") { result.push([]); return; }
    const line = result[result.length - 1];
    const last = line[line.length - 1];
    if (last && last.changed === marks[index]) last.text += text;
    else line.push({ text, changed: marks[index] });
  });
  return result;
}

const whole = (block: string[]): Segment[][] => block.map((text) => (text ? [{ text, changed: false }] : []));

/**
 * Compares the lines a `replace` hunk removed with the lines it added, word by word. `highlight` is false when the two
 * sides share too little to be worth marking (a rewrite), and then each line comes back as one unmarked segment.
 */
export function wordDiff(before: string[], after: string[]): { before: Segment[][]; after: Segment[][]; highlight: boolean } {
  const a = tokens(before.join("\n"));
  const b = tokens(after.join("\n"));
  if (!a.length || !b.length || a.length * b.length > maxPairs) return { before: whole(before), after: whole(after), highlight: false };
  // Longest common subsequence, filled from the end so the walk below reads forwards.
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1] + 1
        : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const keptA = new Array<boolean>(a.length).fill(false);
  const keptB = new Array<boolean>(b.length).fill(false);
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { keptA[i++] = true; keptB[j++] = true; }
    else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
    else j++;
  }
  // A rewrite shares little beyond spaces and punctuation: marking every word would only add noise.
  const isWord = (token: string) => /[\p{L}\p{N}]/u.test(token);
  const shared = a.filter((token, index) => keptA[index] && isWord(token)).length;
  const most = Math.max(a.filter(isWord).length, b.filter(isWord).length);
  if (most > 0 && shared / most < 0.4) return { before: whole(before), after: whole(after), highlight: false };
  const changedA = keptA.map((kept, index) => !kept && a[index] !== "\n");
  const changedB = keptB.map((kept, index) => !kept && b[index] !== "\n");
  tidy(changedA, a);
  tidy(changedB, b);
  const pad = (result: Segment[][], count: number) => { while (result.length < count) result.push([]); return result.slice(0, count); };
  return { before: pad(toLines(a, changedA), before.length), after: pad(toLines(b, changedB), after.length), highlight: true };
}

// ---------- Rows for a diff, with unchanged stretches folded ----------

export type DiffLine = { kind: "same" | "added" | "removed"; segments: Segment[]; key: string };
export type DiffRow = DiffLine | { kind: "skip"; lines: DiffLine[]; key: string };

const plain = (text: string): Segment[] => (text ? [{ text, changed: false }] : []);

/**
 * The rows to draw for a line diff: changed lines with word marks, `context` unchanged lines around each change, and
 * every longer unchanged stretch folded into one `skip` row holding its lines. No rows when nothing changed.
 */
export function diffRows(hunks: DiffHunk[], context = 2): DiffRow[] {
  if (!hunks.some(({ op }) => op !== "equal")) return [];
  const rows: DiffRow[] = [];
  hunks.forEach((hunk, index) => {
    if (hunk.op === "equal") {
      const same = hunk.before.map((text, line): DiffLine => ({ kind: "same", segments: plain(text), key: `s${hunk.beforeStart + line}` }));
      const first = index === 0;
      const last = index === hunks.length - 1;
      const head = first ? 0 : context;
      const tail = last ? 0 : context;
      if (same.length <= head + tail + 1) { rows.push(...same); return; }
      rows.push(...same.slice(0, head));
      rows.push({ kind: "skip", lines: same.slice(head, same.length - tail), key: `k${hunk.beforeStart + head}` });
      rows.push(...same.slice(same.length - tail));
      return;
    }
    const words = hunk.op === "replace" ? wordDiff(hunk.before, hunk.after) : null;
    hunk.before.forEach((text, line) => rows.push({ kind: "removed", segments: words?.before[line] ?? plain(text),
      key: `r${hunk.beforeStart + line}` }));
    hunk.after.forEach((text, line) => rows.push({ kind: "added", segments: words?.after[line] ?? plain(text),
      key: `a${hunk.afterStart + line}` }));
  });
  return rows;
}

// ---------- Undo and apply ----------

export type VersionChange = "undo" | "redo" | "restore";

/** What confirming an undo, redo or restore will do, in plain words, for the confirmation dialog. */
export function changeCopy(change: VersionChange, version: Pick<InstructionsVersion, "version" | "base" | "state" | "appliedAt" | "edits">,
  started: boolean): { title: string; body: string; confirm: string; busy: string } {
  const n = version.version;
  const edited = version.edits.length > 0;
  if (change === "undo") {
    const text = version.base ? `Your instructions go back to version ${version.base}` : "Your instructions will be empty again";
    const team = edited ? ", and the teammates listed below get back exactly the instructions they had before."
      : version.state === "pending" ? ". The team lead hasn’t changed any teammate’s instructions for it yet."
        : ". No teammate’s instructions were changed for it.";
    return { title: `Undo version ${n}?`, body: `${text}${team} The team lead doesn’t get a card for this.`,
      confirm: `Undo version ${n}`, busy: "Undoing…" };
  }
  if (change === "redo") {
    const team = edited ? " and the recorded changes to the teammates listed below are put back exactly." : ".";
    const lead = version.appliedAt ? " No new work for the team lead."
      : started ? " It was never finished, so the team lead gets a card to apply it." : " The team lead applies it when the campaign starts.";
    return { title: `Redo version ${n}?`, body: `Version ${n}’s text goes back into effect${team}${lead}`,
      confirm: `Redo version ${n}`, busy: "Redoing…" };
  }
  const lead = started ? "The team lead gets a card to apply it and decides which teammates to update"
    : "The team lead applies it when the campaign starts and decides which teammates to update";
  return { title: `Restore version ${n}?`,
    body: `This saves version ${n}’s text again, as a new version. ${lead}, so their instructions may not come out exactly as before.`,
    confirm: `Restore version ${n}`, busy: "Restoring…" };
}

/** The line announced once an undo, redo or restore went through. */
export function changeNotice(change: VersionChange, version: number, saved: Pick<CampaignInstructions, "current" | "versions">): string {
  if (change === "undo") {
    return `Version ${version} undone. ${saved.current ? `Version ${saved.current} is in effect again.` : "No instructions are in effect."}`;
  }
  if (change === "redo") return `Version ${version} is back in effect.`;
  const newest = saved.versions[0]?.version;
  return newest && newest !== version ? `Version ${version}’s text is saved again as version ${newest}.` : `Version ${version} restored.`;
}
