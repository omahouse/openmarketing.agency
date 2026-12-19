/**
 * Results' first part, "What OMA did": each play's own record of its work, read from the agent without AI. Every
 * section shows the same way: its stages in order with counts, a status line with facts, then its latest records.
 */

"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Check, Clock, TriangleAlert } from "lucide-react";

import { useCampaignFeed } from "@/components/use-campaign-feed";
import { useNow } from "@/components/use-now";
import { relativeTime } from "@/lib/relative-time";
import type { CampaignWork as WorkSummary, WorkFact, WorkRecord, WorkSection } from "@/lib/server/campaign-work";

const shownRecords = 5;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
// The agent reports what OMA spent in US dollars, like the model and tool accounts it pays.
const moneyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A length of time in words: "45 s", "12 min", "1 h 30 min", "2 days 3 h". */
export function durationText(seconds: number) {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} s`;
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}` + (hours % 24 ? ` ${hours % 24} h` : "");
}

/** A number in its unit: "$1.25", "42%", "1,204", "1 h 30 min". */
export function unitText(value: number, unit: "count" | "currency" | "percent" | "seconds") {
  if (unit === "currency") return moneyFormat.format(value);
  if (unit === "percent") return numberFormat.format(value) + "%";
  if (unit === "seconds") return durationText(value);
  return numberFormat.format(value);
}

/** "2 h ago", with the full date and time on hover. */
function Ago({ at, now }: { at: string; now: number }) {
  const date = new Date(at);
  return <time dateTime={date.toISOString()} title={dateFormat.format(date)}>{relativeTime(date, now)}</time>;
}

function FactValue({ fact, now }: { fact: WorkFact; now: number }) {
  if ("at" in fact) return fact.at ? <Ago at={fact.at} now={now} /> : null;
  return fact.value === null ? null : <>{unitText(fact.value, fact.unit)}</>;
}

const effectIcons = { good: Check, bad: TriangleAlert, wait: Clock, neutral: undefined };

function WorkRecords({ records, labels, now }: { records: WorkRecord[]; labels: Map<string, string>; now: number }) {
  const [all, setAll] = useState(false);
  const id = useId();
  const shown = all ? records : records.slice(0, shownRecords);
  return <>
    <ul className="campaign-work-records" id={id}>
      {shown.map((record, index) => {
        // A stage id the section doesn't name is the agent's own word, so the row shows no stage rather than an id.
        const stage = record.stage ? labels.get(record.stage) : undefined;
        const Icon = record.effect && effectIcons[record.effect.tone];
        return <li key={index + ":" + record.title}>
          <div className="campaign-work-record-head">
            <strong>{record.title}</strong>
            {stage && <span className="campaign-work-pill">{stage}</span>}
            {record.at && <span className="campaign-work-when"><Ago at={record.at} now={now} /></span>}
          </div>
          {record.detail && <p className="campaign-work-detail">{record.detail}</p>}
          {record.effect?.text && <p className="campaign-work-effect" data-tone={record.effect.tone}>
            {Icon && <Icon size={14} strokeWidth={2.4} aria-hidden="true" />}{record.effect.text}
          </p>}
        </li>;
      })}
    </ul>
    {records.length > shownRecords && <button type="button" className="ds-quiet campaign-work-more" data-tone="link"
      aria-expanded={all} aria-controls={id} onClick={() => setAll(!all)}>
      {all ? "Show fewer" : `Show all ${records.length}`}
    </button>}
  </>;
}

function WorkSectionView({ section, campaign, now }: { section: WorkSection; campaign: string; now: number }) {
  const id = useId();
  const aside = (section.aside ?? []).filter(({ count }) => count > 0);
  const facts = (section.facts ?? []).filter((fact) => ("at" in fact ? fact.at : fact.value) !== null);
  const records = section.records ?? [];
  const labels = new Map([...section.stages, ...section.aside ?? []].map(({ id, label }) => [id, label]));
  const waits = section.stages.some(({ owner, count }) => owner && count > 0);
  return (
    <article className="campaign-work-section" aria-labelledby={id}>
      <header className="campaign-work-head">
        <h3 id={id}>{section.title}</h3>
        {waits && <Link className="campaign-work-link" href={"/approvals?campaign=" + encodeURIComponent(campaign)}>See what waits for you</Link>}
      </header>
      {section.stages.length > 0 && <ol className="campaign-work-stages">
        {section.stages.map((stage) => (
          <li key={stage.id} data-owner={stage.owner && stage.count > 0 ? "" : undefined} data-empty={stage.count ? undefined : ""}>
            <span className="campaign-work-count">{numberFormat.format(stage.count)}</span>
            <span className="campaign-work-stage">{stage.label}</span>
          </li>
        ))}
      </ol>}
      {aside.length > 0 && <p className="campaign-work-aside">
        {aside.map(({ id, label, count }) => <span key={id}>{label} <b>{numberFormat.format(count)}</b></span>)}
      </p>}
      {(section.status?.text || facts.length > 0) && <p className="campaign-work-status">
        {section.status?.text && <span className="campaign-work-tone" data-tone={section.status.tone}>
          <i aria-hidden="true" />{section.status.text}
        </span>}
        {facts.map((fact, index) => <span key={index}>{fact.label} <b><FactValue fact={fact} now={now} /></b></span>)}
      </p>}
      {records.length > 0 && <WorkRecords records={records} labels={labels} now={now} />}
    </article>
  );
}

export function CampaignWorkView({ campaign, work, now }: { campaign: string; work: WorkSummary; now: number }) {
  const id = useId();
  return (
    <section className="campaign-work" aria-labelledby={id}>
      <h2 id={id} className="results-part-title">What OMA did</h2>
      {work.sections.length === 0
        ? <p className="campaign-work-none">OMA has not finished any work for this campaign yet.</p>
        : work.sections.map((section) => <WorkSectionView key={section.id} section={section} campaign={campaign} now={now} />)}
    </section>
  );
}

/** Reads the summary while the tab is open. Shows nothing while it loads, or when the agent is too old to give one. */
export function CampaignWork({ campaign }: { campaign: string }) {
  const state = useCampaignFeed<WorkSummary | null>(`/api/campaigns/${encodeURIComponent(campaign)}/work`, 0);
  const now = useNow();
  if (!state || now === null || state.data === null) return null;
  if (state.data === undefined) {
    return state.error ? (
      <section className="campaign-work" aria-label="What OMA did">
        <h2 className="results-part-title">What OMA did</h2>
        <p className="ds-problem" role="status">Couldn’t load what OMA did. Trying again…</p>
      </section>
    ) : null;
  }
  return <CampaignWorkView campaign={campaign} work={state.data} now={now} />;
}
