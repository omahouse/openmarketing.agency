/**
 * A pull request draft as GitHub shows it. The agent writes the description in Markdown with the exact change in
 * ```diff blocks (unified diffs, one or more files each), so the same text is the Conversation's first comment and,
 * read file by file, the Files changed tab.
 */

export type DescriptionPart = { type: "markdown" | "diff"; text: string };
export type DiffLine = { kind: "hunk" | "add" | "del" | "context" | "note"; text: string; old?: number; new?: number };
export type DiffFile = {
  /** The file's path after the change, or before it for a deleted file; empty when the diff names no file. */
  path: string;
  status: "added" | "deleted" | "modified" | "renamed";
  /** The old path of a renamed file. */
  from?: string;
  additions: number;
  deletions: number;
  lines: DiffLine[];
};

const fence = /^(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*\n([\s\S]*?)^\1[ \t]*$/gm;

/** A fenced block holds a diff when its language says so, or when it starts like one. */
function isDiff(language: string, body: string) {
  return /^(diff|patch|udiff)$/i.test(language)
    || (!language && /^(diff --git |--- \S[^\n]*\n\+\+\+ |@@ -\d)/.test(body));
}

/** The description in order: Markdown, and each ```diff block on its own. */
export function splitDescription(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  const add = (type: DescriptionPart["type"], value: string) => {
    const trimmed = type === "markdown" ? value.trim() : value.replace(/\n$/, "");
    if (trimmed) parts.push({ type, text: trimmed });
  };
  let last = 0;
  for (const match of text.matchAll(fence)) {
    const [whole, , language, body] = match;
    if (!isDiff(language, body)) continue;
    add("markdown", text.slice(last, match.index));
    add("diff", body);
    last = match.index + whole.length;
  }
  add("markdown", text.slice(last));
  return parts;
}

const path = (value: string) => {
  const name = value.replace(/\t.*$/, "").trim();
  return name === "/dev/null" ? null : name.replace(/^[ab]\//, "");
};

/** Each file a unified diff changes, with its hunks numbered as GitHub numbers them. */
export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined;
  let from: string | null | undefined;
  let oldLine = 0, newLine = 0, numbered = false;
  const start = (name = "") => {
    file = { path: name, status: "modified", additions: 0, deletions: 0, lines: [] };
    files.push(file);
    from = undefined;
    numbered = false;
  };
  const lines = diff.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const header = line.match(/^diff --git a\/(\S+) b\/(\S+)/);
    if (header) {
      start(header[2]);
      if (header[1] !== header[2]) Object.assign(file!, { status: "renamed", from: header[1] });
      continue;
    }
    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      const before = path(line.slice(4)), after = path(lines[index + 1].slice(4));
      // A `diff --git` header already opened this file; a second ---/+++ pair after hunks is the next file.
      if (!file || file.lines.length || from !== undefined) start();
      from = before;
      const current = file!;
      current.path = after ?? before ?? current.path;
      current.status = before === null ? "added" : after === null ? "deleted"
        : before !== after ? "renamed" : current.status;
      if (current.status === "renamed") current.from = before ?? undefined;
      index++;
      continue;
    }
    if (/^(index |new file mode|deleted file mode|old mode|new mode|similarity index|rename (from|to) )/.test(line) && !numbered) {
      if (line.startsWith("new file mode") && file) file.status = "added";
      if (line.startsWith("deleted file mode") && file) file.status = "deleted";
      continue;
    }
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      if (!file) start();
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      numbered = true;
      file!.lines.push({ kind: "hunk", text: line });
      continue;
    }
    // A last empty line is the block's own end, not a line of the change.
    if (line === "" && index === lines.length - 1) continue;
    if (!file) start();
    const target = file!;
    const number = (kind: "add" | "del" | "context") => !numbered ? {}
      : kind === "add" ? { new: newLine++ } : kind === "del" ? { old: oldLine++ } : { old: oldLine++, new: newLine++ };
    if (line.startsWith("\\")) target.lines.push({ kind: "note", text: line.slice(1).trim() });
    else if (line.startsWith("+")) { target.additions++; target.lines.push({ kind: "add", text: line.slice(1), ...number("add") }); }
    else if (line.startsWith("-")) { target.deletions++; target.lines.push({ kind: "del", text: line.slice(1), ...number("del") }); }
    else target.lines.push({ kind: "context", text: line.startsWith(" ") ? line.slice(1) : line, ...number("context") });
  }
  return files.filter((item) => item.lines.length || item.path);
}

/** Every file the description's diffs change, in order; a file changed in two blocks is one file, as on GitHub. */
export function changedFiles(parts: DescriptionPart[]): DiffFile[] {
  const files: DiffFile[] = [];
  for (const part of parts) {
    if (part.type !== "diff") continue;
    for (const file of parseDiff(part.text)) {
      const same = file.path ? files.find((item) => item.path === file.path) : undefined;
      if (!same) files.push(file);
      else Object.assign(same, { additions: same.additions + file.additions, deletions: same.deletions + file.deletions,
        lines: [...same.lines, ...file.lines] });
    }
  }
  return files;
}

/** GitHub's five diffstat squares: green for added, red for removed, grey for the rest. */
export function diffBlocks(additions: number, deletions: number): ("add" | "del" | "neutral")[] {
  const total = additions + deletions;
  const filled = Math.min(5, total);
  const added = total ? Math.round(filled * additions / total) : 0;
  return [...Array(added).fill("add"), ...Array(filled - added).fill("del"), ...Array(5 - filled).fill("neutral")];
}
