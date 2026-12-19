/**
 * OMA's note on a post it published in another form than approved, as one calm line: "Note from OMA: LinkedIn refused
 * the PDF, so the 6 pages went out as pictures." A long note shows its start; the whole note is on hover and behind
 * "More". The note comes already checked by `ownerNote`, so a log line never gets here.
 */

"use client";

import { useState } from "react";
import { Info } from "lucide-react";

import { shortNote } from "@/lib/publication-note";

export function PublicationNote({ note, as: Line = "p", className }: {
  note?: string;
  /** A span inside a row's text, where a paragraph can't go. */
  as?: "p" | "span";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  if (!note) return null;
  const short = shortNote(note);
  const cut = short !== note;
  return <Line className={"ds-oma-note" + (className ? " " + className : "")} title={cut && !open ? note : undefined}>
    <Info size={14} strokeWidth={2.4} aria-hidden="true" />
    <span><b>Note from OMA:</b> {open ? note : short}
      {cut && <> <button type="button" className="ds-quiet" data-tone="link" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? "Less" : "More"}</button></>}</span>
  </Line>;
}
