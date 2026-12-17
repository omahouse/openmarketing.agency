import assert from "node:assert/strict";
import { test } from "node:test";

import { formAnswer, formProblem, skippedForm, type BlockQuestion } from "../lib/block-questions";
import { taskDetail } from "../lib/tasks";

const intake: BlockQuestion[] = [
  { label: "What did you ship this week?", type: "text", hint: "A changelog link is enough", optional: false },
  { label: "One private number", type: "text", hint: "", optional: true },
  { label: "May we publish it?", type: "yes_no", hint: "", optional: true },
  { label: "Changelog link", type: "link", hint: "", optional: true },
];

test("a blocked task's form needs its required answers and real links, and reads back as one line per question", () => {
  assert.match(formProblem(intake, ["", "", "", ""]), /Answer “What did you ship this week\?”/);
  assert.match(formProblem(intake, ["Docker v0.9.13", "", "", "changelog"]), /needs a full link/);
  assert.equal(formProblem(intake, ["Docker v0.9.13", "", "Yes", "https://presenton.ai/changelog"]), "");
  assert.equal(formAnswer(intake, ["Docker v0.9.13\nand German", "", "Yes", ""]), [
    "What did you ship this week?: Docker v0.9.13 / and German",
    "One private number: skipped",
    "May we publish it?: Yes",
    "Changelog link: skipped"].join("\n"));
  assert.match(skippedForm, /skipped these questions/);
});

test("an older agent's blocked task has no form", () => {
  const detail = taskDetail.parse({
    task: { id: "t_1", title: "Pick", status: "blocked", assignee: "a", createdAt: 1, summary: "", failure: "" },
    body: "", blockReason: "Which logo?", comments: [], block: { event: 3, options: ["Blue"] },
  });
  assert.equal(detail.block?.questions, undefined);
});
