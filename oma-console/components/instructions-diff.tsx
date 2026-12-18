/**
 * What one version of the owner's instructions changed: the owner's own text, then each teammate whose instructions
 * the team lead edited for it, as line diffs with the changed words marked and unchanged stretches folded.
 */

"use client";

import { useId, useState } from "react";
import { ChevronDown, ChevronsUpDown } from "lucide-react";

import { CrewAvatar, roleLabel } from "@/components/design-system";
import { changeCounts, diffRows, hunkCounts, type DiffLine, type Segment } from "@/lib/campaign-instructions";
import { agentRole } from "@/lib/onboarding-progress";
import type { DiffHunk, InstructionsVersionDetail } from "@/lib/server/agent-workspace";

/** A role slug such as "seo-specialist", as people read it: "SEO specialist". */
export function roleName(role: string) {
  return roleLabel(agentRole(role));
}

export function Counts({ added, removed }: { added: number; removed: number }) {
  const { spoken } = changeCounts({ added, removed });
  return (
    <span className="ins-counts">
      <span aria-hidden="true">
        {added > 0 && <span data-kind="added">+{added}</span>}
        {removed > 0 && <span data-kind="removed">−{removed}</span>}
        {!added && !removed && <span>±0</span>}
      </span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

const mark = { same: " ", added: "+", removed: "−" } as const;
const spoken = { same: "", added: "Added: ", removed: "Removed: " } as const;

function Words({ segments, kind }: { segments: Segment[]; kind: DiffLine["kind"] }) {
  if (!segments.length) return <span className="ins-blank">{"\u00a0"}</span>;
  return segments.map((segment, index) => !segment.changed ? <span key={index}>{segment.text}</span>
    : kind === "added" ? <ins key={index}>{segment.text}</ins> : <del key={index}>{segment.text}</del>);
}

function Line({ line }: { line: DiffLine }) {
  return (
    <div className="ins-line" data-kind={line.kind}>
      <span className="ins-mark" aria-hidden="true">{mark[line.kind]}</span>
      <span className="ins-text">{spoken[line.kind] && <span className="sr-only">{spoken[line.kind]}</span>}
        <Words segments={line.segments} kind={line.kind} /></span>
    </div>
  );
}

/** One line diff: removed lines marked −, added lines +, and unchanged stretches folded behind a button. */
export function DiffView({ hunks, label, empty }: { hunks: DiffHunk[]; label: string; empty: string }) {
  const rows = diffRows(hunks);
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  const id = useId();
  if (!rows.length) return <p className="set-fine ins-nochange">{empty}</p>;
  return (
    <div className="ins-diff" role="group" aria-label={label}>
      {rows.map((row) => {
        if (row.kind !== "skip") return <Line key={row.key} line={row} />;
        const open = shown.has(row.key);
        const count = row.lines.length;
        return (
          <div key={row.key} className="ins-fold">
            <button type="button" className="ins-skip" aria-expanded={open} aria-controls={`${id}-${row.key}`}
              onClick={() => setShown((current) => {
                const next = new Set(current);
                if (open) next.delete(row.key); else next.add(row.key);
                return next;
              })}>
              <ChevronsUpDown size={13} strokeWidth={2.4} aria-hidden="true" />
              {open ? "Hide" : "Show"} {count} unchanged {count === 1 ? "line" : "lines"}
            </button>
            <div id={`${id}-${row.key}`} hidden={!open}>
              {open && row.lines.map((line) => <Line key={line.key} line={line} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AgentChange({ edit }: { edit: InstructionsVersionDetail["edits"][number] }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  const name = roleName(edit.role);
  return (
    <section className="ins-block" aria-labelledby={`${id}-h`}>
      <h4 id={`${id}-h`} className="ins-block-h">
        <button type="button" className="ins-agent" aria-expanded={open} aria-controls={`${id}-diff`} onClick={() => setOpen(!open)}>
          <CrewAvatar role={edit.role} size={22} title="" />
          <span className="ins-agent-name">{name}’s instructions</span>
          <Counts {...hunkCounts(edit.hunks)} />
          <ChevronDown size={15} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </h4>
      <div id={`${id}-diff`} hidden={!open}>
        {open && <DiffView hunks={edit.hunks} label={`Changes to ${name}’s instructions`} empty="Back to how they were; nothing differs." />}
      </div>
    </section>
  );
}

/** The owner's change, the team lead's note and each affected teammate's change for one version. */
export function VersionChanges({ detail, summary, pending }: {
  detail: InstructionsVersionDetail;
  /** The team lead's own summary of what it changed, once it applied the version. */
  summary: string | null;
  pending: boolean;
}) {
  const own = hunkCounts(detail.instructions.hunks);
  return (
    <div className="ins-changes">
      <section className="ins-block" aria-label="Your instructions">
        <h4 className="ins-block-h"><span className="ins-block-title">Your instructions</span><Counts {...own} /></h4>
        <DiffView hunks={detail.instructions.hunks} label="Changes to your instructions" empty="Your text didn’t change." />
      </section>
      {summary && <p className="ins-summary"><b>Team lead’s note</b>{summary}</p>}
      {detail.edits.length > 0 ? detail.edits.map((edit) => <AgentChange key={edit.agentId} edit={edit} />)
        : <p className="set-fine">{pending ? "The team lead hasn’t changed any teammate’s instructions for this version yet."
          : "No teammate’s instructions changed for this version."}</p>}
    </div>
  );
}
