"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { agents } from "@/components/design-system";
import { maintenanceBoard } from "@/lib/incidents";
import { taskHref } from "@/lib/tasks";

/**
 * The Maintenance agent's card: on or off duty, and the switch. On duty, the host assigns incidents to it; monitoring
 * continues either way.
 */
export function MaintenanceToggle({ enabled, openIncidents = false }: { enabled: boolean | null; openIncidents?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState<string>();
  const busy = pending || refreshing;

  async function change() {
    if (enabled === null || busy) return;
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/incidents/maintenance", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !enabled }),
      }).catch(() => null);
      const body: unknown = await response?.json().catch(() => null);
      if (!response?.ok) {
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined;
        setError(message ?? "Couldn’t change Maintenance. Try again.");
        return;
      }
      startRefresh(() => router.refresh());
    } finally { setPending(false); }
  }

  return <section className="inc-card inc-agent" aria-labelledby="maintenance-toggle-title">
    {/* eslint-disable-next-line @next/next/no-img-element -- the Maintenance agent's face from the design system */}
    {enabled && agents.clover.src && <span className="inc-face" aria-hidden="true"><img src={agents.clover.src} alt="" /></span>}
    <div className="inc-agent-name">
      <h2 id="maintenance-toggle-title">Maintenance</h2>
      {enabled !== null && <em className="inc-tag" data-tone={enabled ? "good" : undefined}>{enabled ? "On duty" : "Off duty"}</em>}
    </div>
    {enabled === null ? <p role="status">Couldn’t read the Maintenance setting from the host. On the host, run <code>oma maintenance status</code>.</p>
      : <p>{enabled ? openIncidents ? "Working on the open incident now." : "Fixes problems on your server when they come up."
        : "Problems still get recorded, but nobody is asked to fix them."}</p>}
    {enabled !== null && <div className="inc-agent-actions">
      {enabled ? <>
        <Link className="inc-soft" prefetch={false} href={taskHref(maintenanceBoard)}>Open its board</Link>
        <button type="button" className="inc-quiet" disabled={busy} onClick={change}>{busy ? "Saving…" : "Take it off duty"}</button>
      </> : <button type="button" className="inc-primary" disabled={busy} onClick={change}>{busy ? "Saving…" : "Put it on duty"}</button>}
    </div>}
    {error && <p role="alert" className="inc-problem">{error}</p>}
  </section>;
}
