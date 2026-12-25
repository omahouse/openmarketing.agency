/**
 * A profile change opened in Approvals: the profile the way its platform shows it on the left, where a click on any part
 * copies it and the button on each picture downloads it; and beside it that OMA can't make this change, how to, and
 * "Mark as done", which says the owner made it.
 */

"use client";

import { useEffect, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown, Info } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { ProfileKit, kitHowTo, profileNoun } from "@/components/profile-kit";
import { MarkdownContent } from "@/components/workspace-document";
import { openWidth } from "@/lib/look-width";
import { platformName } from "@/lib/publication-labels";

import { OpenItem } from "./open-item";
import type { Entry } from "./queue";

/** Says the owner made the change: approves one still waiting, then marks it done. */
export function useProfileDone(entry: Entry | null, onDone: (message: string) => void) {
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function finish() {
    if (!entry) return;
    const { campaignId, publication } = entry;
    const form = new FormData();
    for (const [key, value] of Object.entries({ operation: "profile-done", revision: String(publication.revision),
      schedule_version: String(publication.scheduleVersion), status: publication.status })) form.set(key, value);
    setError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, publication.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) return setError(outcome.error);
      onDone(`${profileNoun(publication.platform).replace(/^./, (letter) => letter.toUpperCase())} marked as done`);
    });
  }
  return { finish, busy, error };
}

export function ProfileKitReview({ entry, head, by, onDone }: {
  entry: Entry;
  head: ReactNode;
  by?: ReactNode;
  onDone: (message: string) => void;
}) {
  const { publication } = entry;
  const { finish, busy, error } = useProfileDone(entry, onDone);
  const [toast, setToast] = useState<{ words: string; at: number }>();
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function say(words: string) {
    setToast({ words, at: Date.now() });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(undefined), 2600);
  }
  return <OpenItem head={head}
    sheet={<div className="apx-sheet" style={{ "--apx-sheet": `${openWidth(publication)}px` } as CSSProperties}>
      <ProfileKit item={publication} live say={say} />
      {toast && <p key={toast.at} className="ds-notice pkr-toast" role="status"><Check size={16} strokeWidth={2.6} aria-hidden="true" />{toast.words}</p>}
    </div>}
    dock={<>
      <div className="ap-acts">
        <button type="button" className="cb pri q-cush" disabled={busy} onClick={finish}>
          <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Marking…" : "Mark as done"}</button>
        {publication.target?.url && <a className="cb wh q-cush" href={publication.target.url} target="_blank" rel="noreferrer">
          Open your {platformName(publication.platform)} settings<ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" /></a>}
      </div>
      {error && <p role="alert" className="ds-problem">{error}</p>}
    </>}>
    {by}
    <p className="pkr-note"><Info size={18} strokeWidth={1.8} aria-hidden="true" />
      <span><b>Set this up yourself</b>{kitHowTo(publication)}</span></p>
    {/* The agent's own steps for the change, folded away: the profile beside them is what to copy. */}
    {publication.content.text.trim() && <details className="pkr-steps">
      <summary><ChevronDown size={15} strokeWidth={2.2} aria-hidden="true" />How to make the change</summary>
      <MarkdownContent text={publication.content.text} />
    </details>}
  </OpenItem>;
}
