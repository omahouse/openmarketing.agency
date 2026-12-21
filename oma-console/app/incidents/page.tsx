import { Suspense } from "react";
import Link from "next/link";
import { ConsoleShell } from "@/components/console-shell";
import { CalmSea, IncidentDetails, IncidentRow, MaintenanceTasksPanel } from "@/components/incidents-view";
import { MaintenanceChat } from "@/components/maintenance-chat";
import { MaintenanceToggle } from "@/components/maintenance-toggle";
import { SettingsPage } from "@/components/settings-navigation";
import { requireUser } from "@/lib/dal";
import { incidentCursor, incidentId, incidentState } from "@/lib/incidents";
import { ApiError } from "@/lib/server/common/api-error";
import { readMaintenance } from "@/lib/server/apps-http";
import { readIncident, readIncidentPage } from "@/lib/server/incidents-http";
import { maintenanceTasks } from "@/lib/server/workspace-tasks";
import "@/components/settings-shell.css";
import { SettingsSkeleton } from "@/components/page-skeletons";
import { SectionSkeleton } from "@/components/skeleton-parts";
import "./incidents.css";

export const metadata = { title: "Incidents" };
export const instant = false;

type Props = PageProps<"/incidents">;
type Selection = { state?: string; cursor?: string; incident?: string; discussion?: string };

function href(selection: Selection, anchor?: string) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(selection)) if (value) params.set(name, value);
  return `/incidents${params.size ? `?${params}` : ""}${anchor ? `#${anchor}` : ""}`;
}

function HostUnavailable() {
  return <p role="status" className="inc-note">The host incident journal is unavailable. On the host, run <code>sudo oma incidents list --output json</code>.</p>;
}

const filters = [{ state: undefined, label: "All" }, { state: "open", label: "Open" }, { state: "recovered", label: "Recovered" }] as const;

async function Journal({ selection, chat }: { selection: Selection; chat: boolean }) {
  const params = new URLSearchParams();
  if (selection.state) params.set("state", selection.state);
  if (selection.cursor) params.set("cursor", selection.cursor);
  const page = await readIncidentPage(params).catch(() => null);
  // Counts are shown only when this page holds the whole journal.
  const whole = page && !selection.state && !selection.cursor && !page.next_cursor;
  const count = (state?: string) => whole && state ? page.incidents.filter((incident) => incident.state === state).length : 0;
  return <section className="inc-card inc-journal" aria-labelledby="host-incidents-title">
    <div className="inc-card-top"><h2 id="host-incidents-title">Host incidents</h2>
      <nav className="inc-filter" aria-label="Filter incidents by health">
        {filters.map(({ state, label }) => <Link key={label} href={href({ discussion: selection.discussion, state })}
          aria-current={selection.state === state ? "page" : undefined}>{label}{count(state) > 0 && <small>{count(state)}</small>}</Link>)}
      </nav>
    </div>
    {!page ? <HostUnavailable /> : <>
      {!page.incidents.length ? <CalmSea title={selection.state === "open" ? "Nothing open" : selection.state ? "Nothing recovered yet" : "Smooth sailing"}>
        {selection.cursor ? "No more incidents." : "If something breaks on your server, you’ll see it here."}</CalmSea>
        : <ul className="inc-list">
          {page.incidents.map((incident) => <IncidentRow key={incident.id} incident={incident}
            href={href({ ...selection, incident: incident.id }, "incident-detail")} selected={incident.id === selection.incident}
            discussHref={chat ? href({ ...selection, discussion: incident.id }, "maintenance-chat") : undefined} />)}
        </ul>}
      {(selection.cursor || page.next_cursor) && <nav className="inc-actions" aria-label="Incident pages">
        {selection.cursor && <Link className="inc-soft" href={href({ ...selection, cursor: undefined })}>First page</Link>}
        {page.next_cursor && <Link className="inc-soft" href={href({ ...selection, cursor: page.next_cursor, incident: undefined })}>Next page</Link>}
      </nav>}
    </>}
  </section>;
}

async function Detail({ id, selection, chat }: { id: string; selection: Selection; chat: boolean }) {
  const result = await readIncident(id).then((incident) => ({ incident }), (error: unknown) => ({ missing: error instanceof ApiError && error.status === 404 }));
  return <section className="inc-card inc-detail" id="incident-detail" aria-labelledby="incident-detail-title">
    <div className="inc-card-top"><h2 id="incident-detail-title">Incident details</h2>
      <Link className="inc-link" href={href({ ...selection, incident: undefined })}>Close details</Link>
    </div>
    {"incident" in result ? <IncidentDetails incident={result.incident}
      discussHref={chat ? href({ ...selection, discussion: result.incident.id }, "maintenance-chat") : undefined} />
      : result.missing ? <p role="status">Incident not found.</p> : <HostUnavailable />}
  </section>;
}

async function Board() {
  return <section className="inc-card inc-tasks"><MaintenanceTasksPanel result={await maintenanceTasks()} /></section>;
}

/** The Maintenance card asks the journal whether anything is open, so it can say what it is doing. */
async function Agent({ enabled }: { enabled: boolean | null }) {
  const open = enabled ? await readIncidentPage(new URLSearchParams({ state: "open" })).then((page) => page.incidents.length > 0, () => false) : false;
  return <MaintenanceToggle enabled={enabled} openIncidents={open} />;
}

async function SignedInIncidents({ searchParams }: Props) {
  const user = await requireUser();
  const query = await searchParams;
  const selection = {
    state: incidentState.safeParse(query.state).data, cursor: incidentCursor.safeParse(query.cursor).data,
    incident: incidentId.safeParse(query.incident).data, discussion: incidentId.safeParse(query.discussion).data,
  };
  // The Maintenance chat is offered only while the host assigns incidents to the Maintenance agent.
  const maintenance = await readMaintenance();
  const chat = maintenance?.enabled === true;
  return <ConsoleShell email={user.email}>
    <SettingsPage current="incidents" className="incidents-page">
      {selection.incident && <Suspense key={selection.incident} fallback={<SectionSkeleton label="Loading incident details…" shape="lines" count={4} />}>
        <Detail id={selection.incident} selection={selection} chat={chat} />
      </Suspense>}
      <div className="inc-row">
        <Suspense key={`${selection.state ?? "all"}/${selection.cursor ?? "first"}`} fallback={<SectionSkeleton label="Loading host incidents…" count={4} />}>
          <Journal selection={selection} chat={chat} />
        </Suspense>
        <Suspense fallback={<MaintenanceToggle enabled={maintenance?.enabled ?? null} />}>
          <Agent enabled={maintenance?.enabled ?? null} />
        </Suspense>
      </div>
      <Suspense fallback={<SectionSkeleton label="Loading Maintenance board…" />}><Board /></Suspense>
      {chat && <MaintenanceChat key={selection.discussion ?? "general"} incidentId={selection.discussion}
        generalHref={href({ ...selection, discussion: undefined }, "maintenance-chat")} />}
    </SettingsPage>
  </ConsoleShell>;
}

export default function IncidentsPage(props: Props) {
  return <Suspense fallback={<ConsoleShell><SettingsSkeleton current="incidents" label="Loading Incidents…" /></ConsoleShell>}><SignedInIncidents {...props} /></Suspense>;
}
