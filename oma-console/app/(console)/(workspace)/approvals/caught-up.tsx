/**
 * Nothing waits for the reviewer in any campaign: a calm sea saying so, then what went out today and what happens next
 * without them, as two cards. During the first session it also names the step still open on Home.
 */

"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CircleCheck, Clock } from "lucide-react";

import { CrewAvatar } from "@/components/design-system";
import { PlatformMark } from "@/components/native-preview";
import { OpenStepNote } from "@/components/open-step-note";
import { PublicationNote } from "@/components/publication-note";
import { useNow } from "@/components/use-now";
import { campaignTone } from "@/lib/campaign-tone";
import { comingUp, wentOutToday, type ScheduledRun } from "@/lib/campaign-overview";
import { approvalPath } from "@/lib/console-links";
import type { OpenStep } from "@/lib/first-session";
import type { CampaignPublicationGroup } from "@/lib/server/agent-publications";

type Runs = Record<string, ScheduledRun[]>;

/** Each campaign's scheduled agent runs, read once the page is caught up; a campaign that can't be read has none. */
function useRuns(ids: string[]) {
  const [runs, setRuns] = useState<Runs>({});
  const key = ids.join(",");
  useEffect(() => {
    let live = true;
    const read = async (id: string): Promise<[string, ScheduledRun[]]> => {
      try {
        const response = await fetch(`/api/campaigns/${encodeURIComponent(id)}/progress`, { cache: "no-store" });
        const data: unknown = response.ok ? await response.json() : null;
        const jobs = (data as { schedule?: { jobs?: unknown } } | null)?.schedule?.jobs;
        return [id, Array.isArray(jobs) ? jobs as ScheduledRun[] : []];
      } catch {
        return [id, []];
      }
    };
    void Promise.all(key ? key.split(",").map(read) : []).then((pairs) => { if (live) setRuns(Object.fromEntries(pairs)); });
    return () => { live = false; };
  }, [key]);
  return runs;
}

export function CaughtUp({ groups, step }: { groups: CampaignPublicationGroup[]; step?: OpenStep | null }) {
  const now = useNow();
  const runs = useRuns(useMemo(() => groups.map(({ id }) => id), [groups]));
  const at = now === null ? null : new Date(now);
  const out = at ? groups.flatMap((group) => wentOutToday(group.items, at).map((row) => ({ ...row, campaign: group.name, campaignId: group.id,
    tone: campaignTone(group) }))) : [];
  const next = at ? groups.flatMap((group) => comingUp(group.items, runs[group.id] ?? [], {}, at, 5).map((row) => ({ ...row, campaign: group.name,
    tone: campaignTone(group) }))).sort((a, b) => a.at - b.at).slice(0, 5) : [];
  const count = groups.length;
  return (
    <div className="cu ds-pop">
      <div className="cu-sea" role="status">
        <strong>All caught up</strong>
        <span>Nothing needs you{count > 1 ? ` across your ${count} campaigns` : ""}. New drafts and questions show up here as soon as the agents have them.</span>
      </div>
      {step && <OpenStepNote step={step}>Your first draft will wait here for your OK.</OpenStepNote>}
      {(out.length > 0 || next.length > 0) && <div className="cu-cols">
        <section className="cu-card" aria-labelledby="cu-out">
          <div className="cu-top">
            <span className="cu-glyph" data-tone="good"><CircleCheck size={16} strokeWidth={2} aria-hidden="true" /></span>
            <h3 id="cu-out">Went out today</h3>
            {out.length > 0 && <em className="cu-count">{out.length}</em>}
          </div>
          {out.length ? <ul>{out.map((row) => <li className="cu-r" key={`${row.campaignId}/${row.id}`}>
            <span className="cu-mark"><PlatformMark platform={row.platform} size={18} /></span>
            <span className="t">{row.url ? <a href={row.url} target="_blank" rel="noreferrer">{row.title}</a>
              : <Link href={approvalPath(row.campaignId, row.id)}>{row.title}</Link>}
              <small><i className="cu-dot" data-tint={row.tone} aria-hidden="true" />{row.campaign}</small>
              <PublicationNote note={row.note} as="span" /></span>
            <span className="m">{row.time}</span>
          </li>)}</ul> : <p className="cu-none">Nothing yet today.</p>}
        </section>
        <section className="cu-card" aria-labelledby="cu-next">
          <div className="cu-top">
            <span className="cu-glyph"><Clock size={16} strokeWidth={2} aria-hidden="true" /></span>
            <h3 id="cu-next">Coming up</h3>
            {next.length > 0 && <em className="cu-count">{next.length}</em>}
          </div>
          {next.length ? <ul>{next.map((row) => <li className="cu-r" key={`${row.campaign}/${row.key}`}>
            {row.platform ? <span className="cu-mark"><PlatformMark platform={row.platform} size={18} /></span>
              : <CrewAvatar role={row.role ?? ""} size={32} title={row.who} />}
            <span className="t">{row.who ? `${row.who} · ${row.what}` : row.what}
              <small><i className="cu-dot" data-tint={row.tone} aria-hidden="true" />{row.campaign}</small></span>
            <span className="m">{row.when}</span>
          </li>)}</ul> : <p className="cu-none">Nothing is scheduled yet.</p>}
        </section>
      </div>}
    </div>
  );
}
