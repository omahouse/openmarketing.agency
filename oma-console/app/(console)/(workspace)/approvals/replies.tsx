/**
 * The Replies tab: each comment with OMA's answer under it, as a row with Edit, which opens its edit page, and Approve;
 * a click on the row opens it in full. A post with many replies waiting folds them into one row that names it.
 */

"use client";

import Link from "next/link";
import type { KeyboardEvent, MouseEvent } from "react";

import { PlatformMark, characterBudget } from "@/components/native-preview";
import { OmaIcon } from "@/components/oma-icons";
import { canEditCopy } from "@/components/publication-editor";
import { draftEditorPath } from "@/lib/console-links";
import { draftPlace, personName } from "@/lib/draft-identity";
import { platformName } from "@/lib/publication-labels";

import { useCardApprove } from "./post-card";
import { approvesOnCard, type Row } from "./queue";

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
  function open(event: MouseEvent | KeyboardEvent) {
    if ((event.target as Element).closest("a, button")) return;
    if (event.type === "keydown" && (event as KeyboardEvent).key !== "Enter" && (event as KeyboardEvent).key !== " ") return;
    event.preventDefault();
    onOpen();
  }
  return (
    <article className="apx-reply" data-selected={selected || undefined} tabIndex={0} aria-label={`Reply to ${name}`} onClick={open} onKeyDown={open}>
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
            {canEditCopy(item) && <Link className="apx-soft" href={draftEditorPath(row.entry.campaignId, item.id, "approvals")}>Edit</Link>}
            {direct ? <button type="button" className="apx-ink" disabled={busy} onClick={approve}>{busy ? "Approving…" : "Approve"}</button>
              : <button type="button" className="apx-ink" onClick={onOpen}>Approve</button>}
          </> : <button type="button" className="apx-soft" onClick={onOpen}>Open</button>}
          <button type="button" className="apx-expand" aria-label="Open in full" title="Open in full" onClick={onOpen}>
            <OmaIcon name="expand" size={15} /></button>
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
