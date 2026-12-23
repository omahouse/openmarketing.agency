/**
 * One card on the Approvals board and in a campaign's stack: a post the way its platform will show it, with where it
 * goes and its campaign, when it goes out, and Delete, Edit and Approve. One that can't go on without the reviewer says
 * so in its head, says why in a calm note and offers what moves it on. A task that stopped for an answer is a card too,
 * its question in a warm box (task-panel.tsx) and "Send answer" in its foot. Why OMA wrote a post, and everything else,
 * is in the open view: the icon in the card's head, "See more" on a long post, or a click on the card.
 */

"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { SquarePen } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { CrewAvatar } from "@/components/design-system";
import { PlatformMark, characterBudget } from "@/components/native-preview";
import { PostBody, PostNote, PostShell } from "@/components/post-shell";
import { canEditCopy } from "@/components/publication-editor";
import { SkipDraft } from "@/components/skip-draft";
import { agentDisplayName, agentRole } from "@/lib/agent-name";
import { connectToApprove } from "@/lib/connect-to-approve";
import { campaignToolsPath, draftEditorPath } from "@/lib/console-links";
import { draftPlace } from "@/lib/draft-identity";
import { platformName, sentListing } from "@/lib/publication-labels";

import { approvedLine, approvesOnCard, blockedLine, cardState, cardWhen, fixLabel, isSubmission, type Row } from "./queue";
import { canDelete, DeletePublication } from "./delete-publication";
import { TaskAnswerButtons, useTaskAnswer } from "./task-answer";
import { TaskPanel } from "./task-panel";

const pen = <SquarePen size={14} strokeWidth={1.7} aria-hidden="true" />;

const stateWords = { approval: "Needs approval", blocked: "Needs you", ready: "Ready to post", linked: "" } as const;
const statusWords: Partial<Record<string, string>> = { approved: "Approved", publishing: "Going out", published: "Went out", failed: "Didn’t go out" };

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

export function PostCard({ row, now, selected, asked, onOpen, onDone, pager, inCampaign }: {
  row: Row;
  now: number | null;
  /** Open in the chat beside the page. */
  selected: boolean;
  /** The reviewer already asked for changes to this revision. */
  asked: boolean;
  /** Its full review, or what moves it on, opened over the board. */
  onOpen: () => void;
  onDone: (message: string) => void;
  /** "‹ 2 of 5 ›" in its head, where a page shows its cards one at a time, as a campaign's Overview does. */
  pager?: ReactNode;
  /** It sits on its campaign's Overview: its head says its state rather than the campaign's name, and its editor returns
   * there, not to Approvals. */
  inCampaign?: boolean;
}) {
  const state = cardState(row);
  const { approve, busy, error } = useCardApprove(row, onDone);
  const [deleteError, setDeleteError] = useState("");
  const answer = useTaskAnswer(row.type === "task" ? row.task : null, onDone);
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

  const stuck = state === "blocked" && item !== null;
  const tools = row.type === "task" && !row.task.stopped && row.task.campaign ? row.task.block?.tools ?? [] : [];

  return (
    <PostShell state={state} selected={selected} onOpen={onOpen} pager={pager}
      label={`${row.type === "task" ? row.task.title : `${platformName(item!.platform)} · ${where}`}${status ? ` · ${status}` : ""}`}
      mark={row.type === "task" ? <CrewAvatar role={row.task.assignee ? agentRole(row.task.assignee) : "lead"} size={18} title="" />
        : <PlatformMark platform={item!.platform} size={14} />}
      name={row.type === "task" ? agent : platformName(item!.platform)}
      campaign={inCampaign ? null : campaign} where={inCampaign ? "" : row.type === "task" ? where ?? "" : campaign?.name ?? where ?? ""}
      // On the Approvals board its tabs say what waits for a yes. A campaign shows one card at a time, so there it says so.
      status={state === "approval" && !asked && !inCampaign ? undefined : status} statusState={asked && state === "approval" ? "asked" : state}
      body={row.type === "task" ? <TaskPanel task={row.task} answer={answer} onOpen={onOpen} /> : <PostBody item={item!} onOpen={onOpen} noted={stuck} />}
      note={stuck && <PostNote tone="wait">{blockedLine(row)}</PostNote>}
      when={when} error={error || deleteError}
      buttons={<>
        {state === "approval" && <>
          {item && row.type === "draft" && canDelete(item) && <DeletePublication verb="Delete" icon className="apx-icon"
            campaignId={row.entry.campaignId} publication={item} onDone={onDone} onError={setDeleteError} />}
          {item && row.type !== "task" && canEditCopy(item)
            ? <Link className="apx-icon" aria-label="Edit" title="Edit"
              href={draftEditorPath(row.entry.campaignId, item.id, inCampaign ? undefined : "approvals")}>{pen}</Link>
            : <button type="button" className="apx-icon" aria-label="Edit" title="Edit" onClick={onOpen}>{pen}</button>}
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
        {/* A task answered on its card sends the answer from here. Tools to connect go straight to the campaign's Tools;
            anything else opens in full. */}
        {row.type === "task" && (answer ? <TaskAnswerButtons state={answer} /> : tools.length
          ? <Link className="apx-ink" href={campaignToolsPath(row.task.campaign!.id, tools.map(({ id }) => id))}>Connect</Link>
          : <button type="button" className="apx-ink" onClick={onOpen}>{fixLabel(row)}</button>)}
        {state === "blocked" && row.type === "issue" && <button type="button" className="apx-ink" onClick={onOpen}>{fixLabel(row)}</button>}
      </>} />
  );
}
