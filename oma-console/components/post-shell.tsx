/**
 * The card a post is drawn as wherever it waits for the owner: the Approvals board, a campaign's page and the chat.
 * Its head says where it goes, its campaign and its state; then the post the way its platform shows it, OMA's note
 * under it, and a foot with when it goes out and the place's own buttons. Each place passes its actions in, so this
 * module loads no server code.
 */

"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { BadgeCheck, CircleAlert, Clock, Play } from "lucide-react";

import { NativePreview, PlatformMark } from "@/components/native-preview";
import { cover, visuals } from "@/components/native/parts";
import { campaignTone } from "@/lib/campaign-tone";
import { threadBreak } from "@/lib/draft-identity";
import type { CampaignPublication } from "@/lib/server/agent-publications";

export type PostCardState = "approval" | "blocked" | "ready" | "linked";

/** The first sentence of OMA's reason, for the note under the post. */
const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();

/** What a draft's card shows: a thread's first post only, and the note under it. */
export function postPreview(item: CampaignPublication) {
  const parts = item.content.text.split(threadBreak);
  const shown = parts.length > 1 ? { ...item, content: { ...item.content, text: parts[0] } } : item;
  const note = parts.length > 1 ? `Thread of ${parts.length}. Only the first post is shown here.`
    : item.rationale ? firstSentence(item.rationale) : "";
  return { shown, note };
}

/** The note under a card's post: OMA's reason in grey, or what it waits on from the reviewer. */
export function PostNote({ tone, children }: { tone?: "wait"; children: ReactNode }) {
  return <p className="apx-note" data-tone={tone}>
    {tone === "wait" ? <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> : <BadgeCheck size={14} strokeWidth={1.8} aria-hidden="true" />}
    <span>{children}</span></p>;
}

export function PostShell({ state, label, mark, name, campaign, where, status, statusState, pager, selected, onOpen, body, note, extra,
  when, late, buttons, error, live, compact, tall }: {
  state: PostCardState;
  /** What a screen reader hears for the card. */
  label: string;
  mark: ReactNode;
  /** Its platform's name, or the agent a task waits with. */
  name: string;
  /** The campaign it belongs to: its colour dot and name. */
  campaign?: { id: string; name: string } | null;
  /** Shown instead of the campaign's name. */
  where?: string;
  status?: string;
  statusState?: string;
  /** "1 of 3" with arrows, where the card is one of a deck. */
  pager?: ReactNode;
  selected?: boolean;
  /** What a click on the card itself does; none leaves it a plain card. */
  onOpen?: () => void;
  body: ReactNode;
  note?: ReactNode;
  /** Lines under the note, such as an answer form or a hint. */
  extra?: ReactNode;
  when?: string;
  /** Its time passed while it waited: the time is shown in red. */
  late?: boolean;
  buttons?: ReactNode;
  error?: string;
  /** Announce changes, as a deck's card does while it is approved. */
  live?: boolean;
  /** The short form a campaign's Overview shows: tighter, with a glance of the post instead of its preview. */
  compact?: boolean;
  /** Its post is long or has pictures: where the board keeps cards short, it fades out and opens whole on a click. */
  tall?: boolean;
}) {
  function open(event: MouseEvent | KeyboardEvent) {
    if (!onOpen) return;
    if ((event.target as Element).closest("a, button, input, textarea, select, label, form, [role='dialog']")) return;
    if (event.type === "keydown" && (event as KeyboardEvent).key !== "Enter" && (event as KeyboardEvent).key !== " ") return;
    event.preventDefault();
    onOpen();
  }
  return (
    <article className="apx-card" data-state={state} data-selected={selected || undefined} tabIndex={onOpen ? 0 : undefined}
      data-static={onOpen ? undefined : ""} data-compact={compact || undefined} data-tall={tall || undefined} onClick={onOpen && open} onKeyDown={onOpen && open} aria-live={live ? "polite" : undefined}
      aria-label={label}>
      <header className="apx-meta">
        {mark}
        <strong>{name}</strong>
        {campaign && <i className="apx-dot" data-tint={campaignTone(campaign)} aria-hidden="true" />}
        <span className="apx-where">{where ?? campaign?.name ?? ""}</span>
        {status && <span className="apx-status" data-state={statusState ?? state}><i aria-hidden="true" />{status}</span>}
        {pager}
      </header>
      <div className="apx-rule" aria-hidden="true" />
      {body}
      {note}
      {extra}
      <footer className="apx-foot">
        {when && <><Clock size={13} strokeWidth={1.8} aria-hidden="true" /><span data-late={late || undefined} suppressHydrationWarning>{when}</span></>}
        <span className="apx-buttons">{buttons}</span>
      </footer>
      {error && <p role="alert" className="ds-problem">{error}</p>}
    </article>
  );
}

/** A post's own preview inside the card, flush and a size down. */
export function PostBody({ item }: { item: CampaignPublication }) {
  return <div className="apx-preview"><NativePreview item={item} tile /></div>;
}

/**
 * A post at a glance, for the compact card: its first picture (or a video's cover) as a thumbnail, then what it answers
 * and its words, cut to a few lines. The whole post is one click away, in its review.
 */
export function PostGlance({ item, context }: { item: CampaignPublication; context?: string }) {
  const first = visuals(item)[0];
  const thumb = first?.kind === "image" ? first.url : cover(item);
  const text = (item.content.title ? `${item.content.title}\n` : "") + item.content.text.split(threadBreak)[0];
  return (
    <div className="apx-glance">
      {first && <span className="apx-thumb" aria-hidden="true">
        {/* A small decorative copy of the post's own picture; its full size is in the review. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {thumb && <img src={thumb} alt="" referrerPolicy="no-referrer" />}
        {first.kind === "video" && <Play size={14} strokeWidth={2.4} />}
      </span>}
      <div>
        {context && <small>{context}</small>}
        <p>{text.trim()}</p>
      </div>
    </div>
  );
}

export { PlatformMark };
