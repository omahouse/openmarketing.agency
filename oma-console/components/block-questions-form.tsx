"use client";

/** The form a blocked task asks a person to fill in: one field per question, then one answer sent to its agent. */

import { useId, useState } from "react";
import { Check } from "lucide-react";

import { Cushion } from "@/components/design-system";

import { formAnswer, formProblem, skippedForm, type BlockQuestion } from "@/lib/block-questions";

export function BlockQuestionsForm({ questions, busy, onSend }: {
  questions: BlockQuestion[];
  busy: boolean;
  /** Sends the answer text; true once it reached the agent. */
  onSend: (body: string, skipped: boolean) => Promise<boolean>;
}) {
  const id = useId();
  const [values, setValues] = useState<string[]>(() => questions.map(() => ""));
  const [problem, setProblem] = useState("");
  const set = (index: number, value: string) => setValues((current) => current.map((item, at) => at === index ? value : item));

  return <form className="bqf" onSubmit={(event) => {
    event.preventDefault();
    const found = formProblem(questions, values);
    setProblem(found);
    if (!found) void onSend(formAnswer(questions, values), false);
  }}>
    {questions.map((question, index) => <div key={question.label} className="bqf-q">
      <label htmlFor={`${id}-${index}`}>{question.label}{question.optional && <span className="bqf-opt"> (optional)</span>}</label>
      {question.hint && <p className="bqf-hint">{question.hint}</p>}
      {question.type === "yes_no"
        ? <div className="bqf-yn" role="radiogroup" aria-label={question.label}>
          {["Yes", "No"].map((choice) => <button key={choice} type="button" role="radio" aria-checked={values[index] === choice}
            className="bqf-choice" data-on={values[index] === choice || undefined} disabled={busy}
            id={choice === "Yes" ? `${id}-${index}` : undefined}
            onClick={() => set(index, values[index] === choice ? "" : choice)}>{choice}</button>)}
        </div>
        : question.type === "link"
          ? <input className="ds-input" id={`${id}-${index}`} type="url" inputMode="url" placeholder="https://" value={values[index]}
            disabled={busy} onChange={(event) => set(index, event.target.value)} />
          : <textarea className="ds-input bqf-text" id={`${id}-${index}`} rows={2} maxLength={1000} value={values[index]}
            disabled={busy} onChange={(event) => set(index, event.target.value)} />}
    </div>)}
    {problem && <p className="ds-problem" role="alert">{problem}</p>}
    <div className="bqf-acts">
      <button type="button" className="bqf-skip" disabled={busy} onClick={() => void onSend(skippedForm, true)}>Skip this time</button>
      <Cushion type="submit" tone="navy" disabled={busy}>
        <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Sending…" : "Send answers"}</Cushion>
    </div>
  </form>;
}
