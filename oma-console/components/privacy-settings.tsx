/**
 * Settings → Privacy: the switch for anonymous product analytics, with plainly what OMA counts and what it never sends.
 * The choice is the installation's (the host's `.oma/analytics.json`), so it covers the Console, the CLI and the agents.
 */

"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";

import { followAnalyticsChoice } from "@/components/product-analytics";
import type { AnalyticsState } from "@/lib/product-analytics";

const counted = [
  ["Pages you open", "By route only, like /campaigns/:id/plan"],
  ["Features you use", "Setup steps, tools and channels, by kind. Clicks have every word masked"],
  ["How campaigns run", "Drafted, edited, skipped, approved, published or failed"],
  ["How your agents work", "Tasks finished, public model names, tokens and cost"],
  ["Install and start", "OMA version, OS and which CLI commands ran"],
  ["Errors in OMA", "The kind of error and where in OMA’s code, never its message"],
];
const neverSent = [
  "Your brand material, drafts, posts or chat messages",
  "Links, page titles, file names or account names",
  "Email addresses, passwords or keys",
  "Recordings of your screen",
];

export function PrivacySettings({ setting }: { setting: AnalyticsState | null }) {
  const [current, setCurrent] = useState(setting);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function change() {
    if (!current || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const response = await fetch("/api/settings/analytics", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: !current.enabled }),
      }).catch(() => null);
      const body: unknown = await response?.json().catch(() => null);
      if (!response?.ok || !body || typeof body !== "object" || !("enabled" in body) || typeof body.enabled !== "boolean") {
        const message = body && typeof body === "object" && "error" in body && typeof body.error === "string" ? body.error : undefined;
        setError(message ?? "Couldn’t change product analytics. Try again.");
        return;
      }
      setCurrent({ ...current, enabled: body.enabled });
      followAnalyticsChoice(body.enabled);
    } finally { setPending(false); }
  }

  return (
    <section className="hst-card prv-card" aria-labelledby="prv-title">
      <div className="hst-card-top">
        <div>
          <h3 id="prv-title">Product analytics</h3>
          <p>Anonymous usage data that shows the OMA team which features work and where people get stuck.</p>
        </div>
        {current && <button type="button" role="switch" className="agt-switch" aria-checked={current.enabled} aria-labelledby="prv-title"
          disabled={pending} onClick={change} />}
      </div>
      {!current ? <p className="prv-note" role="status">
        Couldn’t read this setting from the host. On the host, run <code>oma analytics status</code>.
      </p> : <p className="prv-state" role="status" data-on={current.enabled || undefined}>
        {pending ? "Saving…" : current.enabled ? "On for this installation: the Console, the CLI and your agents."
          : "Off. OMA sends no usage data from this installation."}
      </p>}
      <div className="prv-lists">
        <div>
          <h4>What OMA counts</h4>
          <ul>{counted.map(([title, detail]) => <li key={title}>
            <Check size={15} strokeWidth={2.5} aria-hidden="true" /><span><strong>{title}</strong><small>{detail}</small></span>
          </li>)}</ul>
        </div>
        <div>
          <h4>What it never sends</h4>
          <ul>{neverSent.map((item) => <li key={item}><X size={15} strokeWidth={2.5} aria-hidden="true" /><span>{item}</span></li>)}</ul>
        </div>
      </div>
      <div className="hst-foot">
        <p>
          {current && <>Anonymous installation ID <code>{current.installId}</code>. </>}
          On the host, <code>oma analytics disable</code> or <code>DO_NOT_TRACK=1</code> turns it off too.
        </p>
      </div>
      {error && <p className="prv-problem" role="alert">{error}</p>}
    </section>
  );
}
