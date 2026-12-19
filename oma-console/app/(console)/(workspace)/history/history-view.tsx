/** History as a list by day: one plain sentence per row, who did it, when, and the one thing the row offers. */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type ReactNode } from "react";
import {
  ArrowUpRight, Ban, CircleAlert, CircleCheck, CircleX, GitPullRequest, MessageSquareReply, Send, SkipForward, Sparkles,
  Undo2,
} from "lucide-react";

import { loadMoreHistoryAction } from "@/app/actions/history";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { Cushion } from "@/components/design-system";
import { PublicationNote } from "@/components/publication-note";
import { useNow } from "@/components/use-now";
import { approvalPath, taskPath } from "@/lib/console-links";
import {
  filterHistory, historyAction, historyDays, historyDetail, historyPosts, historyRemake, historySentence, historyWho,
  type HistoryEvent, type HistoryFilter, type HistoryItem, type HistoryPage, type Viewer,
} from "@/lib/history";
import { DeletePublication } from "../approvals/delete-publication";

const icons: Record<HistoryEvent, ReactNode> = {
  approved: <CircleCheck />, posted: <Send />, opened_pull_request: <GitPullRequest />, failed: <CircleAlert />,
  dropped: <Ban />, rejected: <CircleX />, cancelled: <Ban />, skipped: <SkipForward />, restored: <Undo2 />,
  answered: <MessageSquareReply />, resolved: <CircleCheck />, finished: <Sparkles />,
};
const tones: Partial<Record<HistoryEvent, string>> = {
  approved: "good", posted: "good", opened_pull_request: "good", resolved: "good", failed: "bad", rejected: "bad",
  cancelled: "bad", dropped: "bad",
};
const links = { approval: approvalPath, task: taskPath };

type Props = {
  viewer: Viewer;
  campaigns: { id: string; name: string }[];
  campaign?: string;
  first: HistoryPage;
  error?: string;
};

const historyHref = (campaign?: string) => campaign ? "/history?" + new URLSearchParams({ campaign }) : "/history";

export function HistoryView({ viewer, campaigns, campaign, first, error }: Props) {
  const router = useRouter();
  const now = useNow();
  // Pages loaded below the first one, for this first page only: a refresh after an action starts over.
  const [more, setMore] = useState<{ base: HistoryPage; items: HistoryItem[]; next: string | null }>();
  const [filter, setFilter] = useState<HistoryFilter>({ who: "all", type: "all" });
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [loading, startLoading] = useTransition();
  const loaded = more?.base === first ? more : undefined;
  const items = loaded ? [...first.items, ...loaded.items] : first.items;
  const next = loaded ? loaded.next : first.nextBefore;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const days = now === null ? [] : historyDays(filterHistory(items, filter, viewer), new Date(now), zone);
  const posts = historyPosts(items);
  const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

  function done(message: string) {
    setProblem("");
    setNotice(message);
    router.refresh();
  }

  function loadMore() {
    if (!next) return;
    startLoading(async () => {
      const page = await loadMoreHistoryAction(next, campaign).catch(() => ({ error: "Couldn’t reach OMA. Try again." }));
      if ("error" in page) return setProblem(page.error);
      setMore({ base: first, items: [...(loaded?.items ?? []), ...page.items], next: page.nextBefore });
    });
  }

  const ids = useId();
  // Each filter is one labelled box: a campaign to pick from a list, then who did it and what it was, one choice each.
  const choices = <K extends keyof HistoryFilter>(key: K, label: string, options: [HistoryFilter[K], string][]) =>
    <div className="history-filter" role="group" aria-labelledby={`${ids}-${key}`}>
      <span id={`${ids}-${key}`}>{label}</span>
      <div className="history-seg">{options.map(([value, text]) => <button key={value} type="button"
        aria-pressed={filter[key] === value} onClick={() => setFilter({ ...filter, [key]: value })}>{text}</button>)}</div>
    </div>;

  return <div className="history-page">
    <header className="history-heading">
      <h1>History</h1>
      <p>Who did what in your campaigns, newest first.</p>
    </header>
    <div className="history-filters" role="search" aria-label="Filter History">
      {campaigns.length > 0 && <label className="history-filter" htmlFor={`${ids}-campaign`}>
        <span>Campaign</span>
        <select id={`${ids}-campaign`} className="ds-input" value={campaign ?? ""}
          onChange={(event) => {
            setNotice("");
            setProblem("");
            router.push(historyHref(event.target.value || undefined));
          }}>
          <option value="">All campaigns</option>
          {campaigns.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      {choices("who", "Done by", [["all", "Everyone"], ["you", "You"], ["oma", "OMA"]])}
      {choices("type", "Show", [["all", "Everything"], ["posts", "Posts"], ["tasks", "Tasks"]])}
    </div>
    {error && <p role="alert" className="ds-problem">{error}</p>}
    {problem && <p role="alert" className="ds-problem">{problem}</p>}
    {notice && <p role="status" className="history-notice">{notice}</p>}
    {first.unavailable.length > 0 && <p className="history-note">Couldn’t read {first.unavailable.join(", ")}. Its rows are missing.</p>}
    {!error && now !== null && !days.length && <p className="history-empty">{items.length
      ? "Nothing here with these filters." : "Nothing yet. When you approve a post or OMA finishes work, it shows here."}</p>}
    {days.map((day) => <section key={day.key} className="history-day" aria-label={day.label}>
      <h2>{day.label}</h2>
      <ol>
        {day.rows.map(({ item, acts }) => {
          const action = acts ? historyAction(item, links) : null;
          const detail = historyDetail(item);
          const remade = historyRemake(item, approvalPath);
          const who = historyWho(item, viewer);
          const sentence = historySentence(item, viewer, posts);
          return <li key={item.key} className="history-row" data-tone={tones[item.event]}>
            <span className="history-icon" aria-hidden="true">{icons[item.event]}</span>
            <div className="history-text">
              <p><b>{who}</b>{sentence.slice(who.length)}</p>
              {detail && <p className="history-detail">{detail}</p>}
              {remade && <p className="history-detail">{remade.line}{remade.link && <> <Link href={remade.link.href}>
                {remade.link.label}</Link></>}</p>}
              <PublicationNote note={item.note} />
              <p className="history-meta"><time dateTime={item.at}>{clock.format(new Date(item.at))}</time>
                {!campaign && <> · {item.campaignName}</>}</p>
            </div>
            {action && <div className="history-act">
              {action.kind === "cancel" && item.publication && <DeletePublication campaignId={item.campaignId}
                publication={{ id: item.publication.id, revision: item.publication.revision, status: "approved" }} className="cb wh"
                onDone={done} onError={setProblem} />}
              {action.kind === "restore" && item.publication && <Restore campaignId={item.campaignId}
                id={item.publication.id} onDone={done} onError={setProblem} />}
              {action.kind === "review" && item.publication && <Cushion asChild size="control">
                <Link href={approvalPath(item.campaignId, item.publication.id)}>Review</Link></Cushion>}
              {(action.kind === "view" || action.kind === "open") && <Cushion asChild size="control">
                {action.kind === "view"
                  ? <a href={action.href} target="_blank" rel="noreferrer">{action.label}<ArrowUpRight size={15} aria-hidden="true" /></a>
                  : <Link href={action.href}>{action.label}</Link>}</Cushion>}
            </div>}
          </li>;
        })}
      </ol>
    </section>)}
    {next && now !== null && <button type="button" className="cb wh history-more" disabled={loading} onClick={loadMore}>
      {loading ? "Loading…" : "Show older"}</button>}
  </div>;
}

/** Put back a rejected or cancelled post: it waits for approval again. */
function Restore({ campaignId, id, onDone, onError }: {
  campaignId: string; id: string; onDone: (message: string) => void; onError: (message: string) => void;
}) {
  const [busy, start] = useTransition();
  function restore() {
    const form = new FormData();
    form.set("operation", "restore");
    onError("");
    start(async () => {
      const outcome = await updateCampaignPublicationAction(campaignId, id, {}, form)
        .catch(() => ({ error: "Couldn’t reach OMA. Try again.", message: undefined }));
      if (outcome.error) return onError(outcome.error);
      onDone(outcome.message ?? "Put back. It waits for your approval in Approvals.");
    });
  }
  return <button type="button" className="cb wh" disabled={busy} onClick={restore}>
    <Undo2 size={15} aria-hidden="true" />{busy ? "Putting back…" : "Put back"}</button>;
}
