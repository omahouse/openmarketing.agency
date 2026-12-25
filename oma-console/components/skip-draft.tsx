/**
 * Skip for a draft that waits for the owner's OK. The button opens "Why skip it?": a few quick reasons and a line for
 * their own words, both optional, and "Skip without a reason" is one click. The draft doesn't go out; History keeps it
 * and Put back brings it back. A reason goes to the campaign's team lead at once, so the next drafts change, and "Make
 * a better one" (ticked for a reason about the draft itself) has the team make it again, once.
 * The launch film's no is an answer to "Do you like this film?" (lib/launch-film.ts), so the button and the dialog ask
 * what to change, each time, and "Launch without a film" takes the place of a skip without a reason.
 * The action that sends it is passed in, so this component never loads the server modules.
 */

"use client";

import { useId, useState, useTransition, type SyntheticEvent } from "react";
import { Ban, MessageSquare } from "lucide-react";

import { Cushion, HarborDialog, type CushionSize } from "@/components/design-system";
import { filmChange, filmNo, filmRefused } from "@/lib/launch-film";
import {
  maxSkipNote, remakeByDefault, skipChoices, skipForm, skippedLine, type SkipReason, type SkippableDraft,
} from "@/lib/skip-reasons";

type Outcome = { error?: string; message?: string };

// The dialog is portalled, but React still bubbles its events to the card around the button. A card that opens its draft
// on a click must not get a click on the backdrop.
const keep = (event: SyntheticEvent) => event.stopPropagation();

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
  const label = draft.film ? <><MessageSquare size={15} aria-hidden="true" />{filmNo}</> : <><Ban size={15} aria-hidden="true" />Skip</>;
  return <>
    {cushion
      ? <Cushion type="button" tone="white" size={cushion} className={className} onClick={() => setOpen(true)}>{label}</Cushion>
      : <button type="button" className={className ?? "qb ap-reject"} onClick={() => setOpen(true)}>{label}</button>}
    {open && <span style={{ display: "contents" }} onClick={keep} onKeyDown={keep}>
      <SkipDialog draft={draft} send={send} onClose={() => setOpen(false)} onDone={(message) => { setOpen(false); onDone(message); }} />
    </span>}
  </>;
}

function SkipDialog({ draft, send, onClose, onDone }: {
  draft: SkippableDraft; send: (form: FormData) => Promise<Outcome>; onClose: () => void; onDone: (message: string) => void;
}) {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState("");
  function skip(why: readonly SkipReason[], note: string, remake: boolean) {
    setProblem("");
    const said = why.length > 0 || Boolean(note.trim());
    start(async () => {
      const outcome: Outcome = await send(skipForm(draft.revision, why, note, remake))
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) return setProblem(outcome.error);
      onDone(draft.film ? filmRefused(said) : outcome.message ?? skippedLine(said, remake));
    });
  }
  return <HarborDialog title={draft.film ? filmChange.title : "Why skip it?"}
    description={draft.film ? filmChange.about : "It won’t go out. You can put it back from History."}
    busy={busy} onClose={onClose}>
    <SkipReasons draft={draft} busy={busy} problem={problem} onSkip={skip} />
  </HarborDialog>;
}

/** The dialog's body: the quick reasons to pick any of, a line for the owner's own words, "Make a better one", and the
 * two ways to skip. A launch film has no box to tick: saying what to change is asking for it again. */
export function SkipReasons({ draft, busy, problem, onSkip }: {
  draft: Pick<SkippableDraft, "platform" | "media" | "remade" | "film">; busy: boolean; problem: string;
  onSkip: (why: readonly SkipReason[], note: string, remake: boolean) => void;
}) {
  const noteId = useId();
  const [why, setWhy] = useState<SkipReason[]>([]);
  const [note, setNote] = useState("");
  // Untouched, "Make a better one" follows the reasons and words; once the owner ticks or unticks it, their choice stays.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const said = why.length > 0 || Boolean(note.trim());
  const film = Boolean(draft.film);
  const remake = film || (!draft.remade && (chosen ?? remakeByDefault(why, note)));
  const toggle = (key: SkipReason) => setWhy((picked) => picked.includes(key) ? picked.filter((one) => one !== key) : [...picked, key]);
  return <div className="ds-group">
    <div className="ds-toggles" role="group" aria-label="Reasons">
      {skipChoices(draft).map(({ key, label }) => <button key={key} type="button" className="ds-toggle"
        aria-pressed={why.includes(key)} disabled={busy} onClick={() => toggle(key)}>{label}</button>)}
    </div>
    <div className="ds-field">
      <label htmlFor={noteId}>{film ? filmChange.words : "In your words (optional)"}</label>
      <textarea id={noteId} className="ds-input" rows={3} maxLength={maxSkipNote} value={note} disabled={busy}
        placeholder={film ? filmChange.example : "What would make it right?"} onChange={(event) => setNote(event.target.value)} />
    </div>
    {film ? null : draft.remade
      ? <p className="ds-hint">OMA already made this one again after your last skip. Skip it, and OMA leaves the idea out.</p>
      : <label className="ds-check"><input type="checkbox" checked={remake} disabled={busy}
        onChange={(event) => setChosen(event.target.checked)} />Make a better one</label>}
    {problem && <p className="ds-problem" role="alert">{problem}</p>}
    <div className="ds-dialog-foot">
      <Cushion type="button" size="control" disabled={busy} onClick={() => onSkip([], "", false)}>
        {film ? filmChange.none : "Skip without a reason"}</Cushion>
      <Cushion type="button" tone="navy" size="control" disabled={busy || !said} onClick={() => onSkip(why, note, remake && said)}>
        {film ? busy ? "Sending…" : filmChange.send : busy ? "Skipping…" : "Skip"}</Cushion>
    </div>
  </div>;
}
