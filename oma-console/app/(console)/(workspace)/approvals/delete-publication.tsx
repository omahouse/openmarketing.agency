/**
 * The reviewer's no for a publication that hasn't gone out: a draft awaiting approval, one approved but not sent yet,
 * or one that failed. After the reviewer confirms, it leaves the campaign with its publisher card, so it never goes out.
 * OMA keeps it: History shows it and can put it back.
 */

"use client";

import { useTransition } from "react";
import { Ban } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import type { CampaignPublication } from "@/lib/server/agent-publications";

/** Whether the reviewer can still delete it: the publisher hasn't claimed it yet. One whose card is blocked on them is
 * dropped instead, so the campaign hears its place is free. */
export function canDelete({ status, deliveryState }: Pick<CampaignPublication, "status" | "deliveryState">) {
  return status !== "publishing" && status !== "published" && deliveryState !== "blocked";
}

const questions: Partial<Record<CampaignPublication["status"], string>> = {
  pending_approval: "Reject this draft? It won’t go out. You can put it back from History.",
  approved: "Cancel this approved post? It comes off the schedule and won’t go out. You can put it back from History.",
  failed: "Cancel this post? OMA stops trying to send it. You can put it back from History.",
};

export function DeletePublication({ campaignId, publication, label = "Cancel", className = "cb wh q-cush", onDone, onError }: {
  campaignId: string; publication: Pick<CampaignPublication, "id" | "revision" | "status" | "deliveryState">;
  label?: "Cancel" | "Reject"; className?: string;
  onDone: (message: string) => void;
  /** Says why it couldn't be deleted, where the detail shows its other problems; an empty message clears it. */
  onError: (message: string) => void;
}) {
  const [busy, start] = useTransition();
  if (!canDelete(publication)) return null;

  function remove() {
    if (!window.confirm(questions[publication.status] ?? "Cancel this draft? It won’t go out. You can put it back from History.")) return;
    const form = new FormData();
    form.set("operation", "delete");
    form.set("revision", String(publication.revision));
    onError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, publication.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return onError(outcome.error);
      onDone(label === "Reject" ? "Rejected. It won’t go out. You can put it back from History."
        : outcome.message ?? "Cancelled. It won’t go out.");
    });
  }

  return <button type="button" className={className} disabled={busy} onClick={remove}>
    <Ban size={15} aria-hidden="true" />{busy ? (label === "Reject" ? "Rejecting…" : "Cancelling…") : label}</button>;
}
