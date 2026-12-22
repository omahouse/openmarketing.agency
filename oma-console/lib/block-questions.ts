/** A blocked task's form: the questions its agent asks a person, and the answer text the agent reads back. */

import type { AppConfig } from "@/lib/apps";
import { maxTaskComment } from "@/lib/tasks";

export type BlockQuestion = {
  label: string; type: "text" | "yes_no" | "link" | "files" | "app_settings"; hint: string; optional: boolean;
  /** app_settings only: the OMA app whose settings form the card shows, and the values its agent filled in. */
  app?: string; values?: Record<string, string>;
};

/** A file uploaded in answer to a `files` question: where the agent workspace saved it. */
export type AnsweredFile = { name: string; path: string };

/** How many files one `files` question takes; more go in a folder link. */
export const maxQuestionFiles = 20;

/**
 * What still stops the form from being sent: a required question left empty, a link that isn't one, or an answer too
 * long for one comment. A `files` question is answered by its uploaded files (`files[index]`), its link, or both.
 */
export function formProblem(questions: BlockQuestion[], values: string[], files: AnsweredFile[][] = []) {
  for (const [index, question] of questions.entries()) {
    const value = (values[index] ?? "").trim();
    const given = value || (question.type === "files" && files[index]?.length);
    if (!given && !question.optional) {
      return question.type === "files" ? `Upload files for “${question.label}”, or paste a link, or skip the whole form.`
        : question.type === "app_settings" ? `Save the settings in “${question.label}” first, or skip the whole form.`
        : `Answer “${question.label}”, or skip the whole form.`;
    }
    if (value && (question.type === "link" || question.type === "files") && !URL.canParse(value)) {
      return `“${question.label}” needs a full link, starting with https://.`;
    }
    if ((files[index]?.length ?? 0) > maxQuestionFiles) {
      return `“${question.label}” takes up to ${maxQuestionFiles} files. Put the rest in a shared folder and paste its link.`;
    }
  }
  if (formAnswer(questions, values, files).length > maxTaskComment) {
    return "These answers are too long for one message. Send fewer files, or put them in a shared folder and paste its link.";
  }
  return "";
}

/** The folder a saved file's own folder is in, and the file as `<id>/<name>` inside it. */
function splitPath(path: string) {
  const parts = path.split("/");
  return parts.length > 3 ? { folder: parts.slice(0, -2).join("/") + "/", inside: parts.slice(-2).join("/") }
    : { folder: "", inside: path };
}

/**
 * A `files` answer: the folder the files are saved in, then each file inside it as `<id>/<name>`, then the link. The
 * folder is named once, so that many files still fit the part of a comment the agent reads (2 KB).
 */
function filesAnswer(files: AnsweredFile[], link: string) {
  const parts: string[] = [];
  if (files.length) {
    const split = files.map(({ path }) => splitPath(path));
    const folder = split[0].folder;
    const count = `${files.length} ${files.length === 1 ? "file" : "files"}`;
    parts.push(split.every((file) => file.folder === folder) && folder
      ? `${count} saved in ${folder}: ${split.map(({ inside }) => inside).join(", ")}`
      : `${count} saved: ${files.map(({ path }) => path).join(", ")}`);
  }
  if (link) parts.push(`link: ${link}`);
  return parts.join("; ");
}

/** One line per question, "<question>: <answer>", as the agent was told to expect; empty ones say "skipped". */
export function formAnswer(questions: BlockQuestion[], values: string[], files: AnsweredFile[][] = []) {
  return questions.map((question, index) => {
    const value = (values[index] ?? "").trim().replace(/\s*\n\s*/g, " / ");
    const answer = question.type === "files" ? filesAnswer(files[index] ?? [], value) : value;
    return `${question.label}: ${answer || "skipped"}`;
  }).join("\n");
}

type ConfigField = { name: string; label: string; type: string; default?: string; set: boolean; value?: string };

/**
 * What an app_settings answer tells the agent: each setting as the app now holds it, and for a password only whether
 * one was entered, kept or removed. A password's text never leaves the settings form.
 */
export function settingsAnswer(appName: string, fields: ConfigField[], sent: Record<string, string | null>) {
  const parts = fields.map((field) => {
    if (field.type === "password") {
      const change = sent[field.name];
      return `${field.label}: ${change ? "entered" : change === null ? "removed" : field.set ? "kept" : "not set"}`;
    }
    const value = (field.value ?? field.default ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    return `${field.label}: ${value || "not set"}`;
  });
  return `Saved in ${appName}. ${parts.join("; ")}`;
}

/** The app's settings with the agent's values in place of the saved ones; never a password, and only a listed choice. */
export function withProposed(config: AppConfig, proposed: Record<string, string>): AppConfig {
  return {
    ...config,
    fields: config.fields.map((field) => {
      const value = proposed[field.name];
      if (value === undefined || field.type === "password") return field;
      if (field.type === "select" && !field.options?.includes(value)) return field;
      if (field.type === "boolean" && value !== "true" && value !== "false") return field;
      return { ...field, value };
    }),
  };
}

/** An app's name from its id, for a card that names no other: "listmonk" reads "Listmonk". */
export const appName = (app: string) => app.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");

const mediaWords = String.raw`(?:photo(?:graph)?s?|images?|pictures?|pics?|videos?|clips?|footage|screenshots?|screen ?recordings?|recordings?|`
  + String.raw`logos?|headshots?|files?|media|assets?|graphics?|banners?|thumbnails?|artwork|gifs?|mp4s?|pngs?|jpe?gs?|svgs?|pdfs?)`;
// The person is the one asked: the verb opens the sentence or step, or follows "please", "you", "can you" and the like.
const asksFor = new RegExp(String.raw`(?:^|\b(?:please|you|you’ll|you'll|you can|can you|could you|would you|need you to|ask you to|for you to|just)\s+)`
  + String.raw`(?:upload|send|share|provide|give|drop|attach|add|record|film|shoot|take(?! a look)|supply|reply with)\b[^.!?]{0,80}?\b${mediaWords}\b`, "i");
// "Upload the banner to your X profile" hands the person OMA's files to post themselves, which is a download, not an upload.
const elsewhere = /\b(?:to|on)\s+(?:your\s+|the\s+|its\s+)?(?:x|twitter|linkedin|instagram|facebook|threads|tiktok|youtube|reddit|product hunt|profile|page|account|site|website|channel|feed|story|bio|post)\b/i;

/** Whether a blocked task's words ask the person for pictures, videos or other files, rather than OMA doing something with its own. */
export function asksForFiles(texts: (string | null | undefined)[]) {
  return texts.flatMap((text) => (text ?? "").split(/(?<=[.!?])\s+|\n+/))
    .map((sentence) => sentence.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/[*_`]/g, "").trim())
    .some((sentence) => asksFor.test(sentence) && !elsewhere.test(sentence));
}

/** The form a task gets when its words ask for files but its agent asked no `files` question: a place to upload them, and a note. */
export const fileAsk: BlockQuestion[] = [
  { label: "The files it asks for", type: "files", hint: "", optional: false },
  { label: "Anything to add", type: "text", hint: "", optional: true },
];

/** A blocked task's questions with an upload box added when its words ask for files and no question takes them. */
export function withFileAsk(questions: BlockQuestion[] | undefined, texts: (string | null | undefined)[]) {
  const asked = questions ?? [];
  if (asked.some(({ type }) => type === "files") || !asksForFiles(texts)) return questions;
  return asked.length ? [...asked, fileAsk[0]] : fileAsk;
}

/** What a skipped form tells the agent. */
export const skippedForm = "The person skipped these questions this time. Carry on without the answers.";
