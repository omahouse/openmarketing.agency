/**
 * The card a post is drawn as wherever it waits for the owner: the Approvals board, a campaign's page and the chat.
 * Its head says where it goes and its campaign, with an icon that opens it in full; then the post the way its platform
 * shows it, and a foot with when it goes out and the place's own buttons. A long post stops at the card's full height
 * under "See more", which opens it too. Each place passes its actions in, so this module loads no server code.
 */

"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ArrowRight, BadgeCheck, CircleAlert, Clock } from "lucide-react";

import { BrandMarks } from "@/components/brand-mark";
import { NativePreview, PlatformMark } from "@/components/native-preview";
import { OmaIcon } from "@/components/oma-icons";
import { campaignTone } from "@/lib/campaign-tone";
import { firstComment, threadBreak } from "@/lib/draft-identity";
import type { CampaignPublication } from "@/lib/server/agent-publications";

export type PostCardState = "approval" | "blocked" | "ready" | "linked";

/** The first sentence of OMA's reason, for the note under the post. */
const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();

/** What a draft's card shows: a thread's first post only, or a post with its first comment, and the note under it. */
export function postPreview(item: CampaignPublication) {
  if (firstComment(item)) return { shown: item, note: item.rationale ? firstSentence(item.rationale) : "" };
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
  when, buttons, error, live }: {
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
  /** "1 of 3" with arrows, where the card is the top of a stack. */
  pager?: ReactNode;
  selected?: boolean;
  /** Opens it in full, from the icon in its head or a click on the card; none leaves it a plain card. */
  onOpen?: () => void;
  body: ReactNode;
  note?: ReactNode;
  /** Lines under the note, such as an answer form or a hint. */
  extra?: ReactNode;
  when?: string;
  buttons?: ReactNode;
  error?: string;
  /** Announce changes, as a card does while it is approved. */
  live?: boolean;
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
      data-static={onOpen ? undefined : ""} onClick={onOpen && open} onKeyDown={onOpen && open} aria-live={live ? "polite" : undefined}
      aria-label={label}>
      <header className="apx-meta">
        {mark}
        <strong>{name}</strong>
        {campaign && <i className="apx-dot" data-tint={campaignTone(campaign)} aria-hidden="true" />}
        <span className="apx-where">{where ?? campaign?.name ?? ""}</span>
        {status && <span className="apx-status" data-state={statusState ?? state}><i aria-hidden="true" />{status}</span>}
        {/* Together, so where the head is too narrow for one row they take the next one as a pair. */}
        {(pager || onOpen) && <span className="apx-end">
          {pager}
          {onOpen && <button type="button" className="apx-expand" aria-label="Open in full" title="Open in full" onClick={onOpen}>
            <OmaIcon name="expand" size={15} /></button>}
        </span>}
      </header>
      <div className="apx-rule" aria-hidden="true" />
      <BrandMarks campaign={campaign?.id}>{body}</BrandMarks>
      {note}
      {extra}
      <footer className="apx-foot">
        {when && <><Clock size={13} strokeWidth={1.8} aria-hidden="true" /><span suppressHydrationWarning>{when}</span></>}
        <span className="apx-buttons">{buttons}</span>
      </footer>
      {error && <p role="alert" className="ds-problem">{error}</p>}
    </article>
  );
}

/** The most of a post a card shows, in pixels: with its head and foot the card is then 580 high, and no more. */
const postRoom = 481;
/** What the note under a post takes, so a card with one stays within the same height. */
const noteRoom = 58;

/** Whether a post this high is cut on its card. One that would hide less than 40 pixels is shown whole instead. */
export const cutsOnCard = (height: number, room = postRoom) => height > room + 40;

/**
 * A post's own preview inside the card, flush and a size down. On a card that opens, a long post stops at the card's
 * full height and fades out under "See more"; where it can't open, as in the chat, it is drawn whole.
 */
export function PostBody({ item, onOpen, noted }: {
  item: CampaignPublication;
  onOpen?: () => void;
  /** A note sits under it, so it has less room. */
  noted?: boolean;
}) {
  const post = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const opens = Boolean(onOpen);
  const room = noted ? postRoom - noteRoom : postRoom;
  // Its height settles as its pictures and videos load, so it is measured again whenever it changes.
  useEffect(() => {
    const box = post.current;
    if (!box || !opens) return;
    const measure = () => setCut(cutsOnCard(box.offsetHeight, room));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [opens, room]);
  return <div className="apx-preview" data-opens={opens || undefined} data-cut={cut || undefined}
    style={opens ? { "--apx-room": `${room}px` } as CSSProperties : undefined}>
    <div className="apx-post"><div ref={post}><NativePreview item={item} tile /></div></div>
    {cut && <div className="apx-cut"><button type="button" className="apx-more" onClick={onOpen}>
      See more<ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" /></button></div>}
  </div>;
}

export { PlatformMark };
