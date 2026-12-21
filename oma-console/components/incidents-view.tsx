/**
 * Settings → Incidents: the host's incidents in one card (open ones open up with what OMA and Maintenance did so far,
 * recovered ones are a line each), and the Maintenance board as a row under it.
 */

/* eslint-disable @next/next/no-img-element -- small design-system glyphs */
import type { ReactNode } from "react";
import Link from "next/link";
import { incidentCard, maintenanceBoard, type Incident } from "@/lib/incidents";
import type { MaintenanceTasks } from "@/lib/server/workspace-tasks";
import { groupTasks, taskHref, taskStatusLabel } from "@/lib/tasks";

const sources = { catalog: "Catalog app", core: "Core worker", infrastructure: "Infrastructure" };
const delivery = { pending: "Delivery pending", delivered: "Delivered to Maintenance", skipped: "Delivery skipped" };
const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const clockFormat = new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: "UTC" });

export function IncidentTime({ at }: { at: number }) {
  const date = new Date(at);
  return <time dateTime={date.toISOString()}>{dateFormat.format(date)} UTC</time>;
}

function Clock({ at }: { at: number }) {
  const date = new Date(at);
  return <time dateTime={date.toISOString()} title={`${dateFormat.format(date)} UTC`}>{clockFormat.format(date)}</time>;
}

const cardHref = (incident: Incident) => {
  const card = incidentCard(incident);
  return card && `${taskHref(card.board, { board: card.board, id: card.task_id })}#task-detail`;
};

export function IncidentStatus({ incident }: { incident: Incident }) {
  return <span className="inc-tags">
    <em className="inc-tag" data-tone={incident.state === "open" ? "danger" : "good"}>{incident.state === "open" ? "Open" : "Recovered"}</em>
    <em className="inc-tag">{delivery[incident.delivery]}</em>
  </span>;
}

/** Everything the host journal knows about one incident. */
export function IncidentDetails({ incident, discussHref }: { incident: Incident; discussHref?: string }) {
  const card = cardHref(incident);
  return <>
    <div className="inc-card-top"><h3>{incident.target}</h3><IncidentStatus incident={incident} /></div>
    <p className="inc-lead">{incident.evidence.reason}</p>
    <dl className="inc-facts">
      <div><dt>Incident ID</dt><dd>{incident.id}</dd></div>
      <div><dt>Source</dt><dd>{sources[incident.source]}</dd></div>
      {incident.app_id && <div><dt>App</dt><dd>{incident.app_id}</dd></div>}
      {incident.instance_id && <div><dt>Instance</dt><dd>{incident.instance_id}</dd></div>}
      {incident.deployment_id && <div><dt>Deployment</dt><dd>{incident.deployment_id}</dd></div>}
      <div><dt>First seen</dt><dd><IncidentTime at={incident.first_seen} /></dd></div>
      <div><dt>Last seen</dt><dd><IncidentTime at={incident.last_seen} /></dd></div>
      <div><dt>Occurrences</dt><dd>{incident.occurrences}</dd></div>
    </dl>
    {!!incident.evidence.services?.length && <ul className="inc-services" aria-label="Affected services">
      {incident.evidence.services.map(({ service, state, health, exit_code, oom_killed, restarts }, i) =>
        <li key={`${service}-${i}`}><strong>{service}</strong>
          <span>{[state, health, exit_code != null ? `Exit ${exit_code}` : null,
            oom_killed ? "Killed due to memory limit" : null, restarts != null ? `${restarts} restarts` : null].filter(Boolean).join(" · ")}</span>
        </li>)}
    </ul>}
    {(card || discussHref) && <div className="inc-actions">
      {discussHref && <Link className="inc-primary" href={discussHref}>Discuss this incident</Link>}
      {card && <Link className="inc-outline" prefetch={false} href={card}>View linked card</Link>}
    </div>}
  </>;
}

/** What has happened since OMA saw an open incident: spotted, handed to Maintenance, back to normal. */
function Timeline({ incident }: { incident: Incident }) {
  const handed = incident.delivery === "delivered";
  return <ol className="inc-timeline" aria-label="What’s happening">
    <li data-step="done"><i aria-hidden="true"><img src="/design-system/incidents/tick-white.svg" alt="" /></i>
      <div><strong>OMA spotted it</strong><span>{incident.evidence.reason}</span></div><Clock at={incident.first_seen} /></li>
    <li data-step={handed ? "now" : "next"}><i aria-hidden="true" />
      <div><strong>{handed ? "Maintenance picked it up" : incident.delivery === "pending" ? "Handing it to Maintenance" : "Not handed to Maintenance"}</strong>
        <span>{handed ? "Working on it from its board" : incident.delivery === "pending" ? "Waiting to deliver it" : "Maintenance was off duty"}</span></div>
      <small>{handed ? "Now" : ""}</small></li>
    <li data-step="next"><i aria-hidden="true" />
      <div><strong>Back to normal</strong><span>OMA checks again when it’s done</span></div><small>Next</small></li>
  </ol>;
}

/**
 * One incident in the list. An open one is a pink card with its timeline and what you can do; a recovered one is a line
 * that opens its details.
 */
export function IncidentRow({ incident, href, selected, discussHref }: { incident: Incident; href: string; selected?: boolean; discussHref?: string }) {
  const card = cardHref(incident);
  if (incident.state === "open") {
    return <li className="inc-open" aria-current={selected ? "true" : undefined}>
      <div className="inc-open-top">
        <span className="inc-tile" data-tone="danger" aria-hidden="true"><img src="/design-system/incidents/alert.svg" alt="" /></span>
        <div><strong>{incident.target}</strong>
          <span>Started {dayFormat.format(new Date(incident.first_seen))}, <Clock at={incident.first_seen} /> UTC · {sources[incident.source]}
            {incident.occurrences > 1 ? ` · ${incident.occurrences} times` : ""}</span></div>
        <em className="inc-tag" data-tone="danger">Open</em>
      </div>
      <Timeline incident={incident} />
      <div className="inc-actions">
        {discussHref && <Link className="inc-primary" href={discussHref}>Watch the fix</Link>}
        {card && <Link className="inc-outline" prefetch={false} href={card}>Open its task</Link>}
        <Link className="inc-outline" prefetch={false} href={href}>Details</Link>
      </div>
    </li>;
  }
  return <li className="inc-done">
    <Link prefetch={false} href={href} aria-current={selected ? "true" : undefined}>
      <span className="inc-tile" data-tone="good" aria-hidden="true"><img src="/design-system/incidents/tick.svg" alt="" /></span>
      <div><strong>{incident.target}</strong>
        <span><time dateTime={new Date(incident.last_seen).toISOString()}>{dayFormat.format(new Date(incident.last_seen))}</time> · {incident.evidence.reason}</span></div>
      <em className="inc-tag" data-tone="good">Recovered</em>
    </Link>
    {card && <Link prefetch={false} className="inc-link" href={card}>Linked card</Link>}
  </li>;
}

/** The empty journal: a calm sea. */
export function CalmSea({ title, children }: { title: string; children: ReactNode }) {
  return <div className="inc-sea"><strong>{title}</strong><span>{children}</span></div>;
}

/** The Maintenance board as one row: what is on it, and a way there. Its tasks follow, grouped by status. */
export function MaintenanceTasksPanel({ result }: { result: MaintenanceTasks }) {
  const tasks = result.state === "ready" ? result.board.tasks : [];
  const lead = result.state === "missing" ? "The Maintenance board is missing or archived. Check this installation’s Maintenance setup."
    : result.state === "unavailable" ? "Kanban is unavailable. Couldn’t load the Maintenance board."
    : !tasks.length ? "None yet. They show up when Maintenance starts fixing something."
    : `${tasks.length} on its board.`;
  return <>
    <div className="inc-tasks-top">
      <span className="inc-tile" aria-hidden="true"><img src="/design-system/incidents/tools.svg" alt="" /></span>
      <div><h2>Maintenance tasks</h2><p role={result.state === "ready" ? undefined : "status"}>{lead}</p></div>
      {result.state === "ready" && <Link className="inc-soft" prefetch={false} href={taskHref(maintenanceBoard)}>Open its board</Link>}
    </div>
    {result.state === "ready" && tasks.length > 0 && <div className="inc-task-groups">
      {groupTasks([result.board]).map(({ status, rows }) => <details open key={status}>
        <summary>{taskStatusLabel(status)} <small>{rows.length}</small></summary>
        <ul>{rows.map(({ task }) => <li key={task.id}>
          <Link prefetch={false} href={`${taskHref(maintenanceBoard, { board: maintenanceBoard, id: task.id })}#task-detail`}>
            <strong>{task.title || "Untitled task"}</strong><small>{task.id}{task.assignee ? ` · ${task.assignee}` : ""}</small>
          </Link>
        </li>)}</ul>
      </details>)}
    </div>}
  </>;
}
