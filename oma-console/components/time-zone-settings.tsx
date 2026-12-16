/** "Your time zone: … · Change": the one zone OMA, every campaign role and their schedules use. */

"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Check } from "lucide-react";

import { Cushion } from "@/components/design-system";
import { browserTimeZone, savedTimeZone, timeZoneChoices, type SavedTimeZone, type TimeZoneUpdate } from "@/lib/time-zone";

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

type Load = { status: "loading" } | { status: "ready"; zone: SavedTimeZone } | { status: "failed"; error: string };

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
    <section className="ds-panel ds-section" aria-labelledby="time-zone-heading">
      <h3 id="time-zone-heading">Time zone</h3>
      <p className="ds-lead">OMA and every campaign use it for dates, schedules and post times.</p>
      {load.status === "loading" && <p role="status">Loading your time zone…</p>}
      {load.status === "failed" && <div className="ds-savebar">
        <p className="ds-problem" role="alert">{load.error}</p>
        <Cushion type="button" tone="navy" size="control" onClick={() => setLoad({ status: "loading" })}>Try again</Cushion>
      </div>}
      {load.status === "ready" && !editing && <p role="status">
        Your time zone: <strong>{current || "Not set"}</strong>
        {" · "}<button type="button" className="ds-link-btn" onClick={startEditing}>{current ? "Change" : "Set it"}</button>
      </p>}
      {load.status === "ready" && !editing && saved && <p className="ds-saved" role="status">
        <Check size={15} strokeWidth={3} aria-hidden="true" />
        {load.zone.rolesPending ? "Saved. A busy campaign takes it at its next update." : "Saved for OMA and every campaign"}
      </p>}
      {load.status === "ready" && editing && <form className="ds-group" onSubmit={save}>
        <div className="ds-field">
          <label htmlFor="time-zone">Time zone</label>
          <select className="ds-input" id="time-zone" value={choice} disabled={saving}
            onChange={(event) => setChoice(event.target.value)}>
            {choices.map((zone) => <option key={zone} value={zone}>{zone.replaceAll("_", " ")}</option>)}
          </select>
        </div>
        <div className="ds-savebar">
          {error && <p className="ds-problem" role="alert">{error}</p>}
          <Cushion type="button" tone="white" size="control" disabled={saving} onClick={() => setEditing(false)}>Cancel</Cushion>
          <Cushion type="submit" tone="navy" size="control" disabled={saving || !choice || choice === current}>
            {saving ? "Saving…" : "Save"}
          </Cushion>
        </div>
      </form>}
    </section>
  );
}
