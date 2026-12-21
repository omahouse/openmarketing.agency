/** Settings → Agents → Time zone: the one zone OMA, every campaign role and their schedules use, and Change. */

"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check } from "lucide-react";

import { browserTimeZone, savedTimeZone, timeZoneChoices, type SavedTimeZone, type TimeZoneUpdate } from "@/lib/time-zone";
import { SectionSkeleton } from "@/components/skeleton-parts";

const loadFailure = "Could not load your time zone. Try again in a moment.";
const saveFailure = "Could not save your time zone. Try again.";

export async function requestTimeZone(update?: TimeZoneUpdate, signal?: AbortSignal): Promise<SavedTimeZone> {
  const response = await fetch("/api/settings/time-zone", update ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update),
  } : { method: "GET", cache: "no-store", signal }).catch(() => null);
  const data: unknown = await response?.json().catch(() => null);
  const saved = savedTimeZone.safeParse(data);
  if (response?.ok && saved.success) return saved.data;
  const message = (data as { error?: unknown } | null)?.error;
  throw new Error(typeof message === "string" && message ? message : update ? saveFailure : loadFailure);
}

/** "UTC+05:45" for a zone, as of now; empty when the browser doesn't know the zone. */
export function utcOffset(zone: string, at = new Date()) {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(at).find((part) => part.type === "timeZoneName")?.value ?? "";
    return name === "GMT" ? "UTC+00:00" : name.replace(/^GMT/, "UTC");
  } catch {
    return "";
  }
}

type Load = { status: "loading" } | { status: "ready"; zone: SavedTimeZone } | { status: "failed"; error: string };

const usedFor = ["Dates", "Schedules", "Post times"];

function Tick({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d="M3.75 10.5L6.375 13.125L14.25 4.875" stroke="#2F7A45" strokeWidth="1.125" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function TimeZoneSettings() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (load.status !== "loading") return;
    const controller = new AbortController();
    void requestTimeZone(undefined, controller.signal).then(
      (zone) => { if (!controller.signal.aborted) setLoad({ status: "ready", zone }); },
      (failure: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: "failed", error: failure instanceof Error ? failure.message : loadFailure });
      },
    );
    return () => controller.abort();
  }, [load.status]);

  const current = load.status === "ready" ? load.zone.timezone : "";
  const choices = useMemo(() => timeZoneChoices(current), [current]);

  function startEditing() {
    setChoice(current || browserTimeZone() || "UTC");
    setError(undefined);
    setSaved(false);
    setEditing(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !choice) return;
    setSaving(true);
    setError(undefined);
    try {
      const zone = await requestTimeZone({ timezone: choice });
      setLoad({ status: "ready", zone });
      setEditing(false);
      setSaved(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : saveFailure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="agt-panel-head">
        <div>
          <h2 id="agt-panel-time-zone">Time zone</h2>
          <p>When OMA says 6 PM, this is whose 6 PM it means.</p>
        </div>
      </div>
      {load.status === "loading" && <SectionSkeleton label="Loading your time zone…" shape="fields" count={1} bare />}
      {load.status === "failed" && <div className="agt-foot">
        <p className="agt-problem" role="alert">{load.error}</p>
        <button type="button" className="agt-primary" onClick={() => setLoad({ status: "loading" })}>Try again</button>
      </div>}
      {load.status === "ready" && !editing && <div className="agt-zone" role="status">
        <span className="agt-zone-clock" aria-hidden="true">
          <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
            <path d="M27.5 15C27.5 21.9036 21.9036 27.5 15 27.5C8.09644 27.5 2.5 21.9036 2.5 15C2.5 8.09644 8.09644 2.5 15 2.5C21.9036 2.5 27.5 8.09644 27.5 15Z" stroke="#14232E" strokeWidth="1.875" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M15 10V15L17.5 17.5" stroke="#14232E" strokeWidth="1.875" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        <div>
          <strong>{current ? current.replaceAll("_", " ") : "Not set"}</strong>
          {current && <span>{utcOffset(current)}</span>}
        </div>
        <button type="button" className="agt-soft" onClick={startEditing} aria-label={current ? "Change time zone" : "Set time zone"}>
          {current ? "Change" : "Set it"}
        </button>
      </div>}
      {load.status === "ready" && editing && <form className="agt-zone-form" onSubmit={save}>
        <div className="agt-field">
          <label htmlFor="time-zone">Time zone</label>
          <select className="agt-input" id="time-zone" value={choice} disabled={saving} onChange={(event) => setChoice(event.target.value)}>
            {choices.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
          </select>
        </div>
        <div className="agt-foot">
          {error ? <p className="agt-problem" role="alert">{error}</p> : <p>Campaigns take a new zone at their next update.</p>}
          <button type="button" className="agt-soft" disabled={saving} onClick={() => setEditing(false)}>Cancel</button>
          <button type="submit" className="agt-primary" disabled={saving || !choice || choice === current}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </form>}
      {load.status === "ready" && !editing && saved && <p className="agt-saved" role="status">
        <Check size={15} strokeWidth={3} aria-hidden="true" />
        {load.zone.rolesPending ? "Saved. A busy campaign takes it at its next update." : "Saved for OMA and every campaign"}
      </p>}
      <div className="agt-used">
        <p>OMA and every campaign use it for</p>
        <ul>{usedFor.map((item) => <li key={item}><Tick size={16} />{item}</li>)}</ul>
      </div>
    </>
  );
}
