/** A blocked task's form: the questions its agent asks a person, and the answer text the agent reads back. */

export type BlockQuestion = { label: string; type: "text" | "yes_no" | "link"; hint: string; optional: boolean };

/** What still stops the form from being sent: a required question left empty, or a link that isn't one. */
export function formProblem(questions: BlockQuestion[], values: string[]) {
  for (const [index, question] of questions.entries()) {
    const value = (values[index] ?? "").trim();
    if (!value && !question.optional) return `Answer “${question.label}”, or skip the whole form.`;
    if (value && question.type === "link" && !URL.canParse(value)) return `“${question.label}” needs a full link, starting with https://.`;
  }
  return "";
}

/** One line per question, "<question>: <answer>", as the agent was told to expect; empty ones say "skipped". */
export function formAnswer(questions: BlockQuestion[], values: string[]) {
  return questions.map((question, index) => {
    const value = (values[index] ?? "").trim().replace(/\s*\n\s*/g, " / ");
    return `${question.label}: ${value || "skipped"}`;
  }).join("\n");
}

/** What a skipped form tells the agent. */
export const skippedForm = "The person skipped these questions this time. Carry on without the answers.";
