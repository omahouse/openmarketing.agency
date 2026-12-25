/**
 * One draft open in Approvals, as its platform will show it: why the agent wrote it, its words to click and correct
 * right on the card, a way to ask the agents for a new version, and Approve, which says when it goes out. A draft the
 * owner posts themselves shows, once approved, the steps to post it and "I posted it". A draft whose time passed while it
 * waited says so, since Approve then sends it at once, and offers a new time. A post its platform told OMA to wait on
 * comes back with what the platform said and the platform's reset time as its new time. A draft opened by its own link
 * that waits on nobody shows where it stands instead.
 */

"use client";

import { livePageEdit } from "@/lib/page-edit";
import Link from "next/link";
import { useId, useMemo, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { ArrowUpRight, Check, Pencil, RotateCcw } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { BrandMarks } from "@/components/brand-mark";
import { NativePreview, characterBudget, editsInPlace, titleBudget } from "@/components/native-preview";
import { SkipDraft } from "@/components/skip-draft";
import { remadeLine } from "@/lib/skip-reasons";
import { canEditCopy } from "@/components/publication-editor";
import { PostNote } from "@/components/post-shell";
import { PublicationNote } from "@/components/publication-note";
import { useNow } from "@/components/use-now";
import { goesOutAt, missedTime } from "@/lib/campaign-overview";
import { draftEditorPath } from "@/lib/console-links";
import { deliveryStatus } from "@/lib/delivery-state";
import { filmConnect, filmQuestion, filmSaveYes, filmYes, isLaunchFilm } from "@/lib/launch-film";
import { platformName, sentListing } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import { youPostConnectHref, youPostWhy, youPosted } from "@/lib/you-post";

import { keylessRoutes } from "./blockers";
import { canDelete, DeletePublication } from "./delete-publication";
import { directoryProgress } from "./directory-progress";
import { ListingSignIn } from "./listing-account";
import { approveLabel, approvedLine, canUnapprove, isSubmission, missedTimeLine, readyToPost, sameTimeAhead, scheduleExpired, type Entry } from "./queue";
import { UndoApproval } from "./undo-approval";
import { ConnectToApprove } from "@/components/connect-to-approve";
import { YouPost } from "./you-post";

const numbers = new Intl.NumberFormat("en");
const subscribe = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Where a draft that waits on nobody stands, in one sentence. */
function standing(item: CampaignPublication, now: number) {
  const name = platformName(item.platform);
  if (item.alreadyListed) return item.alreadyListed.message;
  if (item.skipped) return item.skipped.message;
  const progress = isSubmission(item) ? directoryProgress(item, name, now) : null;
  if (progress) return `${progress.label}. ${progress.explanation}`;
  const at = item.scheduledAt ? Date.parse(item.scheduledAt) : NaN;
  if (item.status === "published" && item.result?.postedByPerson) return youPosted(name);
  if (readyToPost(item)) return "Approved. It waits for you to post it from your account.";
  if (item.status === "published") return item.kind === "pull-request" ? "This change is ready on GitHub. Open it, check it and press “Merge pull request”." : `It went out on ${name}.`;
  // Queued, held until its time, going out, or blocked on the owner, as oma-agent reports it.
  if (item.deliveryState && item.delivery !== "person") {
    const { label, detail } = deliveryStatus({ state: item.deliveryState, at: item.scheduledAt, wait: item.platformWait,
      step: item.personStep?.reason, error: item.blockedReason }, (when) => goesOutAt(when, new Date(now)));
    return `${label}. ${detail}`;
  }
  if (item.status === "approved" && item.platformWait && Number.isFinite(at) && at > now)
    return `Approved. ${name} asked OMA to wait, so it tries again ${goesOutAt(new Date(at), new Date(now))}. ${item.platformWait.reason}`;
  if (item.status === "approved" && Number.isFinite(at) && at > now) {
    return `Approved. ${livePageEdit(item) ? "The page changes" : "It goes out"} ${goesOutAt(new Date(at), new Date(now))}.`;
  }
  if (item.status === "approved" || item.status === "publishing") return "Approved. The publisher is sending it.";
  if (item.status === "failed") return item.deliveryIssue?.error ?? "It didn’t go out.";
  return "";
}

function localInput(instant: Date) {
  return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The release time, with a way to change it in the reviewer's own time zone, to send it now, and the draft's other
 * quiet actions after them, such as Skip. */
function Timing({ item, busy, run, late = false, children }: {
  item: CampaignPublication; busy: boolean; run: (form: Record<string, string>, done: (message?: string) => void) => void;
  /** Its time passed while it waited for approval. Approve sends it now, so this offers a new time instead of Post now. */
  late?: boolean;
  children?: ReactNode;
}) {
  const zone = useSyncExternalStore(subscribe, browserZone, () => null);
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  const at = item.scheduledAt ? new Date(item.scheduledAt) : null;
  const shown = at && zone ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(at) : "";
  if (!at && !item.scheduleEditable && !item.canPostNow && !children) return null;
  return (
    <div className="ap-time">
      {editing ? <form onSubmit={(event) => {
        event.preventDefault();
        const date = new Date(value);
        if (!Number.isFinite(date.getTime()) || localInput(date) !== value) return setProblem("Choose a valid date and time.");
        setProblem("");
        run({ operation: "schedule", scheduled_at: date.toISOString() }, () => setEditing(false));
      }}>
        <label htmlFor={id}>Goes out (your time{zone ? `, ${zone}` : ""})</label>
        <input className="ds-input" id={id} type="datetime-local" value={value} required disabled={busy} onChange={(event) => setValue(event.target.value)} />
        <button type="submit" className="cb wh sm q-cush" disabled={busy}>Save time</button>
        <button type="button" className="qb" disabled={busy} onClick={() => { setEditing(false); setProblem(""); }}>Cancel</button>
      </form> : <>
        <span suppressHydrationWarning>{at ? <>{late ? "Was due" : livePageEdit(item) ? "Changes the page" : "Goes out"} <time dateTime={item.scheduledAt ?? undefined}>{shown || at.toISOString()}</time>{zone ? " your time" : " UTC"}</>
          : "Goes out as soon as you approve it."}</span>
        {item.scheduleEditable && <button type="button" className="qb" disabled={busy || !zone}
          onClick={() => { setValue(at ? localInput(late ? sameTimeAhead(at, Date.now()) : at) : ""); setEditing(true); }}>
          {late ? "Pick a new time" : at ? "Change time" : "Set a time"}</button>}
        {item.canPostNow && !late && <button type="button" className="qb" disabled={busy} onClick={() => {
          const ask = item.status === "pending_approval"
            ? "Approve this version and send it now? Campaign pauses and publishing checks still apply."
            : "Send this approved draft now? Campaign pauses and publishing checks still apply.";
          if (window.confirm(ask)) run({ operation: "post-now" }, () => undefined);
        }}>Post now</button>}
        {children}
      </>}
      {problem && <p role="alert" className="ds-problem">{problem}</p>}
    </div>
  );
}

export function DraftReview({ entry, head, linked, asked, others = [], onDone }: {
  entry: Entry; head: ReactNode; linked?: boolean;
  /** The reviewer already asked for changes to this revision. */
  asked: boolean;
  /** The campaign's other publications: a late draft names another of its kind that goes out the same day. */
  others?: CampaignPublication[];
  onDone: (message: string) => void;
}) {
  const { campaignId, publication } = entry;
  const { id, revision, status, scheduleVersion, content, rationale } = publication;
  // The browser's minute, once the page runs there; times that depend on it wait for it.
  const now = useNow();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, start] = useTransition();
  const accountField = useId();
  const [account, setAccount] = useState("");
  const pending = status === "pending_approval";
  // The launch film asks whether they like it: a yes has no time to pick, and a no says what to change.
  const film = pending && isLaunchFilm(publication);
  const choosing = pending && publication.accountChoice === "choose";
  // OMA refused the approval because the release time expired (`schedule_expired`): a new time, or Post now.
  const [expired, setExpired] = useState(false);
  const stale = expired || (now !== null && scheduleExpired(publication, now));
  const late = stale || (now !== null && missedTime(publication, now) !== null);
  const missed = now === null ? "" : missedTimeLine(publication, others, now);
  const person = publication.delivery === "person";
  // Approved by a person and not going out yet: they can take the approval back.
  const undoable = canUnapprove({ status, human: publication.approval?.source === "human", delivery: publication.delivery,
    deliveryState: publication.deliveryState });
  const ready = readyToPost(publication);
  // The words can be clicked and corrected on the card while it waits for a yes, or, for one the owner posts, until
  // they post it.
  const editable = (pending || ready) && canEditCopy(publication) && editsInPlace(publication);
  const [text, setText] = useState(content.text);
  const [title, setTitle] = useState(content.title ?? "");
  const dirty = text !== content.text || title !== (content.title ?? "");
  const shown = useMemo(() => ({ ...publication, content: { ...publication.content, text, ...(title || publication.content.title ? { title } : {}) } }),
    [publication, text, title]);
  const budget = characterBudget(shown);
  const titles = titleBudget(shown);
  const words = { text, ...(title || content.title ? { title } : {}) };

  function run(fields: Record<string, string>, done: (message?: string) => void) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ revision: String(revision), schedule_version: String(scheduleVersion), status, ...fields })) form.set(key, value);
    setError("");
    setNotice("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) {
        if ("code" in outcome && outcome.code === "schedule_expired") setExpired(true);
        return setError(outcome.error);
      }
      if (fields.operation === "approve" || fields.operation === "post-now" || fields.operation === "edit-approve") {
        onDone(approvedLine(publication, Date.now()));
      } else if (fields.operation === "posted" || fields.operation === "delete") onDone(outcome.message ?? "Done.");
      else setNotice(outcome.message ?? "");
      done(outcome.message);
    });
  }

  // The owner's no, with why if they say: OMA keeps the reason and tells the team lead.
  const skip = <SkipDraft draft={{ id, revision, platform: publication.platform, media: content.media.length,
    remade: Boolean(publication.remadeAfter), film }} className={film ? "cb wh q-cush ml" : undefined}
    send={(form) => updateCampaignPublicationAction(campaignId, id, {}, form)} onDone={onDone} />;

  return <>
    {head}
    {linked && <p className="ap-standing" role="status">{now !== null && standing(publication, now)}
      {publication.result?.url && <> <a href={publication.result.url} target="_blank" rel="noreferrer">
        {sentListing(publication) ? "See what OMA sent" : `View it on ${platformName(publication.platform)}`}{" "}
        <ArrowUpRight size={13} aria-hidden="true" /></a></>}</p>}
    {linked && <PublicationNote note={publication.result?.note} />}
    {pending && publication.directoryTermsUrl && <p className="ap-note">Approving this submission accepts the{" "}
      <a href={publication.directoryTermsUrl} target="_blank" rel="noreferrer">directory’s terms</a>.</p>}
    {isSubmission(publication) && publication.account.id && <p className="ap-note">
      {publication.kind === "product-launch" ? "Maker email" : "Listing contact"}: {publication.account.id}</p>}
    {publication.launchUrl && <p className="ap-note">{publication.launchDate ? `Launch day ${publication.launchDate}. ` : ""}
      <a href={publication.launchUrl} target="_blank" rel="noreferrer">View the launch <ArrowUpRight size={13} aria-hidden="true" /></a></p>}
    {pending && publication.platformWait && <p className="ap-note" data-tone="late">
      Not posted yet. {publication.platformWait.reason} Approve it to try again {late ? "now" : "at the time below"}, or pick
      another time.</p>}
    {asked && pending && <p className="ap-note" data-tone="asked">You asked for changes to this version. The new one replaces it here when it’s ready.</p>}
    {pending && publication.remadeAfter && <p className="ap-note">{remadeLine(publication.remadeAfter)}</p>}

    {pending && person && <p className="ap-note">{youPostWhy(publication)}{youPostConnectHref(publication, campaignId)
      && <> <Link href={youPostConnectHref(publication, campaignId)}>Connect {platformName(publication.platform)}</Link></>}</p>}
    {editable && <p className="ap-hint"><Pencil size={13} strokeWidth={2.4} aria-hidden="true" />Click the text to correct it</p>}
    {/* What a website change does for them comes first; the preview below shows it as GitHub will. */}
    {publication.outcome && <h2 className="q-h">{publication.outcome}</h2>}
    <BrandMarks campaign={campaignId}><NativePreview item={shown} edit={editable ? { setText, setTitle } : undefined} /></BrandMarks>

    {(budget || titles) && <div className="nchecks" aria-label="Length">
      {budget && <span className="nck" data-bad={budget.over || undefined}>
        {numbers.format(budget.used)} / {numbers.format(budget.limit)} characters</span>}
      {titles && <span className="nck" data-bad={titles.over || undefined}>Title {titles.used} / {titles.limit}</span>}
    </div>}
    {budget?.over && <p role="status" className="ds-problem">
      {platformName(publication.platform)} allows {numbers.format(budget.limit)} characters and this is {numbers.format(budget.used)}.
      Edit it down before you approve it, or the platform may refuse it.</p>}
    {/* Why OMA wrote it, in full: the card shows its first sentence under the post, so the open view shows all of it there. */}
    {rationale && <PostNote>{rationale}</PostNote>}

    {isSubmission(publication) && !keylessRoutes.has(publication.platform) && <ListingSignIn key={id} campaignId={campaignId} publicationId={id} />}

    {pending && person && <div className="ap-acts">{skip}</div>}
    {choosing && <p className="ap-account">
      <label htmlFor={accountField}>Post from</label>
      <select className="ds-input" id={accountField} value={account} required disabled={busy} onChange={(event) => setAccount(event.target.value)}>
        <option value="" disabled>Choose a connected account</option>
        {publication.accountOptions.map((option) => <option key={option.id} value={option.id}>
          {[option.displayName, option.handle && `@${option.handle.replace(/^@/, "")}`].filter(Boolean).join(" · ") || option.id}
        </option>)}
      </select>
      <span>None of the connected accounts matches the brand, so choose the one it goes out from.</span>
    </p>}
    {missed && <p className="ap-note" data-tone="late">{missed}</p>}
    {stale && !missed && <p className="ap-note" data-tone="late">Its release time has passed. Pick a new time, or post it now.</p>}

    {ready && <YouPost item={publication} text={text} busy={busy} dirty={dirty} now={now} run={(fields) => run(fields, () => undefined)} />}
    {/* What the reviewer does next stays at the bottom of the open view while the post above it scrolls. */}
    <div className="ap-dock">
    {dirty && <div className="ap-acts">
      <button type="button" className="qb" disabled={busy} onClick={() => { setText(content.text); setTitle(content.title ?? ""); }}>
        <RotateCcw size={14} aria-hidden="true" />Undo changes</button>
      <button type="button" className="cb wh q-cush ml" disabled={busy || !text.trim()} onClick={() => run({ operation: "edit", ...words }, () => undefined)}>
        {busy ? "Saving…" : "Save changes"}</button>
    </div>}
    {film && <p className="ap-note">{publication.needsConnection ? filmConnect : filmQuestion}</p>}
    {pending && <div className="ap-acts">
      {film ? skip : canDelete(publication) && <DeletePublication verb="Delete" campaignId={campaignId} publication={publication} className="cb wh q-cush ml"
        onDone={onDone} onError={setError} />}
      {canEditCopy(publication) && !dirty && <Link className={"cb wh q-cush" + (film || canDelete(publication) ? "" : " ml")} href={draftEditorPath(campaignId, id, "approvals")}>
        <Pencil size={15} aria-hidden="true" />Edit</Link>}
      {publication.needsConnection ? <ConnectToApprove item={publication} campaignId={campaignId} className="cb wh q-cush" />
        // Approving as it is would be refused once its time expired; Post now is the reviewer's explicit choice.
        : stale && !dirty && !choosing ? <button type="button" className="cb pri q-cush" disabled={busy}
          onClick={() => run({ operation: "post-now" }, () => undefined)}>
          <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Posting…" : "Post now"}</button>
        : <button type="button" className="cb pri q-cush" disabled={busy || !text.trim() || (choosing && !account)}
        onClick={() => run({ operation: dirty ? "edit-approve" : "approve", ...(dirty && words), ...(choosing && { account_id: account }) }, () => undefined)}>
        <Check size={16} strokeWidth={2.8} aria-hidden="true" />{busy ? "Approving…" : dirty ? film ? filmSaveYes : "Save and approve"
          : film ? filmYes : now === null ? "Approve" : approveLabel(publication, now)}</button>}
    </div>}
    {!pending && !ready && (canDelete(publication) || undoable) && <div className="ap-acts">
      {undoable && <UndoApproval campaignId={campaignId} id={id} revision={publication.revision}
        scheduleVersion={publication.scheduleVersion} onDone={onDone} />}
      {canDelete(publication) && <DeletePublication campaignId={campaignId} publication={publication} className="cb wh q-cush ml" onDone={onDone} onError={setError} />}
    </div>}
    {!person && !film && (pending || publication.scheduleEditable || publication.canPostNow) && <Timing item={publication} busy={busy} run={run} late={late}>
      {pending && skip}
    </Timing>}
    {error && <p role="alert" className="ds-problem">{error}</p>}
    {notice && <p role="status" className="ap-note">{notice}</p>}
    </div>
  </>;
}
