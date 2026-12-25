/**
 * The step for the owner's own rules: a numbered page to write them on, one per line. Going on saves them, and coming
 * back opens them again. Once the owner went on, they stay in the chat as they were.
 */

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Maximize2, X } from "lucide-react";
import { useId, useState } from "react";

import { agents as mascots } from "@/components/design-system";
import { flowAgents } from "@/lib/campaign-plan";
import type { GuidedCampaign } from "@/lib/first-campaign";

import { Stepper } from "./steps";

/** The numbered page. A hidden copy of the text wraps the way the box does, so each number stands at its own line. */
function Lines({ id, text, tall, onChange }: { id: string; text: string; tall?: boolean; onChange?: (text: string) => void }) {
  const lines = text.split("\n");
  // An empty page shows where the second rule goes too.
  const rows = onChange && lines.length < 2 ? [...lines, ""] : lines;
  return (
    <div className="fc-lines" data-tall={tall || undefined}>
      <ol aria-hidden={onChange ? true : undefined}>
        {rows.map((line, index) => <li key={index}><span>{index + 1}.</span><p>{line || "\u200b"}</p></li>)}
      </ol>
      {onChange && <textarea id={id} value={text} spellCheck rows={2} aria-describedby={`${id}-help`}
        placeholder="For example: never mention pricing in public posts." onChange={(event) => onChange(event.target.value)} />}
    </div>
  );
}

export function InstructionsStep({ campaign, text, maxLength = 4000, done, onChange }: {
  campaign: GuidedCampaign; text: string; maxLength?: number;
  /** The person went on, so this shows what they wrote. */
  done: boolean;
  onChange: (text: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const count = (
    <span className="fc-count" data-over={text.length > maxLength || undefined} role={text.length > maxLength ? "alert" : undefined}>
      {text.length.toLocaleString("en-GB")} / {maxLength.toLocaleString("en-GB")}
    </span>
  );
  return (
    <>
      <Stepper step="instructions" />
      <p>Is there anything I must know before I start?{!done && " Write your rules below, one per line."}</p>
      {(!done || text.trim()) && (
        <section className="fc-rules">
          <div className="fc-rules-page">
            <div className="fc-rules-bar">
              <label htmlFor={done ? undefined : id}>Your instructions</label>
              {!done && count}
              {!done && (
                <Dialog.Root open={open} onOpenChange={setOpen}>
                  <Dialog.Trigger className="fc-expand"><Maximize2 size={14} strokeWidth={1.4} aria-hidden="true" />Expand</Dialog.Trigger>
                  <Dialog.Portal>
                    <Dialog.Overlay className="plan-outline-scrim" />
                    <Dialog.Content className="plan-outline-dialog fc-rules-dialog" aria-describedby={undefined}>
                      <div className="plan-outline-dialog-head">
                        <div><Dialog.Title>Your instructions</Dialog.Title></div>
                        {count}
                        <Dialog.Close className="plan-outline-dialog-close" aria-label="Close"><X size={16} strokeWidth={2.2} aria-hidden="true" /></Dialog.Close>
                      </div>
                      <label className="sr-only" htmlFor={`${id}-large`}>Your instructions</label>
                      <Lines id={`${id}-large`} text={text} tall onChange={onChange} />
                    </Dialog.Content>
                  </Dialog.Portal>
                </Dialog.Root>
              )}
            </div>
            <Lines id={id} text={text} onChange={done ? undefined : onChange} />
          </div>
          <Readers campaign={campaign} />
          {!done && <p className="sr-only" id={`${id}-help`}>Don’t put passwords, API keys or other secrets here. You connect tools in the next step.</p>}
        </section>
      )}
    </>
  );
}

const names = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** The team's faces, and who reads the rules in what order. */
function Readers({ campaign: { team, agentIds, orchestrator } }: { campaign: GuidedCampaign }) {
  const faces = flowAgents(agentIds, orchestrator);
  const lead = team.filter(({ id }) => id === orchestrator);
  const rest = team.filter(({ id }) => id !== orchestrator);
  return (
    <div className="fc-readers">
      <span aria-hidden="true">
        {[...lead, ...rest].map(({ id }) => {
          const mascot = faces[id.slice(id.indexOf("__") + 2)]?.mascot ?? "stone";
          // eslint-disable-next-line @next/next/no-img-element -- the agent's mascot from public/
          return <span key={id}><img src={mascots[mascot].src ?? undefined} alt="" /></span>;
        })}
      </span>
      <p>{rest.length ? `The team lead reads this first, then updates ${names.format(rest.map(({ role }) => role))}.` : "The team lead reads this and works to it."}</p>
    </div>
  );
}
