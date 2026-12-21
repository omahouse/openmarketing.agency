/** Lets an owner choose how much a campaign's agents publish without them, and syncs the change. */

"use client";

import { useActionState, useState } from "react";
import { saveCampaignModeAction } from "@/app/actions/workspace";
import { badgeChoices, BadgeOptions, badgeQuestion } from "@/components/badge-choice";
import type { CampaignConfiguration, CampaignMode } from "@/lib/server/agent-workspace";

const options: Record<CampaignMode, { label: string; description: string; short: string }> = {
  approve: { label: "Approve", description: "Agents draft posts, and you review each one before it’s queued.", short: "you review each post before it’s queued" },
  control: { label: "Control", description: "Only posts you approve run. Scheduled work is paused.", short: "only posts you approve run, and scheduled work is paused" },
  yolo: { label: "Yolo", description: "Runs and new drafts are approved automatically.", short: "new drafts are approved automatically" },
};

export function CampaignModeSettings({ campaignId, configuration, installed, running = false }: {
  campaignId: string;
  configuration: CampaignConfiguration;
  installed: boolean;
  /** A running campaign pauses briefly while a change syncs. */
  running?: boolean;
}) {
  const saved = configuration.mode ?? "approve";
  const savedReplies = configuration.replies ?? "approve";
  const savedCaptchas = configuration.captchas ?? "ask";
  // Only a campaign that lists on badge directories has this choice.
  const savedBadges = configuration.asksBadges ? configuration.badges ?? null : null;
  const [mode, setMode] = useState(saved);
  const [replies, setReplies] = useState(savedReplies);
  const [captchas, setCaptchas] = useState(savedCaptchas);
  const [badges, setBadges] = useState(savedBadges);
  const [editing, setEditing] = useState(false);
  const [result, action, pending] = useActionState(saveCampaignModeAction.bind(null, campaignId), {});
  const captchasChanged = captchas !== savedCaptchas;
  const badgesChanged = badges !== savedBadges;
  const changed = mode !== saved || (mode === "approve" && replies !== savedReplies) || captchasChanged || badgesChanged;
  const autoReplies = saved === "approve" && savedReplies === "auto";

  const summary = [
    saved === "approve" && (autoReplies ? "Replies go out without review" : "Replies wait for your review"),
    savedCaptchas === "skip" ? "CAPTCHAs OMA can’t clear wait until the other listings are done" : "CAPTCHAs come to you",
    savedBadges && `Directory badges: ${badgeChoices[savedBadges].label.toLowerCase()}`,
  ].filter(Boolean).join("  ·  ");

  return (
    <section className="set-section set-card" aria-labelledby="set-mode">
      <div className="set-card-top">
        <div className="set-head">
          <h2 id="set-mode" className="cmp-h2">Publishing</h2>
          <span>{editing ? "Choose how much OMA does before you check it." : `${options[saved].label}: ${options[saved].short}.`}</span>
        </div>
        <button type="button" className="set-soft" aria-expanded={editing} aria-controls="campaign-mode-form"
          onClick={() => { setEditing(!editing); setMode(saved); setReplies(savedReplies); setCaptchas(savedCaptchas); setBadges(savedBadges); }}>
          {editing ? "Close" : "Change"}
        </button>
      </div>
      {!editing && <p className="set-summary">{summary}</p>}
      {editing && <form action={action} className="set-form set-card-form" id="campaign-mode-form">
        <input type="hidden" name="revision" value={configuration.revision} />
        <input type="hidden" name="savedCaptchas" value={savedCaptchas} />
        {savedBadges && <input type="hidden" name="savedBadges" value={savedBadges} />}
        <fieldset className="set-modes" disabled={pending}>
          <legend className="sr-only">Mode</legend>
          {(Object.entries(options) as [CampaignMode, typeof options[CampaignMode]][]).map(([value, option]) => (
            <label key={value} className="set-mode" data-mode={value}>
              <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} />
              <span className="set-text">
                <strong>{option.label}{value === saved && <span className="set-current"> · Current</span>}</strong>
                <span>{option.description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <hr className="set-rule" />
        {mode === "approve" && <label className="set-check">
          <input type="checkbox" name="replies" value="auto" checked={replies === "auto"} disabled={pending}
            onChange={(event) => setReplies(event.target.checked ? "auto" : "approve")} />
          <span className="set-text">
            <strong>Send replies without review</strong>
            <span>Replies to comments, mentions and threads go out as soon as they’re written. Posts still wait for you.</span>
          </span>
        </label>}
        <label className="set-check">
          <input type="checkbox" name="captchas" value="ask" checked={captchas === "ask"} disabled={pending}
            onChange={(event) => setCaptchas(event.target.checked ? "ask" : "skip")} />
          <span className="set-text">
            <strong>Show me CAPTCHAs OMA can’t clear</strong>
            <span>OMA opens the tab in Approvals so you can clear it. Off: OMA waits until everything else is done, then asks once.</span>
          </span>
        </label>
        {configuration.asksBadges && <div className="set-badges">
          <strong>Directory badges</strong>
          <span>{badgeQuestion}</span>
          <BadgeOptions value={badges} onChange={setBadges} disabled={pending} />
        </div>}
        {mode === "yolo" && changed && <p className="cmp-warning">New drafts will publish without anyone reviewing them.</p>}
        {running && changed && <p className="set-fine" role="note">Saving briefly pauses the campaign. It resumes once the agents have synced.</p>}
        <div className="set-card-foot">
          <p className="set-fine" role="status">
            {result.error ? <span className="cmp-problem" role="alert">{result.error}</span>
              : pending ? "Saving and syncing…"
              : changed ? (mode !== saved ? `Switch from ${options[saved].label} to ${options[mode].label}.`
                : captchasChanged ? (captchas === "ask" ? "Show CAPTCHAs in Approvals." : "Leave CAPTCHAs for the end.")
                : badgesChanged && badges ? `Directory badges: ${badgeChoices[badges].label.toLowerCase()}.`
                : replies === "auto" ? "Send replies without review." : "Review each reply again.")
              : result.saved ? (installed ? "Mode synced." : "Mode saved for first start.") : ""}
          </p>
          <button type="submit" className="set-primary" disabled={pending || (!changed && !result.error)}>
            {pending ? "Saving…" : "Save mode"}
          </button>
        </div>
      </form>}
      {!editing && result.saved && !result.error && <p className="set-saved" role="status">{installed ? "Mode synced." : "Mode saved for first start."}</p>}
    </section>
  );
}
