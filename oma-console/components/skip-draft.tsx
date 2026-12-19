/**
 * Skip for a draft that waits for the owner's OK. The button opens "Why skip it?": a few quick reasons and a line for
 * their own words, both optional, and "Skip without a reason" is one click. The draft doesn't go out; History keeps it
 * and Put back brings it back. A reason goes to the campaign's team lead at once, so the next drafts change.
 * The action that sends it is passed in, so this component never loads the server modules.
 */

"use client";

import { useId, useState, useTransition } from "react";
import { Ban } from "lucide-react";

import { Cushion, HarborDialog, type CushionSize } from "@/components/design-system";
import { maxSkipNote, skipChoices, skipForm, skippedLine, type SkipReason, type SkippableDraft } from "@/lib/skip-reasons";

type Outcome = { error?: string; message?: string };

export function SkipDraft({ draft, send, onDone, className, cushion }: {
  draft: SkippableDraft;
  /** Sends the skip's form: the campaign's publication action, for this draft. */
  send: (form: FormData) => Promise<Outcome>;
  /** Called with the line to show once it is skipped. */
  onDone: (message: string) => void;
  className?: string;
  /** Drawn as a white cushion of this size, beside the card's other cushions. */
  cushion?: CushionSize;
}) {
  const [open, setOpen] = useState(false);
  const label = <><Ban size={15} aria-hidden="true" />Skip</>;
  return <>
    {cushion
      ? <Cushion type="button" tone="white" size={cushion} className={className} onClick={() => setOpen(true)}>{label}</Cushion>
      : <button type="button" className={className ?? "qb ap-reject"} onClick={() => setOpen(true)}>{label}</button>}
    {open && <SkipDialog draft={draft} send={send} onClose={() => setOpen(false)}
      onDone={(message) => { setOpen(false); onDone(message); }} />}
  </>;
}

function SkipDialog({ draft, send, onClose, onDone }: {
  draft: SkippableDraft; send: (form: FormData) => Promise<Outcome>; onClose: () => void; onDone: (message: string) => void;
}) {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState("");
  function skip(why: readonly SkipReason[], note: string) {
    setProblem("");
    start(async () => {
      const outcome: Outcome = await send(skipForm(draft.revision, why, note))
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) return setProblem(outcome.error);
      onDone(outcome.message ?? skippedLine(why.length > 0 || Boolean(note.trim())));
    });
  }
  return <HarborDialog title="Why skip it?" description="It won’t go out. You can put it back from History." busy={busy}
    onClose={onClose}>
    <SkipReasons draft={draft} busy={busy} problem={problem} onSkip={skip} />
  </HarborDialog>;
}

/** The dialog's body: the quick reasons to pick any of, a line for the owner's own words, and the two ways to skip. */
export function SkipReasons({ draft, busy, problem, onSkip }: {
  draft: Pick<SkippableDraft, "platform" | "media">; busy: boolean; problem: string;
  onSkip: (why: readonly SkipReason[], note: string) => void;
}) {
  const noteId = useId();
  const [why, setWhy] = useState<SkipReason[]>([]);
  const [note, setNote] = useState("");
  const said = why.length > 0 || Boolean(note.trim());
  const toggle = (key: SkipReason) => setWhy((picked) => picked.includes(key) ? picked.filter((one) => one !== key) : [...picked, key]);
  return <div className="ds-group">
    <div className="ds-toggles" role="group" aria-label="Reasons">
      {skipChoices(draft).map(({ key, label }) => <button key={key} type="button" className="ds-toggle"
        aria-pressed={why.includes(key)} disabled={busy} onClick={() => toggle(key)}>{label}</button>)}
    </div>
    <div className="ds-field">
      <label htmlFor={noteId}>In your words (optional)</label>
      <textarea id={noteId} className="ds-input" rows={3} maxLength={maxSkipNote} value={note} disabled={busy}
        placeholder="What would make it right?" onChange={(event) => setNote(event.target.value)} />
    </div>
    {problem && <p className="ds-problem" role="alert">{problem}</p>}
    <div className="ds-dialog-foot">
      <Cushion type="button" size="control" disabled={busy} onClick={() => onSkip([], "")}>Skip without a reason</Cushion>
      <Cushion type="button" tone="navy" size="control" disabled={busy || !said} onClick={() => onSkip(why, note)}>
        {busy ? "Skipping…" : "Skip"}</Cushion>
    </div>
  </div>;
}
