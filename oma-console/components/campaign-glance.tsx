/**
 * The top of a campaign's Overview, as the design draws it: an "At a glance" band in the campaign's colour with four
 * counts, then the campaign's agents as mascot tiles saying what each is doing, and the routine of the agent that runs
 * on a schedule. Every number and line comes from the campaign's board, schedule and publications.
 */

"use client";

import Link from "next/link";
import { Check } from "lucide-react";

import { HarborWord, agents as mascots, roleLabel, teamAgents, type HarborTone } from "@/components/design-system";
import { LocalWhen } from "@/components/local-time";
import { commandWords, shortWhen } from "@/lib/campaign-overview";
import { taskGroupCounts } from "@/lib/campaign-task-groups";
import { campaignTasksPath } from "@/lib/console-links";
import { describeSchedule } from "@/lib/job-schedule";
import { agentRole } from "@/lib/onboarding-progress";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import type { CampaignKanbanStatus } from "@/lib/server/agent-workspace";
import type { CampaignProgressSnapshot } from "@/lib/server/campaign-progress";

type Board = CampaignProgressSnapshot["board"];
type Job = CampaignProgressSnapshot["schedule"]["jobs"][number];

/** "Instagram", "Instagram and X", "Instagram, X and Reddit". */
function listed(names: string[]) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The agents with a task running on the board, each once, in the order they started. */
export function workingAgents(board: Board | undefined) {
  if (board?.state !== "ready") return [];
  const running = board.tasks.filter(({ status }) => status === "running").sort((a, b) => (a.startedAt ?? 0) - (b.startedAt ?? 0));
  return [...new Set(running.map(({ assignee }) => assignee).filter(Boolean))];
}

export function Glance({ campaignId, word, tone, waiting, next, publications, kanban, board, agents }: {
  campaignId: string;
  /** The campaign's word on its band, such as "Social". */
  word: string;
  tone: HarborTone;
  /** Everything waiting on the reviewer, and the title of the first of it. */
  waiting: number;
  next?: string;
  publications: CampaignPublication[];
  kanban?: CampaignKanbanStatus;
  /** The board as the progress feed last read it: who is working now. */
  board?: Board;
  agents: Record<string, string>;
}) {
  const published = publications.filter(({ status }) => status === "published");
  const platforms = [...new Set(published.map(({ platform }) => platformName(platform)))];
  const tasks = kanban?.state === "ready" ? taskGroupCounts(kanban.counts) : undefined;
  const left = tasks ? tasks.running + tasks.todo + tasks.attention : 0;
  const working = workingAgents(board);
  const names = working.map((id) => agents[id] || roleLabel(agentRole(id)));
  return (
    <section className="cmp-atg" data-tint={tone} aria-labelledby="cmp-atg-h">
      <div className="cmp-atg-head">
        <h2 id="cmp-atg-h">At a glance</h2>
        <span className="cmp-atg-word" aria-hidden="true"><HarborWord word={word} tone={tone} /></span>
      </div>
      <div className="cmp-atg-tiles">
        <Tile label="Approvals & blockers" dot="amber" value={waiting}
          note={waiting ? next ? `Next: ${next}` : "Waiting for your answer" : "Nothing waiting on you"} href="#cmp-waiting" />
        <Tile label="Published" dot="green" value={published.length}
          note={!published.length ? "Nothing out yet" : platforms.length === 1 ? published.length === 1 ? `On ${platforms[0]}`
            : `${published.length === 2 ? "Both" : "All"} on ${platforms[0]}` : `On ${listed(platforms)}`} />
        <Tile label="Tasks done" dot="slate" value={tasks ? tasks.done : "–"}
          note={!tasks ? "The board isn’t available" : left ? `${left} left for the team` : tasks.all ? "Nothing left to do" : "No tasks yet"}
          href={tasks ? campaignTasksPath(campaignId, "done") : undefined} />
        <Tile label="Agents working" dot="blue" value={board?.state === "ready" ? working.length : "–"}
          note={!board ? "Checking the board…" : board.state !== "ready" ? "The board isn’t available"
            : names.length === 0 ? "No one is working right now"
              : names.length === 1 ? `${names[0]} is working now` : `${listed(names)} are working now`} />
      </div>
    </section>
  );
}

function Tile({ label, dot, value, note, href }: { label: string; dot: string; value: number | string; note: string; href?: string }) {
  const body = <>
    <span className="cmp-tile-label" title={label}><i data-dot={dot} aria-hidden="true" />{label}</span>
    <strong className="cmp-tile-value">{value}</strong>
    <span className="cmp-tile-note" title={note}>{note}</span>
  </>;
  return href ? <Link className="cmp-tile" href={href} prefetch={false}>{body}</Link> : <div className="cmp-tile">{body}</div>;
}

/** One agent's tile: what it is doing now, else what it finished last, else when it runs next. */
function agentLine(id: string, board: Board | undefined, jobs: Job[]) {
  const tasks = board?.state === "ready" ? board.tasks.filter(({ assignee }) => assignee === id) : [];
  const running = tasks.filter(({ status }) => status === "running").sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0))[0];
  if (running) return { working: true, text: running.title };
  const done = tasks.filter(({ status, completedAt }) => status === "done" && completedAt)
    .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))[0];
  if (done) return { working: false, text: done.title };
  const next = jobs.filter(({ agent, nextRun }) => agent === id && Date.parse(nextRun) > 0)
    .sort((a, b) => Date.parse(a.nextRun) - Date.parse(b.nextRun))[0];
  if (next) return { working: false, text: commandWords(next.name.trim()), at: new Date(next.nextRun) };
  return { working: false, text: "Waiting for work" };
}

export function YourAgents({ ids, agents, lead, board, jobs, live }: {
  /** The campaign's agents, the lead first. */
  ids: string[];
  agents: Record<string, string>;
  lead?: string;
  board?: Board;
  jobs: Job[];
  /** The campaign is running, so what the tiles say is live. */
  live: boolean;
}) {
  if (!ids.length) return null;
  const team = ids.map((id) => ({ role: agentRole(id), lead: id === lead }));
  const faces = teamAgents(team);
  return (
    <section className="cmp-card cmp-agents" aria-labelledby="cmp-agents-h">
      <div className="cmp-card-head">
        <h2 id="cmp-agents-h">Your agents</h2>
        {live && <span className="cmp-tag-live">Live</span>}
      </div>
      <ul className="cmp-agent-grid">
        {ids.map((id, index) => {
          const line = agentLine(id, board, jobs);
          const name = agents[id] || (id === lead ? "Team lead" : roleLabel(agentRole(id)));
          return (
            <li key={id} className="cmp-agent" data-agent={faces[index]} data-working={line.working || undefined}>
              <span className="cmp-agent-face" aria-hidden="true">
                {/* A decorative mascot from public/; next/image would add nothing here. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mascots[faces[index]].src ?? undefined} alt="" />
                <i><Check size={8} strokeWidth={4} /></i>
              </span>
              <strong>{name}</strong>
              {/* Keyed by what it says, so a new line slides in over the old one. */}
              <span key={line.text} className="cmp-agent-line" title={line.text}>
                {line.at ? <>Next: {line.text}, <LocalWhen at={line.at} words={shortWhen} /></> : line.text}
              </span>
              <em className="cmp-agent-now" aria-hidden={!line.working || undefined}>● Working now</em>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The routine of the agent whose scheduled run comes soonest: its last run, ticked, and its coming runs with how often
 * they repeat. Nothing shows for a campaign without scheduled runs.
 */
export function Routine({ jobs, agents }: { jobs: Job[]; agents: Record<string, string> }) {
  const live = jobs.filter(({ state, nextRun }) => state !== "paused" && Date.parse(nextRun) > 0)
    .sort((a, b) => Date.parse(a.nextRun) - Date.parse(b.nextRun));
  const agent = live[0]?.agent;
  if (!agent) return null;
  const own = live.filter((job) => job.agent === agent).slice(0, 3);
  const last = jobs.filter((job) => job.agent === agent && Date.parse(job.lastRun) > 0)
    .sort((a, b) => Date.parse(b.lastRun) - Date.parse(a.lastRun))[0];
  const name = agents[agent] || roleLabel(agentRole(agent));
  return (
    <section className="cmp-card cmp-routine" aria-labelledby="cmp-routine-h">
      <h2 id="cmp-routine-h">{name}’s routine</h2>
      <ul>
        {last && <li data-done="">
          <span className="cmp-routine-box" aria-hidden="true"><Check size={14} strokeWidth={2.4} /></span>
          <span className="cmp-routine-text">
            <strong>{commandWords(last.name.trim())}</strong>
            <span><LocalWhen at={new Date(last.lastRun)} words={shortWhen} />
              {last.lastStatus && last.lastStatus !== "ok" ? ` · ${last.lastStatus}` : ""}</span>
          </span>
          <span className="sr-only">Done</span>
        </li>}
        {own.map((job) => (
          <li key={job.id}>
            <span className="cmp-routine-box" aria-hidden="true" />
            <span className="cmp-routine-text">
              <strong>Next: {commandWords(job.name.trim())}</strong>
              <span><LocalWhen at={new Date(job.nextRun)} words={shortWhen} /> · {describeSchedule(job.schedule)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
