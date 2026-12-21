/**
 * Answering a blocked task right on its Approvals card: the answers its agent offered as buttons, the form it asked
 * for when it asked several things, and otherwise one field for the person's own answer. Sending reaches the agent the
 * way the task's review does, and the card goes once the queue reads the workspace again.
 */

"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { ArrowUp } from "lucide-react";

import { answerBlockedTask } from "@/app/actions/tasks";
import { BlockQuestionsForm } from "@/components/block-questions-form";
import { agentDisplayName } from "@/lib/agent-name";
import type { BlockedTask } from "@/lib/server/blocked-tasks";
import type { BlockedTaskAnswer } from "@/lib/server/workspace-tasks";
import { maxTaskComment, type TaskActionResult } from "@/lib/tasks";

/** Whether the card can take the answer: an open question, not a paused task or one that waits for tools. */
export function answersOnCard(task: BlockedTask) {
  return Boolean(task.block) && !task.stopped && !task.block?.tools?.length;
}

export function TaskAnswer({ task, onDone }: { task: BlockedTask; onDone: (message: string) => void }) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState<string>();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const block = task.block;
  if (!block || !answersOnCard(task)) return null;
  const agent = task.assignee ? agentDisplayName({ id: task.assignee, name: task.assignee }) : "the agent";
  const questions = block.questions ?? [];

  async function send(key: string, answer: BlockedTaskAnswer, done: string) {
    setBusy(key);
    setError("");
    const outcome = await answerBlockedTask(task.board, task.id, block!.event, answer)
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    const body = text.trim();
    if (body && await send("note", { body }, `Sent your answer to ${agent}. It carries on.`)) setText("");
  }

  return (
    <div className="apx-answer">
      {block.options.length > 0 && <div className="apx-choices" role="group" aria-label="Answers the agent offered">
        {block.options.map((option, index) => <button key={option} type="button" className="apx-choice" disabled={Boolean(busy)}
          onClick={() => void send(`option-${index}`, { option: index }, `Answered “${option}”. ${agent} carries on.`)}>
          {busy === `option-${index}` ? "Sending…" : option}</button>)}
      </div>}
      {questions.length > 0
        ? <BlockQuestionsForm questions={questions} busy={Boolean(busy)} compact
          onSend={(body, skipped) => send("form", { body }, skipped ? `Skipped. ${agent} carries on without the answers.`
            : `Sent your answers to ${agent}.`)} />
        : <form className="apx-say" onSubmit={(event) => void submit(event)}>
          <label htmlFor={id} className="sr-only">Your answer to {agent}</label>
          <input id={id} value={text} maxLength={maxTaskComment} disabled={Boolean(busy)} onChange={(event) => setText(event.target.value)}
            placeholder={block.options.length ? "Or type your own answer…" : "Type your answer…"} />
          <button type="submit" aria-label="Send the answer" disabled={Boolean(busy) || !text.trim()}>
            <ArrowUp size={15} strokeWidth={2.4} aria-hidden="true" /></button>
        </form>}
      {error && <p className="ds-problem" role="alert">{error}</p>}
    </div>
  );
}
