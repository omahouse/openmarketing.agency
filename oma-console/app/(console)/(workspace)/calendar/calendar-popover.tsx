/**
 * One publication opened on the calendar: what it is, when it goes, a preview of its words and pictures, and what the
 * owner can do from here: move the release time, review it in Approvals, undo an approval, skip a draft or cancel a
 * post, retry a blocked delivery now or at a time (Resolve blocker, Save changes) or drop it, and view it live. It can
 * also hand the publication to the chat beside the page. A card on the board opens it in a popover of its own; a card
 * in the panel opens it in place.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { useAskOma } from "@/components/ask-oma";
import { OmaIcon } from "@/components/oma-icons";
import { PublicationNote } from "@/components/publication-note";
import { SkipDraft } from "@/components/skip-draft";
import { approvalPath } from "@/lib/console-links";
import { filmQuestion, filmWhen, isLaunchFilm } from "@/lib/launch-film";
import { asksAboutMail, mailTitle, mailWords } from "@/lib/directory-mail";
import { sentListing } from "@/lib/publication-labels";
import { deliveryLabels, deliveryStatus, type DeliveryState } from "@/lib/delivery-state";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import { remadeLine } from "@/lib/skip-reasons";
import { personPosts, youPostApproved, youPostNote, youPostStatus } from "@/lib/you-post";
import { blockedFields } from "../approvals/blocked-delivery";
import { MailLink, MailQuestion } from "../approvals/mail-question";
import { canDelete, DeletePublication } from "../approvals/delete-publication";
import { canUnapprove, plainWords } from "../approvals/queue";
import { UndoApproval } from "../approvals/undo-approval";
import { useBeside, useDismiss } from "./calendar-beside";
import { boardStatus, cardTile, cardTitle, destinationLabel, headline, platformName, type CampaignLook } from "./calendar-board";
import { CalendarSchedule, localInput, WhenField } from "./calendar-schedule";
import { placeLabel, PublicationPreview, slidesLabel, useSlides } from "./publication-preview";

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
  draft: "Being planned", pending_approval: "Needs approval", approved: "Approved", publishing: "Publishing",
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

/** Where a page of the owner's own site or an email shows, there is no network to name. */
const ownPlaces = new Set(["", "email", "listmonk", "wordpress", "ghost", "webflow"]);
/** "View on LinkedIn". */
function viewWords(item: CalendarPublication) {
  if (sentListing(item)) return "See what OMA sent";
  if (item.kind === "directory-listing") return "View listing";
  return ownPlaces.has(item.platform) ? "View post" : `View on ${platformName(item.platform)}`;
}

type Details = {
  item: CalendarPublication; look?: CampaignLook; zone: string; formats: CalendarFormats; titleId: string;
  /** Closes what holds it, once it is done with or handed to the chat. */
  onClose: () => void;
  /** In the panel: folds it back into its card, in place of closing. */
  onFold?: () => void;
};

export function PublicationDetails({ item, look, zone, formats, titleId, onClose, onFold }: Details) {
  const router = useRouter();
  const ask = useAskOma();
  const scheduleForm = useId();
  const [problem, setProblem] = useState("");
  // The version whose time has been changed in the field: once it is saved there is a new one, and nothing to save.
  const [changedOn, setChangedOn] = useState<number>();
  const changed = changedOn === item.scheduleVersion;
  const [menu, setMenu] = useState(false);
  const [unblock, setUnblock] = useState("");
  const status = boardStatus(item);
  const person = personPosts(item);
  // The launch film goes out whenever the owner says they like it, so it has no time to change.
  const film = item.status === "pending_approval" && isLaunchFilm(item);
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

  const editable = item.scheduleEditable && !person && !film;
  const posted = item.basis === "published";
  const previewed = Boolean(item.excerpt) && status !== "blocker" && status !== "planning";
  const slides = useSlides(previewed ? item : { ...item, mediaCount: 0 });
  const aboutMail = asksAboutMail(item.blocked) ? item.blocked : undefined;
  const whenText = person ? posted ? `You posted it${when ? ` · ${fieldWhen(when, formats)}` : ""}`
    : `You post it${item.postBy ? ` · by ${fieldWhen(new Date(item.postBy), formats)}` : ""}`
    : film ? filmWhen
    : when ? fieldWhen(when, formats)
      : item.basis === "blocked" ? aboutMail ? "When you answer" : "When you try it again" : "As soon as it is approved";
  const account = item.account && !item.account.startsWith("@") && /^[\w.]+$/.test(item.account) ? `@${item.account}` : item.account;
  const sub = [slidesLabel(slides), status !== "planning" && account].filter(Boolean).join(" · ");
  const more = [
    ask && <button key="ask" type="button" role="menuitem" onClick={() => { ask({ label: headline(item), prefix: about() }); onClose(); }}>
      Ask OMA about this</button>,
    item.status !== "draft" && <Link key="open" href={approvalPath(item.campaignId, item.id)} role="menuitem">Open in Approvals</Link>,
    canUnapprove({ status: item.status, human: item.approvalSource === "human", delivery: item.delivery, deliveryState: item.deliveryState as DeliveryState | undefined })
      && <UndoApproval key="undo" campaignId={item.campaignId} id={item.id} revision={item.revision} scheduleVersion={item.scheduleVersion}
        className="cal-menu-item" onDone={onClose} />,
    item.status === "pending_approval" ? <SkipDraft key="skip" draft={{ id: item.id, revision: item.revision, platform: item.platform,
      media: item.mediaCount, remade: Boolean(item.remadeAfter), film }} className="cal-menu-item"
      send={(form) => updateCampaignPublicationAction(item.campaignId, item.id, {}, form)} onDone={done} />
      : cancellable && canDelete(cancellable) && <DeletePublication key="delete" campaignId={item.campaignId} publication={cancellable}
        className="cal-menu-item" onDone={done} onError={setProblem} />,
    item.blocked && !aboutMail && <button key="drop" type="button" role="menuitem" disabled={retrying} onClick={() => {
      if (window.confirm("Drop this delivery? It won’t go out, and the campaign can fill its place.")) sendBlocked("drop");
    }}>Drop it</button>,
    item.url && status !== "published" && <a key="live" href={item.url} target="_blank" rel="noreferrer" role="menuitem">View live ↗</a>,
  ].filter(Boolean);
  const reason = item.blockedReason || item.error;
  // The delivery's line repeats the reason ahead of what to do about it.
  const detail = delivery?.detail && reason && delivery.detail.startsWith(reason) ? delivery.detail.slice(reason.length).trim() : delivery?.detail;

  return <>
    <div className="cal-pop-top">
      <span className="cal-tag" data-tint={look?.tone}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={cardTile(item, look)} alt="" width={14} height={14} />
        <i aria-hidden="true" /><b>{item.campaignName}</b>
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
      {onFold ? <button type="button" className="cal-icon-btn cal-fold" aria-label="Fold" onClick={onFold}><OmaIcon name="chevR" /></button>
        : <button type="button" className="cal-icon-btn" aria-label="Close" onClick={onClose}><OmaIcon name="close16" /></button>}
    </div>
    <h2 id={titleId}>{cardTitle(item, look)}</h2>
    <div className="cal-pop-details">
      {item.blocked && !aboutMail ? <WhenField value={retryAt} onChange={setRetryAt} format={(at) => fieldWhen(at, formats)} disabled={retrying}
        label={`Try it again at (${zone})`} />
        : editable ? <CalendarSchedule key={`${item.id}:${item.scheduleVersion}`} publication={item} zone={zone} formId={scheduleForm}
          format={(at) => fieldWhen(at, formats)} onChange={(differs) => setChangedOn(differs ? item.scheduleVersion : undefined)} />
        : <p className="cal-field"><OmaIcon name="calendar16" /><span>{whenText}</span></p>}
      <div className="cal-pop-where">
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={cardTile(item, look)} alt="" width={16} height={16} />
        <span><strong>{placeLabel(item, slides)}</strong>{sub && <small>{sub}</small>}</span>
      </div>
    </div>

    {status === "blocker" && <>
      {(aboutMail || reason) && <div className="cal-pop-waiting">
        <b>{aboutMail ? "WAITING ON YOU" : "WAITING ON"}</b>
        <strong>{aboutMail ? mailTitle(item.platform, aboutMail) : plainWords(reason)}</strong>
        {(aboutMail || detail) && <p>{aboutMail ? mailWords(aboutMail) : detail}</p>}
        {aboutMail?.mail && <p>From {aboutMail.mail.from}, {knownWhen(new Date(aboutMail.mail.receivedAt), formats)}</p>}
        {aboutMail && <MailLink blocked={aboutMail} inbox={item.account} />}
      </div>}
      {aboutMail && <MailQuestion compact campaignId={item.campaignId} id={item.id} revision={item.revision} blocked={aboutMail} onDone={done} />}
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
      <p data-unknown={!item.title || undefined}><span>Topic</span><strong>{item.title || "Being planned"}</strong></p>
    </div>}

    {previewed && <PublicationPreview item={item} look={look} slides={slides}
      when={when ? `${formats.weekday.format(when)} ${formats.time.format(when)}` : ""} />}

    <PublicationNote note={item.note} className="cal-pop-note" />
    {film && <p className="cal-pop-note">{filmQuestion}</p>}
    {item.status === "pending_approval" && item.remadeAfter && <p className="cal-pop-note">{remadeLine(item.remadeAfter)}</p>}
    {delivery?.detail && status !== "blocker" && <p className="cal-pop-note">{delivery.detail}</p>}
    {item.error && status !== "blocker" && <p className="ds-problem">{item.error}</p>}
    {person && item.status === "pending_approval" && <p className="cal-pop-note">{youPostNote}</p>}
    {person && item.status === "approved" && <p className="cal-pop-note">{youPostApproved}</p>}
    {item.approvalSource && <p className="cal-pop-note">{item.approvalSource === "human" ? "Approved by a person" : "Approved automatically"}</p>}

    {((item.blocked && !aboutMail) || editable || item.status === "pending_approval" || (person && item.status === "approved") || item.url) && <div className="cal-pop-actions">
      {item.blocked && !aboutMail ? <>
        <button type="button" className="cal-btn" disabled={retrying || !retryAt} onClick={() => {
          const date = new Date(retryAt);
          if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) return setProblem("Choose a future date and time.");
          sendBlocked("retry", date.toISOString());
        }}>Save changes</button>
        <button type="button" className="cal-btn" data-tone="ink" disabled={retrying} title="Try it again now"
          onClick={() => sendBlocked("retry")}><OmaIcon name="check14" />{retrying ? "Working…" : "Resolve blocker"}</button>
      </>
        // Unchanged, "Save changes" has nothing to save, so it just closes the card.
        : editable && <button type={changed ? "submit" : "button"} form={changed ? scheduleForm : undefined} className="cal-btn"
          onClick={changed ? undefined : onFold ?? onClose}>Save changes</button>}
      {item.status === "pending_approval" && <Link className="cal-btn" data-tone="ink" href={approvalPath(item.campaignId, item.id)}>
        <OmaIcon name="check14" />{film ? "Watch it and answer" : "Review and approve"}</Link>}
      {person && item.status === "approved" && <Link className="cal-btn" data-tone="ink" href={approvalPath(item.campaignId, item.id)}>Post it yourself</Link>}
      {status === "published" && item.url && <a className="cal-btn" href={item.url} target="_blank" rel="noreferrer">{viewWords(item)} ↗</a>}
    </div>}
    {problem && <p role="alert" className="ds-problem">{problem}</p>}
  </>;
}

/** A card's own popover, beside the card it opened from. */
export function CalendarPopover({ item, look, zone, formats, anchor, onClose }: Omit<Details, "titleId" | "onFold"> & {
  /** What the board names the card it opened from. */
  anchor: string | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useBeside(ref, anchor);
  useDismiss(ref, onClose);
  return <div ref={ref} className="cal-float cal-pop" role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1} data-status={boardStatus(item)}>
    <span className="cal-pointer" aria-hidden="true" />
    <div className="cal-pop-body">
      <PublicationDetails item={item} look={look} zone={zone} formats={formats} titleId={titleId} onClose={onClose} />
    </div>
  </div>;
}
