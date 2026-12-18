/**
 * Undo approval: while an approved delivery hasn't gone out, the person who approved it can take it back. It waits for
 * approval again and its delivery card is archived; approving it again queues a fresh one. Approvals and the calendar
 * both offer it, and show oma-agent's refusal when it is already going out.
 */

"use client";

import { useState, useTransition } from "react";
import { Undo2 } from "lucide-react";

import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { unapproveFields } from "./queue";

export function UndoApproval({ campaignId, id, revision, scheduleVersion, className = "cb wh q-cush", onDone }: {
  campaignId: string; id: string; revision: number; scheduleVersion: number; className?: string;
  onDone: (message: string) => void;
}) {
  const [error, setError] = useState("");
  const [busy, start] = useTransition();

  function undo() {
    if (!window.confirm("Undo the approval? It won’t go out, and it waits for approval again.")) return;
    const form = new FormData();
    for (const [key, value] of Object.entries(unapproveFields(revision, scheduleVersion))) form.set(key, value);
    setError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return setError(outcome.error);
      onDone(outcome.message ?? "Approval undone.");
    });
  }

  return <>
    <button type="button" className={className} disabled={busy} onClick={undo}>
      <Undo2 size={15} aria-hidden="true" />{busy ? "Undoing…" : "Undo approval"}</button>
    {error && <p role="alert" className="ds-problem">{error}</p>}
  </>;
}
