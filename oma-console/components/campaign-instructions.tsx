/**
 * Lets the owner write standing instructions for a campaign. The team lead gets them as written and updates the
 * instructions of the teammates they affect; every save is a version the owner can inspect, undo or apply again.
 */

"use client";

import { useActionState, useState } from "react";
import { saveCampaignInstructionsAction, type InstructionsResult } from "@/app/actions/workspace";
import { agents as mascots, teamAgents } from "@/components/design-system";
import { InstructionsHistory } from "@/components/instructions-history";
import { instructionsStatus, type Tone } from "@/lib/campaign-instructions";
import type { CampaignInstructions as SavedInstructions } from "@/lib/server/agent-workspace";
import "./campaign-instructions.css";

const statusState: Record<Tone, string | undefined> = { good: "connected", working: "working", attention: "attention", idle: undefined };

export function CampaignInstructions({ campaignId, instructions, error, team }: {
  campaignId: string;
  /** The saved instructions; undefined when they couldn't be read. */
  instructions?: SavedInstructions;
  error?: string;
  /** The campaign's agents, the lead first, for who reads the instructions. */
  team?: { name: string; role: string; lead: boolean }[];
}) {
  // The newest instructions known: the page's, or what a save, undo or apply returned since.
  const [saved, setSaved] = useState(instructions);
  // The saved instructions the editor's text started from; a save sends their revision.
  const [base, setBase] = useState(instructions);
  const [text, setText] = useState(instructions?.text ?? "");
  const [page, setPage] = useState(instructions);
  if (instructions !== page) {
    // The page refreshed: follow it, keeping any edits the owner hasn't saved.
    setPage(instructions);
    if (instructions) {
      setSaved(instructions);
      if (!base || text === base.text) { setBase(instructions); setText(instructions.text); }
    }
  }
  /** Our own save, undo or apply went through: the editor shows what is now in effect. */
  function adopt(next: SavedInstructions) {
    setSaved(next);
    setBase(next);
    setText(next.text);
  }
  const [result, save, pending] = useActionState(async (previous: InstructionsResult, form: FormData) => {
    const next = await saveCampaignInstructionsAction(campaignId, previous, form);
    if (next.saved) adopt(next.saved);
    return next;
  }, {});

  if (!saved || !base) {
    return (
      <section className="ins-card" aria-labelledby="set-instructions">
        <div className="ins-intro"><h2 id="set-instructions">Instructions</h2></div>
        <p className="cmp-problem" role="alert">{error ?? "Couldn’t load the campaign’s instructions. Refresh to try again."}</p>
      </section>
    );
  }
  const status = instructionsStatus(saved);
  const changed = text !== base.text;
  const over = text.length > saved.maxLength;
  // The instructions changed elsewhere (another tab, an undo) while the owner was editing an older text.
  const stale = changed && base.revision !== saved.revision;

  return (
    <>
      <section className="ins-card" aria-labelledby="set-instructions">
        <div className="ins-intro">
          <h2 id="set-instructions">Instructions</h2>
          <p>Tell OMA how you want this campaign run. These win over the playbook’s rules. Approvals and the campaign’s mode
            still apply.</p>
        </div>
        {status && (
          <div className="ins-now">
            <p className="set-status" role="status" data-state={statusState[status.tone]}>
              <i aria-hidden="true" />{status.label}
              {status.note && <span className="set-fine" suppressHydrationWarning> · {status.note}</span>}
            </p>
            {status.summary && <p className="ins-summary"><b>Team lead’s note</b>{status.summary}</p>}
          </div>
        )}
        <form action={save} className="ins-form">
          <input type="hidden" name="revision" value={base.revision} />
          <div className="ins-field">
            <label className="sr-only" htmlFor="campaign-instructions-text">Your instructions</label>
            <textarea id="campaign-instructions-text" name="text" value={text}
              disabled={pending} aria-describedby="campaign-instructions-help campaign-instructions-count"
              aria-invalid={over || undefined}
              placeholder={"Write how this campaign should run…\n\nFor example: never mention pricing in public posts. Post on Instagram on weekdays only."}
              onChange={(event) => setText(event.target.value)} />
            <p className="sr-only" id="campaign-instructions-help">
              Don’t put passwords, API keys or other secrets here. Connect tools on the Setup tab instead.
            </p>
            <div className="ins-field-foot">
              <p id="campaign-instructions-count" aria-live="polite" data-over={over || undefined}>
                {result.error && !pending ? <span className="cmp-problem" role="alert">{result.error}</span>
                  : `${text.length.toLocaleString()} / ${saved.maxLength.toLocaleString()}`}
              </p>
              <button type="submit" className="ins-save" disabled={pending || !changed || over}>
                {pending ? "Saving…" : "Save instructions"}
              </button>
            </div>
          </div>
          {stale && (
            <p className="ds-warn ins-stale">
              The instructions changed while you were editing, so saving these edits will be refused.{" "}
              <button type="button" className="set-quiet" onClick={() => adopt(saved)}>Discard my edits</button>
            </p>
          )}
        </form>
        {team && team.length > 0 && <WhoReads team={team} />}
      </section>
      <InstructionsHistory campaignId={campaignId} instructions={saved} dirty={changed} onChanged={adopt} />
    </>
  );
}

/** The faces of the team, lead first, and who reads the instructions in what order. */
function WhoReads({ team }: { team: { name: string; role: string; lead: boolean }[] }) {
  const faces = teamAgents(team);
  const rest = team.filter(({ lead }) => !lead).map(({ name }) => name);
  const names = rest.length < 2 ? rest.join("") : `${rest.slice(0, -1).join(", ")} and ${rest.at(-1)}`;
  return (
    <div className="ins-who-reads">
      <span className="ins-faces" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- the mascots from public/ */}
        {team.map(({ name }, index) => <span key={name + index}><img src={mascots[faces[index]].src ?? undefined} alt="" /></span>)}
      </span>
      <p>{rest.length ? `The team lead reads this first, then updates ${names}.` : "The team lead reads this and works to it."}</p>
    </div>
  );
}
