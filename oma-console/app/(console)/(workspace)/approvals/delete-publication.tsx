/**
 * Cancel for a publication that hasn't gone out: one approved but not sent yet, or one that failed. After the reviewer
 * confirms, it leaves the campaign with its publisher card, so it never goes out. OMA keeps it: History shows it and can
 * put it back. A draft that waits for approval can be skipped (SkipDraft), with why if the owner says, or deleted here
 * with no questions asked: Delete, which works the same way.
 */

"use client";

import { useTransition } from "react";
import { Ban, Trash2 } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import type { CampaignPublication } from "@/lib/server/agent-publications";

/** Whether the reviewer can still delete it: the publisher hasn't claimed it yet. One whose card is blocked on them is
 * dropped instead, so the campaign hears its place is free. */
export function canDelete({ status, deliveryState }: Pick<CampaignPublication, "status" | "deliveryState">) {
  return status !== "publishing" && status !== "published" && deliveryState !== "blocked";
}

const questions: Partial<Record<CampaignPublication["status"], string>> = {
  approved: "Cancel this approved post? It comes off the schedule and won’t go out. You can put it back from History.",
  failed: "Cancel this post? OMA stops trying to send it. You can put it back from History.",
};

export function DeletePublication({ campaignId, publication, className = "cb wh q-cush", verb = "Cancel", icon, onDone, onError }: {
  campaignId: string; publication: Pick<CampaignPublication, "id" | "revision" | "status" | "deliveryState">;
  className?: string;
  /** "Delete" for a draft still waiting in Approvals; "Cancel" for one already on its way. */
  verb?: "Cancel" | "Delete";
  /** Only its icon, as on a card: the word is its label and its tooltip. */
  icon?: boolean;
  onDone: (message: string) => void;
  /** Says why it couldn't be deleted, where the detail shows its other problems; an empty message clears it. */
  onError: (message: string) => void;
}) {
  const [busy, start] = useTransition();
  if (!canDelete(publication)) return null;

  function remove() {
    const question = verb === "Delete" ? "Delete this draft? It won’t go out. You can put it back from History."
      : questions[publication.status] ?? "Cancel this draft? It won’t go out. You can put it back from History.";
    if (!window.confirm(question)) return;
    const form = new FormData();
    form.set("operation", "delete");
    form.set("revision", String(publication.revision));
    onError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, publication.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return onError(outcome.error);
      onDone(outcome.message ?? (verb === "Delete" ? "Deleted. It won’t go out." : "Cancelled. It won’t go out."));
    });
  }

  const Mark = verb === "Delete" ? Trash2 : Ban;
  if (icon) return <button type="button" className={className} disabled={busy} aria-label={verb} title={verb} onClick={remove}>
    <Mark size={14} strokeWidth={1.7} aria-hidden="true" /></button>;
  return <button type="button" className={className} disabled={busy} onClick={remove}>
    <Mark size={15} aria-hidden="true" />{busy ? (verb === "Delete" ? "Deleting…" : "Cancelling…") : verb}</button>;
}
