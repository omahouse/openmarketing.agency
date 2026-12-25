/**
 * Step 2: the research as it happens, which becomes "Your marketing plan" once every step is done. On the left, OMA's
 * thoughts stream in as the research workers act; on the right, six cards go from a skeleton to what each step found.
 * Once the plan is ready the thoughts sum it up and lead on to picking campaigns.
 */

"use client";

import { ArrowRight, Heart, Image as ImageIcon, MessageCircle, TriangleAlert, X, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { leaveSetup } from "@/app/actions/leave-setup";
import { retryProjectSetup } from "@/app/actions/project-setup";
import {
  ChannelMark, CrewStack, Cushion, findings as findingArt, HarborDialog, objects, type FindingArt, type HarborTone,
} from "@/components/design-system";
import { captureUsage } from "@/components/product-analytics";
import { MarkdownContent } from "@/components/workspace-document";
import { minutesLeft, researchRemaining, typicalMs, waitText } from "@/lib/onboarding-eta";
import type { CampaignPreview, Finding, FindingStep, MarketStat, PostPreview } from "@/lib/onboarding-findings";
import { mergeActivity, type FeedItem, type ResearchStep, type StepId } from "@/lib/onboarding-progress";
import type { OnboardingProgress } from "@/lib/server/onboarding-progress";

import { campaignCount } from "../campaign-look";
import { useSailIn } from "../sail-in";
import { useNow, useOnboardingProgress, useTabTitle } from "../use-onboarding-progress";

type CardLook = { title: string; art: FindingArt; tone: HarborTone };

const looks: Record<StepId, CardLook> = {
  brand: { title: "Brand Discovery", art: "brand", tone: "mint" },
  market: { title: "Marketing Research", art: "market", tone: "peach" },
  search: { title: "Search Footprint", art: "search", tone: "lilac" },
  posts: { title: "Social Search", art: "posts", tone: "sky" },
  playbook: { title: "Playbook", art: "playbook", tone: "lemon" },
  campaigns: { title: "Campaigns", art: "campaigns", tone: "peach" },
};

const reportTitle: Record<FindingStep, string> = {
  brand: "Your brand profile", market: "Your market report", search: "Your search report",
  posts: "Your social analysis", playbook: "Your strategy",
};

/** The steps that write the plan; the ones before them only find things out. */
const planSteps: ReadonlySet<StepId> = new Set(["playbook", "campaigns"]);

const shownThoughts = 6;
/** Beside the coffee card, which takes the room of the others. */
const shownThoughtsWaiting = 3;
const shownPosts = 3;
const shownChannels = 6;
const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "4:38" from milliseconds. */
function minutes(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const number = (index: number) => String(index + 1).padStart(2, "0");

const placeholderSteps: ResearchStep[] = (["brand", "market", "search", "posts", "playbook", "campaigns"] as const).map((id) => ({
  id, label: { brand: "Brand", market: "Market", search: "Search", posts: "Social posts", playbook: "Playbook", campaigns: "Campaigns" }[id],
  state: "waiting", now: "", startedAt: null, completedAt: null, problem: "",
}));

export function ProgressView({ initial, site }: { initial?: OnboardingProgress; site: string }) {
  const router = useRouter();
  const { progress, offline } = useOnboardingProgress(initial);
  const now = useNow();
  const ready = progress?.phase === "review";
  const confirmed = progress?.phase === "launching" || progress?.phase === "saved";
  const [report, setReport] = useState<FindingStep | null>(null);
  const openReport = (step: FindingStep) => {
    captureUsage("onboarding_report_opened", { report: step });
    setReport(step);
  };

  // Confirmed from another tab: the second stage is followed on the dashboard.
  useEffect(() => {
    if (confirmed) router.replace("/home");
  }, [confirmed, router]);

  const steps = progress?.steps.length ? progress.steps : placeholderSteps;
  const done = steps.filter(({ state }) => state === "done").length;
  const name = progress?.brandName ?? site;
  const left = progress?.phase === "researching" && now !== null ? researchRemaining(steps, now) : null;
  useTabTitle(ready ? `✓ Your plan is ready · ${name}` : `(${done}/${steps.length}) Researching ${name}`);

  const found = new Map((progress?.findings ?? []).map((finding) => [finding.step, finding]));
  // Opened from the start form, the top bar and the plan fade in as the sea settles (the sea is the page's).
  const sailing = useSailIn();

  return (
    <div className="flow-research-page" data-sail-in={sailing || undefined}>
      <TopBar progress={progress} steps={steps} ready={ready} now={now} left={left} />
      <div className="flow-research">
        <Thinking progress={progress} steps={steps} ready={ready} offline={offline} now={now} left={left} site={site} />
        <main id="main-content" tabIndex={-1} className="flow-board" aria-labelledby="flow-board-title">
          <h1 id="flow-board-title">{ready ? "Your marketing plan" : `Researching ${name}`}</h1>
          <ol className="flow-cards">
            {steps.map((step) => (
              <StepCard key={step.id} step={step}
                finding={found.get(step.id === "campaigns" ? "playbook" : step.id as FindingStep)} onReport={openReport} />
            ))}
          </ol>
        </main>
      </div>
      {report && <FullReport step={report} onClose={() => setReport(null)} />}
    </div>
  );
}

/** Leave, how far along the setup is, and how long is left. */
function TopBar({ progress, steps, ready, now, left }: {
  progress?: OnboardingProgress; steps: ResearchStep[]; ready: boolean; now: number | null; left: number | null;
}) {
  const done = steps.filter(({ state }) => state === "done").length;
  const running = steps.filter(({ state }) => state === "running" && now !== null);
  // The bar fills as the running steps near their usual length, and never claims to be finished.
  const fill = ready || !running.length ? 0 : Math.min(0.92, Math.max(0.04, running.reduce((sum, step) =>
    sum + (now! - (step.startedAt ?? now!)) / typicalMs[step.id === "campaigns" ? "playbook" : step.id], 0) / running.length));
  const label = ready ? "Plan ready" : !progress || progress.phase === "starting" ? "About 15m"
    : left === null ? (steps.some(({ state }) => state === "blocked") ? "Needs a look" : "")
      : left < 45_000 ? "Almost done" : `${minutesLeft(left)}m remaining`;
  const upcoming = ready ? 0 : Math.max(0, steps.length - done - 1);
  return (
    <header className="flow-topbar">
      <form action={leaveSetup} className="flow-topbar-out">
        <button type="submit" className="flow-topbar-close" aria-label="Leave setup for now" title="Leave setup for now">
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </form>
      <div className="flow-meter" role="progressbar" aria-label="Research steps done" aria-valuemin={0} aria-valuemax={steps.length}
        aria-valuenow={done} aria-valuetext={`${done} of ${steps.length} research steps done`}>
        {steps.slice(0, done).map(({ id }) => <span key={id} className="flow-meter-pill" data-done="" />)}
        <span className="flow-meter-bar"><span style={{ "--fill": fill } as CSSProperties} /></span>
        {Array.from({ length: upcoming }, (_, index) => <span key={index} className="flow-meter-pill" />)}
      </div>
      <span className="flow-topbar-left" role="status">{label}{label && <Zap size={17} fill="currentColor" strokeWidth={0} aria-hidden="true" />}</span>
    </header>
  );
}

/** OMA's thoughts: what the research workers are doing, then what they found, then the way on. */
function Thinking({ progress, steps, ready, offline, now, left, site }: {
  progress?: OnboardingProgress; steps: ResearchStep[]; ready: boolean; offline: boolean; now: number | null; left: number | null;
  site: string;
}) {
  const starts = steps.flatMap(({ startedAt }) => startedAt === null ? [] : [startedAt]);
  const ends = steps.flatMap(({ completedAt }) => completedAt === null ? [] : [completedAt]);
  const began = starts.length ? Math.min(...starts) : null;
  const time = began === null ? "" : ready ? (ends.length ? minutes(Math.max(...ends) - began) : "")
    : now !== null ? minutes(now - began) : "";
  const running = steps.find(({ state }) => state === "running");
  // Only while the research goes on by itself: a stop needs the person, and takes as long as they do.
  const waiting = !ready && !offline && !steps.some(({ state }) => state === "blocked")
    && !(progress?.phase === "starting" && ["question", "stopped", "finished"].includes(progress.setupRun ?? ""));

  const thoughts: { id: string; text: string }[] = ready
    ? [...(progress?.feed ?? []).filter(({ tone }) => tone === "done").slice(-5).map(({ id, text }) => ({ id, text })),
      { id: "ready", text: "Your plan is ready. Next, I’ll turn it into campaign ideas for you to pick and draft." }]
    : (progress?.activity?.items ?? []).slice(waiting ? -shownThoughtsWaiting : -shownThoughts).map(({ id, text }) => ({ id, text }));
  if (!ready && !thoughts.length) {
    thoughts.push({ id: "doing", text: !progress ? "Connecting to OMA…" : progress.phase === "starting" ? `Getting ready to read ${site}…`
      : running?.now ?? "Lining up the next step…" });
  }

  const log = ready ? mergeActivity(progress?.feed ?? [], progress?.activity) : [];

  return (
    <aside className="flow-think" aria-label="What OMA is doing" data-ready={ready || undefined}>
      {waiting && <Coffee left={left} />}
      <div className="flow-think-top">
        <p className="flow-think-head" data-ready={ready || undefined}>
          <span className="flow-think-dot" aria-hidden="true" />{ready ? "Plan ready" : "Thinking"}{time && <>&nbsp;&nbsp;·&nbsp;&nbsp;{time}</>}
        </p>
        {log.length > 0 && <ActivityLog items={log} showTimes={now !== null} />}
      </div>
      <ol className="flow-thoughts" aria-live="polite">
        {thoughts.map(({ id, text }, index) => {
          const live = !ready && index === thoughts.length - 1;
          return (
            <li key={id} className="flow-thought" data-live={live || undefined}>
              <span>{text}</span>
              {live && <span className="flow-typing" aria-hidden="true"><i /><i /><i /></span>}
            </li>
          );
        })}
        <Alerts progress={progress} offline={offline} site={site} />
      </ol>
      {ready && (
        <Cushion asChild tone="coal" size="control" className="flow-think-next">
          <Link href="/onboarding/plan">Next: pick campaigns<ArrowRight size={16} strokeWidth={2} aria-hidden="true" /></Link>
        </Cushion>
      )}
    </aside>
  );
}

/** The wait is long enough for a coffee: how long is left, the same as in the top bar, beside a steaming cup. */
function Coffee({ left }: { left: number | null }) {
  return (
    <div className="flow-coffee">
      <span className="flow-coffee-cup" aria-hidden="true">
        <span className="flow-coffee-mug">
          {/* eslint-disable-next-line @next/next/no-img-element -- a decorative picture from public/ */}
          <img src={objects.coffee.src ?? undefined} alt="" width={68} height={60} />
          <b>OMA</b>
        </span>
        {[20, 27, 34].map((x) => (
          <svg key={x} width="8" height="16" viewBox="0 0 8 16" style={{ left: x }}>
            <path d="M3.97 15C.97 12 6.97 10 3.97 7 1.47 4.5 5.97 3 3.97 1" />
          </svg>
        ))}
      </span>
      <p><strong>Grab a coffee.</strong> {waitText(left)}</p>
    </div>
  );
}

/** The way to a stopped step's "Try again", inside a `leaveSetup` form: until the plan is confirmed, a link to Approvals is sent back here. */
function OpenApprovals() {
  return <><input type="hidden" name="to" value="approvals" /><button type="submit" className="flow-link-button">Open Approvals</button></>;
}

/** Everything that needs the user: a lost connection, a question before the research starts, or a stuck step. */
function Alerts({ progress, offline, site }: { progress?: OnboardingProgress; offline: boolean; site: string }) {
  const [retry, retryAction, retrying] = useActionState(retryProjectSetup, {});
  const lines: ReactNode[] = [];
  if (offline) lines.push(<p key="offline">Can’t reach oma-agent right now. Checking again in a few seconds.</p>);
  if (progress?.phase === "starting" && progress.setupRun === "question") {
    lines.push(<form key="question" action={leaveSetup}>oma-agent has a question before it starts reading {site}.{" "}
      <input type="hidden" name="to" value="chat" /><button type="submit" className="flow-link-button">Answer in Chat</button></form>);
  }
  if (progress?.phase === "starting" && (progress.setupRun === "stopped" || progress.setupRun === "finished")) {
    lines.push(
      <form key="stopped" action={retryAction}>
        {retry.error ?? "Onboarding stopped before the research began."}{" "}
        <button type="submit" disabled={retrying}>{retrying ? "Starting again…" : "Try again"}</button>
      </form>,
    );
  }
  for (const step of progress?.steps ?? []) {
    if (step.state === "blocked") {
      lines.push(<form key={step.id} action={leaveSetup}><strong>{step.label}</strong> needs attention: {step.problem} <OpenApprovals /></form>);
    }
  }
  if (!lines.length) return null;
  return (
    <li className="flow-thought" data-tone="warning" role="alert">
      <TriangleAlert size={15} aria-hidden="true" />
      <div>{lines}</div>
    </li>
  );
}

function StepCard({ step, finding, onReport }: { step: ResearchStep; finding?: Finding; onReport: (step: FindingStep) => void }) {
  const look = looks[step.id];
  const art = findingArt[look.art].src;
  const filled = step.state === "done";
  return (
    <li className="flow-slot" data-state={step.state}>
      <article className="flow-card" data-tint={look.tone} aria-busy={step.state === "running" || undefined}
        aria-labelledby={`flow-card-${step.id}`}>
        {step.state === "running" && <span className="flow-card-pill" data-tone="coal"><span className="flow-spinner" aria-hidden="true" />{planSteps.has(step.id) ? "Drafting" : "Researching"}</span>}
        {step.state === "waiting" && <span className="flow-card-pill">Up next</span>}
        {step.state === "blocked" && <span className="flow-card-pill" data-tone="peach"><TriangleAlert size={12} aria-hidden="true" />Needs a look</span>}
        {/* A decorative picture from public/; next/image would add nothing here. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={filled ? "flow-card-art ds-pop" : "flow-card-art"} src={art ?? undefined} alt="" aria-hidden="true" />
        <h2 id={`flow-card-${step.id}`}>{look.title}</h2>
        {filled ? <div className="flow-card-body ds-reveal"><Findings id={step.id} finding={finding} onReport={onReport} /></div>
          : step.state === "blocked" ? <form action={leaveSetup} className="flow-card-problem">{step.problem} <OpenApprovals /></form>
            : <Skeleton />}
        {step.state === "running" && <span className="flow-card-shimmer" aria-hidden="true" />}
        {step.state === "running" && step.now && <span className="sr-only" role="status">{step.now}</span>}
      </article>
    </li>
  );
}

/** Grey lines where the findings will go, as the design drafts them. */
function Skeleton() {
  return (
    <div className="flow-skeleton" aria-hidden="true">
      <span className="flow-skeleton-lines" data-size="head"><i style={{ width: 220 }} /><i style={{ width: 160 }} /></span>
      <span className="flow-skeleton-lines"><i style={{ width: "100%" }} /><i style={{ width: "91%" }} /><i style={{ width: "73%" }} /></span>
      <span className="flow-skeleton-chips"><b><i style={{ width: 38 }} /></b><b><i style={{ width: 54 }} /></b><b><i style={{ width: 30 }} /></b></span>
      <span className="flow-skeleton-rows"><i style={{ width: 208 }} /><i style={{ width: 178 }} /><i style={{ width: 228 }} /></span>
    </div>
  );
}

const firstSentence = /^(.{20,160}?[.!?])\s+(.+)$/s;

/** What a finished step found. A step whose preview hasn't loaded says so instead. */
function Findings({ id, finding, onReport }: { id: StepId; finding?: Finding; onReport: (step: FindingStep) => void }) {
  if (!finding || (id === "campaigns" && !finding.campaigns?.length)) {
    return <p className="flow-card-quiet">Saved. Preparing the preview…</p>;
  }
  if (id === "campaigns") return <CampaignRows campaigns={finding.campaigns!} />;
  const groups = finding.groups.filter(({ items }) => items.length);
  const more = finding.report ? <button type="button" className="flow-card-more" onClick={() => onReport(finding.step)}>
    Read the full report<ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" /></button> : null;

  if (id === "brand") {
    const [, lead] = firstSentence.exec(finding.summary) ?? [null, finding.summary];
    return (
      <>
        {lead && <Section label="Research findings"><p className="flow-card-lead">{lead}</p></Section>}
        {finding.tags.length > 0 && <Section label="Where you show up"><Channels names={finding.tags} /></Section>}
        {groups.map((group) => <Section key={group.label} label={group.label}><Bullets items={group.items} /></Section>)}
        {more}
      </>
    );
  }

  if (id === "market") {
    const facts = groups.find(({ label }) => label === "Key facts")?.items ?? [];
    const meaning = groups.find(({ label }) => label !== "Key facts")?.items ?? [];
    const lead = finding.summary || facts[0];
    // One list per card, like the others: what it means when the report says, otherwise the facts the lead didn't use.
    const list = meaning.length ? { label: "What it means for you", items: meaning }
      : { label: "Key facts", items: facts.filter((fact) => fact !== lead) };
    return (
      <>
        <Section label="Market findings">
          {lead && <p className="flow-card-lead">{lead}</p>}
          {finding.stats && finding.stats.length > 0 && <Stats stats={finding.stats} />}
        </Section>
        {list.items.length > 0 && <Section label={list.label}><Bullets items={list.items} /></Section>}
        {more}
      </>
    );
  }

  if (id === "search") {
    return (
      <>
        <Section label="Search findings">
          <p className="flow-card-lead">{finding.summary || "Saved your pages, the search demand around them, and who ranks."}</p>
          {finding.stats && finding.stats.length > 0 && <Stats stats={finding.stats} />}
        </Section>
        {finding.themes && finding.themes.length > 0 && (
          <Section label="Searches you could win">
            <ul className="flow-searches">
              {finding.themes.slice(0, 2).map((theme) => (
                <li key={theme.name}><span>{theme.seeds[0] ?? theme.name}</span>{theme.intent && <em>{theme.intent}</em>}</li>
              ))}
            </ul>
          </Section>
        )}
        {groups.map((group) => <Section key={group.label} label={group.label}><Bullets items={group.items.slice(0, 1)} /></Section>)}
        {more}
      </>
    );
  }

  if (id === "posts") {
    const [, lead, rest] = firstSentence.exec(finding.summary) ?? [null, finding.summary, ""];
    return (
      <>
        <Section label="Social findings">
          {lead && <p className="flow-card-lead">{lead}</p>}
          {finding.posts && finding.posts.length > 0 && (
            <ul className="flow-posts" aria-label="Your recent posts">
              {finding.posts.slice(0, shownPosts).map((post) => <PostTile key={post.key} post={post} />)}
            </ul>
          )}
          {rest && <p className="flow-card-quiet">{rest}</p>}
        </Section>
        {groups.map((group) => <Section key={group.label} label={group.label}><Bullets items={group.items} /></Section>)}
        {more}
      </>
    );
  }

  const priorities = groups.find(({ label }) => label === "Priorities")?.items ?? [];
  return (
    <>
      <Section label="Positioning">
        <p className="flow-card-lead flow-card-strong">{finding.title}</p>
        {finding.summary && <p className="flow-card-lead">{finding.summary}</p>}
      </Section>
      {priorities.length > 0 && (
        <Section label="Priorities">
          <ol className="flow-priorities">
            {priorities.slice(0, 3).map((item, index) => <li key={item}><span>{number(index)}</span>{item}</li>)}
          </ol>
        </Section>
      )}
      {more}
    </>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return <section className="flow-card-section"><h3>{label}</h3>{children}</section>;
}

/** At most two points per list, so every card carries about the same amount of text; the full report has the rest. */
function Bullets({ items }: { items: string[] }) {
  return <ul className="flow-bullets">{items.slice(0, 2).map((item) => <li key={item}>{item}</li>)}</ul>;
}

/** Headline numbers as three small tiles, each with what it counts. */
function Stats({ stats }: { stats: MarketStat[] }) {
  return (
    <ul className="flow-stats">
      {stats.slice(0, 3).map((stat) => <li key={stat.label}><strong>{stat.value}</strong><span title={stat.label}>{stat.label}</span></li>)}
    </ul>
  );
}

/** Channel chips, the first few and a count of the rest. */
function Channels({ names }: { names: string[] }) {
  const shown = names.length > shownChannels ? names.slice(0, shownChannels - 1) : names;
  return (
    <ul className="flow-channels">
      {shown.map((name) => <li key={name}><span className="flow-channel-mark"><ChannelMark name={name} size={11} /></span>{name}</li>)}
      {names.length > shown.length && <li><span className="flow-channel-mark" data-more="" />+{names.length - shown.length} more</li>}
    </ul>
  );
}

/** Every campaign of the plan: it has six at most, and the card grows with them. */
function CampaignRows({ campaigns }: { campaigns: CampaignPreview[] }) {
  return (
    <Section label="Campaigns">
      <p className="flow-card-lead">{campaignCount(campaigns.length)} from your playbook. You’ll pick which to draft next.</p>
      <ol className="flow-campaigns">
        {campaigns.map((campaign) => (
          <li key={campaign.id}>
            <span className="flow-campaign-top">
              <strong>{campaign.name}</strong>
              {campaign.team.length > 0 && (
                <CrewStack size={20} roles={campaign.team.slice(0, 3).map(({ role, lead }) => lead ? "Team lead" : role)}
                  label={`${campaign.team.length} ${campaign.team.length === 1 ? "agent" : "agents"}`} />
              )}
            </span>
            {campaign.tools.length > 0 && (
              <span className="flow-channels">
                {campaign.tools.slice(0, 3).map((tool) => <span key={tool}><span className="flow-channel-mark"><ChannelMark name={tool} size={11} /></span>{tool}</span>)}
              </span>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

function PostTile({ post }: { post: PostPreview }) {
  const [broken, setBroken] = useState(false);
  const body = (
    <>
      <span className="flow-post-media">
        {post.media && !broken
          // Same-origin images from the agent's research folder; next/image would add nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={post.media} alt="" loading="lazy" onError={() => setBroken(true)} />
          : <ImageIcon size={18} aria-hidden="true" />}
        {post.winner && <span className="flow-post-top">Top post</span>}
      </span>
      <span className="flow-post-title" title={post.title}>{post.title || "Untitled post"}</span>
      <span className="flow-post-metrics">
        {post.likes !== null && <span><Heart size={10} aria-hidden="true" />{post.likes}<span className="sr-only"> likes</span></span>}
        {post.comments !== null && <span><MessageCircle size={10} aria-hidden="true" />{post.comments}<span className="sr-only"> comments</span></span>}
      </span>
    </>
  );
  return (
    <li className="flow-post" data-winner={post.winner || undefined}>
      {post.url ? <a href={post.url} target="_blank" rel="noreferrer">{body}</a> : <div>{body}</div>}
    </li>
  );
}

/** A step's whole report, loaded when it opens. */
function FullReport({ step, onClose }: { step: FindingStep; onClose: () => void }) {
  const [report, setReport] = useState<{ markdown?: string; error?: string } | null>(null);
  useEffect(() => {
    let current = true;
    fetch(`/api/onboarding/report/${step}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { markdown?: string; error?: string };
        return response.ok && body.markdown ? { markdown: body.markdown } : { error: body.error ?? "This report couldn’t be opened." };
      })
      .catch(() => ({ error: "This report couldn’t be opened. Try again in a moment." }))
      .then((result) => { if (current) setReport(result); });
    return () => { current = false; };
  }, [step]);
  return (
    <HarborDialog title={reportTitle[step]} onClose={onClose} width="wide">
      <div className="flow-report">
        {report === null ? <p className="flow-card-quiet"><span className="ds-ring" style={{ "--ring-size": "13px" } as CSSProperties} aria-hidden="true" /> Opening…</p>
          : report.error ? <p className="flow-card-quiet">{report.error}</p>
            : <MarkdownContent text={report.markdown!} />}
      </div>
    </HarborDialog>
  );
}

/**
 * Every milestone and action, newest first, once the research is done: a quiet link beside the stream's heading that
 * opens them in a dialog, so the stream keeps the design's place above the boat.
 */
function ActivityLog({ items, showTimes }: { items: FeedItem[]; showTimes: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="flow-log-open" onClick={() => setOpen(true)}>See everything OMA did</button>
      {open && (
        <HarborDialog title="Everything OMA did" onClose={() => setOpen(false)}>
          <ol className="flow-log">
            {[...items].reverse().map((item) => (
              <li key={item.id}>
                <time dateTime={new Date(item.at).toISOString()}>{showTimes ? clock.format(item.at) : ""}</time>
                <span>{item.text}</span>
              </li>
            ))}
          </ol>
        </HarborDialog>
      )}
    </>
  );
}
