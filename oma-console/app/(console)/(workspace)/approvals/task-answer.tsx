/**
 * Answering a blocked task right on its card. The reviewer picks an answer its agent offered, or types their own, and
 * "Send answer" in the card's foot sends it; a task that asked several things shows its form instead. The answer reaches
 * the agent the way the task's review sends it, and the card goes once the queue reads the workspace again.
 */

"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Check } from "lucide-react";

import { answerBlockedTask } from "@/app/actions/tasks";
import { BlockQuestionsForm } from "@/components/block-questions-form";
import { agentDisplayName } from "@/lib/agent-name";
import { skippedForm } from "@/lib/block-questions";
import type { BlockedTask } from "@/lib/server/blocked-tasks";
import type { BlockedTaskAnswer } from "@/lib/server/workspace-tasks";
import { maxTaskComment, type TaskActionResult } from "@/lib/tasks";

/** Whether the card can take the answer: an open question, not a paused task, nor one that waits for a tool to be
 * connected, a test account or a step in the publisher's browser. */
export function answersOnCard(task: BlockedTask) {
  return Boolean(task.block) && !task.stopped && !task.block?.tools?.length && !task.browserStep && !task.appLogin;
}

/** A person step ends with "reply here when it's done": its words ask for a done. */
const asksForDone = /\b(?:then |and )?(?:reply|answer|tell (?:oma|us|me))\b[^.]{0,60}\b(?:done|finished|here)\b|\bonce you(?:['’]ve| have) (?:done|finished)\b|\bwhen (?:it['’]s|you['’]re|you are) (?:done|finished)\b/i;

const stepOfTheirs = (task: BlockedTask) => asksForDone.test(`${task.summary}\n${task.details ?? ""}`);

type QuickReply = { label: string; body: string; done: string };

/** Lets the agent carry on without an answer. */
const skipReply = (agent: string): QuickReply => ({ label: "Skip it", body: "Skip this for now and carry on without it.",
  done: `Skipped. ${agent} carries on without it.` });

/**
 * The replies a reviewer most often gives to a question the agent offered no answers for: "Done" for a step they had
 * to do themselves, and "Skip it" to let the agent carry on without. The agent reads them like any answer.
 */
export function quickReplies(task: BlockedTask): QuickReply[] {
  if (task.stopped || task.block?.options.length || task.block?.questions?.length || task.block?.tools?.length) return [];
  const agent = task.assignee ? agentDisplayName({ id: task.assignee, name: task.assignee }) : "The agent";
  return [...(stepOfTheirs(task) ? [{ label: "Done", body: "Done.", done: `Told ${agent} it’s done. It checks and carries on.` }] : []),
    skipReply(agent)];
}

/** What a task's box is headed: OMA paused it, only the reviewer can do its step, or OMA waits for their answer. */
export function askHeading(task: BlockedTask) {
  if (task.stopped) return "OMA paused this";
  const theirs = task.browserStep || task.appLogin || task.block?.tools?.length || stepOfTheirs(task)
    // An answer in their own voice says what they did: "I merged it on GitHub".
    || task.block?.options.some((option) => /^I(?:['’]ve|['’]ll)?\s/.test(option));
  return theirs ? "OMA needs you" : "OMA needs an answer";
}

/** An offered answer that already turns the question down. */
const saysNo = /^(?:skip|no|not|don['’]t|leave|ignore|drop)\b/i;

type Choice = { label: string; answer: BlockedTaskAnswer; done: string };

/**
 * One card's answer while the reviewer gives it: what they picked or typed in its box, and the two ways its foot sends
 * one. `null` for a card with nothing to answer.
 */
export function useTaskAnswer(task: BlockedTask | null, onDone: (message: string) => void) {
  const router = useRouter();
  const form = useId();
  const [picked, setPicked] = useState<number>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"answer" | "skip">();
  const [error, setError] = useState("");
  if (!task?.block || !answersOnCard(task)) return null;
  const { board, id, block, assignee } = task;
  const agent = assignee ? agentDisplayName({ id: assignee, name: assignee }) : "the agent";
  const questions = block.questions ?? [];
  const skipped = skipReply(assignee ? agent : "The agent");
  const choices: Choice[] = [
    ...block.options.map((label, index) => ({ label, answer: { option: index }, done: `Answered “${label}”. ${agent} carries on.` })),
    ...quickReplies(task).filter(({ label }) => label !== skipped.label).map(({ label, body, done }) => ({ label, answer: { body }, done })),
  ];
  // Skip is for a question, or a step the agent offered no answers for. Offered answers may have their own way out, such
  // as "I will not merge it" or "Skip the comparison", and a second one beside them would say it twice.
  const skips = !block.options.length || (askHeading(task) === "OMA needs an answer" && !block.options.some((option) => saysNo.test(option)));
  const choice = picked === undefined ? undefined : choices[picked];
  const typed = text.trim();

  async function send(what: "answer" | "skip", answer: BlockedTaskAnswer, done: string) {
    setBusy(what);
    setError("");
    const outcome = await answerBlockedTask(board, id, block!.event, answer)
      .catch((): TaskActionResult => ({ error: "Couldn’t reach OMA. Try again." }));
    setBusy(undefined);
    if (!outcome.message) {
      setError(outcome.error ?? "Couldn’t send the answer. Try again.");
      return false;
    }
    onDone(done);
    router.refresh();
    return true;
  }

  return {
    form, agent, choices, picked, text, busy, error, questions,
    /** Something to send: a picked or typed answer. A form says itself what is missing. */
    ready: Boolean(questions.length || choice || typed),
    pick: (index: number) => { setPicked(index === picked ? undefined : index); setText(""); },
    type: (value: string) => { setText(value); setPicked(undefined); },
    submit: () => void (choice ? send("answer", choice.answer, choice.done)
      : typed && send("answer", { body: typed }, `Sent your answer to ${agent}. It carries on.`)),
    sendForm: (body: string, skip: boolean) => send(skip ? "skip" : "answer", { body },
      skip ? `Skipped. ${agent} carries on without the answers.` : `Sent your answers to ${agent}.`),
    /** Lets the agent carry on without an answer. */
    skip: questions.length ? () => void send("skip", { body: skippedForm }, `Skipped. ${agent} carries on without the answers.`)
      : skips ? () => void send("skip", { body: skipped.body }, skipped.done) : undefined,
  };
}

export type TaskAnswerState = NonNullable<ReturnType<typeof useTaskAnswer>>;

/** The answers to pick from and the line to type one in, inside a task's box. */
export function TaskAnswer({ state }: { state: TaskAnswerState }) {
  const { form, agent, choices, picked, text, busy, error, questions, pick, type, submit, sendForm } = state;
  const field = useId();
  return (
    <div className="apx-answer">
      {choices.length > 0 && <div className="apx-choices" role="group" aria-label="Answers to pick">
        {choices.map(({ label }, index) => <button key={label} type="button" className="apx-choice" aria-pressed={picked === index}
          disabled={Boolean(busy)} onClick={() => pick(index)}>
          {picked === index && <Check size={12} strokeWidth={2.6} aria-hidden="true" />}{label}</button>)}
      </div>}
      {questions.length > 0
        ? <BlockQuestionsForm questions={questions} busy={Boolean(busy)} compact={form} onSend={sendForm} />
        : <form id={form} onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <label htmlFor={field} className="sr-only">Your answer to {agent}</label>
          <input id={field} className="apx-say" value={text} maxLength={maxTaskComment} disabled={Boolean(busy)} autoComplete="off"
            onChange={(event) => type(event.target.value)} placeholder={choices.length ? "Or type your own answer…" : "Type your answer…"} />
        </form>}
      {error && <p className="ds-problem" role="alert">{error}</p>}
    </div>
  );
}

/** The card's foot: Skip, where the agent can carry on without, and Send answer, ready once there is one. */
export function TaskAnswerButtons({ state }: { state: TaskAnswerState }) {
  const { form, busy, ready, skip, questions } = state;
  return <>
    {skip && <button type="button" className="apx-soft" disabled={Boolean(busy)} onClick={skip}>{busy === "skip" ? "Skipping…" : "Skip"}</button>}
    <button type="submit" form={form} className="apx-ink" disabled={!ready || Boolean(busy)}>
      {busy === "answer" ? "Sending…" : questions.length > 1 ? "Send answers" : "Send answer"}</button>
  </>;
}
