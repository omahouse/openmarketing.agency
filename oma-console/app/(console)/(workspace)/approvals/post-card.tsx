/**
 * One card on the Approvals board: a post the way its platform will show it, with where it goes, its campaign and
 * whether it waits for a yes or needs the reviewer; why OMA wrote it; when it goes out; and Edit and Approve. A card
 * that needs the reviewer says why in a calm note, and offers what moves it on. A draft waiting for a yes can be
 * deleted from its card. A task that stopped for an answer is a card too: the start of its words, what its open view
 * holds besides ("View all"), its first files, and the answer box with the replies people give most. Clicking a card
 * opens it in full over the board; "Ask OMA" opens it in the chat beside the page, and its edge pulses blue there.
 */

"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { MessageCircle, MessageCircleQuestion } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { CrewAvatar } from "@/components/design-system";
import { PlatformMark, characterBudget } from "@/components/native-preview";
import { PostBody, PostNote, PostShell, postPreview } from "@/components/post-shell";
import { canEditCopy } from "@/components/publication-editor";
import { SkipDraft } from "@/components/skip-draft";
import { MarkdownContent } from "@/components/workspace-document";
import { agentDisplayName, agentRole } from "@/lib/agent-name";
import { connectToApprove } from "@/lib/connect-to-approve";
import { campaignToolsPath, draftEditorPath } from "@/lib/console-links";
import { draftPlace } from "@/lib/draft-identity";
import { platformName, sentListing } from "@/lib/publication-labels";

import { approvedLine, approvesOnCard, blockedLine, cardState, cardWhen, fixLabel, isSubmission, type Row } from "./queue";
import { canDelete, DeletePublication } from "./delete-publication";
import { answersOnCard, TaskAnswer } from "./task-answer";
import { CardDownloads, CardMore } from "./task-previews";

const stateWords = { approval: "Needs approval", blocked: "Needs you", ready: "Ready to post", linked: "" } as const;
const statusWords: Partial<Record<string, string>> = { approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out" };

/** Whether a task's words are long enough that its card shows their start and leaves the rest to its open view. */
export function clipsOnCard(text: string) {
  return text.length > 260 || text.split("\n").filter((line) => line.trim()).length > 4;
}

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
  /** Its full review, or what moves it on, opened over the board. */
  onOpen: () => void;
  /** Opens it in the chat beside the page; null where the page has no chat. */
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

  const preview = item ? postPreview(item) : null;
  let note: ReactNode = null;
  let clipped = false;
  // A task's words are the agent's Markdown: steps, links and bold read as they do in its review, not as one run-on
  // line. Long words show their start, fading out above "View all".
  if (state === "blocked" && row.type === "task") {
    const text = row.task.summary || row.task.reason || row.task.title;
    clipped = clipsOnCard(text);
    note = <div className="apx-note apx-note-md" data-tone="wait" data-clip={clipped || undefined}>
      <MessageCircleQuestion size={14} strokeWidth={2} aria-hidden="true" />
      <MarkdownContent text={text} /></div>;
  } else if (state === "blocked") note = <PostNote tone="wait">{blockedLine(row)}</PostNote>;
  else if (preview?.note) note = <PostNote>{preview.note}</PostNote>;
  const tools = row.type === "task" && !row.task.stopped && row.task.campaign ? row.task.block?.tools ?? [] : [];

  return (
    <PostShell state={state} selected={selected} onOpen={onOpen}
      tall={item !== null && (item.content.media.length > 0 || item.kind === "product-launch" || item.content.text.length > 280 && !isSubmission(item))}
      label={`${row.type === "task" ? row.task.title : `${platformName(item!.platform)} · ${where}`}${status ? ` · ${status}` : ""}`}
      mark={row.type === "task" ? <CrewAvatar role={row.task.assignee ? agentRole(row.task.assignee) : "lead"} size={18} title="" />
        : <PlatformMark platform={item!.platform} size={14} />}
      name={row.type === "task" ? agent : platformName(item!.platform)}
      campaign={campaign} where={row.type === "task" ? where ?? "" : campaign?.name ?? where ?? ""}
      status={status} statusState={asked && state === "approval" ? "asked" : state}
      body={row.type === "task" ? <div className="apx-task"><h3>{row.task.title}</h3></div> : <PostBody item={preview!.shown} />}
      note={note} extra={row.type === "task" && <>
        <CardMore task={row.task} clipped={clipped} onOpen={onOpen} />
        <CardDownloads task={row.task} onOpen={onOpen} />
        <TaskAnswer task={row.task} onDone={onDone} /></>}
      when={when} error={error || deleteError}
      buttons={<>
        {onAsk && <button type="button" className="apx-ask" onClick={onAsk} aria-label="Ask OMA about this" title="Ask OMA about this">
          <MessageCircle size={14} strokeWidth={2.2} aria-hidden="true" /></button>}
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
        {/* A task answered on its card needs no button: the answer box is the action. Tools to connect go straight to
            the campaign's Tools; anything else opens in full. */}
        {state === "blocked" && row.type === "task" && !answersOnCard(row.task) && (tools.length
          ? <Link className="apx-ink" href={campaignToolsPath(row.task.campaign!.id, tools.map(({ id }) => id))}>Connect</Link>
          : <button type="button" className="apx-ink" onClick={onOpen}>{fixLabel(row)}</button>)}
        {state === "blocked" && row.type === "issue" && <button type="button" className="apx-ink" onClick={onOpen}>{fixLabel(row)}</button>}
      </>} />
  );
}
