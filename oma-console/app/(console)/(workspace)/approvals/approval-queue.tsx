/**
 * Approvals: everything that waits on the reviewer, as the design draws it. Posts are cards, each drawn the way its
 * platform will show it, under "All", "Needs approval" and "Waiting for you"; replies are rows of the comment and OMA's
 * answer, on their own tab, with a busy post's replies folded together. A card opens in full, centred over the board,
 * with what moves it on. With nothing waiting, it shows what went out today and what comes next.
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, CircleAlert, CircleCheck, Globe, SlidersHorizontal } from "lucide-react";

import { updateAppLoginAction, updateCampaignPublicationAction } from "@/app/actions/workspace";
import { AppLoginFix } from "@/components/app-login";
import { useChatEditing, useStartChat } from "@/components/ask-oma";
import { PlatformMark, characterBudget } from "@/components/native-preview";
import { OmaIcon } from "@/components/oma-icons";
import { isProfileKit } from "@/components/profile-kit";
import { SearchField } from "@/components/search-field";
import { useNow } from "@/components/use-now";
import { agentDisplayName, agentRole } from "@/lib/agent-name";
import { appLoginCheckTitle } from "@/lib/campaign-tools-view";
import { approvalPath, approvalsPath, blockedTaskPath, boardApprovalPath } from "@/lib/console-links";
import { draftPlace, shapeLabel } from "@/lib/draft-identity";
import type { OpenStep } from "@/lib/first-session";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublicationGroup } from "@/lib/server/agent-publications";
import type { BlockedTasks } from "@/lib/server/blocked-tasks";
import type { CampaignAppLogin } from "@/lib/server/agent-workspace";

import { useAsked } from "./asked";
import { PublicationBlocker, TaskBlocker } from "./blockers";
import { cardTopic } from "./card-chat";
import { CaughtUp } from "./caught-up";
import { ByLine, CardChatButton, DetailHead, type Pager } from "./detail-parts";
import { DraftReview } from "./draft-review";
import { LiveBrowser, PageReopening } from "./live-browser";
import { PostCard } from "./post-card";
import { ProfileKitReview } from "./profile-kit-review";
import {
  approvesWithAll, boardTabs, channelName, entryKey, isReplyRow, isSubmission, openRow, opensAsReply, queueRows, readyToPost, replyItems, rowChannel,
  rowSummary, rowText, rowTimes, type Row,
} from "./queue";
import { ReplyPost, ReplyReview, ReplyRow } from "./replies";

type Section = "posts" | "replies";
type PostTab = "all" | "approval" | "blocked";

/** A profile change the owner still has to make: it opens as their profile, ready to copy from. */
const kitOpen = (row: Row) => row.type === "draft" && isProfileKit(row.entry.publication)
  && (row.entry.publication.status === "pending_approval" || readyToPost(row.entry.publication));

/** The mark at the start of a drawer: the platform's, or a red alert for a task that stopped. */
function RowMark({ row, size }: { row: Row; size: number }) {
  if (row.type === "task") return <CircleAlert size={size - 4} strokeWidth={2.4} aria-hidden="true" className="ap-alert" />;
  return <PlatformMark platform={row.entry.publication.platform} size={size} />;
}

/** Where a row goes or who stopped: "r/selfhosted", "Newsletter", "Publisher". */
function rowPlace(row: Row) {
  if (row.type === "task") return row.task.assignee ? agentDisplayName({ id: row.task.assignee, name: row.task.assignee }) : "A task";
  const { publication } = row.entry;
  return isSubmission(publication) ? platformName(publication.platform) : draftPlace(publication);
}

/** The question a task's card asks; it changes each time its agent asks again. */
const askedEvent = (row: Row) => row.type === "task" ? row.task.block?.event : undefined;

const rowCampaign = (row: Row) => row.type === "task" ? row.task.campaign?.name ?? row.task.boardName : row.entry.campaignName;

/** Where a row belongs, as the person reads it: a task's board says nothing new when it has its agent's name, as "Maintenance" does. */
function rowWhere(row: Row) {
  if (row.type !== "task") return row.entry.campaignName;
  const where = rowCampaign(row);
  return where.toLowerCase() === rowPlace(row).toLowerCase() ? "" : where;
}

function ChannelMark({ channel, platform }: { channel: string; platform: string }) {
  if (channel === "directories") return <Globe size={14} aria-hidden="true" />;
  return <PlatformMark platform={channel === "web" || channel === "email" ? platform : channel} size={14} />;
}

export function ApprovalQueue({ groups, campaign, error, initial, blocked, appLogins = {}, focusTask, chat, step }: {
  groups: CampaignPublicationGroup[];
  /** The campaign the page's address names: chosen in the campaign filter. */
  campaign?: string;
  error?: string;
  /** The publication this page's own link names: open it, whatever its status. `page`: the link is that approval's own page, not the board's. */
  initial?: { campaignId: string; publicationId: string; page?: boolean };
  /** Tasks stopped until someone answers them. */
  blocked?: BlockedTasks;
  /** Each campaign's product sign-in, for a blocked sign-in check to offer the form that fixes it. */
  appLogins?: Record<string, CampaignAppLogin>;
  /** The blocked task this page's own link names (`board/id`): opened. */
  focusTask?: string;
  /** The page's own link names a chat, so the card it opens has that chat beside it. */
  chat?: boolean;
  /** The first-session step still open, which the page passes only when nothing waits: "All caught up" names it. */
  step?: OpenStep | null;
}) {
  const now = useNow();
  const asked = useAsked();
  const router = useRouter();
  const tasks = blocked?.items;
  const { drafts, blockers } = useMemo(() => queueRows(groups, tasks ?? [], initial), [groups, tasks, initial]);
  const board = useMemo(() => boardTabs(drafts, blockers), [drafts, blockers]);
  const moreTasks = blocked?.more ?? 0;
  const campaigns = groups.map(({ id, name }) => ({ id, name }));

  const linkedKey = initial && entryKey(initial.campaignId, initial.publicationId);
  const focusKey = focusTask ? "task:" + focusTask : undefined;
  const opened = linkedKey ?? focusKey;
  const openedRow = opened ? [...drafts, ...blockers].find(({ key }) => key === opened) : undefined;
  // The page opens on the posts, or on the replies when only replies wait in the campaign it shows.
  const [section, setSection] = useState<Section>(() => {
    if (openedRow) return isReplyRow(openedRow) ? "replies" : "posts";
    const inCampaign = (row: Row) => !campaign || row.campaignId === campaign;
    return !board.all.some(inCampaign) && board.replies.some(inCampaign) ? "replies" : "posts";
  });
  const [tab, setTab] = useState<PostTab>(() => openedRow && board.blocked.includes(openedRow) ? "blocked" : "all");
  // A link to one item opens it over the whole board; only an address that names a campaign narrows the board to it.
  const [chosen, setChosen] = useState(campaign && campaigns.some(({ id }) => id === campaign) ? campaign : "all");
  const [channel, setChannel] = useState("all");
  const [query, setQuery] = useState("");
  // The drawer: the row whose full review is open. The chat: the card open beside the page.
  const [drawer, setDrawer] = useState(openedRow ? opened : undefined);
  // The card a chat was started for. While it is set, an open card leaves room for the chat, which is about that card.
  const startChat = useStartChat();
  const [chatting, setChatting] = useState(startChat && chat && openedRow ? opened : undefined);
  // The open card whose closed page OMA is opening again.
  const [reopening, setReopening] = useState<Row>();
  // A reply switched from its reply drawer to its full review.
  const [full, setFull] = useState<string>();
  const [unfolded, setUnfolded] = useState<Set<string>>(() => new Set());
  const [flash, setFlash] = useState("");
  const [bulk, setBulk] = useState<{ busy: boolean; error?: string }>({ busy: false });

  const words = query.trim().toLowerCase();
  const filter = useCallback((rows: Row[]) => rows.filter((row) => (chosen === "all" || row.campaignId === chosen)
    && (!words || rowText(row).includes(words))), [chosen, words]);
  const postRows = { all: filter(board.all), approval: filter(board.approval), blocked: filter(board.blocked) };
  const replyRows = filter(board.replies);
  const channels = [...replyRows.reduce((counts, row) => {
    const id = rowChannel(row);
    const known = counts.get(id);
    counts.set(id, { count: (known?.count ?? 0) + 1, platform: known?.platform ?? (row.type === "task" ? "" : row.entry.publication.platform) });
    return counts;
  }, new Map<string, { count: number; platform: string }>())];
  const shownReplies = replyRows.filter((row) => channel === "all" || rowChannel(row) === channel);
  const visible = section === "posts" ? postRows[tab] : shownReplies;
  const listPath = approvalsPath(chosen === "all" ? undefined : chosen);
  const approvable = now === null ? [] : postRows.approval.filter((row) => row.type === "draft" && !row.linked
    && approvesWithAll(row.entry.publication, now) && !characterBudget(row.entry.publication)?.over);

  // The address bar names what the reviewer opened, so it can be copied and sent to someone. Beside a card's chat it
  // keeps that chat, or the next refresh would bring back an older one.
  const showAddress = useCallback((path: string) => {
    const url = new URL(path, window.location.origin);
    const open = chatting && new URLSearchParams(window.location.search).get("chat");
    if (open) url.searchParams.set("chat", open);
    window.history.replaceState(null, "", url.pathname + url.search);
  }, [chatting]);
  // With a chat beside it, a card's address stays on the page that is loaded: each reply refreshes that page, and any
  // other would load the board anew and lose what was typed on the card.
  const chatAddress = useCallback((row: Row) => row.type === "task" ? blockedTaskPath(row.task.board, row.task.id)
    : (initial?.page && row.key === linkedKey ? approvalPath : boardApprovalPath)(row.campaignId, row.entry.publication.id),
  [initial?.page, linkedKey]);
  const openDrawer = useCallback((row: Row) => {
    setDrawer(row.key);
    showAddress(chatting || row.type === "task" ? chatAddress(row) : approvalPath(row.campaignId, row.entry.publication.id));
  }, [chatting, chatAddress, showAddress]);
  const closeDrawer = useCallback(() => {
    setDrawer(undefined);
    setChatting(undefined);
    showAddress(listPath);
  }, [listPath, showAddress]);

  // The first click on a card starts a clean chat; another one on the same card brings that chat back into view.
  function chatAbout(row: Row) {
    setChatting(row.key);
    startChat?.(chatting === row.key ? undefined : chatAddress(row));
  }

  function pickCampaign(next: string) {
    setChosen(next);
    setChannel("all");
    window.history.replaceState(null, "", approvalsPath(next === "all" ? undefined : next));
  }

  function done(message: string) {
    setFlash(message);
    closeDrawer();
  }

  async function approveAll() {
    if (!approvable.length || !window.confirm(`Approve all ${approvable.length}? Each goes out at its own time.`)) return;
    setBulk({ busy: true });
    let sent = 0;
    for (const row of approvable) {
      if (row.type !== "draft") continue;
      const { campaignId, publication } = row.entry;
      const form = new FormData();
      for (const [key, value] of Object.entries({ operation: "approve", revision: String(publication.revision),
        schedule_version: String(publication.scheduleVersion), status: publication.status })) form.set(key, value);
      const outcome = await updateCampaignPublicationAction(campaignId, publication.id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if (outcome.error) {
        setBulk({ busy: false, error: `${sent ? `Approved ${sent}. ` : ""}${platformName(publication.platform)}: ${outcome.error}` });
        router.refresh();
        return;
      }
      sent += 1;
    }
    setBulk({ busy: false });
    setFlash(`Approved ${sent}. Each goes out at its own time.`);
    router.refresh();
  }

  // Links from before approvals had their own address point at "/approvals#publication-<campaign>-<id>".
  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const group = hash.startsWith("publication-") && groups.find(({ id, items }) => items.some((item) => hash === `publication-${id}-${item.id}`));
    const item = group && group.items.find(({ id }) => hash === `publication-${group.id}-${id}`);
    if (group && item) window.location.replace(approvalPath(group.id, item.id));
    // Only the address the page opened with counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { row: current, waits } = openRow([...drafts, ...blockers], drawer, reopening);
  // OMA asked again: the card is back with a new question, so its window has nothing left to wait for.
  if (current && !waits && reopening?.key === current.key && askedEvent(current) !== askedEvent(reopening)) setReopening(undefined);
  const index = current ? visible.indexOf(current) : -1;
  const panel = useRef<HTMLElement>(null);
  const beside = Boolean(startChat && chatting && current);
  useChatEditing(beside && current ? cardTopic(current) : undefined);

  // J and K step through the list while the drawer is open and nothing is being typed; Escape closes it.
  useEffect(() => {
    if (!current) return;
    function onKey(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      // Keys pressed in the chat beside the card are the chat's own.
      if (target?.closest(".workbench-chat")) return;
      if (event.key === "Escape" && !target?.closest("dialog")) return closeDrawer();
      if (target?.closest("input, textarea, select, [contenteditable], dialog")) return;
      const step = event.key === "j" ? 1 : event.key === "k" ? -1 : 0;
      const next = step && index >= 0 ? visible[index + step] : undefined;
      if (!next) return;
      event.preventDefault();
      openDrawer(next);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, visible, index, openDrawer, closeDrawer]);
  useEffect(() => { if (drawer) panel.current?.focus(); }, [drawer]);

  const hasAny = drafts.length + blockers.length > 0;
  const pager: Pager = { index: Math.max(index, 0), total: Math.max(visible.length, 1),
    move: (step) => { const next = visible[index + step]; if (next) openDrawer(next); } };
  const several = chosen === "all" && new Set([...drafts, ...blockers].map(rowCampaign)).size > 1;
  const older = chosen !== "all" ? groups.find(({ id }) => id === chosen)?.nextCursor : undefined;

  function detail(row: Row) {
    const times = now === null ? { short: "", long: "" } : rowTimes(row, now);
    if (row.type === "task") {
      const { task } = row;
      if (waits) return <>
        <DetailHead mark={<RowMark row={row} size={24} />} place="Opening the page" campaign={rowWhere(row) || undefined}
          pager={{ ...pager, total: 0 }} />
        <PageReopening key={row.key} title={task.title} />
      </>;
      // A task has no page or platform to name, so the head says what state it is in, and the line below names its agent.
      const login = task.campaign && task.title === appLoginCheckTitle ? appLogins[task.campaign.id] : undefined;
      const browser = task.campaign && task.browserStep && task.block && <LiveBrowser key={task.browserStep.askedAt}
        campaignId={task.campaign.id} publicationId="" revision={0} reason={task.browserStep.reason} url={task.browserStep.url}
        task={{ board: task.board, id: task.id, event: task.block.event }} onReopening={() => setReopening(row)} />;
      const fix = browser || login && task.campaign && <AppLoginFix campaignId={task.campaign.id} login={login} update={updateAppLoginAction}
        onSaved={() => done(`Saved. ${login.saved ? "OMA tries the new account." : "OMA tries it."}`)} />;
      return <TaskBlocker key={row.key} task={task} onDone={done} fix={fix || undefined} head={<>
        <DetailHead mark={<RowMark row={row} size={24} />} place={task.stopped ? "Paused by OMA" : "Needs you"}
          campaign={rowWhere(row) || undefined} pager={pager} />
        <ByLine role={task.assignee ? agentRole(task.assignee) : "lead"} name={rowPlace(row)} when={times.long} />
      </>} />;
    }
    const { publication } = row.entry;
    const head = <>
      <DetailHead mark={<RowMark row={row} size={24} />} place={rowPlace(row)} kind={row.type === "issue" ? "Needs you" : shapeLabel(publication)}
        campaign={several ? row.entry.campaignName : undefined} pager={pager} />
      <ByLine role={row.type === "issue" ? "publisher" : publication.author ? agentRole(publication.author) : "writer"}
        name={row.type === "issue" ? "Publisher" : publication.author ? agentDisplayName({ id: publication.author, name: publication.author }) : "OMA"}
        when={times.long} />
    </>;
    return row.type === "issue"
      ? <PublicationBlocker key={row.key} entry={row.entry} head={head} onDone={done} />
      : <DraftReview key={`${row.key}:${publication.revision}`} entry={row.entry} head={head} linked={row.linked}
        asked={asked[row.key] === publication.revision} others={groups.find(({ id }) => id === row.campaignId)?.items} onDone={done} />;
  }

  const chatButton = startChat && current && <CardChatButton onClick={() => chatAbout(current)} />;
  const tabs: { id: PostTab; label: string; count: number }[] = [
    { id: "all", label: "All", count: postRows.all.length + (chosen === "all" && !words ? moreTasks : 0) },
    { id: "approval", label: "Needs approval", count: postRows.approval.length },
    { id: "blocked", label: "Waiting for you", count: postRows.blocked.length + (chosen === "all" && !words ? moreTasks : 0) },
  ];
  const twoSections = board.replies.length > 0;
  const lead = twoSections ? "Posts and replies OMA drafted. Nothing goes out until you say so."
    : "See each post the way it will look on its platform, then approve it.";

  return (
    <div className="apx-page">
      <header className="apx-head">
        <div className="apx-title">
          <h1><OmaIcon name="railApprovals" />Approvals</h1>
          <p>{lead}</p>
        </div>
        {hasAny && section === "posts" && approvable.length > 1 && <button type="button" className="apx-all" disabled={bulk.busy} onClick={approveAll}>
          <Check size={16} strokeWidth={2.4} aria-hidden="true" />{bulk.busy ? "Approving…" : `Approve all ${approvable.length}`}</button>}
      </header>
      {error && <p role="alert" className="ds-problem">{error}</p>}
      {blocked?.error && <p role="alert" className="ds-problem">{blocked.error}</p>}
      {bulk.error && <p role="alert" className="ds-problem">{bulk.error}</p>}
      {groups.filter((group) => group.error || group.skipped > 0).map((group) => <p key={group.id} role="alert" className="ds-problem">
        {group.name}: {group.error ?? `${group.skipped} ${group.skipped === 1 ? "draft has" : "drafts have"} data OMA couldn’t read.`}</p>)}

      {hasAny ? <>
        {twoSections && <div className="apx-switch" role="tablist" aria-label="Posts or replies">
          {([["posts", "Posts", board.all.length + moreTasks], ["replies", "Replies", board.replies.length]] as const).map(([id, label, count]) =>
            <button key={id} type="button" role="tab" aria-selected={section === id} onClick={() => { setSection(id); setChannel("all"); }}>
              {label}<em>{count}</em></button>)}
        </div>}

        <div className="apx-toolbar">
          <div className="apx-tabs" role="tablist" aria-label={section === "posts" ? "Filter posts" : "Filter replies"}>
            {section === "posts" ? tabs.map(({ id, label, count }) => <button key={id} type="button" role="tab" aria-selected={tab === id}
              data-empty={count === 0 || undefined} onClick={() => setTab(id)}>{label}<em>{count}</em></button>)
              : <button type="button" role="tab" aria-selected="true">All<em>{replyRows.length}</em></button>}
          </div>
          <div className="apx-tools">
            {campaigns.length > 1 && <span className="apx-campaign">
              <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
              <span aria-hidden="true">{chosen === "all" ? "All campaigns" : campaigns.find(({ id }) => id === chosen)?.name}</span>
              <label htmlFor="ap-campaign" className="sr-only">Campaign</label>
              <select id="ap-campaign" value={chosen} onChange={(event) => pickCampaign(event.target.value)}>
                <option value="all">All campaigns</option>
                {campaigns.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </select>
              <ChevronDown size={14} strokeWidth={2.4} aria-hidden="true" />
            </span>}
            <SearchField label={section === "posts" ? "Search posts" : "Search replies"} className="apx-search" placeholder="Search…"
              value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
        </div>

        {section === "replies" && channels.length > 1 && <div className="apx-chips" role="group" aria-label="Platform">
          <button type="button" aria-pressed={channel === "all"} onClick={() => setChannel("all")}>All</button>
          {channels.map(([id, { count, platform }]) => <button key={id} type="button" aria-pressed={channel === id} onClick={() => setChannel(id)}>
            <ChannelMark channel={id} platform={platform} />{channelName(id)}<em>{count}</em></button>)}
        </div>}

        {flash && <div className="flash" role="status"><CircleCheck size={18} strokeWidth={2.4} aria-hidden="true" /><span>{flash}</span></div>}

        {section === "posts" ? (postRows[tab].length > 0
          ? <div className="apx-grid" role="tabpanel">
            {postRows[tab].map((row) => <PostCard key={row.key} row={row} now={now} selected={drawer === row.key}
              asked={row.type === "draft" && asked[row.key] === row.entry.publication.revision}
              onOpen={() => openDrawer(row)} onDone={done} />)}
          </div>
          : <p className="apx-none">{words || chosen !== "all" ? "Nothing here matches your search or campaign."
            : tab === "blocked" ? "Nothing waits for you. When OMA needs your answer or a hand, it shows up here."
            : "No posts waiting. New drafts show up here as soon as the agents write them."}</p>)
          : <div className="apx-replies" role="tabpanel">
            {shownReplies.length ? replyItems(shownReplies).map((item) => item.type === "row"
              ? item.row.type === "draft" && <ReplyRow key={item.row.key} row={item.row} now={now} selected={drawer === item.row.key}
                onOpen={() => openDrawer(item.row)} onDone={done} />
              : <div key={item.key} className="apx-busy-group">
                <ReplyPost title={item.title} platform={item.platform} rows={item.rows.filter((row) => row.type === "draft")}
                  open={unfolded.has(item.key)} onToggle={() => setUnfolded((keys) => {
                    const next = new Set(keys);
                    if (!next.delete(item.key)) next.add(item.key);
                    return next;
                  })} />
                {unfolded.has(item.key) && item.rows.map((row) => row.type === "draft" && <ReplyRow key={row.key} row={row} now={now}
                  selected={drawer === row.key} onOpen={() => openDrawer(row)} onDone={done} />)}
              </div>)
              : <p className="apx-none">{words || chosen !== "all" || channel !== "all" ? "No replies match your search or filters."
                : "No replies waiting."}</p>}
          </div>}

        {section === "posts" && tab !== "approval" && moreTasks > 0 && <p className="apx-hint">
          {moreTasks} more {moreTasks === 1 ? "task needs" : "tasks need"} you. Answer these first and the rest show up here.</p>}
        {older && <Link className="apx-soft apx-older" href={`/approvals?campaign=${encodeURIComponent(chosen)}&before=${older}`}>Older drafts</Link>}
      </> : !error && <CaughtUp groups={groups} step={step} />}

      {/* The open item, centred over the board: the scrim behind it closes it, as Escape and the close button do. */}
      {current && <div className="apx-scrim" aria-hidden="true" onClick={closeDrawer} />}
      {current && <aside ref={panel} tabIndex={-1} className="apx-drawer" data-kit={kitOpen(current) || undefined} data-beside={beside || undefined}
        role="dialog" aria-modal={!beside} aria-label={rowSummary(current)}>
        {current.type === "draft" && kitOpen(current)
          ? <ProfileKitReview key={`${current.key}:${current.entry.publication.revision}`} entry={current.entry} pager={pager}
            campaign={current.entry.campaignName} chat={chatButton} onClose={closeDrawer} onDone={done} />
          : current.type === "draft" && full !== current.key && now !== null && opensAsReply(current, now)
          ? <ReplyReview key={`${current.key}:${current.entry.publication.revision}`} row={current} chat={chatButton} onDone={done} onClose={closeDrawer}
            onFull={() => setFull(current.key)} />
          : <>
            {/* A blocker's own row carries its status, campaign and pager, so its header is just the close button. */}
            <header className="apx-drawer-head" data-blocker={current.type !== "draft" || undefined}>
              <h2 className={current.type === "draft" ? undefined : "sr-only"}>{current.type === "draft" ? "Review" : "Needs you"}</h2>
              <span className="apx-head-acts">{chatButton}
                <button type="button" className="apx-close" aria-label="Close" onClick={closeDrawer}>×</button></span>
            </header>
            <section className="ap-d apx-drawer-body" data-type={current.type} aria-live="polite">{detail(current)}</section>
          </>}
      </aside>}
    </div>
  );
}
