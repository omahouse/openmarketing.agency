"use client";

/** The form a blocked task asks a person to fill in: one field per question, then one answer sent to its agent. */

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Check, FileText, Paperclip, RotateCcw, X } from "lucide-react";

import { AppSettingsQuestion } from "@/components/app-settings-question";
import { Cushion } from "@/components/design-system";

import { fileSize, maxKeptFileBytes, uploadKeptFile, type ChatAttachment } from "@/lib/chat-attachments";
import { formAnswer, formProblem, maxQuestionFiles, skippedForm, type BlockQuestion } from "@/lib/block-questions";

/** A file picked for a `files` question. Uploads go one at a time, as soon as the file is picked. */
type Picked = {
  key: number; file: File; state: "waiting" | "sending" | "saved" | "failed";
  received: number; saved?: ChatAttachment; problem?: string;
};

export function BlockQuestionsForm({ questions, busy, onSend, compact }: {
  questions: BlockQuestion[];
  busy: boolean;
  /** Sends the answer text; true once it reached the agent. */
  onSend: (body: string, skipped: boolean) => Promise<boolean>;
  /** On an Approvals card: small fields and pill buttons, in the card's own look. */
  compact?: boolean;
}) {
  const id = useId();
  const [values, setValues] = useState<string[]>(() => questions.map(() => ""));
  const [picked, setPicked] = useState<Picked[][]>(() => questions.map(() => []));
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState<number | null>(null);
  const nextKey = useRef(0);
  const pickers = useRef<Record<number, HTMLInputElement | null>>({});
  // The files still to upload, in order, and the one uploading now.
  const queue = useRef<Picked[]>([]);
  const sending = useRef<{ key: number; stop: AbortController } | null>(null);
  const set = (index: number, value: string) => setValues((current) => current.map((item, at) => at === index ? value : item));
  const change = (key: number, update: Partial<Picked>) => setPicked((current) =>
    current.map((files) => files.map((entry) => entry.key === key ? { ...entry, ...update } : entry)));

  /** Uploads the next file in the queue, unless one is uploading; each one that ends starts the next. */
  function pump() {
    if (sending.current) return;
    const next = queue.current.shift();
    if (!next) return;
    const stop = new AbortController();
    sending.current = { key: next.key, stop };
    change(next.key, { state: "sending", received: 0 });
    uploadKeptFile(next.file, { signal: stop.signal, onProgress: (received) => change(next.key, { received }) }).then(
      (saved) => change(next.key, { state: "saved", saved, received: next.file.size }),
      (error: unknown) => {
        if (!stop.signal.aborted) change(next.key, { state: "failed", problem: error instanceof Error ? error.message : "Couldn’t upload. Try again." });
      },
    ).finally(() => {
      sending.current = null;
      pump();
    });
  }

  useEffect(() => () => {
    queue.current = [];
    sending.current?.stop.abort();
  }, []);

  function enqueue(entries: Picked[]) {
    queue.current.push(...entries.filter(({ state }) => state === "waiting"));
    pump();
  }

  function add(index: number, files: FileList | File[]) {
    const room = maxQuestionFiles - picked[index].length;
    const chosen = [...files];
    setProblem(chosen.length > room ? `This question takes up to ${maxQuestionFiles} files. Put the rest in a shared folder and paste its link.` : "");
    const added = chosen.slice(0, Math.max(room, 0)).map((file): Picked => {
      const tooBig = file.size > maxKeptFileBytes;
      return { key: nextKey.current++, file, received: 0, state: tooBig || !file.size ? "failed" : "waiting",
        ...(tooBig ? { problem: "Larger than 1 GB" } : !file.size ? { problem: "Empty file" } : {}) };
    });
    setPicked((current) => current.map((entries, at) => at === index ? [...entries, ...added] : entries));
    enqueue(added);
  }

  function retry(entry: Picked) {
    const again = { ...entry, state: "waiting" as const, received: 0, problem: undefined };
    change(entry.key, again);
    enqueue([again]);
  }

  function remove(key: number) {
    queue.current = queue.current.filter((entry) => entry.key !== key);
    if (sending.current?.key === key) sending.current.stop.abort();
    setPicked((current) => current.map((entries) => entries.filter((entry) => entry.key !== key)));
  }

  const saved = picked.map((entries) => entries.flatMap(({ saved: file }) => file ? [file] : []));
  const uploading = picked.flat().some(({ state }) => state === "waiting" || state === "sending");

  // An app's settings form is a form of its own, so it sits before this one rather than inside it.
  const settings = questions.flatMap((question, index) => question.type === "app_settings" && question.app
    ? [{ question: { ...question, app: question.app }, index }] : []);

  return <>{settings.map(({ question, index }) => <AppSettingsQuestion key={question.label} question={question}
    busy={busy} saved={values[index]} onSaved={(answer) => {
      set(index, answer);
      // A card that asks only for the settings is answered by saving them.
      if (questions.length === 1) void onSend(formAnswer(questions, [answer]), false);
    }} />)}
  <form className="bqf" data-compact={compact || undefined} onSubmit={(event) => {
    event.preventDefault();
    const found = uploading ? "Wait until the files finish uploading."
      : picked.flat().some(({ state }) => state === "failed") ? "Remove the files that didn’t upload, or try them again."
      : formProblem(questions, values, saved);
    setProblem(found);
    if (!found) void onSend(formAnswer(questions, values, saved), false);
  }}>
    {questions.map((question, index) => question.type === "app_settings" ? null : <div key={question.label} className="bqf-q">
      <label htmlFor={`${id}-${index}`}>{question.label}{question.optional && <span className="bqf-opt"> (optional)</span>}</label>
      {question.hint && <p className="bqf-hint">{question.hint}</p>}
      {question.type === "yes_no"
        ? <div className="bqf-yn" role="radiogroup" aria-label={question.label}>
          {["Yes", "No"].map((choice) => <button key={choice} type="button" role="radio" aria-checked={values[index] === choice}
            className="bqf-choice" data-on={values[index] === choice || undefined} disabled={busy}
            id={choice === "Yes" ? `${id}-${index}` : undefined}
            onClick={() => set(index, values[index] === choice ? "" : choice)}>{choice}</button>)}
        </div>
        : question.type === "files"
          ? <div className="bqf-files">
            <div className="bqf-drop" data-over={over === index || undefined}
              onDragOver={(event) => {
                if (busy || !event.dataTransfer.types.includes("Files")) return;
                event.preventDefault();
                setOver(index);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                setOver(null);
                if (busy || !event.dataTransfer.files.length) return;
                event.preventDefault();
                add(index, event.dataTransfer.files);
              }}>
              <button type="button" className="bqf-add" id={`${id}-${index}`} disabled={busy}
                onClick={() => pickers.current[index]?.click()}>
                <Paperclip size={15} strokeWidth={2.4} aria-hidden="true" />Add files</button>
              <input ref={(node) => { pickers.current[index] = node; }} type="file" multiple hidden tabIndex={-1} onChange={(event) => {
                if (event.target.files) add(index, event.target.files);
                event.target.value = "";
              }} />
              <span className="bqf-note">or drop them here. Photos, videos or documents, up to 1 GB each.</span>
            </div>
            {picked[index].length > 0 && <ul className="bqf-list" aria-label={`Files for ${question.label}`}>
              {picked[index].map((entry) => {
                const { key, file, state, received, problem: failed } = entry;
                const percent = file.size ? Math.floor(received * 100 / file.size) : 0;
                return <li key={key} className="bqf-file" data-state={state}
                  style={state === "sending" ? { "--percent": `${percent}%` } as CSSProperties : undefined}>
                  <FileText size={15} aria-hidden="true" />
                  <span className="bqf-fname" title={file.name}>{file.name}</span>
                  {state === "sending"
                    ? <em role="progressbar" aria-label={`Uploading ${file.name}`} aria-valuemin={0} aria-valuemax={100}
                      aria-valuenow={percent}>{percent}%</em>
                    : <em role={state === "failed" ? "alert" : undefined}>
                      {state === "waiting" ? "Waiting" : state === "failed" ? failed
                        : <><Check size={13} strokeWidth={3} aria-hidden="true" /> {fileSize(file.size)}</>}</em>}
                  {state === "failed" && file.size > 0 && file.size <= maxKeptFileBytes && <button type="button"
                    aria-label={`Try ${file.name} again`} disabled={busy}
                    onClick={() => retry(entry)}>
                    <RotateCcw size={13} aria-hidden="true" /></button>}
                  <button type="button" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => remove(key)}>
                    <X size={13} aria-hidden="true" /></button>
                </li>;
              })}
            </ul>}
            <input className="ds-input" type="url" inputMode="url" placeholder="Or paste a link: https://"
              aria-label={`A link for ${question.label}`} value={values[index]} disabled={busy}
              onChange={(event) => set(index, event.target.value)} />
          </div>
          : question.type === "link"
            ? <input className="ds-input" id={`${id}-${index}`} type="url" inputMode="url" placeholder="https://" value={values[index]}
              disabled={busy} onChange={(event) => set(index, event.target.value)} />
            : <textarea className="ds-input bqf-text" id={`${id}-${index}`} rows={compact ? 1 : 2} maxLength={1000} value={values[index]}
              placeholder={compact ? "Type your answer…" : undefined}
              disabled={busy} onChange={(event) => set(index, event.target.value)} />}
    </div>)}
    {problem && <p className="ds-problem" role="alert">{problem}</p>}
    <div className="bqf-acts">
      <button type="button" className="bqf-skip" disabled={busy} onClick={() => void onSend(skippedForm, true)}>Skip this time</button>
      {compact
        ? <button type="submit" className="bqf-send" disabled={busy}>{busy ? "Sending…" : uploading ? "Uploading…" : "Send answers"}</button>
        : <Cushion type="submit" tone="navy" disabled={busy}>
          <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Sending…" : uploading ? "Uploading…" : "Send answers"}</Cushion>}
    </div>
  </form></>;
}
