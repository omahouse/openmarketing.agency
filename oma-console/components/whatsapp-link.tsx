/** The WhatsApp connect dialog's body: the linked-device QR code, its steps, and saving the link once it is scanned. */

"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { DialogFoot, DialogGuide, DialogSteps, Spinner } from "@/components/channel-dialog-parts";
import type { ChannelSettings, WhatsAppLinkRequest, WhatsAppLinkStatus } from "@/lib/channel-settings";

class LinkError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function requestLink<T>(request: WhatsAppLinkRequest, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/workspace/channels/whatsapp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    cache: "no-store",
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new LinkError(typeof payload?.error === "string" ? payload.error : "Could not reach WhatsApp setup.", response.status);
  }
  if (!payload) throw new Error("The agent returned an invalid WhatsApp setup response.");
  return payload;
}

function LinkCode({ rows }: { rows: string[] }) {
  const size = rows.length;
  const path = rows.flatMap((row, y) => Array.from(row, (pixel, x) =>
    pixel === "1" ? `M${x} ${y}h1v1h-1z` : "",
  )).join("");
  return (
    <svg className="channel-link-code" viewBox={`0 0 ${size} ${size}`} role="img"
      aria-label="WhatsApp linked-device QR code" shapeRendering="crispEdges">
      <path d={path} fill="currentColor" />
    </svg>
  );
}

function LinkSteps({ children }: { children?: ReactNode }) {
  return (
    <DialogSteps>
      <li>Open WhatsApp on your phone.</li>
      <li><strong>iPhone</strong>: Settings → Linked devices. <strong>Android</strong>: three-dot menu → Linked devices.</li>
      <li>Tap <strong>Link a device</strong> and scan this code.</li>
      {children}
    </DialogSteps>
  );
}

/**
 * Links a phone: asks the agent for a pairing as soon as it opens, shows its QR code, and saves the link with
 * Save connection. Pressed before the scan is accepted, Save waits for WhatsApp ("Connecting…") and then saves.
 */
function WhatsAppPairing({ reset, onCancel, onSaved }: { reset: boolean; onCancel: () => void; onSaved: () => void }) {
  const [pairing, setPairing] = useState<WhatsAppLinkStatus>();
  const [starting, setStarting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [wantSave, setWantSave] = useState(false);
  const [error, setError] = useState("");
  const [guide, setGuide] = useState(false);
  const current = useRef<string | undefined>(undefined);
  const saved = useRef(false);
  const waiting = pairing?.state === "starting" || pairing?.state === "waiting";
  const accepted = pairing?.state === "connected";

  async function save(pairingId: string) {
    setSaving(true);
    setError("");
    try {
      await requestLink<{ ok: true }>({ action: "apply", pairingId });
      saved.current = true;
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the WhatsApp link.");
      setWantSave(false);
      if (failure instanceof LinkError && failure.status === 410) setPairing(undefined);
    } finally {
      setSaving(false);
    }
  }

  // Save pressed before the scan was accepted waits for WhatsApp, then saves the link at once.
  const settle = useEffectEvent((next: WhatsAppLinkStatus) => {
    if (next.state === "connected" && wantSave) void save(next.pairingId);
    else if (next.state !== "starting" && next.state !== "waiting") setWantSave(false);
  });

  // Ask for a pairing when the dialog opens, and let go of it when the dialog closes without saving.
  useEffect(() => {
    const abort = new AbortController();
    requestLink<WhatsAppLinkStatus>({ action: "start", reset }, abort.signal).then((next) => {
      current.current = next.pairingId;
      setPairing(next);
    }, (failure: unknown) => {
      if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not start the WhatsApp link.");
    }).finally(() => {
      if (!abort.signal.aborted) setStarting(false);
    });
    return () => {
      abort.abort();
      if (current.current && !saved.current) void requestLink({ action: "cancel", pairingId: current.current }).catch(() => undefined);
    };
  }, [reset]);

  useEffect(() => {
    if (!pairing || !waiting) return;
    const pairingId = pairing.pairingId;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const next = await requestLink<WhatsAppLinkStatus>({ action: "status", pairingId }, abort.signal);
        if (!abort.signal.aborted) {
          setError("");
          setPairing(next);
          if (next.state !== "starting" && next.state !== "waiting") settle(next);
        }
      } catch (failure) {
        if (abort.signal.aborted) return;
        if (failure instanceof LinkError && failure.status === 410) {
          setError(failure.message);
          setPairing(undefined);
          setWantSave(false);
        } else {
          setError("Could not check the WhatsApp link. Retrying…");
          timer = setTimeout(poll, 3000);
        }
      }
    }

    timer = setTimeout(poll, 1500);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [pairing, waiting]);

  async function newCode() {
    const old = current.current;
    setPairing(undefined);
    setWantSave(false);
    setError("");
    setStarting(true);
    current.current = undefined;
    try {
      if (old) await requestLink({ action: "cancel", pairingId: old }).catch(() => undefined);
      const next = await requestLink<WhatsAppLinkStatus>({ action: "start", reset: false });
      current.current = next.pairingId;
      setPairing(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not start the WhatsApp link.");
    } finally {
      setStarting(false);
    }
  }

  const connecting = wantSave || saving;
  const ended = !starting && !waiting && !accepted;
  const problem = error || pairing?.error;
  const statusLine = (starting && !pairing) || connecting || accepted || pairing?.state === "expired";
  return (
    <>
      <div className="chn-body" hidden={guide}>
        <div className="chn-link">
          <div className="chn-qr" data-dim={connecting || ended || accepted || undefined}>
            {pairing?.qr ? <LinkCode rows={pairing.qr} /> : starting && <span className="chn-qr-wait"><Spinner /></span>}
          </div>
          <LinkSteps>
            {!connecting && (
              <p className="chn-expired">QR expired? Select <button type="button" disabled={starting} onClick={() => void newCode()}>
                Show a new code</button>.</p>
            )}
          </LinkSteps>
        </div>
        {starting && !pairing && <p className="chn-status" role="status"><Spinner />Preparing your WhatsApp QR code…</p>}
        {connecting && (
          <p className="chn-status" role="status"><Spinner />Waiting for WhatsApp to accept the scan. This takes up to 30 seconds.</p>
        )}
        {accepted && !connecting && <p className="chn-status" role="status">WhatsApp accepted the scan. Save the connection to finish.</p>}
        {pairing?.state === "expired" && <p className="chn-status" role="status">The QR code expired. Show a new code to try again.</p>}
        {problem && <p className="chn-problem" role="alert">{problem}</p>}
      </div>
      <DialogGuide platform="whatsapp" open={guide} />
      <DialogFoot guide={guide} onGuide={() => setGuide(!guide)} tall={!guide && !statusLine && !problem}>
        <button type="button" className="chn-tertiary" disabled={saving} onClick={onCancel}>Cancel</button>
        <button type="button" className="chn-primary" data-busy={connecting || undefined}
          disabled={connecting || !(waiting || accepted)}
          onClick={() => (accepted && pairing ? void save(pairing.pairingId) : setWantSave(true))}>
          {connecting ? "Connecting…" : "Save connection"}
        </button>
      </DialogFoot>
    </>
  );
}

/**
 * WhatsApp's dialog. A phone that isn't linked yet, or whose link broke, goes straight to the QR code; a linked one
 * shows how it answers, with Disconnect or Reconnect (`toggle`) and a way to link again.
 */
export function WhatsAppPanel({ connection, toggle, busy, onCancel, onSaved }: {
  connection: ChannelSettings["connections"]["whatsapp"];
  /** Disconnect or Reconnect, when the link is saved. */
  toggle: ReactNode;
  busy: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [relink, setRelink] = useState(false);
  const [guide, setGuide] = useState(false);
  const broken = connection.state === "fatal";
  if (!connection.disabled && (relink || broken || !connection.configured)) {
    return <WhatsAppPairing reset={broken} onCancel={onCancel} onSaved={onSaved} />;
  }
  const linked = connection.state === "connected" && !connection.disabled;
  return (
    <>
      <div className="chn-body" hidden={guide}>
        {linked && <p className="chn-text">Your agent answers you in <strong>Message yourself</strong>. Send <strong>Hello</strong> there to test it.</p>}
        {connection.disabled && <p className="chn-text">Reconnect to resume messages. To remove the device from your WhatsApp account, open <strong>Linked devices</strong> on your phone.</p>}
        {!linked && !connection.disabled && <p className="chn-status" role="status"><Spinner />The link is saved. WhatsApp connects within 30 seconds.</p>}
      </div>
      <DialogGuide platform="whatsapp" open={guide} />
      <DialogFoot guide={guide} onGuide={() => setGuide(!guide)}>
        {toggle}
        {!linked && !connection.disabled && <button type="button" className="chn-tertiary" disabled={busy} onClick={() => setRelink(true)}>Relink WhatsApp</button>}
        <button type="button" className="chn-secondary" onClick={onCancel}>Close</button>
      </DialogFoot>
    </>
  );
}
