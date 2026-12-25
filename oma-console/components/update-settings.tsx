/**
 * Settings → Updates & backups: the installed OMA version, a newer one when it is out, and the update itself. The update replaces
 * the host's services and then this Console, so the page keeps asking through both and reloads into the new version.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";

import { Cushion } from "@/components/design-system";
import { LocalTime } from "@/components/local-time";
import { currentStep, fetchUpdates, isUpdating, releaseNotesUrl, updateSteps, type UpdateStatus } from "@/lib/updates";

const askEvery = 2_000;
const quietFor = 5 * 60_000;

export function UpdateSettings({ initial }: { initial: UpdateStatus | null }) {
  const [status, setStatus] = useState(initial);
  const [pending, setPending] = useState<"check" | "apply">();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string>();
  const [quiet, setQuiet] = useState(false);
  const [unsupported, setUnsupported] = useState<string>();
  const loaded = useRef(initial?.installed);
  const updating = isUpdating(status);
  // The page may have opened while an update had the host's services stopped.
  const waiting = updating || status === null && !unsupported;

  useEffect(() => {
    if (!waiting) return;
    let stale = false, answered = Date.now();
    const timer = window.setInterval(async () => {
      const answer = await fetchUpdates(), next = answer.status;
      if (stale) return;
      if (answer.signedOut) { window.location.reload(); return; } // Loads the sign-in page, which comes back here.
      if (answer.unsupported) { setUnsupported(answer.error); return; }
      if (!next) { if (Date.now() - answered > quietFor) setQuiet(true); return; }
      answered = Date.now();
      setQuiet(false);
      // The new Console serves new scripts; this page still runs the old ones.
      if (loaded.current && next.installed !== loaded.current && !isUpdating(next)) { window.location.reload(); return; }
      setStatus(next);
    }, askEvery);
    return () => { stale = true; window.clearInterval(timer); };
  }, [waiting]);

  async function send(change: Parameters<typeof fetchUpdates>[0] & object) {
    if (pending) return;
    setPending(change.action);
    setError(undefined);
    const answer = await fetchUpdates(change);
    setPending(undefined);
    setConfirming(false);
    if (answer.status) setStatus(answer.status);
    else setError(answer.error ?? "The host didn’t answer. Try again.");
  }

  const operation = status?.operation;
  const latest = status?.available ? status.latest : null;
  const editable = status?.editable !== false;
  return (
    <section className="hst-card upd-card" aria-labelledby="upd-title">
      <div className="hst-card-top">
        <div>
          <h3 id="upd-title">{!status ? "OMA updates" : updating ? `Updating to OMA ${operation!.to}` : latest ? `OMA ${latest} is available` : `OMA ${status.installed}`}</h3>
          <p>{!status ? "The version of OMA on this host." : updating ? `From OMA ${operation!.from}. You can leave this page; the update goes on.`
            : latest ? <>You have {status.installed}. <a href={releaseNotesUrl(latest)} target="_blank" rel="noreferrer">See what’s new</a></>
              : status.latest ? "This is the latest version." : "OMA hasn’t reached its release server yet."}</p>
        </div>
        {status && !updating && <Cushion type="button" size="control" disabled={Boolean(pending)} onClick={() => send({ action: "check" })}>
          {pending === "check" ? "Checking…" : "Check for updates"}
        </Cushion>}
      </div>

      {!status && <p className="hst-note" role="status">
        {unsupported ?? <>The host isn’t answering. If an update is running, this page continues by itself. Otherwise run <code>oma status</code> on the host.</>}
      </p>}

      {!updating && operation?.state === "failed" && <p className="upd-problem" role="alert">{operation.message ?? "The last update failed."}</p>}
      {!updating && operation?.state === "done" && operation.to === status?.installed && !latest &&
        <p className="upd-done" role="status"><Check size={16} strokeWidth={2.5} aria-hidden="true" />Updated from OMA {operation.from}.</p>}

      {updating && <ol className="upd-steps" aria-label="Update progress">
        {updateSteps.map((step, index) => {
          const at = currentStep(operation!.stage);
          const state = index < at ? "done" : index === at ? "now" : "next";
          return <li key={step.title} data-state={state} aria-current={state === "now" ? "step" : undefined}>
            <span className="upd-mark" aria-hidden="true">{state === "done" ? <Check size={14} strokeWidth={3} /> : state === "now" ? <LoaderCircle size={16} /> : null}</span>
            <span><strong>{step.title}</strong><small>{step.detail}</small></span>
          </li>;
        })}
      </ol>}
      {updating && quiet && <p className="upd-problem" role="alert">The host hasn’t answered for a few minutes. Run <code>oma status</code> on the host.</p>}

      {latest && !updating && (editable ? <div className="upd-offer">
        <p className="hst-note">
          OMA downloads and prepares the new version while everything keeps working. Then your agents and chat pause while they switch, and
          the Console restarts last. Work an agent has in progress stops at the switch. If anything fails, OMA goes back to {status!.installed}.
        </p>
        {confirming ? <div className="ds-row">
          <Cushion type="button" tone="navy" size="control" disabled={Boolean(pending)} onClick={() => send({ action: "apply", version: latest })}>
            {pending === "apply" ? "Starting…" : "Update now"}
          </Cushion>
          <Cushion type="button" size="control" disabled={Boolean(pending)} onClick={() => setConfirming(false)}>Not now</Cushion>
        </div> : <div className="ds-row">
          <Cushion type="button" tone="navy" size="control" onClick={() => setConfirming(true)}>Update to {latest}</Cushion>
        </div>}
      </div> : <p className="hst-note">The host operator turned off updates from the Console. On the host, run <code>oma upgrade</code>.</p>)}

      {error && <p className="upd-problem" role="alert">{error}</p>}
      {status && !updating && status.check_failed && <p className="upd-problem" role="status">OMA couldn’t reach its release server at the last check.</p>}
      {status?.cli_update && !updating && <p className="hst-note">The <code>oma</code> command on the host has its own update: <code>{status.cli_update}</code></p>}
      {status?.checked_at && !updating && <div className="hst-foot"><p>
        Last checked <LocalTime at={Date.parse(status.checked_at) / 1000} />.
        OMA checks about once an hour while the Console is open.
      </p></div>}
    </section>
  );
}
