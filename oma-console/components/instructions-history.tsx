/**
 * Every version of the owner's instructions, newest first: when and how it was saved, where it stands, a preview,
 * the teammates the team lead changed for it, and what it changed, loaded when the owner opens it. The version in
 * effect can be undone; an undone version can be redone exactly, and an older one restored for the team lead.
 */

"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition } from "react";
import { ChevronDown, Redo2, RotateCcw, Undo2 } from "lucide-react";

import {
  applyCampaignInstructionsAction, loadInstructionsVersionAction, undoCampaignInstructionsAction, type InstructionsVersionResult,
} from "@/app/actions/workspace";
import { Cushion, HarborDialog } from "@/components/design-system";
import { Counts, roleName, VersionChanges } from "@/components/instructions-diff";
import {
  changeCopy, changeNotice, textPreview, versionMeta, versionState, type VersionChange,
} from "@/lib/campaign-instructions";
import type { CampaignInstructions, InstructionsVersion } from "@/lib/server/agent-workspace";
import { SectionSkeleton } from "@/components/skeleton-parts";

/** A version's details change while the team lead works on it, so a loaded diff is kept per version and state. */
function detailKey(version: InstructionsVersion) {
  return [version.version, version.state, ...version.edits.map(({ agentId, added, removed }) => `${agentId}:${added}:${removed}`)].join("|");
}

type Loaded = Record<string, InstructionsVersionResult>;

function Changes({ campaignId, version, loaded, onLoaded, onRetry }: {
  campaignId: string; version: InstructionsVersion; loaded?: InstructionsVersionResult;
  onLoaded: (key: string, result: InstructionsVersionResult) => void; onRetry: (key: string) => void;
}) {
  const key = detailKey(version);
  const missing = !loaded;
  useEffect(() => {
    if (!missing) return;
    let live = true;
    loadInstructionsVersionAction(campaignId, version.version).then(
      (result) => { if (live) onLoaded(key, result); },
      () => { if (live) onLoaded(key, { error: "Couldn’t load what this version changed." }); });
    return () => { live = false; };
  }, [campaignId, version.version, key, missing, onLoaded]);

  if (!loaded) return <SectionSkeleton label="Loading the changes…" shape="lines" count={4} bare />;
  if (!loaded.detail) {
    return (
      <p className="ins-problem" role="alert">{loaded.error ?? "Couldn’t load what this version changed."}{" "}
        <button type="button" className="set-quiet" onClick={() => onRetry(key)}>Try again</button></p>
    );
  }
  return <VersionChanges detail={loaded.detail} summary={version.summary?.trim() || null} pending={version.state === "pending"} />;
}

function Confirm({ campaignId, change, version, started, dirty, onDone, onClose }: {
  campaignId: string; change: VersionChange; version: InstructionsVersion; started: boolean;
  /** The editor holds edits that the change would replace. */
  dirty: boolean;
  onDone: (saved: CampaignInstructions, notice: string) => void; onClose: () => void;
}) {
  const [busy, start] = useTransition();
  const [error, setError] = useState<string>();
  const done = useRef(false);
  const copy = changeCopy(change, version, started);
  const run = change === "undo" ? undoCampaignInstructionsAction : applyCampaignInstructionsAction;
  const agents = change === "restore" ? [] : version.edits;

  function confirm() {
    setError(undefined);
    start(async () => {
      const result = await run(campaignId, version.version)
        .catch(() => ({ error: "Couldn’t reach the agent. Try again.", saved: undefined }));
      if (result.saved) {
        done.current = true;
        onDone(result.saved, changeNotice(change, version.version, result.saved));
      } else {
        setError(result.error ?? "That didn’t go through. Reload the instructions and try again.");
      }
    });
  }

  return (
    <HarborDialog title={copy.title} description={copy.body} busy={busy} onClose={onClose}
      onCloseAutoFocus={(event) => { if (done.current) event.preventDefault(); }}>
      <div className="ds-group">
        {agents.length > 0 && (
          <ul className="ins-who" aria-label="Teammates whose instructions change">
            {agents.map((edit) => <li key={edit.agentId}>{roleName(edit.role)}</li>)}
          </ul>
        )}
        {dirty && <p className="ds-warn">Your unsaved edits in the editor will be replaced by the instructions this puts in effect.</p>}
        {error && <p className="ds-problem" role="alert">{error}</p>}
        <div className="ds-dialog-foot">
          <Cushion type="button" size="control" onClick={onClose} disabled={busy}>Cancel</Cushion>
          <Cushion type="button" tone="navy" size="control" onClick={confirm} disabled={busy}>{busy ? copy.busy : copy.confirm}</Cushion>
        </div>
      </div>
    </HarborDialog>
  );
}

function Version({ campaignId, version, current, started, open, onToggle, onChange, loaded, onLoaded, onRetry }: {
  campaignId: string; version: InstructionsVersion; current: number | null; started: boolean; open: boolean;
  onToggle: () => void; onChange: (change: VersionChange) => void;
  loaded?: InstructionsVersionResult; onLoaded: (key: string, result: InstructionsVersionResult) => void; onRetry: (key: string) => void;
}) {
  const id = useId();
  const state = versionState(version, { current, started });
  const preview = textPreview(version.text);
  const n = version.version;
  return (
    <li className="ins-version" data-current={n === current ? "" : undefined}>
      <div className="ins-row">
        <div className="ins-main">
          <div className="ins-title">
            <h3 id={`${id}-h`}>Version {n}</h3>
            <span className="ins-pill" data-tone={state.tone}>{state.label}</span>
          </div>
          <p className="set-fine" suppressHydrationWarning>{versionMeta(version)}</p>
          <p className="ins-preview" data-empty={preview ? undefined : ""}>{preview ?? "Cleared the instructions"}</p>
          {version.edits.length > 0 && (
            <ul className="ins-agents" aria-label="Teammates changed">
              {version.edits.map((edit) => <li key={edit.agentId}>{roleName(edit.role)} <Counts added={edit.added} removed={edit.removed} /></li>)}
            </ul>
          )}
        </div>
        <div className="ins-actions">
          {version.canUndo && (
            <button type="button" className="set-quiet" onClick={() => onChange("undo")} aria-label={`Undo version ${n}`}>
              <Undo2 size={15} strokeWidth={2.4} aria-hidden="true" />Undo</button>
          )}
          {version.applyMode === "redo" && (
            <button type="button" className="set-quiet" onClick={() => onChange("redo")} aria-label={`Redo version ${n}`}>
              <Redo2 size={15} strokeWidth={2.4} aria-hidden="true" />Redo</button>
          )}
          {version.applyMode === "restore" && (
            <button type="button" className="set-quiet" onClick={() => onChange("restore")} aria-label={`Restore version ${n}`}>
              <RotateCcw size={15} strokeWidth={2.4} aria-hidden="true" />Restore</button>
          )}
          <button type="button" className="ins-toggle" aria-expanded={open} aria-controls={`${id}-changes`} onClick={onToggle}>
            Changes<span className="sr-only"> in version {n}</span>
            <ChevronDown size={15} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div id={`${id}-changes`} className="ins-open" hidden={!open}>
        {open && <Changes campaignId={campaignId} version={version} loaded={loaded} onLoaded={onLoaded} onRetry={onRetry} />}
      </div>
    </li>
  );
}

export function InstructionsHistory({ campaignId, instructions, dirty, onChanged }: {
  campaignId: string;
  instructions: CampaignInstructions;
  dirty: boolean;
  /** An undo, redo or restore went through: the instructions as they now stand. */
  onChanged: (saved: CampaignInstructions) => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  const [loaded, setLoaded] = useState<Loaded>({});
  const [asking, setAsking] = useState<{ change: VersionChange; version: number } | null>(null);
  const [notice, setNotice] = useState("");
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const onLoaded = useCallback((key: string, result: InstructionsVersionResult) => setLoaded((all) => ({ ...all, [key]: result })), []);
  const onRetry = useCallback((key: string) => setLoaded((all) => {
    const next = { ...all };
    delete next[key];
    return next;
  }), []);
  const { versions, current, started } = instructions;
  const confirming = asking && versions.find(({ version }) => version === asking.version);

  return (
    <section className="set-section ins-history" aria-labelledby="set-instructions-history">
      <div className="set-head">
        <h2 id="set-instructions-history" className="cmp-h2">History</h2>
        {versions.length > 0 && <span>Each save is a version. Open one to see what changed in your instructions and in each teammate’s.</span>}
      </div>
      <p ref={noticeRef} className="set-saved" role="status" tabIndex={-1} hidden={!notice}>{notice}</p>
      {versions.length === 0 ? <p className="set-fine">Nothing saved yet. Each save becomes a version you can open later.</p> : (
        <ol className="ins-versions">
          {versions.map((version) => (
            <Version key={version.version} campaignId={campaignId} version={version} current={current} started={started}
              open={open.has(version.version)} loaded={loaded[detailKey(version)]} onLoaded={onLoaded} onRetry={onRetry}
              onToggle={() => setOpen((all) => {
                const next = new Set(all);
                if (next.has(version.version)) next.delete(version.version); else next.add(version.version);
                return next;
              })}
              onChange={(change) => { setNotice(""); setAsking({ change, version: version.version }); }} />
          ))}
        </ol>
      )}
      {asking && confirming && (
        <Confirm campaignId={campaignId} change={asking.change} version={confirming} started={started} dirty={dirty}
          onClose={() => setAsking(null)}
          onDone={(saved, text) => {
            onChanged(saved);
            setNotice(text);
            setAsking(null);
            // The button that opened the dialog may be gone now; the outcome takes focus so it's read out.
            requestAnimationFrame(() => noticeRef.current?.focus());
          }} />
      )}
    </section>
  );
}
