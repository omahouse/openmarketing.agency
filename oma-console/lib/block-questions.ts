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

/** What a skipped form tells the agent. */
export const skippedForm = "The person skipped these questions this time. Carry on without the answers.";
