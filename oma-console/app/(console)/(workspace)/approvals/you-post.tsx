/**
 * The steps for a draft the owner posts from their own account, once it is approved: open the thread, copy the text,
 * post it there, then tell OMA ("I posted it", with the link when they have it) or skip it with a reason. OMA never
 * posts it.
 */

"use client";

import { useId, useState } from "react";
import { ArrowUpRight, Check, Copy } from "lucide-react";

import { goesOutAt } from "@/lib/campaign-overview";
import { draftShape } from "@/lib/draft-identity";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";

/** The two reasons to skip, as the learn step reads them. */
export const skipReasons = ["Skip: not a good fit", "Skip: no time"] as const;

/** "Post it by 2:30 PM today", or, once that passed, that it is late. */
export function postByLine(item: CampaignPublication, now: number | null) {
  const by = item.postBy ? Date.parse(item.postBy) : NaN;
  if (now === null || !Number.isFinite(by)) return "";
  if (by <= now) return "It’s late: the thread may have gone cold. Post it anyway, or skip it.";
  return `Post it ${goesOutAt(new Date(by), new Date(now))} at the latest, while the thread is still active.`;
}

/** What the first step opens: the thread a reply answers, or the platform for a post. */
function where(item: CampaignPublication) {
  const name = platformName(item.platform);
  if (item.target?.url) return { url: item.target.url, label: draftShape(item) === "reply" || item.answers ? "Open the thread" : `Open ${name}` };
  return { url: "", label: "" };
}

export function YouPost({ item, text, busy, dirty, now, run }: {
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
  const [copied, setCopied] = useState(false);
  const [telling, setTelling] = useState(false);
  const [link, setLink] = useState("");
  const open = where(item);
  const group = item.platform === "facebook" && item.target?.community;
  const late = postByLine(item, now);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return <div className="yp" aria-label="Post it yourself">
    {late && <p className="ap-note" data-tone={late.startsWith("It’s late") ? "late" : undefined}>{late}</p>}
    <ol className="yp-steps">
      <li>{open.url
        ? <a className="cb wh q-cush" href={open.url} target="_blank" rel="noreferrer">{open.label}<ArrowUpRight size={15} aria-hidden="true" /></a>
        : <span>Go back to the post you pasted.</span>}
        {group && <span className="yp-tip">Join the group first if you aren’t a member.</span>}</li>
      <li><button type="button" className="cb wh q-cush" onClick={copy} disabled={!text.trim()}>
        {copied ? <Check size={15} strokeWidth={2.8} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        {copied ? "Copied" : "Copy the text"}</button>
        <span className="yp-tip">Paste it as your {draftShape(item) === "post" ? "post" : "reply"} and post it from your account.</span></li>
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
