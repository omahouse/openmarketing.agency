/**
 * A campaign's Agents tab: how work passes through the team, then each agent with what it's doing now, when it runs
 * and its status. Choosing an agent opens its page: who it is, its schedule and everything it did, newest first.
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Clock3, LoaderCircle, RotateCcw, RotateCw, Wrench } from "lucide-react";

import { CampaignJobEditor } from "@/components/campaign-job-editor";
import { Trace } from "@/components/campaign-overview";
import { agents as mascots, teamAgents, type AgentName } from "@/components/design-system";
import { useCampaignFeed } from "@/components/use-campaign-feed";
import {
  agentLabel, agentNow, agentRuns, agentTools, statusLabels, type AgentStatus, type TeamAgent,
} from "@/lib/campaign-agents";
import { activityDays, commandWords, type ActivityRow } from "@/lib/campaign-overview";
import { describeSchedule } from "@/lib/job-schedule";
import type { CampaignProgressSnapshot } from "@/lib/server/campaign-progress";
import type { CampaignActivityIndex } from "@/lib/server/campaign-activity";
import { SectionSkeleton } from "@/components/skeleton-parts";

export type AgentsCampaign = {
  id: string;
  orchestrator?: string;
  running: boolean;
  /** Whether drafts wait for the reviewer's approval before they're published. */
  approves: boolean;
  /** A note for schedule editors while scheduled work is on hold. */
  scheduleNote?: string;
  /** Agents whose schedules can be edited here. */
  editable: string[];
};

export function CampaignAgentsPanel({ campaign, agents, missing, waiting }: {
  campaign: AgentsCampaign;
  agents: TeamAgent[];
  /** Agents the campaign names that have no saved profile. */
  missing: string[];
  waiting: number;
}) {
  const query = useSearchParams();
  const [refresh, setRefresh] = useState(0);
  const progress = useCampaignFeed<CampaignProgressSnapshot>(`/api/campaigns/${encodeURIComponent(campaign.id)}/progress`, refresh);
  const snapshot = progress?.data;
  // The coordinator leads the team, so it comes first; the rest keep their saved order.
  const team = [...agents.filter(({ id }) => id === campaign.orchestrator), ...agents.filter(({ id }) => id !== campaign.orchestrator)];
  const selected = team.find(({ id }) => id === query.get("agent"));
  const context = { snapshot, running: campaign.running, waiting, orchestrator: campaign.orchestrator };
  const link = (agent?: string) => {
    const params = new URLSearchParams(query.toString());
    params.set("view", "agents");
    if (agent) params.set("agent", agent);
    else params.delete("agent");
    return { href: `/campaigns/${encodeURIComponent(campaign.id)}?${params}`, scroll: false, prefetch: false };
  };

  // Each agent wears one mascot, the same on its card and its page.
  const faces = teamAgents([...team.map(({ id }) => ({ role: agentLabel(id, campaign.orchestrator), lead: id === campaign.orchestrator })),
    ...missing.map((id) => ({ role: agentLabel(id, campaign.orchestrator), lead: false }))]);
  const faceOf = Object.fromEntries(team.map(({ id }, index) => [id, faces[index]]));

  if (selected) {
    return <AgentPage key={selected.id} agent={selected} team={team} faces={faceOf} campaign={campaign} context={context} link={link}
      onRefresh={() => setRefresh((value) => value + 1)} />;
  }
  if (!team.length && !missing.length) return <p className="cmp-note">No agents are saved for this campaign yet.</p>;
  const count = team.length + missing.length;
  return (
    <div className="agt">
      <header className="agc-head">
        <h2 className="agc-title">Your agents</h2>
        <p>{capitalWord(count)} {count === 1 ? "agent runs" : "agents run"} this campaign. Tap a card to see what they did this week.</p>
      </header>
      {progress?.error && <p className="cmp-problem" role="status">{progress.error}</p>}
      <ol className="agc-grid">
        {team.map((agent, index) => (
          <AgentCard key={agent.id} index={index} face={faces[index]} agent={agent} campaign={campaign} context={context}
            loaded={Boolean(snapshot || progress?.error)} link={link(agent.id)} />
        ))}
        {missing.map((id, index) => (
          <li key={id} className="agc" data-missing="">
            <div className="agc-face agc-front" data-mascot={faces[team.length + index]}>
              <span className="agc-n">{String(team.length + index + 1).padStart(2, "0")}</span>
              <Mascot face={faces[team.length + index]} />
              <b className="agc-name">{agentLabel(id, campaign.orchestrator)}</b>
              <span className="agc-role">No profile is saved for this agent yet.</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const words = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const capitalWord = (count: number) => words[count] ?? String(count);
const week = 7 * 86_400_000;

function Mascot({ face, small }: { face: AgentName; small?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element -- the mascot from public/
  return <img className={small ? "agc-mascot-small" : "agc-mascot"} src={mascots[face].src ?? undefined} alt="" aria-hidden="true" />;
}

/**
 * An agent as the design's card: the front says who it is; tapped, it turns over to what it is doing and what it did
 * this week, read from its activity when first turned.
 */
function AgentCard({ index, face, agent, campaign, context, loaded, link }: {
  index: number; face: AgentName; agent: TeamAgent; campaign: AgentsCampaign; context: Context; loaded: boolean;
  link: ReturnType<MakeLink>;
}) {
  const [flipped, setFlipped] = useState(false);
  const [seen, setSeen] = useState(false);
  const label = agentLabel(agent.id, campaign.orchestrator);
  const { status, now } = agentNow(agent, context);
  const number = String(index + 1).padStart(2, "0");
  const turn = (next: boolean) => {
    setFlipped(next);
    if (next) setSeen(true);
  };
  return (
    <li className="agc" data-flipped={flipped || undefined}>
      <div className="agc-turn">
        <button type="button" className="agc-face agc-front" data-mascot={face} aria-expanded={flipped}
          aria-label={`${label}: see their work`} onClick={() => turn(true)} inert={flipped || undefined}>
          <span className="agc-n">{number}</span>
          <Mascot face={face} />
          <b className="agc-name">{label}</b>
          {agent.description && <span className="agc-role">{agent.description}</span>}
          <span className="agc-flip">See their work <RotateCw size={12} strokeWidth={2} aria-hidden="true" /></span>
        </button>
        <div className="agc-face agc-back" data-mascot={face} inert={!flipped || undefined}>
          <span className="agc-avatar"><Mascot face={face} small /></span>
          <Link {...link} className="agc-back-name">{label}</Link>
          <span className="agc-status" data-status={status}>{statusLabels[status]}{loaded && now ? ` · ${lowerFirst(now)}` : ""}</span>
          <hr />
          {seen ? <AgentWeek campaignId={campaign.id} agentId={agent.id} label={label} /> : <span className="agc-week-h">This week</span>}
          <button type="button" className="agc-flip agc-flip-back" onClick={() => turn(false)}>
            Flip back <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </li>
  );
}

/** What an agent did in the last seven days: its three latest pieces of work, and how many there were. */
function AgentWeek({ campaignId, agentId, label }: { campaignId: string; agentId: string; label: string }) {
  const feed = useCampaignFeed<CampaignActivityIndex>(
    `/api/campaigns/${encodeURIComponent(campaignId)}/activity?${new URLSearchParams({ agent: agentId, offset: "0" })}`, 0);
  const [since] = useState(() => Date.now() - week);
  const rows = feed?.data ? activityDays(feed.data.entries, { [agentId]: label }).flatMap(({ rows: day }) => day)
    .filter(({ entry }) => entry.at !== null && entry.at * 1000 >= since) : [];
  return (
    <>
      <span className="agc-week-h">This week</span>
      {!feed && <SectionSkeleton label="Loading…" shape="lines" count={3} bare />}
      {feed?.error && <span className="agc-week-note" role="status">{feed.error}</span>}
      {feed?.data && !rows.length && <span className="agc-week-note">Nothing yet this week.</span>}
      {rows.length > 0 && <>
        <ul className="agc-work">
          {rows.slice(0, 3).map((row) => <li key={`${row.entry.kind}:${row.entry.ref}`}><Check size={14} strokeWidth={2} aria-hidden="true" />
            <span>{row.what}</span></li>)}
        </ul>
        <span className="agc-stat"><b>{rows.length}{feed?.data?.nextOffset !== null && rows.length >= 30 ? "+" : ""}</b>
          {rows.length === 1 ? "piece of work" : "pieces of work"}</span>
      </>}
    </>
  );
}

function lowerFirst(text: string) {
  return text ? text[0].toLowerCase() + text.slice(1) : "";
}

function Status({ status, pill }: { status: AgentStatus; pill?: boolean }) {
  return <span className={pill ? "agt-pill" : "agt-status"} data-status={status}><i aria-hidden="true" />{statusLabels[status]}</span>;
}

type Context = Parameters<typeof agentNow>[1];
type MakeLink = (agent?: string) => { href: string; scroll: boolean; prefetch: boolean };

function AgentPage({ agent, team, faces, campaign, context, link, onRefresh }: {
  agent: TeamAgent; team: TeamAgent[]; faces: Record<string, AgentName>; campaign: AgentsCampaign; context: Context; link: MakeLink;
  onRefresh: () => void;
}) {
  const [trace, setTrace] = useState<ActivityRow>();
  const label = agentLabel(agent.id, campaign.orchestrator);
  const face = faces[agent.id] ?? "stone";
  const { status, now } = agentNow(agent, context);
  const tools = agentTools(agent.toolsets);
  const feed = useCampaignFeed<CampaignActivityIndex>(
    `/api/campaigns/${encodeURIComponent(campaign.id)}/activity?${new URLSearchParams({ agent: agent.id, offset: "0" })}`, 0);
  const days = feed?.data ? activityDays(feed.data.entries, { [agent.id]: label }) : [];
  // A session still open is work in progress even when the board shows no running task.
  const live = days.flatMap(({ rows }) => rows).find(({ live: open }) => open);
  const current = live && campaign.running && status === "idle" ? { status: "working" as const, now: live.what } : { status, now };
  const editable = campaign.editable.includes(agent.id) && agent.revision;

  if (trace) return <Trace row={trace} campaignId={campaign.id} onBack={() => setTrace(undefined)} />;
  return (
    <div className="agt-page">
      <div className="agt-nav">
        <Link {...link()} className="agt-back"><ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />All agents</Link>
        <span className="agt-crumb">Agents <span aria-hidden="true">/</span> <strong>{label}</strong></span>
        <span className="agt-switch" role="group" aria-label="Switch agent">
          {team.map(({ id }) => (
            <Link key={id} {...link(id)} className="agt-switch-item" aria-current={id === agent.id ? "true" : undefined}>
              <Mascot face={faces[id] ?? "stone"} small />{agentLabel(id, campaign.orchestrator)}
            </Link>
          ))}
        </span>
      </div>
      <article className="agt-card agt-hero" data-mascot={face} aria-labelledby="agt-h">
        <span className="agt-fig"><Mascot face={face} /></span>
        <div className="agt-hero-copy">
          <div className="agt-title"><h2 id="agt-h" className="agt-h">{label}</h2><Status status={current.status} pill /></div>
          {agent.description && <p className="agt-d">{agent.description}</p>}
          <div className="agt-chips">
            <span className="agt-chip"><LoaderCircle size={14} aria-hidden="true" />Now: {context.snapshot || live ? current.now : "…"}</span>
            <span className="agt-chip"><Clock3 size={14} aria-hidden="true" />Runs: {agentRuns(agent, campaign.orchestrator, campaign.approves)}</span>
            {tools.length > 0 && <span className="agt-chip"><Wrench size={14} aria-hidden="true" />Uses: {tools.join(", ")}</span>}
          </div>
          <Link className="agt-profile" href={`/workspace/agents/${encodeURIComponent(agent.id)}`}>
            Open {agent.name}’s profile<ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
      </article>
      {editable && agent.jobs.some(({ id }) => id) && (
        <section className="agt-card agt-schedules" aria-labelledby="agt-schedules-h">
          <div className="agt-card-head">
            <h2 id="agt-schedules-h">Schedule</h2>
            <span>When {label} works on its own.</span>
          </div>
          <ul className="agt-schedule-list">
            {agent.jobs.map((job) => job.id && (
              <li key={job.id} className="agt-schedule">
                <span className="agt-schedule-text">
                  <strong>{commandWords(job.name || "Scheduled job")}</strong>
                  {job.schedule && <span>{describeSchedule(job.schedule)}</span>}
                </span>
                <CampaignJobEditor campaignId={campaign.id} agentId={agent.id} agentName={label}
                  job={{ ...job, id: job.id }} revision={agent.revision!} note={campaign.scheduleNote} onRefresh={onRefresh} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="agt-card agt-activity" aria-labelledby="agt-activity-h">
        <div className="agt-card-head">
          <h2 id="agt-activity-h">Activity</h2>
          <span>Everything {label} did, newest first.</span>
        </div>
        {!feed && <SectionSkeleton label="Loading activity…" count={4} bare />}
        {feed?.error && <p className="cmp-problem" role="status">{feed.error}</p>}
        {feed?.data && !days.length && <p className="cmp-note">{label}’s work shows up here once it starts.</p>}
        {days.map((day) => (
          <div key={day.label}>
            <div className="agt-day">{day.label}</div>
            <ol className="agt-log">
              {day.rows.map((row) => {
                const opens = row.entry.kind === "session";
                return (
                  <li key={`${row.entry.kind}:${row.entry.ref}`} className="agt-entry" data-opens={opens || undefined}>
                    {opens && <button type="button" className="agt-entry-open" onClick={() => setTrace(row)} aria-label={`Open the trace, ${row.time}`} />}
                    <span className="agt-t" data-now={row.live || undefined}>{row.time}</span>
                    <span className="agt-dot" data-now={row.live || undefined} aria-hidden="true" />
                    <div className="agt-entry-body">
                      {row.stuck && <span className="cmp-wchip" data-bad="">Stuck</span>}
                      <span className="agt-w">{row.what}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ))}
      </section>
    </div>
  );
}
