/**
 * One card on the Approvals board: a post the way its platform will show it, with where it goes, its campaign and
 * whether it waits for a yes or is blocked; why OMA wrote it; when it goes out; and Edit and Approve. A blocked card
 * has a dashed red edge, says in red why it can't go out, and offers what fixes it. A draft waiting for a yes can be
 * deleted from its card. A task that stopped for an answer
 * is a card too. Clicking a card opens it in the chat beside the page; its edge pulses blue while it is open there.
 */

"use client";

import Link from "next/link";
import { useState, useTransition, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { BadgeCheck, CircleAlert, Clock } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { NativePreview, PlatformMark, characterBudget } from "@/components/native-preview";
import { canEditCopy } from "@/components/publication-editor";
import { SkipDraft } from "@/components/skip-draft";
import { agentDisplayName } from "@/lib/agent-name";
import { campaignTone } from "@/lib/campaign-tone";
import { connectToApprove } from "@/lib/connect-to-approve";
import { draftEditorPath } from "@/lib/console-links";
import { draftPlace, threadBreak } from "@/lib/draft-identity";
import { platformName, sentListing } from "@/lib/publication-labels";

import { approvedLine, approvesOnCard, blockedLine, cardState, cardWhen, fixLabel, isSubmission, type Row } from "./queue";
import { canDelete, DeletePublication } from "./delete-publication";
import { answersOnCard, TaskAnswer } from "./task-answer";

const stateWords = { approval: "Needs approval", blocked: "Blocked", ready: "Ready to post", linked: "" } as const;
const statusWords: Partial<Record<string, string>> = { approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out" };

/** The first sentence of OMA's reason, for the note under the post. */
const firstSentence = (text: string) => /^.+?[.!?](?=\s|$)/s.exec(text.trim())?.[0] ?? text.trim();

/** Approve on the card: sends the yes for this revision as it is, and says what happens next. */
export function useCardApprove(row: Row, onDone: (message: string) => void) {
  const [busy, start] = useTransition();
  const [error, setError] = useState("");
  function approve() {
    if (row.type === "task") return;
    const { campaignId, publication } = row.entry;
    const form = new FormData();
    for (const [key, value] of Object.entries({ operation: "approve", revision: String(publication.revision),
      schedule_version: String(publication.scheduleVersion), status: publication.status })) form.set(key, value);
    setError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, publication.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) return setError(outcome.error);
      onDone(approvedLine(publication, Date.now()));
    });
  }
  return { approve, busy, error };
}

export function PostCard({ row, now, selected, asked, onOpen, onAsk, onDone }: {
  row: Row;
  now: number | null;
  /** Open in the chat beside the page. */
  selected: boolean;
  /** The reviewer already asked for changes to this revision. */
  asked: boolean;
  /** Opens its full review (or what unblocks it) in the drawer. */
  onOpen: () => void;
  /** Opens it in the chat; null where the page has no chat, so the card opens its review. */
  onAsk: (() => void) | null;
  onDone: (message: string) => void;
}) {
  const state = cardState(row);
  const { approve, busy, error } = useCardApprove(row, onDone);
  const [deleteError, setDeleteError] = useState("");
  const item = row.type === "task" ? null : row.entry.publication;
  const campaign = row.type === "task" ? row.task.campaign : { id: row.entry.campaignId, name: row.entry.campaignName };
  const agent = row.type === "task" ? (row.task.assignee ? agentDisplayName({ id: row.task.assignee, name: row.task.assignee }) : "A task") : "";
  // A task's board says nothing new when it has its agent's name, as "Maintenance" does.
  const where = row.type === "task" ? (row.task.campaign?.name ?? (row.task.boardName.toLowerCase() === agent.toLowerCase() ? "" : row.task.boardName))
    : item && (isSubmission(item) ? platformName(item.platform) : draftPlace(item));
  // A directory listing that went out is only sent until a check finds it live.
  const status = row.type === "task" && row.task.stopped ? "Paused"
    : state === "linked" ? (item && (sentListing(item) ? "Sent" : statusWords[item.status])) ?? ""
    : asked && state === "approval" ? "Changes asked" : stateWords[state];
  const when = now === null ? "" : cardWhen(row, now);
  const budget = item ? characterBudget(item) : undefined;
  // Approve on the card only sends it as it is; anything with a question left opens its review.
  const direct = item !== null && now !== null && state === "approval" && approvesOnCard(item, now) && !budget?.over;

  function open(event: MouseEvent | KeyboardEvent) {
    if ((event.target as Element).closest("a, button, input, textarea, select, label, form, [role='dialog']")) return;
    if (event.type === "keydown" && (event as KeyboardEvent).key !== "Enter" && (event as KeyboardEvent).key !== " ") return;
    event.preventDefault();
    (onAsk ?? onOpen)();
  }

  // A thread shows its first post on the card; the rest are in its review.
  const parts = item ? item.content.text.split(threadBreak) : [];
  const shown = item && parts.length > 1 ? { ...item, content: { ...item.content, text: parts[0] } } : item;
  let note: ReactNode = null;
  if (state === "blocked") {
    note = <p className="apx-note" data-tone="red"><CircleAlert size={14} strokeWidth={2} aria-hidden="true" /><span>{blockedLine(row)}</span></p>;
  } else if (parts.length > 1) {
    note = <p className="apx-note"><BadgeCheck size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>Thread of {parts.length}. Only the first post is shown here.</span></p>;
  } else if (item?.rationale) {
    note = <p className="apx-note"><BadgeCheck size={14} strokeWidth={1.8} aria-hidden="true" /><span>{firstSentence(item.rationale)}</span></p>;
  }

  return (
    <article className="apx-card" data-state={state} data-selected={selected || undefined} tabIndex={0} onClick={open} onKeyDown={open}
      aria-label={`${row.type === "task" ? row.task.title : `${platformName(item!.platform)} · ${where}`}${status ? ` · ${status}` : ""}`}>
      <header className="apx-meta">
        {row.type === "task" ? <CircleAlert size={14} strokeWidth={2.2} aria-hidden="true" className="apx-alert" />
          : <PlatformMark platform={item!.platform} size={14} />}
        <strong>{row.type === "task" ? agent : platformName(item!.platform)}</strong>
        {campaign && <i className="apx-dot" data-tint={campaignTone(campaign)} aria-hidden="true" />}
        <span className="apx-where">{row.type === "task" ? where : campaign?.name ?? where}</span>
        {status && <span className="apx-status" data-state={asked && state === "approval" ? "asked" : state}><i aria-hidden="true" />{status}</span>}
      </header>
      <div className="apx-rule" aria-hidden="true" />
      {row.type === "task"
        ? <div className="apx-task"><h3>{row.task.title}</h3></div>
        : <div className="apx-preview"><NativePreview item={shown!} /></div>}
      {note}
      {row.type === "task" && <TaskAnswer task={row.task} onDone={onDone} />}
      <footer className="apx-foot">
        {when && <><Clock size={13} strokeWidth={1.8} aria-hidden="true" /><span suppressHydrationWarning>{when}</span></>}
        <span className="apx-buttons">
          {state === "approval" && <>
            {item && row.type === "draft" && canDelete(item) && <DeletePublication verb="Delete" className="apx-soft"
              campaignId={row.entry.campaignId} publication={item} onDone={onDone} onError={setDeleteError} />}
            {item && row.type !== "task" && canEditCopy(item)
              ? <Link className="apx-soft" href={draftEditorPath(row.entry.campaignId, item.id, "approvals")}>Edit</Link>
              : <button type="button" className="apx-soft" onClick={onOpen}>Edit</button>}
            {direct ? <button type="button" className="apx-ink" disabled={busy} onClick={approve}>{busy ? "Approving…" : "Approve"}</button>
              : <button type="button" className="apx-ink" onClick={onOpen}>Approve</button>}
          </>}
          {state === "ready" && <button type="button" className="apx-ink" onClick={onOpen}>Post it</button>}
          {state === "linked" && <button type="button" className="apx-soft" onClick={onOpen}>Open</button>}
          {state === "blocked" && row.type === "draft" && item?.needsConnection && <>
            <SkipDraft className="apx-soft" draft={{ id: item.id, revision: item.revision, platform: item.platform, media: item.content.media.length,
              remade: Boolean(item.remadeAfter) }} send={(form) => updateCampaignPublicationAction(row.entry.campaignId, item.id, {}, form)} onDone={onDone} />
            {(() => {
              const wait = connectToApprove(item, row.entry.campaignId);
              return wait && <Link className="apx-ink" href={wait.href} title={wait.why}>Connect</Link>;
            })()}
          </>}
          {state === "blocked" && !(row.type === "draft" && item?.needsConnection) &&
            // A task answered on the card keeps its full review one step back, so Send is the one dark button.
            <button type="button" className={row.type === "task" && answersOnCard(row.task) ? "apx-soft" : "apx-ink"} onClick={onOpen}>{fixLabel(row)}</button>}
        </span>
      </footer>
      {(error || deleteError) && <p role="alert" className="ds-problem">{error || deleteError}</p>}
    </article>
  );
}
