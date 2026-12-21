"use client";

/** What a campaign's dashboard tracks and why, from the monitoring plan oma-agent wrote when the campaign started. */

import Link from "next/link";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";

import type { MonitoringPlan, MonitoringPlanView } from "@/lib/server/campaign-monitoring";
import { campaignPath } from "@/lib/console-links";

const windows: Record<string, string> = {
  daily: "daily", weekly: "weekly", "28d": "28 days", "per-send": "per send", lifetime: "all time",
};

async function request(path: string, options?: RequestInit): Promise<MonitoringPlanView> {
  const response = await fetch(path, { ...options, cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Couldn’t load the monitoring plan.");
  return { plan: null, planning: false, ...result };
}

/** Headline measures first, keeping the plan's order within each group. */
export function orderedMeasures(plan: MonitoringPlan) {
  return [...plan.measures.filter((measure) => measure.headline), ...plan.measures.filter((measure) => !measure.headline)];
}

export function CampaignMonitoringPlan({ id, dashboardGeneratedAt, onPlan }: {
  id: string; dashboardGeneratedAt?: number;
  /** Whether the campaign has a plan, after every read; false when it can't be read. */
  onPlan?: (hasPlan: boolean) => void;
}) {
  const path = `/api/campaigns/${id}/monitoring`;
  const [view, setView] = useState<MonitoringPlanView>();
  const [error, setError] = useState("");
  const [asked, setAsked] = useState(0);
  const reportPlan = useEffectEvent((hasPlan: boolean) => onPlan?.(hasPlan));

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function update() {
      try {
        const result = await request(path, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setView(result);
        setError("");
        reportPlan(Boolean(result.plan));
        if (result.planning) timer = setTimeout(update, 3000);
      } catch (problem) {
        if (controller.signal.aborted) return;
        setError(problem instanceof Error ? problem.message : "Couldn’t load the monitoring plan.");
        reportPlan(false);
      }
    }
    void update();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, asked]);

  async function planAgain() {
    setError("");
    try {
      await request(path, { method: "POST", headers: { "Content-Type": "application/json" } });
      setAsked((count) => count + 1);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Couldn’t start planning.");
    }
  }

  if (!view && !error) return null;
  const plan = view?.plan;
  const planning = Boolean(view?.planning);
  const stale = plan && dashboardGeneratedAt !== undefined && dashboardGeneratedAt < Date.parse(plan.created_at);
  const headline = plan ? plan.measures.filter((measure) => measure.headline) : [];
  return (
    <>
      <div className="analytics-tracking">
        {plan ? <>
          <b>Tracking {plan.measures.length} {plan.measures.length === 1 ? "measure" : "measures"}</b>
          {headline.length > 0 && (
            <MeasurePopover label={`${headline.length} headline`} tone="headline" title="Headline measures">
              <p className="analytics-pop-note">These decide if the campaign is working.</p>
              <ul>
                {headline.map((measure) => <li key={measure.id}><span>{measure.label}</span>
                  <small>{capital(windows[measure.window] ?? measure.window)}</small></li>)}
              </ul>
              <button type="button" className="analytics-pop-quiet" disabled={planning} onClick={planAgain}>
                {planning ? "Planning…" : "Plan again"}</button>
            </MeasurePopover>
          )}
          {plan.gaps.length > 0 && (
            <MeasurePopover label={`${plan.gaps.length} not measurable yet`} tone="gap" title="OMA can’t measure these yet">
              <ul>
                {plan.gaps.map((gap) => <li key={gap.label}><span>{gap.label}</span><em>{gap.reason}</em></li>)}
              </ul>
              <Link className="analytics-pop-button" href={campaignPath(id, "tools")}>Connect tools</Link>
            </MeasurePopover>
          )}
        </> : planning
          ? <span role="status">oma-agent is deciding what this campaign should track. The analyst gets the plan as a task on the campaign’s board.</span>
          : view && <>
            <span>No monitoring plan yet. oma-agent writes one when the campaign starts, from its goals, plans, connected tools and team.</span>
            <button type="button" className="analytics-tag" data-tone="headline" onClick={planAgain}>Plan monitoring</button>
          </>}
      </div>
      {stale && <p className="analytics-notice" role="note">The dashboard was made before this plan. OMA redesigns it once to follow the plan; Regenerate dashboard does it now.</p>}
      {(view?.error || error) && <p className="ds-problem" role="alert">{view?.error || error}</p>}
    </>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** A tag that opens a small card under it, as the design draws the headline and not-measurable lists. */
function MeasurePopover({ label, tone, title, children }: { label: string; tone: "headline" | "gap"; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <span className="analytics-pop-anchor" ref={box}>
      <button type="button" className="analytics-tag" data-tone={tone} aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>{label}</button>
      {open && (
        <span className="analytics-pop" id={id} role="dialog" aria-label={title}>
          <span className="analytics-pop-head"><b>{title}</b>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)}><X size={14} strokeWidth={2.2} aria-hidden="true" /></button>
          </span>
          {children}
        </span>
      )}
    </span>
  );
}
