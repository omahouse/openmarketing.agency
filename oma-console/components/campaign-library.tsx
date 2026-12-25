/** The campaigns page: every saved campaign as a card, filtered by whether it's running and found by search. */

"use client";

import { useActionState, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, Bot, ClipboardList, Info, Link2 } from "lucide-react";

import type { changeCampaignRunAction } from "@/app/actions/workspace";
import { campaignWord } from "@/app/onboarding/campaign-look";
import { Cushion, agents as mascots, teamAgents } from "@/components/design-system";
import { OmaIcon } from "@/components/oma-icons";
import { useOnboardingProgress } from "@/components/onboarding-banner";
import { SearchField } from "@/components/search-field";
import { campaignTone } from "@/lib/campaign-tone";
import { campaignSetupPath } from "@/lib/console-links";
import { platformName, platformTile } from "@/lib/platform-look";
import { ToolLogo } from "@/components/tool-logo";
import type { CampaignKanbanStatus, SavedCampaign, ToolIntegration } from "@/lib/server/agent-workspace";
import type { OnboardingProgress } from "@/lib/server/onboarding-progress";

export type SavedCampaignSummary = {
  id: string;
  name: string;
  description: string;
  /** What the owner must know before they start it, such as a play that needs a large model. */
  notice?: string;
  agentCount: number;
  /** Its agents' roles with the lead first, such as ["Team lead", "Outreach researcher"], as onboarding's plan shows them. */
  team?: string[];
  /** Every tool the campaign uses, such as Reddit or DataForSEO, as its Tools tab lists them. */
  tools?: Pick<ToolIntegration, "id" | "name" | "composio">[];
  /** Platforms its posts went to that aren't among its tools, such as ["instagram"], from its saved publications. */
  channels?: string[];
  /** The lifecycle label: Running, Paused, Pausing…, Draft or Setup incomplete. */
  status: string;
  installed: boolean;
  /** The configuration revision a pause or resume must name; absent when the campaign can't be changed here. */
  revision?: string;
  /** Its tool settings need fixing before it can start. */
  blocked: boolean;
  /** How far the setup of a campaign of the onboarding plan is, until it first runs; `idea` while nobody picked it. */
  setup?: SavedCampaign["setup"];
  kanban?: CampaignKanbanStatus;
  playbook?: { id: string; name: string };
  brand?: { id: string; name: string };
};

type Filter = "all" | "running" | "paused";
type Draft = "preparing" | "briefed" | "waiting";
const draftText: Record<Draft, string> = {
  preparing: "OMA is setting this campaign up.",
  briefed: "It's set up and starts with the other campaigns.",
  waiting: "Waiting its turn in setup.",
};
/** Pauses or resumes a campaign: the server action, passed down by the page. */
type ChangeRun = typeof changeCampaignRunAction;

const newCampaign = "/campaigns?chat=new";

export function CampaignLibrary({ setup, onboarding, error, saved, changeRun }: {
  setup?: { needsRetry: boolean };
  /** Onboarding is underway or just finished: mark which campaigns are still drafts. */
  onboarding?: boolean;
  error?: string;
  saved?: SavedCampaignSummary[];
  changeRun?: ChangeRun;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const { progress } = useOnboardingProgress(Boolean(onboarding));
  const drafts = draftCampaigns(progress);
  const running = saved?.filter(({ status }) => status === "Running") ?? [];
  const words = query.trim().toLowerCase();
  // Running campaigns come first. The sort is stable, so each group keeps the agent's saved order.
  // An idea is neither running nor paused: it shows among all of them.
  const paused = (saved ?? []).filter(({ status, setup }) => status !== "Running" && setup !== "idea");
  const shown = (filter === "all" ? saved ?? [] : filter === "running" ? running : paused)
    .filter(({ name, description }) => !words || `${name} ${description}`.toLowerCase().includes(words))
    .sort((a, b) => Number(b.status === "Running") - Number(a.status === "Running"));
  const tabs: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "My campaign", count: saved?.length ?? 0 },
    { id: "running", label: "Running", count: running.length },
    { id: "paused", label: "Paused", count: paused.length },
  ];

  return (
    <div className="camp-page">
      <header className="camp-head">
        <div className="camp-title">
          <h1><OmaIcon name="railCampaigns" />Campaigns</h1>
          <p>See what’s running, explore campaign ideas, or start your own with OMA.</p>
        </div>
        <Link className="camp-new-button" href={newCampaign} scroll={false}><OmaIcon name="plus" />New campaign</Link>
      </header>

      {setup && <ProjectSetup needsRetry={setup.needsRetry} />}

      {saved ? (
        <>
          {saved.length > 0 && (
            <div className="camp-toolbar">
              <div role="tablist" aria-label="Filter campaigns" className="camp-tabs">
                {tabs.map(({ id, label, count }) => (
                  <button key={id} type="button" role="tab" aria-selected={filter === id} aria-controls="campaign-cards"
                    data-empty={count === 0 || undefined} onClick={() => setFilter(id)}>
                    {label}<span className="camp-count">{count}</span>
                  </button>
                ))}
              </div>
              <SearchField label="Search campaigns" className="camp-search" placeholder="Search…" value={query}
                onChange={(event) => setQuery(event.target.value)} />
            </div>
          )}
          <div id="campaign-cards" className="camp-grid" role={saved.length ? "tabpanel" : undefined}>
            {shown.map((campaign) => (
              <CampaignCard key={campaign.id} campaign={campaign} changeRun={changeRun}
                draft={campaign.setup === "idea" ? undefined : drafts?.get(campaign.id)} />
            ))}
            {saved.length === 0 && <Link href={newCampaign} scroll={false} className="camp-new">
              <span className="camp-new-icon"><OmaIcon name="plus" /></span>
              <span className="camp-new-label">New campaign</span>
              <span className="camp-new-hint">Tell Orca the goal. The agents plan the rest.</span>
            </Link>}
            {saved.length > 0 && shown.length === 0 && <p className="camp-none">
              {words ? `No campaign matches “${query.trim()}”.` : "No campaigns here yet."}</p>}
          </div>
        </>
      ) : (
        <div className="empty-state campaign-empty">
          <h3>Campaign workspace unavailable</h3>
          <p role={error ? "alert" : undefined}>{error ?? "Start the full Docker stack to access saved campaigns."}</p>
        </div>
      )}
    </div>
  );
}

/**
 * While onboarding sets up campaigns, each one is a draft until its briefing is done and every campaign is installed.
 * Maps each draft to where it stands: being prepared now, briefed and waiting for the install, or waiting its turn.
 * Undefined once onboarding has nothing left to prepare.
 */
export function draftCampaigns(progress: OnboardingProgress | undefined) {
  if (!progress || progress.phase === "saved") return undefined;
  const drafts = new Map<string, Draft>();
  if (progress.phase !== "launching") {
    for (const id of progress.campaignIds) drafts.set(id, "waiting");
    return drafts;
  }
  const briefed = new Map(progress.launch.steps.filter(({ campaignId }) => campaignId).map(({ campaignId, state }) => [campaignId!, state]));
  for (const id of progress.campaignIds) {
    const state = briefed.get(id);
    drafts.set(id, state === "running" || progress.launch.installing ? "preparing" : state === "done" ? "briefed" : "waiting");
  }
  return drafts;
}

/** Every one of the campaign's agents as its mascot, overlapping, the lead first, each titled with its role. */
function MascotStack({ team }: { team: string[] }) {
  const faces = teamAgents(team.map((role, index) => ({ role, lead: index === 0 && /lead|orchestr/i.test(role) })));
  return (
    <span className="camp-mascots" role="img" aria-label={team.join(", ")}>
      {/* eslint-disable-next-line @next/next/no-img-element -- mascots from public/ */}
      {faces.map((face, index) => <img key={index} src={mascots[face].src ?? undefined} alt="" title={team[index]} width={26} height={26} />)}
    </span>
  );
}

function CampaignCard({ campaign, changeRun, draft }: { campaign: SavedCampaignSummary; changeRun?: ChangeRun; draft?: Draft }) {
  const { id, name, description, notice, agentCount, team, tools = [], channels = [], status, kanban } = campaign;
  const empty = draft || (!tools.length && !channels.length);
  const tone = campaignTone(campaign);
  const running = status === "Running";
  // Until it first runs, it goes on in the setup chat.
  const setup = campaign.setup && campaignSetupPath(id);
  return (
    <article className="camp-card" data-tint={tone} data-draft={draft} data-status={running ? "running" : status.toLowerCase()}>
      <div className="camp-band">
        <span className="camp-word" aria-hidden="true">{campaignWord(name, description)}</span>
        {/* A campaign OMA is still setting up has a light passing over it. */}
        {draft && <span className="camp-shimmer" aria-hidden="true" />}
        <span className="sr-only">{draft ? "Being set up" : status}</span>
      </div>
      <div className="camp-body">
        <div className="camp-copy">
          <h3><Link href={setup && !campaign.installed ? setup : "/campaigns/" + id}>{name}</Link></h3>
          {description && <p className="camp-description">{description}</p>}
          {notice && <p className="camp-notice"><Info size={15} strokeWidth={2.4} aria-hidden="true" />{notice}</p>}
          <div className="camp-groups">
            <div className="camp-group">
              <span className="camp-label">TOOLS</span>
              <span className="camp-channels">
                {empty
                  ? [0, 1, 2].map((slot) => <span key={slot} className="camp-slot" aria-hidden="true" />)
                  : <>
                    {tools.map((tool) => (
                      <span key={tool.id} className="camp-tool" title={tool.name}>
                        <ToolLogo row={tool} letterClass="camp-tool-letter" /><span className="sr-only">{tool.name}</span>
                      </span>
                    ))}
                    {channels.map((platform) => (
                      // eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/
                      <img key={platform} src={platformTile({ platform, kind: "post" })} alt={platformName(platform)} title={platformName(platform)}
                        width={24} height={24} />
                    ))}
                  </>}
                {!draft && empty && <span className="sr-only">No tools yet</span>}
              </span>
            </div>
            <div className="camp-group">
              <span className="camp-label">AGENTS</span>
              {team?.length ? <span className="camp-team"><MascotStack team={team} />
                <span className="sr-only">{team.length} {team.length === 1 ? "agent" : "agents"}</span></span>
                : <span className="camp-crew">{agentCount === 0 ? "No agents yet" : `${agentCount} ${agentCount === 1 ? "agent" : "agents"}`}</span>}
            </div>
          </div>
        </div>
        {draft && !setup ? (
          <p className="camp-foot camp-drafting" role="status" title={draftText[draft]}>
            <OmaIcon name="planning" className="camp-spin" />Drafting starts after setup
            <span className="sr-only">. {draftText[draft]} You can open it once it’s set up.</span>
          </p>
        ) : setup ? (
          <div className="camp-foot camp-foot-line">
            <Link className="camp-go" href={setup} aria-label={`${campaign.setup === "idea" ? "Set up" : "Continue setup of"} ${name}`}>
              {campaign.setup === "idea" ? "Set it up" : "Continue setup"}<OmaIcon name="arrowRight" /></Link>
            {campaign.setup === "idea" ? <span>An idea from your plan</span>
              : draft && <span className="camp-drafting" title={draftText[draft]}><OmaIcon name="planning" className="camp-spin" />Writing its plan</span>}
          </div>
        ) : running ? (
          <div className="camp-foot">
            <TaskBar kanban={kanban} tone={tone} />
            <div className="camp-foot-line">
              <span>{managing(team)}</span>
              {changeRun && campaign.revision ? <RunControl campaign={campaign} changeRun={changeRun} /> : null}
            </div>
          </div>
        ) : (
          <div className="camp-foot camp-foot-line">
            {changeRun && campaign.revision ? <RunControl campaign={campaign} changeRun={changeRun} />
              : <Link className="camp-go" href={"/campaigns/" + id}>Open campaign<OmaIcon name="arrowRight" /></Link>}
            {kanban && kanban.state !== "ready" || (kanban?.state === "ready" && !Object.values(kanban.counts).some(Boolean))
              ? <TaskBar kanban={kanban} tone={tone} /> : null}
          </div>
        )}
      </div>
    </article>
  );
}

/** "Team lead is managing Social writer, Scout and 1 more". */
function managing(team?: string[]) {
  if (!team?.length) return "OMA is running it";
  const [lead, ...rest] = team;
  if (!rest.length) return `${lead} is running it`;
  const named = rest.slice(0, 2);
  const more = rest.length - named.length;
  return `${lead} is managing ${more ? `${named.join(", ")} and ${more} more` : named.join(" and ")}`;
}

const kanbanMessages = {
  unconfigured: "No board configured", missing: "Board not found", ambiguous: "Board name matches multiple boards",
  unavailable: "Status unavailable",
};

/** How far the campaign's board is: done against everything on it, in the campaign's colour. */
function TaskBar({ kanban, tone }: { kanban?: CampaignKanbanStatus; tone: string }) {
  if (!kanban) return null;
  if (kanban.state !== "ready") return <span className="camp-note">{kanbanMessages[kanban.state]}</span>;
  const counts = kanban.counts;
  const count = (...stages: string[]) => stages.reduce((sum, stage) => sum + (counts[stage] ?? 0), 0);
  const named = ["done", "blocked", "running", "review"];
  const other = Object.keys(counts).filter((stage) => !named.includes(stage));
  const parts = [
    { label: "done", value: count("done") },
    { label: "waiting on you", value: count("blocked") },
    { label: "in progress", value: count("running", "review") },
    { label: "to do", value: count(...other) },
  ].filter(({ value }) => value > 0);
  if (!parts.length) return <span className="camp-note">No tasks yet</span>;
  const total = parts.reduce((sum, { value }) => sum + value, 0);
  return (
    <div className="camp-bar" data-tint={tone} role="img" aria-label={parts.map(({ value, label }) => `${value} ${label}`).join(", ")}>
      <span style={{ "--done": `${(count("done") / total) * 100}%` } as CSSProperties} />
    </div>
  );
}

/** Pause for a running campaign; Resume (or Start) for one that isn't. Its result shows under the card's buttons. */
function RunControl({ campaign, changeRun }: { campaign: SavedCampaignSummary; changeRun: ChangeRun }) {
  const { id, status, installed, revision, blocked } = campaign;
  const [result, action, pending] = useActionState(changeRun.bind(null, id), {});
  const running = status === "Running";
  const pausing = status === "Pausing…";
  if (!running && blocked && !pausing) {
    return <Link className="camp-go" href={`/campaigns/${id}?view=tools`}>Set up tools<OmaIcon name="arrowRight" /></Link>;
  }
  return (
    <form action={action} className="camp-run">
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="state" value={running ? "paused" : "resumed"} />
      <button type="submit" className={running || pausing ? "camp-pause" : "camp-go"} disabled={pending || pausing}>
        {pending ? (running ? "Pausing…" : "Starting…") : pausing ? "Pausing…" : running ? "Pause"
          : installed ? "Resume" : "Start your campaign"}
        {!running && !pausing && !pending && <OmaIcon name="arrowRight" />}
      </button>
      {result.error && !pending && <p className="camp-error" role="alert">{result.error}</p>}
    </form>
  );
}

function ProjectSetup({ needsRetry }: { needsRetry: boolean }) {
  return (
    <section className="campaign-setup" aria-labelledby="campaign-setup-heading">
      <div>
        <h2 id="campaign-setup-heading">{needsRetry ? "Finish sending your project" : "Start with your project"}</h2>
        <p>{needsRetry
          ? "Your project links are saved. Reopen setup to send them to oma-agent."
          : "Share a website or GitHub repository so oma-agent has context to plan your campaigns."}</p>
        <Cushion tone="navy" size="control" asChild><Link href="/onboarding">
          {needsRetry ? "Finish project setup" : "Set up your project"}<ArrowRight size={16} aria-hidden="true" />
        </Link></Cushion>
      </div>
      <ol aria-label="Campaign workflow">
        <li><Link2 size={18} aria-hidden="true" />{needsRetry ? "Project links saved" : "Share your project links"}</li>
        <li><ClipboardList size={18} aria-hidden="true" />Review the saved campaign plan</li>
        <li><Bot size={18} aria-hidden="true" />Configure agents and deploy</li>
      </ol>
    </section>
  );
}
