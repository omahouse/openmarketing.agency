/**
 * Settings → Updates & backups: the copies of OMA's data on this host, making one, deleting one, and going back to one. Both a
 * backup and a rollback stop this Console for a while, so the page keeps asking through that.
 */

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

import { Cushion } from "@/components/design-system";
import { backupProgress, dataSize, fetchBackups, isBackingUp, type Backup, type BackupChange, type BackupStatus } from "@/lib/backups";

const askEvery = 2_000;
const quietFor = 5 * 60_000;

function title(backup: Backup) {
  if (backup.kind === "failed") return "Data of a change that failed";
  if (backup.kind === "manual") return "Made by you";
  return backup.version ? "Made before a version change" : "Made at the first install";
}

export function BackupSettings({ initial }: { initial: BackupStatus | null }) {
  const [status, setStatus] = useState(initial);
  const [pending, setPending] = useState(false);
  const [confirming, setConfirming] = useState<BackupChange>();
  const [error, setError] = useState<string>();
  const [quiet, setQuiet] = useState(false);
  const [unsupported, setUnsupported] = useState<string>();
  const rollingBack = useRef(false);
  const working = isBackingUp(status);
  // The page may have opened while OMA was stopped, and sizes come in after the list does.
  const waiting = working || status === null && !unsupported || Boolean(status?.backups.some((backup) => backup.size === null));

  useEffect(() => { if (working) rollingBack.current = status?.operation?.action === "rollback"; }, [working, status]);

  useEffect(() => {
    if (!waiting) return;
    let stale = false, asking = false, answered = Date.now();
    const timer = window.setInterval(async () => {
      if (asking) return;
      asking = true;
      const answer = await fetchBackups(), next = answer.status;
      asking = false;
      if (stale) return;
      // The version that came back may not have this page, and needs its own scripts loaded.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      if (answer.unsupported && rollingBack.current) { window.location.assign("/settings"); return; }
      if (answer.signedOut) { window.location.reload(); return; } // Loads the sign-in page, which comes back here.
      if (answer.unsupported) { setUnsupported(answer.error ?? "This host can’t manage backups from the Console yet."); return; }
      if (!next) { if (Date.now() - answered > quietFor) setQuiet(true); return; }
      answered = Date.now();
      setQuiet(false);
      // Everything around this page came from the data that was replaced.
      if (rollingBack.current && !isBackingUp(next) && next.operation?.state === "done") { window.location.reload(); return; }
      setStatus(next);
    }, askEvery);
    return () => { stale = true; window.clearInterval(timer); };
  }, [waiting]);

  async function send(change: BackupChange) {
    if (pending) return;
    setPending(true);
    setError(undefined);
    const answer = await fetchBackups(change);
    setPending(false);
    setConfirming(undefined);
    if (answer.status) setStatus(answer.status);
    else setError(answer.error ?? "The host didn’t answer. Try again.");
  }

  const operation = status?.operation;
  const editable = status?.editable !== false && !working;
  return (
    <section className="hst-card bkp-card" aria-labelledby="bkp-title">
      <div className="hst-card-top">
        <div>
          <h3 id="bkp-title">Backups</h3>
          <p>Copies of your campaigns, agents, brand, chats, settings and keys. They stay on this host.</p>
        </div>
        {status && editable && confirming?.action !== "create" &&
          <Cushion type="button" tone="navy" size="control" disabled={pending} onClick={() => setConfirming({ action: "create" })}>Back up now</Cushion>}
      </div>

      {!status && <p className="hst-note" role="status">
        {unsupported ?? <>The host isn’t answering. If a backup or a rollback is running, this page continues by itself. Otherwise run <code>oma status</code> on the host.</>}
      </p>}
      {confirming?.action === "create" && <Confirm label="Back up now" busy="Starting…" pending={pending} onConfirm={() => send(confirming)} onCancel={() => setConfirming(undefined)}>
        <p>OMA copies your data while everything keeps working. Then your agents and the Console pause for a moment, and work an agent has in progress stops.</p>
      </Confirm>}

      {working && <p className="bkp-progress" role="status">
        <LoaderCircle size={16} aria-hidden="true" />
        <span><strong>{operation!.action === "create" ? "Backing up" : `Going back to OMA ${operation!.to}`}</strong> {backupProgress(operation!)}</span>
      </p>}
      {working && quiet && <p className="bkp-problem" role="alert">The host hasn’t answered for a few minutes. Run <code>oma status</code> on the host.</p>}
      {!working && operation?.state === "failed" && <p className="bkp-problem" role="alert">{operation.message ?? "The last backup or rollback failed."}</p>}
      {!working && operation?.state === "done" && operation.action === "rollback" && operation.to === status?.installed && <p className="hst-note" role="status">
        OMA went back to a backup. The campaigns that were running are paused. Check what they published since that backup before you start them, or they may publish it again.
      </p>}
      {error && <p className="bkp-problem" role="alert">{error}</p>}

      {status && (status.backups.length ? <ul className="bkp-list">
        {status.backups.map((backup) => {
          const chosen = confirming && confirming.action !== "create" && confirming.id === backup.id ? confirming : undefined;
          return <li key={backup.id}>
            <div className="bkp-row">
              <div>
                <strong><time dateTime={backup.created_at} suppressHydrationWarning>{new Date(backup.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></strong>
                <small>{[title(backup), backup.version && `OMA ${backup.version}`, backup.size === null ? "Measuring…" : dataSize(backup.size)].filter(Boolean).join(" · ")}</small>
              </div>
              {editable && !chosen && <>
                {backup.restorable && <Cushion type="button" size="control" disabled={pending} aria-label={`Roll back to ${backup.id}`} onClick={() => setConfirming({ action: "rollback", id: backup.id })}>Roll back</Cushion>}
                <Cushion type="button" size="control" disabled={pending} aria-label={`Delete ${backup.id}`} onClick={() => setConfirming({ action: "delete", id: backup.id })}>Delete</Cushion>
              </>}
            </div>
            {chosen?.action === "delete" && <Confirm label="Delete backup" busy="Deleting…" pending={pending} onConfirm={() => send(chosen)} onCancel={() => setConfirming(undefined)}>
              <p>This can’t be undone.</p>
            </Confirm>}
            {chosen?.action === "rollback" && <Confirm label="Roll back" busy="Starting…" pending={pending} onConfirm={() => send(chosen)} onCancel={() => setConfirming(undefined)}>
              <p>OMA goes back to {backup.version === status.installed ? "this backup’s data" : `version ${backup.version} and this backup’s data`}.{backup.downloads && " It downloads that version first."}</p>
              <ul>
                <li><strong>Everything since then leaves the Console</strong>: campaigns, chats, settings and keys. Your password goes back too, and AI client keys you revoked since then work again.</li>
                <li><strong>Published posts stay published.</strong> Running campaigns come back paused, so you can check before they post something twice.</li>
                <li><strong>You can undo this.</strong> OMA saves today’s data as a new backup first.{backup.version !== status.installed && <> If the older Console has no Backups page, use <code>oma backup</code> on the host.</>}</li>
              </ul>
              <p>Hosted apps and Hosting settings don’t change.</p>
            </Confirm>}
          </li>;
        })}
      </ul> : <p className="hst-note">No backups yet. OMA makes one before each update.</p>)}

      {status?.editable === false && <p className="hst-note">The host operator turned off backup changes from the Console. On the host, run <code>oma backup</code>.</p>}
      {status && <div className="hst-foot"><p>
        {dataSize(status.free)} free on this host. OMA keeps the two newest automatic backups; yours stay until you delete them. If this disk fails, these backups are gone too, so keep
        a copy somewhere else. Hosted apps aren’t included; back them up on the host with <code>oma apps backup</code>.
      </p></div>}
    </section>
  );
}

function Confirm({ label, busy, pending, onConfirm, onCancel, children }: {
  label: string; busy: string; pending: boolean; onConfirm: () => void; onCancel: () => void; children: ReactNode;
}) {
  return <div className="bkp-confirm">
    <div className="hst-note">{children}</div>
    <div className="ds-row">
      <Cushion type="button" tone="navy" size="control" disabled={pending} onClick={onConfirm}>{pending ? busy : label}</Cushion>
      <Cushion type="button" size="control" disabled={pending} onClick={onCancel}>Cancel</Cushion>
    </div>
  </div>;
}
