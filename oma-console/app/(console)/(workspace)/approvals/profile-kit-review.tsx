/**
 * A profile change opened over Approvals, as the design draws it: the platform and campaign with "2 of 6" and arrows
 * along the top, a note that OMA can't make this change, then the profile the way its platform shows it. Click any part
 * to copy it, and the button on each picture to download it. "Mark as done" says the owner made the change.
 */

"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronUp, Info, X } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { PlatformMark } from "@/components/native-preview";
import { ProfileKit, kitHowTo, profileNoun } from "@/components/profile-kit";
import { MarkdownContent } from "@/components/workspace-document";
import { campaignTone } from "@/lib/campaign-tone";
import { platformName } from "@/lib/publication-labels";

import type { Pager } from "./detail-parts";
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

export function ProfileKitReview({ entry, pager, campaign, chat, onClose, onDone }: {
  entry: Entry;
  pager: Pager;
  /** Its campaign's name, for the label beside the platform. */
  campaign: string;
  /** The button that opens a chat about it, where the page has a chat. */
  chat?: ReactNode;
  onClose: () => void;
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
  const first = pager.index <= 0;
  const last = pager.index >= pager.total - 1;
  return <div className="pkr">
    <header className="pkr-bar">
      <PlatformMark platform={publication.platform} size={18} />
      <h2>{platformName(publication.platform)}</h2>
      <span className="pkr-campaign"><i className="apx-dot" data-tint={campaignTone({ id: entry.campaignId, name: campaign })} aria-hidden="true" />{campaign}</span>
      <span className="pkr-pager">{pager.index + 1} of {pager.total}</span>
      <button type="button" className="pkr-icon" aria-label="Previous" aria-disabled={first} onClick={() => !first && pager.move(-1)}>
        <ChevronUp size={16} strokeWidth={2} aria-hidden="true" /></button>
      <button type="button" className="pkr-icon" aria-label="Next" aria-disabled={last} onClick={() => !last && pager.move(1)}>
        <ChevronDown size={16} strokeWidth={2} aria-hidden="true" /></button>
      <i className="pkr-rule" aria-hidden="true" />
      {chat}
      <button type="button" className="pkr-icon" aria-label="Close" onClick={onClose}><X size={16} strokeWidth={2} aria-hidden="true" /></button>
    </header>
    <div className="pkr-body">
      <div className="pkr-sheet">
        <p className="pkr-note"><Info size={18} strokeWidth={1.8} aria-hidden="true" />
          <span><b>Set this up yourself</b>{kitHowTo(publication)}</span></p>
        <ProfileKit item={publication} live say={say} />
        {/* The agent's own steps for the change, folded away: the profile above is what to copy. */}
        {publication.content.text.trim() && <details className="pkr-steps">
          <summary><ChevronDown size={15} strokeWidth={2.2} aria-hidden="true" />How to make the change</summary>
          <MarkdownContent text={publication.content.text} />
        </details>}
      </div>
    </div>
    <footer className="pkr-foot">
      {error && <p role="alert" className="ds-problem">{error}</p>}
      {!error && publication.target?.url && <a className="pkr-open" href={publication.target.url} target="_blank" rel="noreferrer">
        Open your {platformName(publication.platform)} settings<ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" /></a>}
      <button type="button" className="pkr-done" disabled={busy} onClick={finish}>{busy ? "Marking…" : "Mark as done"}</button>
    </footer>
    {toast && <p key={toast.at} className="ds-notice pkr-toast" role="status"><Check size={16} strokeWidth={2.6} aria-hidden="true" />{toast.words}</p>}
  </div>;
}
