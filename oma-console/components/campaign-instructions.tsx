/** Lets the owner write standing instructions for a campaign; OMA adds them, as written, to every role's instructions. */

"use client";

import { useActionState, useState } from "react";
import { saveCampaignInstructionsAction, type InstructionsResult } from "@/app/actions/workspace";
import { Cushion } from "@/components/design-system";
import { instructionsStatus } from "@/lib/campaign-instructions";
import type { CampaignInstructions as SavedInstructions } from "@/lib/server/agent-workspace";

export function CampaignInstructions({ campaignId, instructions, error }: {
  campaignId: string;
  /** The saved instructions; undefined when they couldn't be read. */
  instructions?: SavedInstructions;
  error?: string;
}) {
  const [result, action, pending] = useActionState(saveCampaignInstructionsAction.bind(null, campaignId), {} as InstructionsResult);
  // After a save, the form follows what the agent saved: its text, revision and when it was saved.
  const saved = result.saved ?? instructions;
  const [text, setText] = useState(saved?.text ?? "");
  if (!saved) {
    return (
      <section className="set-section" aria-labelledby="set-instructions">
        <div className="set-head"><h2 id="set-instructions" className="cmp-h2">Instructions</h2></div>
        <p className="cmp-problem" role="alert">{error ?? "Couldn’t load the campaign’s instructions. Refresh to try again."}</p>
      </section>
    );
  }
  const status = instructionsStatus(saved);
  const changed = text !== saved.text;
  const over = text.length > saved.maxLength;

  return (
    <section className="set-section" aria-labelledby="set-instructions">
      <div className="set-head">
        <h2 id="set-instructions" className="cmp-h2">Instructions</h2>
        <span>Tell the team how you want this campaign run. These win over the play’s rules; approvals and the
          campaign’s mode still apply.</span>
      </div>
      <p className="set-fine">This text goes into every agent’s instructions exactly as written. To change plans or
        work, chat with the team lead.</p>
      {status && <p className="set-status" role="status" data-state={saved.started ? "connected" : undefined}>
        <i aria-hidden="true" />{status.label}
        {status.note && <span className="set-fine" suppressHydrationWarning> · {status.note}</span>}
      </p>}
      <form action={action} className="set-form">
        <input type="hidden" name="revision" value={saved.revision} />
        <label htmlFor="campaign-instructions-text">Your instructions</label>
        <textarea id="campaign-instructions-text" className="ds-input" name="text" rows={10} value={text}
          disabled={pending} aria-describedby="campaign-instructions-help campaign-instructions-count"
          placeholder={"For example:\n- Never mention pricing in public posts.\n- Post on LinkedIn on weekdays only."}
          onChange={(event) => setText(event.target.value)} />
        <p className="set-fine" id="campaign-instructions-help">
          Don’t put passwords, API keys or other secrets here. Connect tools on the Setup tab instead.
        </p>
        <div className="set-form-actions">
          <p className="set-fine" id="campaign-instructions-count" aria-live="polite">
            {result.error && !pending ? <span className="cmp-problem" role="alert">{result.error}</span>
              : `${text.length.toLocaleString()} / ${saved.maxLength.toLocaleString()} characters`}
          </p>
          <Cushion type="submit" tone="navy" disabled={pending || !changed || over}>
            {pending ? "Saving…" : "Save instructions"}
          </Cushion>
        </div>
      </form>
    </section>
  );
}
