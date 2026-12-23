/**
 * A campaign's Overview: what waits for the reviewer (tools to connect, then one deck of tasks waiting on them, held
 * publications, directory-listing details and drafts to approve) above a timeline of the agents' recent work, whose
 * sessions open as a trace. The deck draws the same cards as the Approvals board, one at a time. With nothing waiting, it
 * shows the first run's steps while the campaign is new, and otherwise what went out today and what comes next.
 */

"use client";

import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, Send, TriangleAlert } from "lucide-react";

import type { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { AppLoginAlert } from "@/components/app-login";
import { CrewAvatar, Cushion, objects, roleLabel, type HarborTone } from "@/components/design-system";
import { useAskOma } from "@/components/ask-oma";
import { Glance, Routine, YourAgents } from "@/components/campaign-glance";
import type { ChatAbout } from "@/components/campaign-chat-context";
import { LocalWhen } from "@/components/local-time";
import { PublicationNote } from "@/components/publication-note";
import { RunView } from "@/components/campaign-run-view";
import { ToolSyncFailed } from "@/components/campaign-tool-sync";
import { PlatformMark } from "@/components/native-preview";
import { PostCard } from "@/app/(console)/(workspace)/approvals/post-card";
import { entryKey, isSubmission, taskKey, type Row } from "@/app/(console)/(workspace)/approvals/queue";
import { useCampaignFeed } from "@/components/use-campaign-feed";
import { useNow } from "@/components/use-now";
import {
  activityDays, comingUp, draftLabels, justStarted, listingAsk,
  publicationIssues, shortWhen, teamStateParts, waitingForYou, wentOutToday,
  type ActivityRow, type ListingAsk, type PublicationIssue, type ScheduledRun,
} from "@/lib/campaign-overview";
import { approvalPath, approvalsPath, blockedTaskPath, campaignPath } from "@/lib/console-links";
import { draftAboutPrefix } from "@/lib/draft-chat";
import { answersSomeone, draftShape } from "@/lib/draft-identity";
import { agentRole } from "@/lib/onboarding-progress";
import { platformName } from "@/lib/publication-labels";
import { useCampaignToolsContext, type CampaignToolsState } from "@/lib/use-campaign-tools-state";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import type { BlockedTask, BlockedTasks } from "@/lib/server/blocked-tasks";
import type { CampaignAppLogin, CampaignKanbanStatus, SavedCampaign, TeamStateItem } from "@/lib/server/agent-workspace";
import type { CampaignActivityIndex } from "@/lib/server/campaign-activity";
import type { CampaignProgressSnapshot, ModelBudget } from "@/lib/server/campaign-progress";
import { SectionSkeleton } from "@/components/skeleton-parts";

type UpdatePublication = typeof updateCampaignPublicationAction;
const noRuns: ScheduledRun[] = [];
const noJobs: CampaignProgressSnapshot["schedule"]["jobs"] = [];
type ActivityFeed = ReturnType<typeof useCampaignFeed<CampaignActivityIndex>>;
type ProgressFeed = ReturnType<typeof useCampaignFeed<CampaignProgressSnapshot>>;

/** What "Ask for changes" tells the agents about a draft: which one, and its words as the reviewer sees them. */
export function draftAbout(item: CampaignPublication, key: number): ChatAbout {
  return { key, label: draftLabels(item).title, prefix: draftAboutPrefix(item) };
}

export function CampaignOverviewPanel({ campaignId, campaignName = "", publications, publicationsError, missingTools, connectHref, appLogin, agents, update, blockers, taskCounts, askDraft, running = false, approves = true, look, team }: {
  campaignId: string;
  /** The campaign's name, which its cards show as Approvals does. */
  campaignName?: string;
  /** The campaign runs now, so a new one shows its first run's steps. */
  running?: boolean;
  /** Drafts wait for the reviewer's approval, rather than going out as the agents write them. */
  approves?: boolean;
  publications: CampaignPublication[];
  publicationsError?: string;
  /** Tools the campaign uses that aren't connected. */
  missingTools: { id: string; name: string }[];
  /** Where Connect goes: the connect step before the campaign runs, its Setup tab once it does. */
  connectHref?: string;
  /** The product's test account, when the campaign opens the product, and where to add or fix it. */
  appLogin?: { login: CampaignAppLogin; href: string };
  agents: Record<string, string>;
  update: UpdatePublication;
  /** The tasks on the campaign's board that wait on the reviewer, as Approvals reads them, and how many more there are. */
  blockers: BlockedTasks;
  /** How many tasks the board holds in each status, for the Tasks done count. */
  taskCounts?: CampaignKanbanStatus;
  /** A draft another page asked about ("Ask for changes" in Approvals): the chat beside the page opens on it. */
  askDraft?: string;
  /** The campaign's word and colour, for its "At a glance" band. */
  look?: { word: string; tone: HarborTone };
  /** The campaign's agents, the lead first. */
  team?: { ids: string[]; lead?: string };
}) {
  const [trace, setTrace] = useState<ActivityRow>();
  // What the reviewer's last answer or approval did; it stays after the card leaves the deck.
  const [unblocked, setUnblocked] = useState<{ role: string; heading: string; text: string }>();
  const ask = useAskOma();
  // Arriving to ask about a draft opens the chat on it at once.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !ask || !askDraft) return;
    asked.current = true;
    const item = publications.find(({ id, status }) => id === askDraft && status === "pending_approval");
    if (item) ask({ label: draftAbout(item, 0).label, prefix: draftAbout(item, 0).prefix });
  }, [ask, askDraft, publications]);
  const waiting = waitingForYou(publications);
  // The campaign's live tools state, once its page has checked; the page's own check until then.
  const tools = useCampaignToolsContext();
  const missing = tools?.status.data ? tools.missing.map(({ id, name }) => ({ id, name })) : missingTools;
  const listing = listingAsk(publications);
  const issues = publicationIssues(publications);
  // Tasks and held publications wait on the reviewer like drafts do, so they share one deck and count.
  const held = blockers.items.length + blockers.more + issues.length;
  const waitingCount = held + waiting.length + (listing ? 1 : 0);
  const nextUp = blockers.items[0]?.title ?? issues[0]?.title ?? (listing ? "Listing details" : waiting[0] && postWords(waiting[0]).heading);
  // One read of the agents' work feeds the timeline and the first run's steps; it rests while a trace fills the page.
  const activity = useCampaignFeed<CampaignActivityIndex>(`/api/campaigns/${encodeURIComponent(campaignId)}/activity?offset=0&sessions=1`, 0, !trace);
  // One read of the board feeds who is working, the agents' routine and the coming runs, and says when the AI model
  // account has no money left.
  const progress = useCampaignFeed<CampaignProgressSnapshot>(`/api/campaigns/${encodeURIComponent(campaignId)}/progress`, 0, false);
  const modelBudget = progress?.data?.modelBudget;
  const jobs = progress?.data?.schedule.jobs ?? noJobs;
  const connected = (tools?.status.data?.integrations ?? [])
    .filter(({ id }) => !tools?.missing.some((tool) => tool.id === id)).map(({ name }) => name);
  const ids = team?.ids ?? Object.keys(agents);

  if (trace) return <div className="cmp-overview"><Trace row={trace} campaignId={campaignId} onBack={() => setTrace(undefined)} /></div>;
  return (
    <div className="cmp-overview">
      {modelBudget && <ModelBudgetAlert budget={modelBudget} />}
      {missing.length > 0 && <ToolsAlert href={connectHref ?? `/campaigns/${campaignId}/connect`} tools={missing}
        held={tools?.notice?.kind === "waiting" ? tools : undefined} />}
      {appLogin && <AppLoginAlert login={appLogin.login} href={appLogin.href} />}
      <ToolSyncFailed />
      {look && <Glance campaignId={campaignId} word={look.word} tone={look.tone} waiting={waitingCount} next={nextUp}
        publications={publications} kanban={taskCounts} board={progress?.data?.board} agents={agents} />}
      <div className="cmp-ovcols">
        <section id="cmp-waiting" className="cmp-card cmp-waiting" aria-labelledby="cmp-waiting-h">
          <div className="cmp-section-head">
            <h2 id="cmp-waiting-h" className="cmp-h2">Approvals</h2>
            {waitingCount > 0 && <span className="cmp-count">{waitingCount}</span>}
            <Link className="cmp-see-all" href={approvalsPath(campaignId)}>See all<ChevronRight size={14} strokeWidth={2} aria-hidden="true" /></Link>
          </div>
          {publicationsError && <p className="cmp-problem" role="alert">{publicationsError}</p>}
          {blockers.error && <p className="cmp-problem" role="alert">{blockers.error}</p>}
          {unblocked && (
            <section className="cmp-dcard cmp-dq" data-done="" role="status">
              <span className="cmp-dq-face" aria-hidden="true"><CrewAvatar role={unblocked.role} size={44} /></span>
              <div className="cmp-dq-copy"><strong>{unblocked.heading}</strong><span>{unblocked.text}</span></div>
              <Cushion type="button" tone="white" size="control" onClick={() => setUnblocked(undefined)}>Dismiss</Cushion>
            </section>
          )}
          {blockers.items.length > 0 || issues.length > 0 || waiting.length > 0 || listing
            ? <WaitingDeck key={[...issues.map(({ id }) => id), ...(listing?.listings.map(({ id, revision }) => `${id}:${revision}`) ?? []),
              ...waiting.map(({ id }) => id)].join()} campaignId={campaignId} campaignName={campaignName} blockers={blockers.items} issues={issues}
              ask={listing} items={waiting} publications={publications} agents={agents} update={update} onUnblocked={setUnblocked} />
            : !publicationsError && !blockers.error && !unblocked && <NothingWaiting campaignId={campaignId} publications={publications} agents={agents}
              activity={activity} progress={progress} running={running} approves={approves} connected={connected} />}
          {blockers.more > 0 && <p className="cmp-note">{blockers.more} more {blockers.more === 1 ? "task needs" : "tasks need"} your answer.{" "}
            <Link href={approvalsPath(campaignId)}>See them in Approvals</Link></p>}
        </section>
        <div className="cmp-ovside">
          <YourAgents ids={ids} agents={agents} lead={team?.lead} board={progress?.data?.board} jobs={jobs} live={running} />
          <Routine jobs={jobs} agents={agents} />
        </div>
      </div>
      <Activities campaignId={campaignId} agents={agents} state={activity} onOpen={setTrace} />
    </div>
  );
}

/**
 * The AI model account reached its spending or credit limit, so no agent can work on any campaign. OMA's own words,
 * once, above everything: the provider's message (with its key id and links) stays in the run's technical details.
 * It goes away once a run works again.
 */
export function ModelBudgetAlert({ budget }: { budget: ModelBudget }) {
  return (
    <section className="cmp-alert" role="alert">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-wake" src={objects.lifebuoy.src ?? undefined} alt="" aria-hidden="true" />
      <div>
        <strong>Campaign work is paused</strong>
        <span>{budget.text}</span>
      </div>
      <Cushion asChild tone="navy" className="cmp-alert-go"><Link href="/settings">Model settings</Link></Cushion>
    </section>
  );
}

/** Tools that aren't connected. `held`: saved tool changes wait for them, and can sync now instead. */
function ToolsAlert({ href, tools, held }: { href: string; tools: { id: string; name: string }[]; held?: CampaignToolsState }) {
  const names = tools.length === 1 ? tools[0].name : `${tools.length} tools`;
  return (
    <section className="cmp-alert" role="alert">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="ds-wake" src={objects.lifebuoy.src ?? undefined} alt="" aria-hidden="true" />
      <div>
        <strong>{tools.length === 1 ? `${names} isn’t connected` : `${names} aren’t connected`}</strong>
        <span>{tools.length === 1 ? "Connect it, or remove it from the campaign, to start or resume."
          : `${tools.map(({ name }) => name).join(", ")}. Connect them, or remove them from the campaign, to start or resume.`}</span>
        {held && <span className="cmp-alert-held">
          Your saved tool changes sync once {tools.length === 1 ? "it’s" : "they’re"} connected.{" "}
          <button type="button" className="ds-quiet-link" disabled={held.applying} onClick={held.syncNow}>Sync now</button>
        </span>}
      </div>
      <Cushion asChild tone="navy" className="cmp-alert-go"><Link href={href}>Connect</Link></Cushion>
    </section>
  );
}

/**
 * Brand details the directory listings asked for, as a card in the deck. Answers go to every listing that asked, and
 * each is queued again. Later moves on to the next card; the details stay asked until they're sent.
 */
function ListingCard({ campaignId, ask, update, pager, onLater }: {
  campaignId: string; ask: ListingAsk; update: UpdatePublication; pager: ReactNode; onLater?: () => void;
}) {
  const router = useRouter();
  const prefix = useId();
  const [state, setState] = useState<"open" | "sending" | "sent">("open");
  const [error, setError] = useState("");
  const count = ask.questions.length;
  const [first] = ask.listings;
  const single = ask.listings.length === 1;

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const answers = new Map(ask.questions.map((question, index) => [question, String(form.get(`answer-${index}`) ?? "").trim()]));
    if ([...answers.values()].some((answer) => !answer)) {
      setError("Answer every question.");
      return;
    }
    setState("sending");
    setError("");
    for (const listing of ask.listings) {
      const body = new FormData();
      body.set("operation", "answer");
      body.set("revision", String(listing.revision));
      for (const question of listing.questions) {
        body.append("question", question);
        body.append("answer", answers.get(question) ?? "");
      }
      const result = await update(campaignId, listing.id, {}, body).catch(() => ({ error: "Couldn’t send the answers. Try again." }));
      if (result.error) {
        setError(result.error);
        setState("open");
        return;
      }
    }
    setState("sent");
    router.refresh();
  }

  if (state === "sent") {
    return (
      <section className="cmp-dcard cmp-dq" data-done="" role="status">
        <span className="cmp-dq-face" aria-hidden="true"><CrewAvatar role="publisher" size={44} /></span>
        <div className="cmp-dq-copy">
          <strong>Thanks. Publisher is submitting the listings again.</strong>
          <span>Each listing’s progress shows in Approvals.</span>
        </div>
      </section>
    );
  }
  return (
    <form className="cmp-dcard cmp-dq" aria-labelledby={`${prefix}-h`} onSubmit={send}>
      <div className="cmp-dcard-head">
        <PlatformMark platform={first.platform} size={18} />
        <strong id={`${prefix}-h`}>{single ? `List on ${platformName(first.platform)}` : `List on ${ask.listings.length} directories`}</strong>
        <span className="cmp-dq-count">{count} {count === 1 ? "detail" : "details"} needed</span>
        {pager}
      </div>
      <div className="cmp-dq-head">
        <span className="cmp-dq-face" aria-hidden="true"><CrewAvatar role="publisher" size={40} /></span>
        <p className="cmp-dq-copy"><span>{ask.message}</span></p>
      </div>
      {ask.directories.length > 1 && (
        <ul className="cmp-dq-dirs" aria-label="Directories">
          {ask.directories.map(({ id, name, state: where }) => (
            <li key={id} className="cmp-dq-dir" data-state={where}>{name}<em>{directoryStates[where]}</em></li>
          ))}
        </ul>
      )}
      <div className="cmp-dq-grid">
        {ask.questions.map((question, index) => (
          <div key={question} className="cmp-dq-field">
            <label htmlFor={`${prefix}-${index}`}>{question}<span className="cmp-dq-tag">Needed</span></label>
            <input id={`${prefix}-${index}`} name={`answer-${index}`} className="cmp-dq-input" required maxLength={1000}
              disabled={state === "sending"} />
          </div>
        ))}
      </div>
      {error && <p className="cmp-dq-error" role="alert"><TriangleAlert size={15} aria-hidden="true" /><span>{error}</span></p>}
      <div className="cmp-dq-actions">
        <Cushion type="submit" tone="navy" className="cmp-act" disabled={state === "sending"}>
          <Send size={15} strokeWidth={2.4} aria-hidden="true" />{state === "sending" ? "Sending…" : "Send to Publisher"}
        </Cushion>
        {onLater && <Cushion type="button" tone="white" className="cmp-act" onClick={onLater} disabled={state === "sending"}>Later</Cushion>}
        <span>Saved for the campaign’s other listings too.</span>
      </div>
    </form>
  );
}

const directoryStates = { done: "Listed", sent: "In review", you: "Needs you", queued: "Queued", failed: "Failed" } as const;

/**
 * The deck's cards, in the order they hold someone up: tasks waiting on the reviewer and stuck publications first;
 * then the listings' details, since Publisher waits on them; then what the reviewer posts themselves and what waits for
 * a yes, oldest first. Each is the same card in the same state as on the Approvals board.
 */
type DeckCard = { id: string; kind: "row"; row: Row } | { id: string; kind: "listing"; ask: ListingAsk };
const listingCard = "listing-details";

/** What waits for the reviewer as a deck of Approvals cards, one at a time; a click opens one in full in Approvals. */
function WaitingDeck({ campaignId, campaignName, blockers, issues, ask, items, publications, agents, update, onUnblocked }: {
  campaignId: string; campaignName: string; blockers: BlockedTask[]; issues: PublicationIssue[]; ask?: ListingAsk;
  items: CampaignPublication[]; publications: CampaignPublication[]; agents: Record<string, string>; update: UpdatePublication;
  /** What the owner just settled, an answered task, an approved or skipped draft, shown where the deck was. */
  onUnblocked: (note: { role: string; heading: string; text: string }) => void;
}) {
  const router = useRouter();
  const now = useNow();
  // Settled cards leave the deck at once; the page's refresh then drops them for good.
  const [answered, setAnswered] = useState<string[]>([]);
  const entry = (publication: CampaignPublication) => ({ campaignId, campaignName, publication });
  // Only what stopped is an issue. An approved post the reviewer publishes is still a draft, ready to post, as in Approvals.
  const issueRows = (stuck: boolean) => issues.filter((issue) => issue.stuck === stuck).flatMap((issue): DeckCard[] => {
    const publication = publications.find(({ id }) => id === issue.id);
    return publication ? [{ id: `issue:${issue.id}`, kind: "row",
      row: { type: stuck ? "issue" : "draft", key: entryKey(campaignId, issue.id), campaignId, entry: entry(publication) } }] : [];
  });
  const cards: DeckCard[] = [
    ...blockers.map((task): DeckCard => ({ id: taskKey(task), kind: "row", row: { type: "task", key: taskKey(task), campaignId, task } })),
    ...issueRows(true),
    ...(ask ? [{ id: listingCard, kind: "listing" as const, ask }] : []),
    ...issueRows(false),
    ...items.map((item): DeckCard => ({ id: item.id, kind: "row", row: { type: "draft", key: entryKey(campaignId, item.id), campaignId, entry: entry(item) } })),
  ].filter(({ id }) => !answered.includes(id));
  const [selected, setSelected] = useState(cards[0]?.id);
  if (!cards.length) return null;
  const index = Math.max(0, cards.findIndex(({ id }) => id === selected));
  const current = cards[index];
  const left = cards.length - index - 1;
  const next = () => setSelected(cards[index + 1]?.id ?? cards[0].id);
  const pager = <DeckPager position={index + 1} total={cards.length} onMove={(step) => setSelected(cards[index + step]?.id ?? current.id)} />;
  return (
    <div className="cmp-deck">
      {/* The cards still to come lie flat under this one, their edges showing below it. */}
      {left > 1 && <span aria-hidden="true" className="cmp-dlayer" data-depth="2" />}
      {left > 0 && <span aria-hidden="true" className="cmp-dlayer" data-depth="1" />}
      {current.kind === "listing"
        ? <ListingCard key={current.id} campaignId={campaignId} ask={current.ask} update={update} pager={pager}
          onLater={cards.length > 1 ? next : undefined} />
        : <PostCard key={current.id} row={current.row} now={now} selected={false} asked={false} pager={pager} inCampaign
          onOpen={() => router.push(current.row.type === "task" ? blockedTaskPath(current.row.task.board, current.row.task.id)
            : approvalPath(campaignId, current.row.entry.publication.id))}
          onDone={(message) => {
            const { row } = current;
            setSelected(cards[index + 1]?.id ?? cards[0].id);
            setAnswered((done) => [...done, current.id]);
            onUnblocked({ role: row.type === "task" && row.task.assignee ? agentRole(row.task.assignee) : "Team lead",
              heading: row.type === "task" ? "Answered" : "Done", text: `${rowSummary(row, agents)}: ${message}` });
            router.refresh();
          }} />}
    </div>
  );
}

/** What a settled card was, in a few words: the task's title, or the draft's first line. */
function rowSummary(row: Row, agents: Record<string, string>) {
  if (row.type === "task") return row.task.title || agents[row.task.assignee] || "The task";
  return postWords(row.entry.publication).heading;
}

/** "‹ 2 of 5 ›" in a card's head: which card this is, and a step to the one before or after. */
function DeckPager({ position, total, onMove }: { position: number; total: number; onMove: (step: -1 | 1) => void }) {
  return (
    <span className="cmp-pager">
      <button type="button" aria-label="Previous" disabled={position <= 1} onClick={() => onMove(-1)}>
        <ChevronLeft size={14} strokeWidth={2.6} aria-hidden="true" /></button>
      <span>{position} of {total}</span>
      <button type="button" aria-label="Next" disabled={position >= total} onClick={() => onMove(1)}>
        <ChevronRight size={14} strokeWidth={2.6} aria-hidden="true" /></button>
    </span>
  );
}

/** A tag in a caption, such as #weddingguest. */
const hashtag = /(?<![\w#])#[\p{L}\p{N}_]+/gu;

/**
 * A draft's words as its card shows them: a post leads with its caption's first line, as it reads on the platform, a
 * reply keeps what it answers as its title, and a listing, whose text is a form's fields, says where it goes. The tags
 * come out; they go on their own line.
 */
export function postWords(item: CampaignPublication) {
  const lines = item.content.text.replace(hashtag, "").split("\n").map((line) => line.trim()).filter(Boolean);
  const own = !isSubmission(item) && !answersSomeone(draftShape(item)) && lines.length > 0;
  return { heading: own ? lines[0] : draftLabels(item).title, lines, own };
}

/** Nothing waits for the reviewer: a new campaign's first run, step by step, or what went out and what comes next. */
function NothingWaiting({ campaignId, publications, agents, activity, progress, running, approves, connected }: {
  campaignId: string; publications: CampaignPublication[]; agents: Record<string, string>; activity: ActivityFeed;
  progress: ProgressFeed; running: boolean; approves: boolean; connected: string[];
}) {
  const runs = progress?.data?.schedule.jobs ?? noRuns;
  // What went out today and when the next ones go depend on the reader's day and time zone, which the server doesn't
  // know: they show once the browser has its clock, so the server's page and the browser's first render agree.
  const clock = useNow();
  const now = clock === null ? null : new Date(clock);
  const fresh = justStarted(running, publications, activity?.data, now ?? undefined);
  // Until the activity is read, a campaign with nothing drafted yet may be new or quiet; an unreadable one is quiet.
  if (fresh === undefined && !activity?.error) return <SectionSkeleton label="Checking the campaign…" shape="cards" count={2} />;
  if (fresh) return <FirstRun campaignId={campaignId} activity={activity?.data} agents={agents} runs={runs} approves={approves} connected={connected} now={now ?? new Date()} />;
  const out = now ? wentOutToday(publications, now) : [];
  const next = now ? comingUp(publications, runs, agents, now) : [];
  return (
    <div className="cmp-card cmp-clear" role="status">
      <div className="cmp-clear-head">
        <span className="cmp-clear-tile" aria-hidden="true"><Check size={15} strokeWidth={2.4} /></span>
        <div><strong>All caught up</strong><span>Nothing needs you right now. New drafts show up here as soon as the agents write them.</span></div>
      </div>
      {out.length > 0 && (
        <section className="cmp-glance" aria-label="Went out today">
          <h3 className="cmp-glance-h"><Check size={13} strokeWidth={3} aria-hidden="true" />Went out today<span className="cmp-glance-n">{out.length}</span></h3>
          <ul className="cmp-glance-list">
            {out.map(({ id, platform, title, time, url, note }) => (
              <li key={id}>
                <span className="cmp-glance-mark"><PlatformMark platform={platform} size={14} /></span>
                <span className="cmp-glance-what">{title}<PublicationNote note={note} as="span" /></span>
                <span className="cmp-glance-when">{time}</span>
                {url ? <a className="cmp-link" href={url} target="_blank" rel="noreferrer">View</a>
                  : <Link className="cmp-link" href={approvalPath(campaignId, id)}>View</Link>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {next.length > 0 && <ComingUp items={next} />}
    </div>
  );
}

function ComingUp({ items }: { items: ReturnType<typeof comingUp> }) {
  return (
    <section className="cmp-glance" aria-label="Coming up">
      <h3 className="cmp-glance-h"><Clock size={14} strokeWidth={2.4} aria-hidden="true" />Coming up</h3>
      <ul className="cmp-glance-list">
        {items.map(({ key, what, when, platform, role, who }) => (
          <li key={key}>
            <span className="cmp-glance-mark">{platform ? <PlatformMark platform={platform} size={14} /> : <CrewAvatar role={role ?? ""} size={24} title={who} />}</span>
            <span className="cmp-glance-what">{who ? <><strong>{who}</strong> · {what}</> : what}</span>
            <span className="cmp-glance-when">{when}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A new campaign's first run: what's done, what the agents do now, and what comes to the reviewer next. */
export function FirstRun({ campaignId, activity, agents, runs, approves, connected, now }: {
  campaignId: string; activity?: CampaignActivityIndex; agents: Record<string, string>; runs: ScheduledRun[];
  approves: boolean; connected: string[]; now: Date;
}) {
  const rows = activity ? activityDays(activity.entries, agents, now).flatMap((day) => day.rows) : [];
  const working = rows.find(({ live }) => live);
  const [run] = comingUp([], runs, agents, now, 1);
  const steps: { key: string; state: "done" | "now" | "next"; text: ReactNode; when?: string }[] = [
    { key: "start", state: "done", text: "Campaign started" },
    ...(connected.length ? [{ key: "tools", state: "done" as const, text: `${listed(connected)} connected` }] : []),
    working ? { key: "work", state: "now", text: <><strong>{working.who}</strong> · {working.what}</>, when: "now" }
      : rows[0] ? { key: "work", state: "done", text: <><strong>{rows[0].who}</strong> · {rows[0].what}</>, when: rows[0].time }
        : { key: "work", state: "next", text: "The agents start their first run" },
    approves
      ? { key: "drafts", state: "next", text: "First drafts show up here for you to approve" }
      : { key: "drafts", state: "next", text: "First posts go out as the agents write them" },
    ...(approves ? [{ key: "live", state: "next" as const, text: "Each one goes out once you approve it" }] : []),
    ...(run ? [{ key: "run", state: "next" as const, text: <><strong>{run.who}</strong> · first {run.what.toLowerCase()}</>, when: run.when }] : []),
  ];
  return (
    <div className="cmp-caught cmp-first ds-pop">
      <div className="cmp-caught-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="ds-bob" src={objects.search.src ?? undefined} alt="" aria-hidden="true" />
        <div><strong>Your campaign just started</strong>
          <span>Nothing to approve yet. {approves ? "The first drafts show up here as soon as the agents write them." : "The agents post as they go."}</span></div>
      </div>
      <section className="cmp-glance" aria-label="First run">
        <h3 className="cmp-glance-h">First run</h3>
        <ol className="cmp-steps">
          {steps.map(({ key, state, text, when }) => (
            <li key={key} data-state={state}>
              <i aria-hidden="true">{state === "done" && <Check size={13} strokeWidth={3.2} />}</i>
              <span className="cmp-glance-what">{text}</span>
              {when && <span className="cmp-glance-when">{when}</span>}
            </li>
          ))}
        </ol>
      </section>
      <div className="cmp-first-go">
        <Cushion asChild tone="white" size="xs"><Link href={campaignPath(campaignId, "overview")}>Review the plan</Link></Cushion>
        <Cushion asChild tone="white" size="xs"><Link href={campaignPath(campaignId, "tools")}>Check setup</Link></Cushion>
        <span>You can close this page. {approves ? "Drafts wait here until you approve them." : "The agents keep working without it."}</span>
      </div>
    </div>
  );
}

/** Names as a sentence: "Reddit, X and WordPress". */
function listed(names: string[]) {
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * What the team did recently, is doing now and will do next, read live from the campaign's board, publications and
 * schedules: each card, post or scheduled run with who does it, where it goes out and when. The server sends the
 * latest two done, everything in progress and the soonest two next; each badge counts the whole column.
 */
export function TeamState({ state, now }: { state: NonNullable<SavedCampaign["state"]>; now?: Date }) {
  const columns = [
    { id: "done", label: "Done", items: state.done },
    { id: "doing", label: "Doing", items: state.doing },
    { id: "next", label: "Next", items: state.next },
  ] as const;
  return (
    <section className="cmp-state" aria-labelledby="cmp-state-h">
      <div className="cmp-section-head">
        <h2 id="cmp-state-h" className="cmp-h2">What the team is up to</h2>
        <span className="cmp-state-note">From the board, posts and schedules</span>
      </div>
      <div className="cmp-state-cols">
        {columns.map(({ id, label, items }) => (
          <section key={id} className="cmp-state-col" data-col={id} aria-label={label}>
            <h3 className="cmp-state-h"><i aria-hidden="true" />{label}<span className="cmp-glance-n">{state.counts?.[id] ?? items.length}</span></h3>
            {items.length ? <ul>{items.map((item) => <TeamStateLine key={`${item.source}:${item.id}`} item={item} now={now} />)}</ul>
              : <p className="cmp-state-none">Nothing yet.</p>}
          </section>
        ))}
      </div>
    </section>
  );
}

function TeamStateLine({ item, now }: { item: TeamStateItem; now?: Date }) {
  const who = item.role ? (item.role === "orchestrator" ? "Team lead" : roleLabel(agentRole(item.role))) : null;
  const { before, at, after } = teamStateParts(item);
  // The time is in the reader's own time zone, which the server doesn't know, so it is its own element.
  const details: ReactNode[] = [...(who ? [who] : []), ...before,
    ...(at ? [<LocalWhen key="at" at={at} words={(time, clock) => shortWhen(time, now ?? clock)} />] : []), ...after];
  return (
    <li data-source={item.source}>
      {item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.summary}</a> : item.summary}
      {details.length > 0 && <span className="cmp-state-meta">
        {details.map((part, index) => <Fragment key={index}>{index > 0 && " · "}{part}</Fragment>)}
      </span>}
    </li>
  );
}

/** The agents' recent work, newest first and grouped by day; older days fold away. */
function Activities({ campaignId, agents, state, onOpen }: {
  campaignId: string; agents: Record<string, string>; state: ActivityFeed; onOpen: (row: ActivityRow) => void;
}) {
  const days = state?.data ? activityDays(state.data.entries, agents) : [];
  return (
    <section className="cmp-card cmp-activities" aria-labelledby="cmp-activities-h">
      <div className="cmp-card-head">
        <h2 id="cmp-activities-h">Activities</h2>
        {state?.data && !state.error && <span className="cmp-tag-live">Live</span>}
        <Link className="cmp-see-all" href={campaignPath(campaignId, "activity")}>See all<ChevronRight size={14} strokeWidth={2} aria-hidden="true" /></Link>
      </div>
      {!state && <SectionSkeleton label="Loading activity…" count={4} bare />}
      {state?.error && <p className="cmp-problem" role="status">{state.error}</p>}
      {state?.data && !days.length && <p className="cmp-note">The agents’ work shows up here once the campaign is running.</p>}
      {days.map((day, index) => index === 0 ? (
        <div key={day.label}>
          <div className="cmp-lgh">{day.label}</div>
          <ActivityLog rows={day.rows} onOpen={onOpen} />
        </div>
      ) : (
        <details key={day.label} className="cmp-lgrp">
          <summary className="cmp-lgh">{day.label}<span className="cmp-lgh-n">· {day.rows.length} {day.rows.length === 1 ? "activity" : "activities"}</span>
            <ChevronDown size={14} aria-hidden="true" /></summary>
          <ActivityLog rows={day.rows} onOpen={onOpen} />
        </details>
      ))}
    </section>
  );
}

export function ActivityLog({ rows, onOpen }: { rows: ActivityRow[]; onOpen: (row: ActivityRow) => void }) {
  return (
    <ol className="cmp-log">
      {rows.map((row) => {
        const { entry, who, role, time, live, stuck, what } = row;
        const opens = entry.kind === "session";
        return (
          <li key={`${entry.kind}:${entry.profile}:${entry.ref}`} className="cmp-lrow" data-live={live || undefined}
            data-stuck={stuck || undefined} data-opens={opens || undefined}>
            {opens && <button type="button" className="cmp-lopen" onClick={() => onOpen(row)} aria-label={`Open the trace: ${who}, ${time}`} />}
            <span className="cmp-lt" data-now={live || undefined}>{time}</span>
            <span className="cmp-ring"><CrewAvatar role={role} size={32} title={who} /></span>
            <div className="cmp-lb">
              <span className="cmp-lh"><span className="cmp-who">{who}</span>{stuck && <span className="cmp-wchip" data-bad="">Stuck</span>}</span>
              <span className="cmp-what">{what}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** One session's trace: every thought and tool call, in order. */
export function Trace({ row, campaignId, onBack }: { row: ActivityRow; campaignId: string; onBack: () => void }) {
  const { entry, who, role, time, live, stuck, what } = row;
  return (
    <div className="cmp-trace">
      <div className="cmp-trace-nav">
        <button type="button" className="cmp-q" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" />Overview</button>
        <span className="cmp-trace-crumb">Activities <span aria-hidden="true">/</span> <strong>{who}{time && `, ${time}`}</strong></span>
      </div>
      <RunView path={`/api/campaigns/${encodeURIComponent(campaignId)}/activity`} labelledBy="cmp-trace-h"
        fields={{ kind: entry.kind, profile: entry.profile, ref: entry.ref }} refresh={0} status={entry.status} head={
        <div className="cmp-trace-top">
          <CrewAvatar role={role} size={44} title={who} />
          <div><span className="cmp-trace-who">{who}</span><h2 id="cmp-trace-h" className="cmp-h2">{what}</h2></div>
          {live ? <span className="cmp-live"><i className="ds-live" />Running</span>
            : stuck ? <span className="cmp-wchip" data-bad="">Stuck</span>
              : <span className="cmp-done"><Check size={14} strokeWidth={3} aria-hidden="true" />Done</span>}
        </div>} />
    </div>
  );
}
