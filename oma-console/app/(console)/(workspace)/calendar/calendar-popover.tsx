/**
 * The card's popover on the week board: what the publication is, when it goes, a preview of its words, and what the
 * owner can do from here. It keeps every action of the side panel it replaces: move the release time, review it in
 * Approvals, undo an approval, skip a draft or cancel a post, retry a blocked delivery now or at a time (Resolve
 * blocker, Save changes) or drop it, and view it live. It can also hand the publication to the chat beside the page.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type CSSProperties } from "react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { useAskOma } from "@/components/ask-oma";
import { OmaIcon } from "@/components/oma-icons";
import { PublicationNote } from "@/components/publication-note";
import { SkipDraft } from "@/components/skip-draft";
import { approvalPath } from "@/lib/console-links";
import { sentListing } from "@/lib/publication-labels";
import { deliveryLabels, deliveryStatus, type DeliveryState } from "@/lib/delivery-state";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import { remadeLine } from "@/lib/skip-reasons";
import { personPosts, youPostApproved, youPostNote, youPostStatus } from "@/lib/you-post";
import { blockedFields } from "../approvals/blocked-delivery";
import { canDelete, DeletePublication } from "../approvals/delete-publication";
import { canUnapprove } from "../approvals/queue";
import { UndoApproval } from "../approvals/undo-approval";
import { boardStatus, destinationLabel, headline, platformName, platformTile, type CampaignLook } from "./calendar-board";
import { CalendarSchedule, localInput, WhenField } from "./calendar-schedule";

export type CalendarFormats = {
  /** "9:45 AM" */
  time: Intl.DateTimeFormat;
  /** "Mon" */
  weekday: Intl.DateTimeFormat;
  /** "Mar 7" */
  monthDay: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
};

const statusWords: Record<CalendarPublication["status"], string> = {
  draft: "Planning", pending_approval: "Needs approval", approved: "Approved", publishing: "Publishing",
  published: "Published", failed: "Blocked",
};
/** Its status in a word or two. One the owner posts is never "Approved" to go out on its own: "You post it". An
 * approved one says where its delivery stands: Queued, Held, Going out or Blocked. A directory listing OMA sent is only
 * sent until a check finds it live. */
export const statusLabel = (item: CalendarPublication) => (personPosts(item) && youPostStatus(item.status))
  || (sentListing(item) && "Sent · in review")
  || (item.deliveryState ? deliveryLabels[item.deliveryState as DeliveryState] : statusWords[item.status]);

/** "Mar 7, Mon · 9:45 AM", the field's way. */
const fieldWhen = (at: Date, formats: CalendarFormats) =>
  `${formats.monthDay.format(at)}, ${formats.weekday.format(at)} · ${formats.time.format(at)}`;
/** "Wed, Mar 9 · 9:00 AM", the way "What OMA knows" says it. */
const knownWhen = (at: Date, formats: CalendarFormats) =>
  `${formats.weekday.format(at)}, ${formats.monthDay.format(at)} · ${formats.time.format(at)}`;

export function CalendarPopover({ item, look, zone, formats, anchor, onClose }: {
  item: CalendarPublication; look?: CampaignLook; zone: string; formats: CalendarFormats;
  /** The card it opened from, in the viewport: the popover sits beside it. */
  anchor: DOMRect | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const ask = useAskOma();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const scheduleForm = useId();
  const [problem, setProblem] = useState("");
  const [changed, setChanged] = useState(false);
  const [menu, setMenu] = useState(false);
  const [unblock, setUnblock] = useState("");
  const [place, setPlace] = useState<{ left: number; top: number; side?: "left" | "right"; pointer?: number }>();
  const status = boardStatus(item);
  const person = personPosts(item);
  const when = item.at ? new Date(item.at) : null;
  const delivery = item.deliveryState && !person ? deliveryStatus({ state: item.deliveryState as DeliveryState, at: item.scheduledAt,
    wait: item.platformWait, step: item.personStep, error: item.blockedReason }, (at) => formats.full.format(at)) : null;
  // A draft has no destination yet, so it can't be cancelled from here.
  const cancellable = item.status === "draft" ? null
    : { id: item.id, revision: item.revision, status: item.status, deliveryState: item.deliveryState as DeliveryState | undefined };
  const done = () => { onClose(); router.refresh(); };
  // A blocked delivery tries again now ("Resolve blocker"), at the time in its field ("Save changes"), or is dropped,
  // with the same fields Approvals sends.
  const [retryAt, setRetryAt] = useState(() => item.scheduledAt ? localInput(new Date(item.scheduledAt)) : "");
  const [retrying, startRetry] = useTransition();
  function sendBlocked(operation: "retry" | "drop", scheduledAt?: string) {
    if (!item.blocked) return;
    const form = new FormData();
    for (const [key, entry] of Object.entries(blockedFields(item.revision, item.blocked, operation, scheduledAt))) form.set(key, entry);
    setProblem("");
    startRetry(async () => {
      const outcome = await updateCampaignPublicationAction(item.campaignId, item.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return setProblem(outcome.error);
      done();
    });
  }
  const about = () => `About the ${boardStatus(item) === "blocker" ? "blocked " : ""}${destinationLabel(item)} “${headline(item)}” in ${item.campaignName} (${item.planned ? "planned post" : "publication"} ${item.id}): `;

  // Beside the card, on whichever side has room, a little above it as the design sets it, never off the screen, and
  // with its pointer on the card.
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const gap = 12;
    if (!anchor) return setPlace({ left: (window.innerWidth - box.width) / 2, top: Math.max(12, (window.innerHeight - box.height) / 2) });
    const right = anchor.right + gap + box.width <= window.innerWidth - 12;
    const left = right ? anchor.right + gap : Math.max(12, anchor.left - gap - box.width);
    const top = Math.min(Math.max(12, anchor.top - 66), Math.max(12, window.innerHeight - box.height - 12));
    const pointer = Math.min(Math.max(20, anchor.top + Math.min(anchor.height, 106) / 2 - top), box.height - 20);
    setPlace({ left, top, side: right ? "right" : "left", pointer });
  }, [anchor]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const press = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // Its own card toggles it, and the dialogs it opens (skip, confirm) sit outside it.
      if (ref.current?.contains(target) || target?.closest?.("[data-cal-card], [role='dialog'], [role='alertdialog']")) return;
      onClose();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    ref.current?.focus({ preventScroll: true });
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press); };
  }, [onClose]);

  const editable = item.scheduleEditable && !person;
  const posted = item.basis === "published";
  const whenText = person ? posted ? `You posted it${when ? ` · ${fieldWhen(when, formats)}` : ""}`
    : `You post it${item.postBy ? ` · by ${fieldWhen(new Date(item.postBy), formats)}` : ""}`
    : when ? `${fieldWhen(when, formats)}${posted ? " · Posted" : ""}`
      : item.basis === "blocked" ? "When you try it again" : "As soon as it is approved";
  const account = item.account && !item.account.startsWith("@") && /^[\w.]+$/.test(item.account) ? `@${item.account}` : item.account;
  const sub = status === "planning" ? item.campaignName : [account, item.campaignName].filter(Boolean).join(" · ");
  const more = [
    ask && <button key="ask" type="button" role="menuitem" onClick={() => { ask({ label: headline(item), prefix: about() }); onClose(); }}>
      Ask OMA about this</button>,
    item.status !== "draft" && <Link key="open" href={approvalPath(item.campaignId, item.id)} role="menuitem">Open in Approvals</Link>,
    canUnapprove({ status: item.status, human: item.approvalSource === "human", delivery: item.delivery, deliveryState: item.deliveryState as DeliveryState | undefined })
      && <UndoApproval key="undo" campaignId={item.campaignId} id={item.id} revision={item.revision} scheduleVersion={item.scheduleVersion}
        className="cal-menu-item" onDone={onClose} />,
    item.status === "pending_approval" ? <SkipDraft key="skip" draft={{ id: item.id, revision: item.revision, platform: item.platform,
      media: item.mediaCount, remade: Boolean(item.remadeAfter) }} className="cal-menu-item"
      send={(form) => updateCampaignPublicationAction(item.campaignId, item.id, {}, form)} onDone={done} />
      : cancellable && canDelete(cancellable) && <DeletePublication key="delete" campaignId={item.campaignId} publication={cancellable}
        className="cal-menu-item" onDone={done} onError={setProblem} />,
    item.blocked && <button key="drop" type="button" role="menuitem" disabled={retrying} onClick={() => {
      if (window.confirm("Drop this delivery? It won’t go out, and the campaign can fill its place.")) sendBlocked("drop");
    }}>Drop it</button>,
    item.url && status !== "published" && <a key="live" href={item.url} target="_blank" rel="noreferrer" role="menuitem">View live ↗</a>,
  ].filter(Boolean);
  const reason = item.blockedReason || item.error;
  // The delivery's line repeats the reason ahead of what to do about it.
  const detail = delivery?.detail && reason && delivery.detail.startsWith(reason) ? delivery.detail.slice(reason.length).trim() : delivery?.detail;

  return <div ref={ref} className="cal-pop" role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}
    data-status={status} data-placed={place ? "" : undefined} data-side={place?.side}
    style={place && { left: place.left, top: place.top, "--pointer": place.pointer === undefined ? undefined : `${place.pointer}px` } as CSSProperties}>
    {place?.side && <span className="cal-pop-pointer" aria-hidden="true" />}
    <div className="cal-pop-top">
      <span className="cal-tag" data-tint={look?.tone} data-plain={status === "planning" || undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        {status !== "planning" && <img src={platformTile(item)} alt="" width={14} height={14} />}
        <i aria-hidden="true" />
        <b>{status === "planning" ? item.campaignName : look?.word ?? item.campaignName}</b>
      </span>
      <span className="cal-pop-status" data-status={status}>
        {/* eslint-disable-next-line @next/next/no-img-element -- the planning dot is a small picture from public/ */}
        {status === "planning" ? <img src="/design-system/calendar/planning-dot.webp" alt="" width={8} height={8} /> : <i aria-hidden="true" />}
        {status === "blocker" ? "Blocked" : delivery?.label ?? statusLabel(item)}
      </span>
      <span className="cal-pop-spacer" />
      {more.length > 0 && <span className="cal-menu">
        <button type="button" className="cal-icon-btn" aria-label="More" aria-haspopup="menu" aria-expanded={menu}
          onClick={() => setMenu((shown) => !shown)}><OmaIcon name="more" /></button>
        {/* Always in the page, hidden while closed, so its buttons and their dialogs keep their state. */}
        <span className="cal-menu-list" role="menu" hidden={!menu}>{more}</span>
      </span>}
      <button type="button" className="cal-icon-btn" aria-label="Close" onClick={onClose}><OmaIcon name="close16" /></button>
    </div>
    <h2 id={titleId}>{status === "planning" ? destinationLabel(item) : headline(item)}</h2>
    <div className="cal-pop-details">
      {item.blocked ? <WhenField value={retryAt} onChange={setRetryAt} format={(at) => fieldWhen(at, formats)} disabled={retrying}
        label={`Try it again at (${zone})`} />
        : editable ? <CalendarSchedule key={`${item.id}:${item.scheduleVersion}`} publication={item} zone={zone} formId={scheduleForm}
        format={(at) => fieldWhen(at, formats)} onChange={setChanged} />
        : <p className="cal-field"><OmaIcon name="calendar16" /><span>{whenText}</span></p>}
      <div className="cal-pop-where">
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={platformTile(item)} alt="" width={16} height={16} />
        <span><strong>{destinationLabel(item)}</strong>{sub && <small>{sub}</small>}</span>
      </div>
    </div>

    {status === "blocker" && <>
      {reason && <div className="cal-pop-waiting">
        <b>WAITING ON</b>
        <strong>{reason}</strong>
        {detail && <p>{detail}</p>}
      </div>}
      {ask && <form className="cal-pop-ask" onSubmit={(event) => {
        event.preventDefault();
        ask({ label: headline(item), text: unblock.trim(), prefix: about() });
        setUnblock("");
        onClose();
      }}>
        <input aria-label="How should OMA unblock this?" placeholder="How should OMA unblock this?" value={unblock}
          onChange={(event) => setUnblock(event.target.value)} />
        <button type="submit" aria-label="Ask OMA"><OmaIcon name="arrowUp" /></button>
      </form>}
    </>}

    {status === "planning" && <div className="cal-pop-knows">
      <b>WHAT OMA KNOWS</b>
      <p><span>Campaign</span><strong>{item.campaignName}</strong></p>
      <p><span>Platform</span><strong>{destinationLabel(item)}</strong></p>
      <p><span>Goes live</span><strong>{when ? knownWhen(when, formats) : "Once it is approved"}</strong></p>
      <p data-unknown={!item.title || undefined}><span>Topic</span><strong>{item.title || "Planning"}</strong></p>
    </div>}

    {item.excerpt && status !== "blocker" && status !== "planning" && <div className="cal-pop-preview">
      <div className="cal-pop-author">
        <span aria-hidden="true">{(item.account || item.campaignName || "O").replace(/^@/, "")[0]?.toUpperCase()}</span>
        <span><strong>{item.account || item.campaignName}</strong>
          <small>{item.platform ? platformName(item.platform) : destinationLabel(item)}{when && ` · ${formats.weekday.format(when)} ${formats.time.format(when)}`}</small></span>
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={platformTile(item)} alt="" width={14} height={14} />
      </div>
      <p>{item.excerpt}{item.excerpt.length >= 280 && "…"}</p>
      {item.mediaCount > 0 && <small>{item.mediaCount} media file{item.mediaCount === 1 ? "" : "s"}</small>}
    </div>}

    <PublicationNote note={item.note} className="cal-pop-note" />
    {item.status === "pending_approval" && item.remadeAfter && <p className="cal-pop-note">{remadeLine(item.remadeAfter)}</p>}
    {delivery?.detail && status !== "blocker" && <p className="cal-pop-note">{delivery.detail}</p>}
    {item.error && status !== "blocker" && <p className="ds-problem">{item.error}</p>}
    {person && item.status === "pending_approval" && <p className="cal-pop-note">{youPostNote}</p>}
    {person && item.status === "approved" && <p className="cal-pop-note">{youPostApproved}</p>}
    {item.approvalSource && <p className="cal-pop-note">{item.approvalSource === "human" ? "Approved by a person" : "Approved automatically"}</p>}

    {(item.blocked || editable || item.status === "pending_approval" || (person && item.status === "approved") || item.url) && <div className="cal-pop-actions">
      {item.blocked ? <>
        <button type="button" className="cal-btn" disabled={retrying || !retryAt} onClick={() => {
          const date = new Date(retryAt);
          if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) return setProblem("Choose a future date and time.");
          sendBlocked("retry", date.toISOString());
        }}>Save changes</button>
        <button type="button" className="cal-btn" data-tone="ink" disabled={retrying} title="Try it again now"
          onClick={() => sendBlocked("retry")}><OmaIcon name="check14" />{retrying ? "Working…" : "Resolve blocker"}</button>
      </>
        // Unchanged, "Save changes" has nothing to save, so it just closes the popover.
        : editable && <button type={changed ? "submit" : "button"} form={changed ? scheduleForm : undefined} className="cal-btn"
          onClick={changed ? undefined : onClose}>Save changes</button>}
      {item.status === "pending_approval" && <Link className="cal-btn" data-tone="ink" href={approvalPath(item.campaignId, item.id)}>
        <OmaIcon name="check14" />Review and approve</Link>}
      {person && item.status === "approved" && <Link className="cal-btn" data-tone="ink" href={approvalPath(item.campaignId, item.id)}>Post it yourself</Link>}
      {status === "published" && item.url && <a className="cal-btn" data-tone="ink" href={item.url} target="_blank" rel="noreferrer">
        {sentListing(item) ? "See what OMA sent" : "View post"} ↗</a>}
    </div>}
    {problem && <p role="alert" className="ds-problem">{problem}</p>}
  </div>;
}
