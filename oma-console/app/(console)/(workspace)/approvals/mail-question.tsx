/**
 * "Is this mail really from Toolhub?": a directory's mail OMA didn't open, and the owner's answers as buttons. The
 * publisher carries on with the same listing after a yes; a no stops it. Approvals and the calendar both show it.
 */

"use client";

import { useState, useTransition } from "react";
import { ArrowUpRight, Check, MailCheck, RotateCcw, X } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { wasDueAt } from "@/lib/campaign-overview";
import { mailAnswers, mailPlace, mailWords, type MailAnswer } from "@/lib/directory-mail";
import { blockedFields, type BlockedFacts } from "./blocked-delivery";

const icons = { open: Check, confirmed: MailCheck, again: RotateCcw, stop: X };
const tones = { open: "mint", confirmed: "sand", again: "lemon", stop: "lemon" } as const;

/** The way to the mail itself, so the owner can look before they answer. `inbox` is the listing's own mailbox, for a card
 * that doesn't say which mail it was. */
export function MailLink({ blocked: { mail }, inbox }: { blocked: BlockedFacts; inbox?: string | null }) {
  const place = mail?.inbox ?? inbox;
  if (mail?.link) {
    return <p className="q-p"><a className="mail-link" href={mail.link} target="_blank" rel="noopener noreferrer">
      See this mail in Gmail<ArrowUpRight size={14} strokeWidth={2.4} aria-hidden="true" /></a></p>;
  }
  return place ? <p className="q-p">{mailPlace(place)}</p> : null;
}

/** What OMA says about the mail, who sent it and when, and how to get to it. */
export function MailFacts({ blocked, inbox }: { blocked: BlockedFacts; inbox?: string | null }) {
  const { mail } = blocked;
  return <>
    <p className="q-p">{mailWords(blocked)}</p>
    {mail && <p className="q-p">From <b>{mail.from}</b>, <span suppressHydrationWarning>{wasDueAt(new Date(mail.receivedAt))}</span></p>}
    <MailLink blocked={blocked} inbox={inbox} />
  </>;
}

export function MailQuestion({ campaignId, id, revision, blocked, onDone, compact }: {
  campaignId: string; id: string; revision: number; blocked: BlockedFacts; onDone: (message: string) => void;
  /** The calendar's small buttons in place of the cards Approvals gives each answer. */
  compact?: boolean;
}) {
  const [error, setError] = useState("");
  const [sent, setSent] = useState<MailAnswer>();
  const [busy, start] = useTransition();

  function send(answer: MailAnswer) {
    if (answer === "stop" && !window.confirm("Stop this listing? OMA will not send it.")) return;
    const form = new FormData();
    const fields = answer === "stop" ? blockedFields(revision, blocked, "drop")
      : { ...blockedFields(revision, blocked, "retry"), ...(answer !== "again" && { mail: answer }) };
    for (const [key, entry] of Object.entries(fields)) form.set(key, entry);
    setError("");
    setSent(answer);
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return setError(outcome.error);
      onDone(outcome.message ?? "Done.");
    });
  }

  return <>
    <div className={compact ? "cal-pop-actions cal-pop-answers" : "q-c"} role="group" aria-label="Your answer">
      {mailAnswers(blocked).map(({ answer, label }, index) => {
        const Icon = icons[answer];
        const sending = busy && sent === answer;
        return compact
          ? <button key={answer} type="button" className="cal-btn" data-tone={index === 0 ? "ink" : undefined} disabled={busy}
            onClick={() => send(answer)}>{sending ? "Sending…" : label}</button>
          : <button key={answer} type="button" className="q-o" disabled={busy} onClick={() => send(answer)}>
            <span className="qi" data-tone={tones[answer]}><Icon size={22} aria-hidden="true" /></span>
            <strong>{label}</strong>
            <em>{sending ? "Sending…" : "Choose this →"}</em>
          </button>;
      })}
    </div>
    {error && <p role="alert" className="ds-problem">{error}</p>}
  </>;
}
