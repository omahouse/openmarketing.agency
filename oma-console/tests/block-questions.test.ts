import assert from "node:assert/strict";
import { test } from "node:test";

import { formAnswer, formProblem, maxQuestionFiles, skippedForm, type BlockQuestion } from "../lib/block-questions";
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

test("a files question takes uploaded files, a link or both, and names the folder once and each file inside it", () => {
  const folder = "/root/oma/agent/oma/uploads/onboarding";
  const photos: BlockQuestion[] = [
    { label: "Photos of the dresses worn?", type: "files", hint: "", optional: false },
    { label: "Full-size product photos?", type: "files", hint: "", optional: true },
  ];
  const worn = [{ name: "back.jpg", path: `${folder}/0123456789abcdef/back.jpg` },
    { name: "Fitting (2).mov", path: `${folder}/fedcba9876543210/Fitting (2).mov` }];
  assert.match(formProblem(photos, ["", ""], [[], []]), /Upload files for “Photos of the dresses worn\?”, or paste a link/);
  assert.match(formProblem(photos, ["drive folder", ""], [[], []]), /needs a full link/);
  assert.equal(formProblem(photos, ["https://drive.example/f", ""], [[], []]), "", "a link alone answers it");
  assert.equal(formProblem(photos, ["", ""], [worn, []]), "", "files alone answer it");
  assert.equal(formAnswer(photos, ["https://drive.example/f", ""], [worn, []]), [
    `Photos of the dresses worn?: 2 files saved in ${folder}/: 0123456789abcdef/back.jpg, fedcba9876543210/Fitting (2).mov; link: https://drive.example/f`,
    "Full-size product photos?: skipped"].join("\n"));
  assert.equal(formAnswer(photos.slice(0, 1), [""], [worn.slice(0, 1)]),
    `Photos of the dresses worn?: 1 file saved in ${folder}/: 0123456789abcdef/back.jpg`);
  const many = Array.from({ length: maxQuestionFiles + 1 }, (_, at) => ({ name: `${at}.jpg`, path: `${folder}/${String(at).padStart(16, "0")}/${at}.jpg` }));
  assert.match(formProblem(photos, ["", ""], [many, []]), /takes up to 20 files/);
  const long = many.slice(0, maxQuestionFiles).map((file) => ({ ...file, path: file.path.replace(/\d+\.jpg$/, "x".repeat(110) + ".jpg") }));
  assert.match(formProblem(photos, ["", ""], [long, long]), /too long for one message/);
});

test("a question kind this Console doesn't know shows as a text field", () => {
  const detail = taskDetail.parse({
    task: { id: "t_1", title: "Ask", status: "blocked", assignee: "a", createdAt: 1, summary: "", failure: "" },
    body: "", blockReason: "Two things", comments: [], block: { event: 3, options: [], questions: [
      { label: "Photos?", type: "files", hint: "", optional: true }, { label: "Colour?", type: "colour", hint: "", optional: true }] },
  });
  assert.deepEqual(detail.block?.questions?.map(({ type }) => type), ["files", "text"]);
});

test("an older agent's blocked task has no form", () => {
  const detail = taskDetail.parse({
    task: { id: "t_1", title: "Pick", status: "blocked", assignee: "a", createdAt: 1, summary: "", failure: "" },
    body: "", blockReason: "Which logo?", comments: [], block: { event: 3, options: ["Blue"] },
  });
  assert.equal(detail.block?.questions, undefined);
});
