/** A pull request's description splits into Markdown and its diffs, and the diffs read as GitHub's Files changed. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { changedFiles, diffBlocks, parseDiff, splitDescription } from "../lib/pull-request";

const description = [
  "Why this change",
  "---------------",
  "The docs give no walkthrough.",
  "",
  "New page, `docs/model.mdx`:",
  "",
  "```diff",
  "--- /dev/null",
  "+++ b/docs/model.mdx",
  "@@ -0,0 +1,2 @@",
  "+---",
  "+title: \"Choose the model\"",
  "```",
  "",
  "Link from the index:",
  "",
  "```diff",
  "--- a/docs/index.mdx",
  "+++ b/docs/index.mdx",
  "@@ -62,3 +62,4 @@",
  " <Card title=\"Local model\">",
  "-</Card>",
  "+</Card>",
  "+<Card title=\"Choose the model\" />",
  "```",
  "",
  "```js",
  "const kept = \"as code\";",
  "```",
  "",
  "One task per pull request.",
].join("\n");

test("splits the description into Markdown and diff blocks, in order", () => {
  const parts = splitDescription(description);
  assert.deepEqual(parts.map((part) => part.type), ["markdown", "diff", "markdown", "diff", "markdown"]);
  assert.match(parts[0].text, /^Why this change/);
  assert.match(parts[1].text, /^--- \/dev\/null\n\+\+\+ b\/docs\/model\.mdx/);
  // Other code stays in the Markdown, as written.
  assert.match(parts[4].text, /```js\nconst kept = "as code";\n```\n\nOne task per pull request\.$/);
});

test("reads each file with its status, counts and line numbers", () => {
  const files = changedFiles(splitDescription(description));
  assert.deepEqual(files.map(({ path, status, additions, deletions }) => ({ path, status, additions, deletions })), [
    { path: "docs/model.mdx", status: "added", additions: 2, deletions: 0 },
    { path: "docs/index.mdx", status: "modified", additions: 2, deletions: 1 },
  ]);
  const [, index] = files;
  assert.deepEqual(index.lines.map((line) => [line.kind, line.old, line.new]), [
    ["hunk", undefined, undefined],
    ["context", 62, 62],
    ["del", 63, undefined],
    ["add", undefined, 63],
    ["add", undefined, 64],
  ]);
});

test("reads git diffs with several files, renames and deletions", () => {
  const files = parseDiff([
    "diff --git a/old.md b/new.md",
    "similarity index 90%",
    "rename from old.md",
    "rename to new.md",
    "--- a/old.md",
    "+++ b/new.md",
    "@@ -1 +1 @@",
    "-Old",
    "+New",
    "diff --git a/gone.txt b/gone.txt",
    "deleted file mode 100644",
    "--- a/gone.txt",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-bye",
    "\\ No newline at end of file",
  ].join("\n"));
  assert.deepEqual(files.map(({ path, status, from }) => ({ path, status, from })), [
    { path: "new.md", status: "renamed", from: "old.md" },
    { path: "gone.txt", status: "deleted", from: undefined },
  ]);
  assert.deepEqual(files[1].lines.at(-1), { kind: "note", text: "No newline at end of file" });
});

test("two ---/+++ pairs in one block are two files", () => {
  const files = parseDiff("--- a/a.md\n+++ b/a.md\n@@ -1 +1 @@\n-a\n+b\n--- a/b.md\n+++ b/b.md\n@@ -1 +1 @@\n-c\n+d\n");
  assert.deepEqual(files.map((file) => [file.path, file.additions, file.deletions]), [["a.md", 1, 1], ["b.md", 1, 1]]);
});

test("a description without diffs has no changed files", () => {
  const parts = splitDescription("Fix the typo on the pricing page.");
  assert.deepEqual(parts, [{ type: "markdown", text: "Fix the typo on the pricing page." }]);
  assert.deepEqual(changedFiles(parts), []);
});

test("the diffstat squares follow the share of added lines", () => {
  assert.deepEqual(diffBlocks(90, 0), ["add", "add", "add", "add", "add"]);
  assert.deepEqual(diffBlocks(3, 1), ["add", "add", "add", "del", "neutral"]);
  assert.deepEqual(diffBlocks(0, 0), ["neutral", "neutral", "neutral", "neutral", "neutral"]);
});
