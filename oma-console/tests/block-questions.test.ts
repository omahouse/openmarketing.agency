import assert from "node:assert/strict";
import { test } from "node:test";

import { appName, asksForFiles, fileAsk, formAnswer, formProblem, maxQuestionFiles, settingsAnswer, skippedForm, withFileAsk, withProposed,
  type BlockQuestion } from "../lib/block-questions";
import type { AppConfig } from "../lib/apps";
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

const smtp: AppConfig = {
  deployment_id: "dep_1",
  last_config: null,
  fields: [
    { name: "FROM_EMAIL", label: "From address", type: "email", required: true, set: false },
    { name: "SMTP_HOST", label: "SMTP host", type: "text", required: true, set: false },
    { name: "SMTP_PORT", label: "SMTP port", type: "number", required: true, set: false, default: "465" },
    { name: "SMTP_TLS", label: "Encryption", type: "select", options: ["TLS", "STARTTLS", "none"], required: false, set: false, default: "TLS" },
    { name: "SMTP_PASSWORD", label: "SMTP password", type: "password", required: false, set: false },
  ],
};

test("an app settings question fills in the agent's values but never a password or a choice the app lacks", () => {
  const shown = withProposed(smtp, { SMTP_HOST: "smtp.resend.com", SMTP_TLS: "SSL", SMTP_PASSWORD: "re_x", FROM_EMAIL: "news@larchway.example" });
  assert.deepEqual(shown.fields.map((field) => field.value), ["news@larchway.example", "smtp.resend.com", undefined, undefined, undefined]);
  assert.equal(appName("listmonk"), "Listmonk");
});

test("an app settings answer names what the app holds and for a password only whether it was entered", () => {
  const saved = smtp.fields.map((field) => field.type === "password" ? { ...field, set: true }
    : { ...field, value: field.name === "SMTP_HOST" ? "smtp.resend.com" : field.name === "FROM_EMAIL" ? "news@larchway.example" : undefined });
  const answer = settingsAnswer("Listmonk", saved, { SMTP_HOST: "smtp.resend.com", SMTP_PASSWORD: "re_secret_key" });
  assert.equal(answer, "Saved in Listmonk. From address: news@larchway.example; SMTP host: smtp.resend.com; SMTP port: 465; "
    + "Encryption: TLS; SMTP password: entered");
  assert.doesNotMatch(answer, /re_secret_key/);
  assert.match(settingsAnswer("Listmonk", saved, {}), /SMTP password: kept/);
  assert.match(settingsAnswer("Listmonk", saved, { SMTP_PASSWORD: null }), /SMTP password: removed/);

  const ask: BlockQuestion[] = [{ label: "Email sending", type: "app_settings", hint: "", optional: false, app: "listmonk" }];
  assert.match(formProblem(ask, [""]), /Save the settings in “Email sending” first/);
  assert.equal(formProblem(ask, [answer]), "");
  assert.equal(formAnswer(ask, [answer]), `Email sending: ${answer}`);
});

test("a card's app settings question keeps its app and values, and without an app it reads as text", () => {
  const detail = (question: object) => taskDetail.parse({
    task: { id: "t1", title: "Email sending", status: "blocked", assignee: "a", createdAt: null, summary: "", failure: "" },
    body: "", blockReason: "", comments: [],
    block: { event: 3, options: [], questions: [question] },
  }).block?.questions?.[0];
  const base = { label: "Email sending", type: "app_settings", hint: "", optional: false };
  assert.deepEqual(detail({ ...base, app: "listmonk", values: { SMTP_HOST: "smtp.resend.com" } }),
    { ...base, app: "listmonk", values: { SMTP_HOST: "smtp.resend.com" } });
  assert.equal(detail({ ...base, app: "../etc" })?.type, "text");
  assert.equal(detail(base)?.type, "text");
});

test("a task whose words ask the person for pictures, videos or files gets an upload box; OMA's own steps don't", () => {
  for (const asks of [
    "Upload the product photos you want in the launch post.",
    "1. Open the brand folder.\n2. Upload **two** screenshots of the dashboard.",
    "Please send us a 30-second video of the app in use.",
    "Can you share your logo as an SVG?",
    "Record a short clip of the checkout, then reply done.",
  ]) assert.ok(asksForFiles([asks]), asks);
  for (const doesNot of [
    // The card in Approvals that asked only to unapprove two posts.
    "Unapproving each post puts it back for approval, which lets OMA attach its image.\n3. That's all. OMA attaches the "
      + "icon-browser screenshot to the LinkedIn post and the bell's detail view to the X post.",
    "OMA uploads the film to YouTube once you approve it.",
    "Download the banner and upload it to your X profile.",
    "Take a look at the screenshots and pick one.",
    "Which logo should the launch post use?",
  ]) assert.ok(!asksForFiles([doesNot]), doesNot);

  const asked = ["Upload the product photos."];
  assert.deepEqual(withFileAsk(undefined, asked), fileAsk, "no questions: a files box and a note");
  assert.equal(withFileAsk(undefined, ["Which logo?"]), undefined, "nothing asked for: left as it was");
  const own: BlockQuestion[] = [{ label: "Which launch day?", type: "text", hint: "", optional: false }];
  assert.deepEqual(withFileAsk(own, asked), [...own, fileAsk[0]], "the agent's questions first, then the upload box");
  const files: BlockQuestion[] = [{ label: "Product photos", type: "files", hint: "", optional: false }];
  assert.equal(withFileAsk(files, asked), files, "a files question already takes them");
  assert.equal(formAnswer(fileAsk, ["", ""], [[{ name: "a.png", path: "oma/uploads/kept/0123456789abcdef/a.png" }], []]),
    "The files it asks for: 1 file saved in oma/uploads/kept/: 0123456789abcdef/a.png\nAnything to add: skipped");
});
