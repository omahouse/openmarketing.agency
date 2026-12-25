"use client";

/**
 * The blocks a team-lead message can carry: setup progress, accounts to connect, the ground rules, a draft to approve,
 * places to go. Each takes IDs only and draws its data from the workspace through `ChatBlockContext`, so a block reads
 * the same wherever it shows. Buttons call the console's own server actions, which check the person and the IDs again.
 * After an action a block folds to its done line and moves focus there, so the person keeps their place on the page.
 * Their styles are in `chat-blocks.css`, which the page that shows them loads, as `plan-page.css` is for the plan.
 */

import { livePageEdit } from "@/lib/page-edit";
import {
  CalendarDays, ChartNoAxesColumn, Check, CircleAlert, ClipboardCheck, Flag, Lightbulb, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import {
  createContext, startTransition, useActionState, useContext, useEffect, useRef, useState, useTransition,
  type FormEvent, type ReactNode, type Ref,
} from "react";

import { YouPost } from "@/app/(console)/(workspace)/approvals/you-post";
import { ConnectToApprove } from "@/components/connect-to-approve";
import type { closeTip, saveGroundRules } from "@/app/actions/home";
import type { changeCampaignRunAction, updateCampaignPublicationAction } from "@/app/actions/workspace";
import { ChannelMark, Cushion } from "@/components/design-system";
import { PlatformMark } from "@/components/native-preview";
import { PostBody, PostNote, PostShell, postPreview } from "@/components/post-shell";
import { SkipDraft } from "@/components/skip-draft";
import { remadeLine } from "@/lib/skip-reasons";
import { useNow } from "@/components/use-now";
import { draftLabels, goesOutAt, missedTime, wasDueAt } from "@/lib/campaign-overview";
import { approvalPath, askAboutDraftPath, campaignPath, campaignSetupPath, draftEditorPath } from "@/lib/console-links";
import { draftShape, sendVerb } from "@/lib/draft-identity";
import { filmApproved, filmConnect, filmQuestion, filmWhen, filmYes, isLaunchFilm } from "@/lib/launch-film";
import { platformName } from "@/lib/publication-labels";
import {
  approvalLevel, approvalOptions, connected, focusCampaign, reachApps, reachNames, rulesLine, sharedApprovalLevel, unconnected,
  type ApprovalLevel, type FirstApproval, type FirstSessionState, type SessionCampaign, type TipName,
} from "@/lib/first-session";
import type { CampaignPublication } from "@/lib/server/agent-publications";
import { approveWord, personPosts, youPostApproved, youPostWhy, youPosted } from "@/lib/you-post";
import { answerFailures } from "@/lib/action-failure";

/** The server actions the blocks' buttons call. The page passes them in, so the blocks hold no server code. */
export type ChatBlockActions = {
  saveRules: typeof saveGroundRules;
  closeTip: typeof closeTip;
  changeRun: typeof changeCampaignRunAction;
  updatePublication: typeof updateCampaignPublicationAction;
};

export type ChatBlockData = {
  session: FirstSessionState;
  actions: ChatBlockActions;
  /** Reads the workspace again after a block changed it. */
  refresh: () => void;
};

export const ChatBlockContext = createContext<ChatBlockData | null>(null);

function useBlockData() {
  return useContext(ChatBlockContext);
}

const listed = (names: string[]) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names);

/**
 * Where the person connects a campaign's accounts: the setup chat until it first runs, then its Setup tab, as the
 * campaign's Overview links there. None while an older agent sets it up: its pages offer Start too early.
 */
function setupPath(campaign: SessionCampaign) {
  return campaign.guided ? campaignSetupPath(campaign.id) : campaign.state === "setting-up" ? null : campaignPath(campaign.id, "tools");
}

/** A block whose campaign or draft is gone, or that has no workspace to draw from. */
function Gone({ what }: { what: string }) {
  return <p className="cb-gone">{what} isn’t here anymore.</p>;
}

/** A block's done line: what the action did. It takes focus after the person's own action, so they keep their place. */
function DoneLine({ line, className, children }: { line: Ref<HTMLParagraphElement>; className?: string; children: ReactNode }) {
  return (
    <p className={"ds-done-line" + (className ? " " + className : "")} role="status" tabIndex={-1} ref={line}>
      <Check size={15} strokeWidth={2.8} aria-hidden="true" />{children}
    </p>
  );
}

const stateLabels: Record<SessionCampaign["state"], { text: string; tone: "good" | "plain" | "busy" }> = {
  "setting-up": { text: "Setting up", tone: "busy" },
  ready: { text: "Set up, paused", tone: "plain" },
  running: { text: "Running", tone: "good" },
  stopping: { text: "Pausing", tone: "busy" },
};

function CampaignStatus({ campaign }: { campaign: SessionCampaign }) {
  const { text, tone } = stateLabels[campaign.state];
  return <span className="ds-status" data-tone={tone}><i aria-hidden="true" />{text}</span>;
}

/** Each campaign's row while setup runs: its mark, the word at the end of its name line, and the line under it. */
function setupRow(campaign: SessionCampaign, step: FirstSessionState["setup"]["steps"][number] | undefined) {
  if (campaign.state === "running") return { mark: "done", label: "Running", detail: "Running" } as const;
  if (campaign.state === "stopping") return { mark: "done", label: "Pausing", detail: "Pausing" } as const;
  if (campaign.state === "ready") return { mark: "done", label: "Ready", detail: "Ready to start" } as const;
  if (step?.state === "running") return { mark: "running", label: "Setting up", detail: "Briefing its agents on your brand" } as const;
  if (step?.state === "done") return { mark: "running", label: "Setting up", detail: "Almost ready" } as const;
  if (step?.state === "blocked") return { mark: "blocked", label: "Needs a look", detail: "Stopped. It needs a look" } as const;
  return { mark: "waiting", label: "Up next", detail: "Next in line" } as const;
}

/**
 * Each campaign as the second stage sets it up, one row each: a tile in the campaign's colour, its name with Ready,
 * Setting up or Up next, what it is doing, and a bar. The bar is full once done and moves while it runs, since the
 * workspace doesn't say how far a step has got.
 */
export function SetupProgress() {
  const data = useBlockData();
  if (!data) return <Gone what="Setup progress" />;
  const { campaigns, setup } = data.session;
  return (
    <section className="cb-setup" aria-label="Setting up your campaigns">
      <ul className="cb-setup-rows">
        {campaigns.map((campaign) => {
          const { mark, label, detail } = setupRow(campaign, setup.steps.find(({ campaignId }) => campaignId === campaign.id));
          return (
            <li key={campaign.id} className="cb-setup-row" data-state={mark} data-tint={mark === "done" ? "mint" : campaign.tone ?? "beige"}>
              <span className="cb-setup-tile" aria-hidden="true">
                {mark === "done" ? <Check size={14} strokeWidth={2.4} /> : mark === "blocked" ? <CircleAlert size={14} strokeWidth={2} />
                  : <svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.6" pathLength={24} /></svg>}
              </span>
              <b>{campaign.name}</b>
              <span className="cb-setup-label">{label}</span>
              {mark === "blocked" ? <span className="cb-setup-detail ds-problem">{detail}</span> : <small className="cb-setup-detail">{detail}</small>}
              <span className="cb-setup-bar" role="progressbar" aria-label={`${campaign.name}: ${label.toLowerCase()}`}
                {...(mark === "done" ? { "aria-valuenow": 100 } : mark === "waiting" ? { "aria-valuenow": 0 } : {})}><i /></span>
            </li>
          );
        })}
      </ul>
      {setup.problem && <p className="cb-foot ds-problem" role="alert">
        Setup stopped on one step. <Link className="ds-quiet-link" href="/campaigns">See it in Campaigns</Link>
      </p>}
    </section>
  );
}

/** The campaign to start with: its accounts, each connected or with a way to connect it, then Start once it can run. */
export function ConnectAccounts({ campaignId }: { campaignId: string }) {
  const data = useBlockData();
  const campaign = data?.session.campaigns.find(({ id }) => id === campaignId);
  if (!data || !campaign) return <Gone what="This campaign" />;
  return <ConnectCard data={data} campaign={campaign} />;
}

/** What stands before Start, in one line, or "" when nothing does. */
function startHint(campaign: SessionCampaign) {
  const missing = unconnected(campaign);
  if (campaign.state === "setting-up") {
    return missing.length ? "You can connect these accounts and start it once setup finishes."
      : "You can start it when its setup finishes.";
  }
  if (missing.length) return `Connect ${listed(missing.map(({ name }) => name))}, then start it here.`;
  if (campaign.state === "stopping") return "It’s pausing. You can start it again once it has stopped.";
  if (campaign.tools !== null && !campaign.revision) return "Couldn’t read its settings. Reload the page to try again.";
  return "";
}

function ConnectCard({ data, campaign }: { data: ChatBlockData; campaign: SessionCampaign }) {
  const [result, start, starting] = useActionState(data.actions.changeRun.bind(null, campaign.id), {});
  const started = !starting && !result.error && result.state === "resumed";
  const refused = !starting && Boolean(result.error);
  const handled = useRef<typeof result | null>(null);
  const doneLine = useRef<HTMLParagraphElement>(null);
  const { refresh } = data;
  useEffect(() => {
    if ((!started && !refused) || handled.current === result) return;
    handled.current = result;
    if (started) doneLine.current?.focus();
    // Read the workspace again: a started campaign runs now, and a refused start can leave the campaign on a newer
    // revision, which the next Start has to name.
    refresh();
  }, [started, refused, result, refresh]);
  const tools = campaign.tools ?? [];
  const missing = unconnected(campaign);
  const setup = setupPath(campaign);
  const canStart = campaign.state === "ready" && connected(campaign) && Boolean(campaign.revision);
  const careful = approvalLevel(campaign) === "all";
  const hint = startHint(campaign);
  const problem = result.error && !starting ? <p className="ds-problem" role="alert">{result.error}</p> : null;
  return (
    <section className="cb-card ds-card" aria-label={campaign.name}>
      <header className="cb-head"><b>{campaign.name}</b><CampaignStatus campaign={campaign} /></header>
      {campaign.tools === null ? <p className="cb-row cb-note">Couldn’t check this campaign’s accounts.
        {setup && <Link className="ds-quiet-link" href={setup}>Open its setup</Link>}</p>
        : !tools.length ? <p className="cb-row cb-note">It needs no accounts.</p>
        : <ul className="cb-rows">
          {tools.map((tool) => (
            <li key={tool.id} className="cb-row cb-row-act">
              <span className="cb-logo" aria-hidden="true"><ChannelMark name={tool.name} size={16} /></span>
              <span className="cb-text"><b>{tool.name}</b>{!tool.connected && <small>Needed before it can start</small>}</span>
              {tool.connected
                ? <span className="ds-status" data-tone="good"><i aria-hidden="true" />Connected</span>
                // The first account still missing is the step to take now.
                : setup && <Cushion asChild size="sm" tone={tool.id === missing[0]?.id ? "navy" : "white"}>
                  <Link href={setup}>Connect</Link></Cushion>}
            </li>
          ))}
        </ul>}
      {campaign.state === "running" || started
        ? <DoneLine line={doneLine}>Running. The agents are at work, and its first draft comes to you here.</DoneLine>
        : canStart ? (
          <form action={start} className="cb-foot">
            <input type="hidden" name="revision" value={campaign.revision ?? ""} />
            <input type="hidden" name="state" value="resumed" />
            <Cushion type="submit" size="sm" tone="navy" disabled={starting}>{starting ? "Starting…" : "Start this campaign"}</Cushion>
            {careful && <span className="cb-hint">Nothing goes out without your OK.</span>}
            {problem}
          </form>
        ) : hint || problem ? <div className="cb-foot">{hint && <span className="cb-hint">{hint}</span>}{problem}</div> : null}
    </section>
  );
}

/** Campaigns that can wait: what each still needs, with a way to do it. */
export function CampaignsWaiting({ campaignIds }: { campaignIds: string[] }) {
  const data = useBlockData();
  if (!data) return <Gone what="These campaigns" />;
  const campaigns = campaignIds.flatMap((id) => data.session.campaigns.find((campaign) => campaign.id === id) ?? []);
  if (!campaigns.length) return <Gone what="These campaigns" />;
  return (
    <section className="cb-card ds-card" aria-label="Campaigns that can wait">
      <ul className="cb-rows">
        {campaigns.map((campaign) => {
          const missing = unconnected(campaign);
          const needs = missing.length ? `needs ${listed(missing.map(({ name }) => name))} before it can start` : "";
          const setup = setupPath(campaign);
          const detail = campaign.state === "running" ? "Running" : campaign.state === "stopping" ? "Pausing"
            : campaign.state === "setting-up" ? (needs ? `Being set up. It ${needs}` : "Being set up")
            : needs ? needs[0].toUpperCase() + needs.slice(1) : "Ready to start";
          return (
            <li key={campaign.id} className="cb-row cb-row-act">
              <span className="cb-logo" aria-hidden="true"><ChannelMark name={missing[0]?.name ?? campaign.tools?.[0]?.name ?? campaign.name} size={16} /></span>
              <span className="cb-text"><b>{campaign.name}</b><small>{detail}</small></span>
              {!setup ? null : campaign.guided && campaign.state === "setting-up"
                ? <Cushion asChild size="sm" tone="white"><Link href={setup}>Continue</Link></Cushion>
                : missing.length > 0 && campaign.state !== "running"
                ? <Cushion asChild size="sm" tone="white"><Link href={setup}>Connect</Link></Cushion>
                : <Cushion asChild size="sm" tone="white"><Link href={campaignPath(campaign.id)}>Open</Link></Cushion>}
            </li>
          );
        })}
      </ul>
      {campaigns.some(({ state }) => state !== "running") && <p className="cb-foot cb-hint">Later is fine. They stay paused until then.</p>}
    </section>
  );
}

/** The approval choice inside the ground rules: the level the person picked, and how they pick another. */
const RulesChoice = createContext<{ level: ApprovalLevel; choose: (level: ApprovalLevel) => void } | null>(null);

/** The ground rules as one form: the choices inside it, and Save. Saved rules show as a line, with Change. */
export function GroundRules({ children }: { children: ReactNode }) {
  const data = useBlockData();
  if (!data) return <Gone what="The ground rules" />;
  return <RulesForm data={data}>{children}</RulesForm>;
}

function RulesForm({ data, children }: { data: ChatBlockData; children: ReactNode }) {
  const { refresh, session } = data;
  const saved = sharedApprovalLevel(session.campaigns);
  const [result, save, saving] = useActionState(data.actions.saveRules, {});
  const [editing, setEditing] = useState(!session.rules.saved);
  // Controlled, so a save that fails leaves the choice as the person set it.
  const [level, setLevel] = useState(saved);
  const [shown, setShown] = useState(result);
  if (shown !== result) {
    setShown(result);
    if (result.saved) setEditing(false);
  }
  // The workspace changed while the rules weren't open, such as on a campaign's page: show what it has now.
  const [known, setKnown] = useState(saved);
  if (known !== saved) {
    setKnown(saved);
    if (!editing) setLevel(saved);
  }
  const fields = useRef<HTMLFieldSetElement>(null);
  const doneLine = useRef<HTMLParagraphElement>(null);
  const changing = useRef(false);
  const handled = useRef<typeof result | null>(null);
  useEffect(() => {
    if (!result.saved || handled.current === result) return;
    handled.current = result;
    doneLine.current?.focus();
    refresh();
  }, [result, refresh]);
  useEffect(() => {
    if (!editing || !changing.current) return;
    changing.current = false;
    fields.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
  }, [editing]);
  // Sent from here rather than as the form's action: React resets a form after its action runs, which would put the
  // choice back where the page first drew it.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    startTransition(() => save(form));
  }
  return (
    <form onSubmit={submit} className="cb-card ds-card cb-rules" aria-label="Ground rules">
      <RulesChoice.Provider value={{ level, choose: setLevel }}>
        <fieldset ref={fields} disabled={!editing || saving}>{children}</fieldset>
      </RulesChoice.Provider>
      {editing ? (
        <div className="cb-foot">
          <Cushion type="submit" size="sm" tone="navy" disabled={saving}>
            <Check size={15} strokeWidth={2.8} aria-hidden="true" />{saving ? "Saving…" : "Save these rules"}
          </Cushion>
          <span className="cb-hint">Change them any time, or just tell me.</span>
          {result.error && !saving && <p className="ds-problem" role="alert">{result.error}</p>}
        </div>
      ) : (
        <DoneLine line={doneLine}>
          <span>{result.saved ?? rulesLine(saved)}</span>
          <button type="button" className="cb-link" onClick={() => {
            changing.current = true;
            setLevel(saved);
            setEditing(true);
          }}>Change</button>
        </DoneLine>
      )}
    </form>
  );
}

export type Setting = "approvals" | "budget" | "reach";

/** One ground rule inside `GroundRules`: what needs the person's OK, the AI budget, or where to reach them. */
export function SettingChoice({ setting }: { setting: Setting }) {
  const data = useBlockData();
  if (!data) return null;
  if (setting === "approvals") return <ApprovalChoice campaigns={data.session.campaigns} />;
  if (setting === "reach") return <ReachField session={data.session} />;
  return (
    <div className="cb-rule">
      <h4>Monthly AI budget</h4>
      <p className="cb-hint">OMA has no spending limit yet. To cap what the agents spend, set a limit with your model provider.</p>
    </div>
  );
}

function ApprovalChoice({ campaigns }: { campaigns: SessionCampaign[] }) {
  const rules = useContext(RulesChoice);
  // Outside the ground rules nothing would save a choice, so the rule shows as it stands.
  const level = rules?.level ?? sharedApprovalLevel(campaigns);
  return (
    <fieldset className="cb-rule" disabled={!rules || undefined}>
      <legend><h4>What needs your OK?</h4></legend>
      <div className="ds-options">
        {(Object.keys(approvalOptions) as ApprovalLevel[]).map((option) => (
          <label key={option} className="ds-option">
            <input type="radio" name="approvals" value={option} checked={option === level} onChange={() => rules?.choose(option)} />
            <b>{approvalOptions[option].label}</b>
            <span>{approvalOptions[option].text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Where the person hears from the team lead. Not a choice: drafts and questions always wait here and in Approvals, and
 * each chat app connected to OMA is one more place to talk. So it names those, and links to connect one.
 */
function ReachField({ session }: { session: FirstSessionState }) {
  const apps = session.apps;
  const linked = apps ? reachApps.filter((app) => apps[app]) : [];
  return (
    <div className="cb-rule">
      <h4>Where you’ll hear from me</h4>
      <p className="cb-hint">
        Drafts and questions wait for you here and in Approvals.
        {linked.length > 0 && ` You can also talk to me in ${listed(linked.map((app) => reachNames[app]))}.`}{" "}
        <Link className="ds-quiet-link" href="/channels">{linked.length ? "Chat apps" : "Connect a chat app"}</Link>
      </p>
    </div>
  );
}

/** A draft shown the way it will look, with Approve, Ask for changes and Edit; once approved or sent, when it goes out. */
export function DraftPreview({ campaignId, publicationId }: { campaignId: string; publicationId: string }) {
  const data = useBlockData();
  if (!data) return <Gone what="This draft" />;
  return <DraftCard data={data} campaignId={campaignId} publicationId={publicationId} />;
}

/** When something went out, as words after "went out": "at 9:40 AM" today, else "yesterday at 9:40 AM" or "on Dec 9 at …". */
function wentOutAt(at: Date, now: number) {
  return at.toDateString() === new Date(now).toDateString() ? goesOutAt(at, new Date(now)) : wasDueAt(at, new Date(now));
}

/**
 * An approved draft's done line: when it went out, or when it goes out. A time needs the browser's clock, so the server
 * and the browser's first render leave it out and agree. Approved by the person, it says so; let through by the ground
 * rules, it says it went out on its own and why.
 */
function outLine({ status, at, sentAt, by, person, film, platform, inReview }: Pick<FirstApproval, "status" | "at" | "sentAt" | "by"
  | "person" | "film" | "platform" | "inReview">, now: number | null) {
  if (film && status === "approved") return filmApproved;
  // The owner posts this one from their own account: OMA never sends it, so it never "goes out".
  if (person) {
    if (status === "published") {
      return sentAt ? `You posted it${now !== null ? " " + wentOutAt(new Date(sentAt), now) : ""}.` : "Approved.";
    }
    return by === "auto" ? `Approved on its own, as your ground rules allow. ${youPostApproved.replace(/^Approved\. /, "")}`
      : youPostApproved;
  }
  const own = by === "auto" ? " on its own" : "";
  const sent = sentAt && now !== null ? " " + wentOutAt(new Date(sentAt), now) : "";
  // A directory listing OMA sent waits for the directory's review until a check finds it live.
  const sentence = status === "published" && inReview ? `OMA sent it${own}${sent}. It waits for ${platformName(platform)}’s review`
    : status === "published" ? `It went out${own}${sent}`
    : status === "publishing" ? `It’s going out${own} now`
    : !at ? `It goes out${own} in a few minutes`
    : now === null ? ""
    : Date.parse(at) > now ? `It goes out${own} ${goesOutAt(new Date(at), new Date(now))}` : `It’s going out${own} now`;
  if (by === "auto") return `${sentence || "It goes out on its own"}, because your ground rules allow it.`;
  return sentence ? `Approved. ${sentence}.` : "Approved.";
}

/** The draft as the person just approved it, until the workspace is read again. */
function justApproved(campaignId: string, item: CampaignPublication): FirstApproval {
  return {
    id: item.id, campaignId, title: draftLabels(item).title, platform: item.platform, at: item.scheduledAt ?? null,
    status: "approved", sentAt: null, by: "person", ...(personPosts(item) && { person: true as const }),
    ...(isLaunchFilm(item) && { film: true as const }),
  };
}

function DraftCard({ data, campaignId, publicationId }: { data: ChatBlockData; campaignId: string; publicationId: string }) {
  const [result, approve, approving] = useActionState(answerFailures(data.actions.updatePublication.bind(null, campaignId, publicationId)), {});
  const now = useNow();
  const approvedNow = Boolean(result.message) && !result.error && !approving;
  const handled = useRef(false);
  const doneLine = useRef<HTMLParagraphElement>(null);
  const { actions, refresh, session } = data;
  useEffect(() => {
    if (!approvedNow || handled.current) return;
    handled.current = true;
    doneLine.current?.focus();
    // Approving is what the tip explains, so it stays closed from here.
    void actions.closeTip("approving").catch(() => undefined).finally(refresh);
  }, [approvedNow, actions, refresh]);
  const campaign = session.campaigns.find(({ id }) => id === campaignId);
  const item = session.draft?.campaignId === campaignId && session.draft.item.id === publicationId ? session.draft.item : null;
  // Kept once approved: read again, the workspace no longer lists the draft as waiting, and may name another first.
  const [mine, setMine] = useState<FirstApproval | null>(null);
  // The draft as approved, for one the owner posts: its steps to post it stay on the card.
  const [kept, setKept] = useState<CampaignPublication | null>(null);
  if (approvedNow && item && mine?.id !== item.id) {
    setMine(justApproved(campaignId, item));
    setKept(personPosts(item) ? { ...item, status: "approved" } : null);
  }
  // What "I posted it" or a skip said, once the owner did one.
  const [posted, setPosted] = useState("");
  // The draft the owner skipped, with what Skip said: read again, the workspace no longer lists it.
  const [skipped, setSkipped] = useState<{ platform: string; title: string; line: string } | null>(null);
  useEffect(() => {
    if (skipped) doneLine.current?.focus();
  }, [skipped]);
  const [problem, setProblem] = useState("");
  const [busy, startPosting] = useTransition();
  function tell(fields: Record<string, string>) {
    if (!kept) return;
    const form = new FormData();
    for (const [key, value] of Object.entries({ revision: String(kept.revision), schedule_version: String(kept.scheduleVersion),
      status: kept.status, ...fields })) form.set(key, value);
    setProblem("");
    startPosting(async () => {
      const outcome = await actions.updatePublication(campaignId, kept.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return setProblem(outcome.error);
      setPosted(fields.operation === "posted" ? `${youPosted()} ${(outcome.message ?? "").replace(/^Thanks\. /, "")}`.trim()
        : outcome.message ?? "Done.");
      refresh();
    });
  }
  const out = (session.approved?.campaignId === campaignId && session.approved.id === publicationId ? session.approved : null) ?? mine;
  const head = (platform: string, title: string, when?: string) => (
    <header className="cb-head">
      <PlatformMark platform={platform} size={18} />
      <b>{title}</b>
      {campaign && <span className="cb-meta">{campaign.name}</span>}
      {when && <span className="cb-when">{when}</span>}
    </header>
  );
  if (skipped) {
    return (
      <section className="cb-card ds-card" aria-label={skipped.title}>
        {head(skipped.platform, skipped.title)}
        <DoneLine line={doneLine}>{skipped.line}</DoneLine>
      </section>
    );
  }
  if (out) {
    // Approved, or let out by the ground rules: nothing is left to approve, only when it goes out. One the owner posts
    // waits for them: the steps to post it, or a way to them in Approvals.
    const steps = out.person && out.status === "approved" && !posted;
    return (
      <section className="cb-card ds-card" aria-label={out.title}>
        {head(out.platform, out.title)}
        <DoneLine line={doneLine}>{posted || outLine(out, now)}</DoneLine>
        {steps && (kept?.id === out.id
          ? <YouPost item={kept} text={kept.content.text} busy={busy} dirty={false} now={now} run={tell} />
          : <div className="cb-foot"><Cushion asChild size="sm" tone="navy"><Link href={approvalPath(out.campaignId, out.id)}>
            Post it yourself</Link></Cushion></div>)}
        {!posted && out.person && out.status === "published" && out.url && <div className="cb-foot">
          <Cushion asChild size="sm" tone="white"><a href={out.url} target="_blank" rel="noreferrer">See your post</a></Cushion></div>}
        {problem && <p className="ds-problem" role="alert">{problem}</p>}
      </section>
    );
  }
  if (!item) return <Gone what="This draft" />;
  const { title } = draftLabels(item);
  // Its time passed while it waited: Approve sends it at once, so the card says so and offers a new time in Approvals.
  const missed = now === null ? null : missedTime(item, now);
  const verb = sendVerb(draftShape(item));
  const late = missed !== null && now !== null
    ? `It was due ${wasDueAt(new Date(missed), new Date(now))}. ${verb[0].toUpperCase()}${verb.slice(1)} it now, or pick a new time.` : "";
  // One the owner posts from their own account has no time OMA sends it at.
  const person = personPosts(item);
  // The launch film asks whether they like it, and goes out whenever they say yes.
  const film = isLaunchFilm(item);
  const when = film ? filmWhen : !late && !person && item.scheduledAt && now !== null
    ? `${livePageEdit(item) ? "changes the page" : "goes out"} ${goesOutAt(new Date(item.scheduledAt), new Date(now))}` : "";
  const review = approvalPath(campaignId, item.id);
  // The same card as on the Approvals board, with the chat's actions in its foot.
  const { shown, note } = postPreview(item);
  return (
    <PostShell state={item.needsConnection ? "blocked" : "approval"} label={title}
      mark={<PlatformMark platform={item.platform} size={14} />} name={platformName(item.platform)}
      campaign={campaign ? { id: campaign.id, name: campaign.name } : null} where={campaign?.name ?? title}
      status={item.needsConnection ? "Needs you" : "Needs approval"}
      body={<PostBody item={shown} />} note={film ? <PostNote tone="wait">{item.needsConnection ? filmConnect : filmQuestion}</PostNote>
        : note && <PostNote>{note}</PostNote>}
      extra={<>
        {item.remadeAfter && <p className="cb-hint">{remadeLine(item.remadeAfter)}</p>}
        {person && <p className="cb-hint">{youPostWhy(item)}</p>}
        {late && <p className="ds-warn">{late}</p>}
      </>}
      when={when ? when[0].toUpperCase() + when.slice(1) : ""}
      error={result.error && !approving ? result.error : undefined}
      buttons={<>
        <SkipDraft draft={{ id: item.id, revision: item.revision, platform: item.platform, media: item.content.media.length,
          remade: Boolean(item.remadeAfter), film }} className="apx-soft"
          send={(form) => actions.updatePublication(campaignId, item.id, {}, form)}
          onDone={(line) => { setSkipped({ platform: item.platform, title, line }); refresh(); }} />
        {/* The film's no already asks what to change. */}
        {!film && <Link className="apx-soft" href={askAboutDraftPath(campaignId, item.id)}>Ask for changes</Link>}
        {!film && <Link className="apx-soft" href={draftEditorPath(campaignId, item.id)}>Edit</Link>}
        {late && <Link className="apx-soft" href={review}>Pick a new time</Link>}
        {item.needsConnection
          ? <ConnectToApprove item={item} campaignId={campaignId} className="apx-ink" />
          : item.accountChoice === "choose"
          ? <Link className="apx-ink" href={review}>Choose account</Link>
          : (
            <form action={approve}>
              {/* Approving as it is would be refused once its time passed: "now" is the owner's explicit choice. */}
              <input type="hidden" name="operation" value={late ? "post-now" : "approve"} />
              <input type="hidden" name="revision" value={item.revision} />
              <input type="hidden" name="schedule_version" value={item.scheduleVersion} />
              <input type="hidden" name="status" value={item.status} />
              <button type="submit" className="apx-ink" disabled={approving}>
                {approving ? "Approving…" : film ? filmYes : late ? `Approve and ${verb} now` : approveWord(item)}
              </button>
            </form>
          )}
      </>} />
  );
}

const tipCopy: Record<TipName, { title: string; body: ReactNode }> = {
  approving: {
    title: "How approving works",
    body: <>
      <ul>
        <li><strong>Approve</strong> sends it at its planned time, or soon if it has none or that time has passed. A draft
          you post yourself waits for you to post it from your own account.</li>
        <li><strong>Ask for changes</strong> opens a chat with the agents about it.</li>
        <li><strong>Edit</strong> lets you fix the words yourself.</li>
        <li><strong>Skip</strong> stops it. Say why, and the next drafts change.</li>
      </ul>
      <span className="cb-tip-more">Every draft also waits on the <Link href="/approvals">Approvals</Link> page.</span>
    </>,
  },
};

/** A tip that shows once per person: "Got it" keeps it closed, and a done line takes its place. */
export function Tip({ tip }: { tip: TipName }) {
  const data = useBlockData();
  const [closed, setClosed] = useState(false);
  const doneLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (closed) doneLine.current?.focus();
  }, [closed]);
  const copy = tipCopy[tip];
  if (!copy) return null;
  if (closed) return <DoneLine line={doneLine} className="cb-tip-done">Got it. This tip won’t show again.</DoneLine>;
  if (data?.session.tips.includes(tip)) return null;
  return (
    <aside className="ds-tip" aria-label={copy.title}>
      <i aria-hidden="true"><Lightbulb size={18} strokeWidth={2.2} /></i>
      <div><b>{copy.title}</b>{copy.body}</div>
      <Cushion type="button" size="xs" tone="white" onClick={() => {
        setClosed(true);
        void data?.actions.closeTip(tip).catch(() => undefined);
      }}>Got it</Cushion>
    </aside>
  );
}

/** "assets" comes only from replies written before Assets left the rail; it draws no tile. */
export type Place = "approvals" | "calendar" | "assets" | "brand" | "results";
type Shown = Exclude<Place, "assets">;

const placeLooks: Record<Shown, { label: string; text: string; icon: LucideIcon; tint: string }> = {
  approvals: { label: "Approvals", text: "Drafts and questions waiting for you", icon: ClipboardCheck, tint: "lemon" },
  calendar: { label: "Calendar", text: "What goes out, and when", icon: CalendarDays, tint: "sky" },
  brand: { label: "Brand", text: "What every agent reads first", icon: Flag, tint: "peach" },
  results: { label: "Results", text: "What each post brought in, once it’s out", icon: ChartNoAxesColumn, tint: "mint" },
};

/** Places in the console, as tiles to open. Results opens the campaign the person started with. */
export function PlaceMap({ places }: { places: Place[] }) {
  const data = useBlockData();
  const focus = data && focusCampaign(data.session.campaigns);
  const shown = places.filter((place): place is Shown => place !== "assets");
  const href = (place: Shown) => place === "approvals" ? "/approvals" : place === "calendar" ? "/calendar"
    : place === "brand" ? "/brand" : focus ? campaignPath(focus.id, "analytics") : "/campaigns";
  if (!shown.length) return null;
  return (
    <nav className="cb-places" aria-label="Places in OMA" data-count={shown.length}>
      {shown.map((place) => {
        const { label, text, icon: Icon, tint } = placeLooks[place];
        return (
          <Link key={place} href={href(place)} className="cb-place ds-card">
            <span className="cb-place-icon" data-tint={tint} aria-hidden="true"><Icon size={18} strokeWidth={2.2} /></span>
            <b>{label}</b><span>{text}</span>
          </Link>
        );
      })}
    </nav>
  );
}
