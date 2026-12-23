/**
 * The steps for a draft the owner posts from their own account, once it is approved: open the thread, copy the text,
 * post it there, then tell OMA ("I posted it", with the link when they have it) or skip it with a reason. OMA never
 * posts it.
 */

"use client";

import { useId, useState } from "react";
import { ArrowUpRight, Check, Copy, Download } from "lucide-react";

import { goesOutAt, wasDueAt } from "@/lib/campaign-overview";
import { draftShape, firstComment } from "@/lib/draft-identity";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import { profileChange } from "@/lib/you-post";

/** The two reasons to skip, as the learn step reads them. */
export const skipReasons = ["Skip: not a good fit", "Skip: no time"] as const;

/** A step with no post-by time is late a day after it could start: its release time or its approval, whichever is later. */
const STEP_GRACE_MS = 24 * 60 * 60 * 1000;

/** When an approved step with no post-by time is late, or NaN when it has no start yet. */
function stepDue(item: CampaignPublication) {
  const starts = [item.scheduledAt, item.approval?.approvedAt].map((at) => at ? Date.parse(at) : NaN).filter(Number.isFinite);
  return starts.length ? Math.max(...starts) + STEP_GRACE_MS : NaN;
}

/** "Post it by 2:30 PM today", or, once that passed, that it is late. A step with no post-by time (a profile change)
 * only says so once it is late. */
export function postByLine(item: CampaignPublication, now: number | null) {
  if (now === null) return "";
  const by = item.postBy ? Date.parse(item.postBy) : NaN;
  if (!Number.isFinite(by)) {
    const due = item.status === "approved" ? stepDue(item) : NaN;
    return Number.isFinite(due) && due <= now ? `It’s late: this was due ${wasDueAt(new Date(due), new Date(now))}. Do it now.` : "";
  }
  if (by <= now) return "It’s late: the thread may have gone cold. Post it anyway, or skip it.";
  return `Post it ${goesOutAt(new Date(by), new Date(now))} at the latest, while the thread is still active.`;
}

/** What the first step opens: the thread a reply answers, or the platform for a post. */
function where(item: CampaignPublication) {
  const name = platformName(item.platform);
  if (item.target?.url) return { url: item.target.url, label: draftShape(item) === "reply" || item.answers ? "Open the thread" : `Open ${name}` };
  return { url: "", label: "" };
}

type Steps = {
  item: CampaignPublication;
  /** The words as the card shows them now. */
  text: string;
  busy: boolean;
  /** The words were changed on the card and not saved yet. */
  dirty: boolean;
  now: number | null;
  run: (fields: Record<string, string>) => void;
};

/** The owner's steps once approved: a profile change, or a post or reply they send from their account. */
export function YouPost(props: Steps) {
  return profileChange(props.item) ? <ProfileSteps {...props} /> : <PostSteps {...props} />;
}

/** One field to copy into the profile's edit page. */
function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }
  return <li className="yp-field"><span><strong>{label}</strong> {value}</span>
    <button type="button" className="cb wh q-cush" onClick={copy}>
      {copied ? <Check size={15} strokeWidth={2.8} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      {copied ? "Copied" : `Copy ${label.toLowerCase()}`}</button></li>;
}

/** A profile change: open the edit page, copy each field, download each picture, then say it's done. */
function ProfileSteps({ item, busy, now, run }: Steps) {
  const name = platformName(item.platform);
  const pictures = item.content.media.filter((media) => media.url);
  const late = postByLine(item, now);
  return <div className="yp" aria-label="Update the profile yourself">
    {late && <p className="ap-note" data-tone="late">{late}</p>}
    <ol className="yp-steps">
      <li>{item.target?.url
        ? <a className="cb wh q-cush" href={item.target.url} target="_blank" rel="noreferrer">Open your {name} profile settings<ArrowUpRight size={15} aria-hidden="true" /></a>
        : <span>Open your {name} profile and choose Edit profile.</span>}</li>
      {(item.content.fields ?? []).length > 0 && <li><ul className="yp-fields">
        {(item.content.fields ?? []).map((field) => <CopyField key={field.label} label={field.label} value={field.value} />)}
      </ul></li>}
      {pictures.length > 0 && <li className="yp-pictures">{pictures.map((media) =>
        <a key={media.assetId} className="cb wh q-cush" href={media.url} download>
          <Download size={15} aria-hidden="true" />Download the {media.role === "banner" ? "header image" : media.role === "avatar" ? "profile picture" : "picture"}</a>)}</li>}
      <li><button type="button" className="cb pri q-cush" disabled={busy} onClick={() => run({ operation: "posted" })}>
        <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Saving…" : "I did it"}</button>
        <span className="yp-tip">OMA then checks your profile from the outside.</span></li>
    </ol>
  </div>;
}

function PostSteps({ item, text, busy, dirty, now, run }: {
  item: CampaignPublication;
  /** The words as the card shows them now. */
  text: string;
  busy: boolean;
  /** The words were changed on the card and not saved yet. */
  dirty: boolean;
  now: number | null;
  run: (fields: Record<string, string>) => void;
}) {
  const linkId = useId();
  const [copied, setCopied] = useState("");
  const [telling, setTelling] = useState(false);
  const [link, setLink] = useState("");
  const open = where(item);
  const group = item.platform === "facebook" && item.target?.community;
  const late = postByLine(item, now);
  // The first comment is copied on its own: it goes under the post, not in it.
  const own = firstComment({ platform: item.platform, kind: item.kind, content: { text } });

  async function copy(words: string) {
    try {
      await navigator.clipboard.writeText(words);
      setCopied(words);
      window.setTimeout(() => setCopied(""), 2500);
    } catch {
      setCopied("");
    }
  }
  const copyButton = (words: string, label: string) => <button type="button" className="cb wh q-cush" onClick={() => copy(words)}
    disabled={!words.trim()}>
    {copied && copied === words ? <Check size={15} strokeWidth={2.8} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
    {copied && copied === words ? "Copied" : label}</button>;

  return <div className="yp" aria-label="Post it yourself">
    {late && <p className="ap-note" data-tone={late.startsWith("It’s late") ? "late" : undefined}>{late}</p>}
    <ol className="yp-steps">
      <li>{open.url
        ? <a className="cb wh q-cush" href={open.url} target="_blank" rel="noreferrer">{open.label}<ArrowUpRight size={15} aria-hidden="true" /></a>
        : <span>Go back to the post you pasted.</span>}
        {group && <span className="yp-tip">Join the group first if you aren’t a member.</span>}</li>
      <li>{copyButton(own ? own.post.trim() : text, "Copy the text")}
        <span className="yp-tip">Paste it as your {draftShape(item) === "post" ? "post" : "reply"} and post it from your account.</span></li>
      {own && <li>{copyButton(own.comment.trim(), "Copy the first comment")}
        <span className="yp-tip">Add it as the first comment under your post.</span></li>}
      <li>{telling
        ? <form className="yp-link" onSubmit={(event) => { event.preventDefault(); run({ operation: "posted", ...(link.trim() && { url: link.trim() }) }); }}>
          <label htmlFor={linkId}>Link to your {draftShape(item) === "post" ? "post" : "reply"} (if you have it)</label>
          <input className="ds-input" id={linkId} type="url" inputMode="url" placeholder="https://" value={link} disabled={busy}
            onChange={(event) => setLink(event.target.value)} />
          <button type="submit" className="cb pri q-cush" disabled={busy}><Check size={16} strokeWidth={2.8} aria-hidden="true" />
            {busy ? "Saving…" : "Done"}</button>
          <button type="button" className="qb" disabled={busy} onClick={() => setTelling(false)}>Cancel</button>
          <span className="yp-tip">Without a link, OMA finds your post itself.</span>
        </form>
        : <button type="button" className="cb pri q-cush" disabled={busy || dirty} onClick={() => setTelling(true)}>
          <Check size={16} strokeWidth={2.8} aria-hidden="true" />I posted it</button>}
        {dirty && <span className="yp-tip">Save your changes first, so OMA keeps the words you post.</span>}</li>
    </ol>
    <div className="ap-acts">
      {skipReasons.map((reason) => <button key={reason} type="button" className="qb" disabled={busy} onClick={() => {
        if (window.confirm(`${reason}? It is removed, and OMA learns from the reason.`)) run({ operation: "delete", reason });
      }}>{reason}</button>)}
    </div>
  </div>;
}
