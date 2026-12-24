/**
 * The Replies tab: each comment with OMA's answer under it, as a row with Edit and Approve; a post with many replies
 * waiting folds them into one row that names it; and the reply drawer, which shows the post, the comment, OMA's reply
 * to correct, and why OMA answered that way.
 */

"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { BookOpen, Heart, Sparkles } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { PlatformMark, characterBudget } from "@/components/native-preview";
import { canEditCopy } from "@/components/publication-editor";
import { SkipDraft } from "@/components/skip-draft";
import { useNow } from "@/components/use-now";
import { draftPlace, personName } from "@/lib/draft-identity";
import { remadeLine } from "@/lib/skip-reasons";
import { platformName } from "@/lib/publication-labels";

import { useCardApprove } from "./post-card";
import { approvedLine, approvesOnCard, spelledWait, type Row } from "./queue";

const numbers = new Intl.NumberFormat("en");
type Draft = Extract<Row, { type: "draft" }>;

/** "12m", "3h", "2d": how long ago, as a row says it. */
function ago(at: string | null | undefined, now: number) {
  const time = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(time)) return "";
  const minutes = Math.max(1, Math.floor((now - time) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** Who wrote the comment, as the platform names them. */
const whoOf = (row: Draft) => {
  const { platform, target } = row.entry.publication;
  return (target && personName(platform, target)) || "Someone";
};

/** Where the comment sits, as the row says it: on “Day or evening?”, or in r/selfhosted for a reply to a post there. */
const onWhat = (row: Draft) => {
  const item = row.entry.publication;
  const post = item.target?.parent?.title || item.target?.title || item.target?.parent?.text.split("\n")[0];
  if (post) return `on “${post}”`;
  const place = draftPlace(item);
  return place && place !== platformName(item.platform) ? `in ${place}` : "";
};

function Avatar({ name, src, size = 32 }: { name: string; src?: string | null; size?: number }) {
  const letter = name.replace(/^(u\/|@)/, "").trim().charAt(0).toUpperCase() || "?";
  return <span className="apx-avatar" style={{ width: size, height: size }} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element -- the commenter's picture from their platform */}
    {src ? <img src={src} alt="" /> : letter}
  </span>;
}

export function ReplyRow({ row, now, selected, onOpen, onDone }: {
  row: Draft; now: number | null; selected: boolean; onOpen: () => void; onDone: (message: string) => void;
}) {
  const item = row.entry.publication;
  const { approve, busy, error } = useCardApprove(row, onDone);
  const direct = now !== null && approvesOnCard(item, now) && !characterBudget(item)?.over;
  // Opened by its own link after it went out, or approved and waiting for the owner to post it: nothing to approve here.
  const waiting = item.status === "pending_approval" && !row.linked;
  const name = whoOf(row);
  const on = onWhat(row);
  const when = now === null ? "" : ago(item.target?.postedAt ?? item.createdAt, now);
  return (
    <article className="apx-reply" data-selected={selected || undefined}>
      <Avatar name={name} src={item.target?.avatar} />
      <div className="apx-reply-body">
        <p className="apx-reply-meta"><PlatformMark platform={item.platform} size={14} /><strong>{name}</strong>
          <span suppressHydrationWarning>{[on, when].filter(Boolean).join(" · ")}</span></p>
        {item.target?.text && <p className="apx-reply-comment">{item.target.text}</p>}
        <p className="apx-reply-oma"><b>OMA</b><span>{item.content.text}</span></p>
      </div>
      <div className="apx-reply-acts">
        <span className="apx-buttons">
          {waiting ? <>
            <button type="button" className="apx-soft" onClick={onOpen}>Edit</button>
            {direct ? <button type="button" className="apx-ink" disabled={busy} onClick={approve}>{busy ? "Approving…" : "Approve"}</button>
              : <button type="button" className="apx-ink" onClick={onOpen}>Approve</button>}
          </> : <button type="button" className="apx-soft" onClick={onOpen}>Open</button>}
        </span>
      </div>
      {error && <p role="alert" className="ds-problem">{error}</p>}
    </article>
  );
}

/** A post with many replies waiting: its title, how many, a few of the people, and Show or Hide. */
export function ReplyPost({ title, platform, rows, open, onToggle }: {
  title: string; platform: string; rows: Draft[]; open: boolean; onToggle: () => void;
}) {
  const people = rows.slice(0, 3).map(whoOf);
  return (
    <div className="apx-busy" data-open={open || undefined}>
      <span className="apx-busy-thumb" aria-hidden="true" />
      <div className="apx-busy-text">
        <p><PlatformMark platform={platform} size={14} /><strong>{title}</strong></p>
        <small>{rows.length} replies waiting</small>
      </div>
      <span className="apx-busy-people" aria-hidden="true">
        {people.map((name, index) => <Avatar key={index} name={name} size={22} />)}
        {rows.length > 3 && <span className="apx-avatar apx-more" style={{ width: 22, height: 22 }}>{rows.length - 3}</span>}
      </span>
      <button type="button" className="apx-soft" aria-expanded={open} onClick={onToggle}>{open ? "Hide" : `Show ${rows.length}`}</button>
    </div>
  );
}

/**
 * A reply open in the drawer: the post, the comment, OMA's reply to correct right there, and why OMA answered that
 * way. Skip and Approve reply at the bottom.
 */
export function ReplyReview({ row, chat, onDone, onClose, onFull }: {
  row: Draft; onDone: (message: string) => void; onClose: () => void;
  /** The button that opens a chat about it, where the page has a chat. */
  chat?: ReactNode;
  /** Opens its full review instead: asking the team for changes, its checks, its time. */
  onFull: () => void;
}) {
  const { campaignId, publication: item } = row.entry;
  const field = useId();
  const [text, setText] = useState(item.content.text);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const now = useNow() ?? 0;
  const target = item.target;
  const parent = target?.parent;
  const budget = characterBudget({ ...item, content: { ...item.content, text } });
  const editable = canEditCopy(item);
  const dirty = text !== item.content.text;
  const name = whoOf(row);
  const comments = parent?.stats?.comments;
  const likes = target?.stats?.score;

  function approve() {
    const form = new FormData();
    for (const [key, value] of Object.entries({ operation: dirty ? "edit-approve" : "approve", revision: String(item.revision),
      schedule_version: String(item.scheduleVersion), status: item.status, ...(dirty && { text }) })) form.set(key, value);
    setError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, item.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) return setError(outcome.error);
      onDone(approvedLine(item, Date.now()));
    });
  }

  return (
    <div className="apx-rv">
      <header className="apx-drawer-head">
        <h2><PlatformMark platform={item.platform} size={18} />Reply to {name}</h2>
        <span className="apx-head-acts">{chat}
          <button type="button" className="apx-close" aria-label="Close" onClick={onClose}>×</button></span>
      </header>
      <div className="apx-rv-body">
        {(parent || target?.title) && <section>
          <h3>On the post</h3>
          <div className="apx-rv-post">
            <span className="apx-busy-thumb" aria-hidden="true" />
            <div>
              <strong>{parent?.title || target?.title || parent?.text.split("\n")[0]}</strong>
              <small suppressHydrationWarning>{[platformName(item.platform), now > 0 && parent?.postedAt && `${spelledWait(Date.parse(parent.postedAt), now)} ago`,
                typeof comments === "number" && `${numbers.format(comments)} comments`].filter(Boolean).join(" · ")}</small>
            </div>
          </div>
        </section>}
        {target?.text && <section>
          <h3>Comment</h3>
          <div className="apx-rv-comment">
            <Avatar name={name} src={target.avatar} />
            <div>
              <p className="apx-reply-meta"><strong>{name}</strong>
                <span suppressHydrationWarning>{target.postedAt && now > 0 ? ago(target.postedAt, now) : ""}</span></p>
              <p>{target.text}</p>
              {typeof likes === "number" && <small><Heart size={12} aria-hidden="true" />{numbers.format(likes)} {item.platform === "reddit" ? (likes === 1 ? "point" : "points") : likes === 1 ? "like" : "likes"}</small>}
            </div>
          </div>
        </section>}
        <section>
          <h3><label htmlFor={field}><Sparkles size={13} aria-hidden="true" />OMA’s reply</label></h3>
          <div className="apx-rv-reply">
            <textarea id={field} value={text} readOnly={!editable} rows={4} onChange={(event) => setText(event.target.value)} />
            {budget && <small data-over={budget.over || undefined}>{numbers.format(budget.used)} / {numbers.format(budget.limit)}</small>}
          </div>
          {item.rationale && <p className="apx-rv-why"><BookOpen size={13} aria-hidden="true" /><span>Why this reply: {item.rationale}</span></p>}
          {budget?.over && <p role="status" className="ds-problem">{platformName(item.platform)} allows {numbers.format(budget.limit)} characters and
            this is {numbers.format(budget.used)}. Edit it down before you approve it.</p>}
          {item.remadeAfter && <p className="apx-rv-why">{remadeLine(item.remadeAfter)}</p>}
          <button type="button" className="apx-text apx-rv-more" onClick={onFull}>See its checks or change its time</button>
        </section>
        {error && <p role="alert" className="ds-problem">{error}</p>}
      </div>
      <footer className="apx-drawer-foot">
        <SkipDraft className="apx-text" draft={{ id: item.id, revision: item.revision, platform: item.platform, media: item.content.media.length,
          remade: Boolean(item.remadeAfter) }} send={(form) => updateCampaignPublicationAction(campaignId, item.id, {}, form)} onDone={onDone} />
        {dirty && <button type="button" className="apx-soft" disabled={busy} onClick={() => setText(item.content.text)}>Undo changes</button>}
        <button type="button" className="apx-ink" disabled={busy || !text.trim() || Boolean(budget?.over) || (now > 0 && !approvesOnCard(item, now))}
          onClick={approve}>{busy ? "Approving…" : dirty ? "Save and approve" : "Approve reply"}</button>
      </footer>
    </div>
  );
}
