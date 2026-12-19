/** A month of campaign publications by the day they go live, with the open ones that have no time yet. */

"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { updateCampaignPublicationAction } from "@/app/actions/workspace";
import { Cushion } from "@/components/design-system";
import { OpenStepNote } from "@/components/open-step-note";
import { PublicationNote } from "@/components/publication-note";
import { SkipDraft } from "@/components/skip-draft";
import { remadeLine } from "@/lib/skip-reasons";
import { approvalPath } from "@/lib/console-links";
import { deliveryLabels, deliveryStatus } from "@/lib/delivery-state";
import type { OpenStep } from "@/lib/first-session";
import type { CalendarPublication, PublicationCalendar } from "@/lib/server/agent-publications";
import { personPosts, youPostApproved, youPostNote, youPostStatus } from "@/lib/you-post";
import { BlockedDelivery } from "../approvals/blocked-delivery";
import { canDelete, DeletePublication } from "../approvals/delete-publication";
import { canUnapprove } from "../approvals/queue";
import { UndoApproval } from "../approvals/undo-approval";
import { CalendarSchedule } from "./calendar-schedule";
import { shiftMonth } from "./calendar-range";

const statusLabels: Record<CalendarPublication["status"], string> = {
  draft: "Draft", pending_approval: "Needs approval", approved: "Approved", publishing: "Publishing",
  published: "Published", failed: "Failed",
};
const kindLabels: Record<CalendarPublication["kind"], string> = {
  post: "Post", reply: "Reply", "directory-listing": "Directory listing", "product-launch": "Product launch",
  "pull-request": "Pull request", "profile-update": "Profile update",
};
const platformLabels: Record<string, string> = {
  x: "X", twitter: "X", linkedin: "LinkedIn", discord: "Discord", facebook: "Facebook", instagram: "Instagram", github: "GitHub",
  reddit: "Reddit", slack: "Slack", email: "Email", wordpress: "WordPress", ghost: "Ghost", listmonk: "Listmonk",
  "product-hunt": "Product Hunt",
};
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const subscribe = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => "UTC";

const platformName = (platform: string) => platformLabels[platform] ?? (platform ? platform.replaceAll("-", " ") : "No destination");
const headline = (item: CalendarPublication) => item.title || item.excerpt.split("\n")[0] || kindLabels[item.kind];
/** Its status in a word or two. One the owner posts is never "Approved" to go out on its own: "You post it". An
 * approved one says where its delivery stands: Queued, Held, Going out or Blocked. */
export const statusLabel = (item: CalendarPublication) => (personPosts(item) && youPostStatus(item.status))
  || (item.deliveryState ? deliveryLabels[item.deliveryState] : statusLabels[item.status]);

type Props = {
  month: string;
  days: string[];
  campaigns: { id: string; name: string }[];
  campaign?: string;
  calendar: PublicationCalendar;
  error?: string;
  /** The first-session step still open, which the page passes only for a month with nothing in it. */
  step?: OpenStep | null;
};

function calendarHref(month: string, campaign?: string) {
  return "/calendar?" + new URLSearchParams({ month, ...(campaign && { campaign }) });
}

export function CalendarView({ month, days, campaigns, campaign, calendar, error, step }: Props) {
  const zone = useSyncExternalStore(subscribe, browserZone, serverZone);
  const [selectedId, setSelectedId] = useState<string>();
  const formats = useMemo(() => ({
    day: new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }),
    time: new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: "numeric", minute: "2-digit" }),
    full: new Intl.DateTimeFormat(undefined, { timeZone: zone, dateStyle: "medium", timeStyle: "short" }),
    month: new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "long", year: "numeric" }),
  }), [zone]);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarPublication[]>();
    for (const item of calendar.publications) {
      if (!item.at) continue;
      const key = formats.day.format(new Date(item.at));
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return map;
  }, [calendar.publications, formats]);
  const unscheduled = calendar.publications.filter((item) => !item.at && item.basis !== "blocked");
  const blocked = calendar.publications.filter((item) => item.basis === "blocked");
  const selected = calendar.publications.find((item) => `${item.campaignId}/${item.id}` === selectedId);
  const today = formats.day.format(new Date());
  const title = formats.month.format(new Date(`${month}-01T00:00:00Z`));
  const select = (item: CalendarPublication) => setSelectedId(`${item.campaignId}/${item.id}`);

  return <div className="calendar-page">
    <header className="calendar-heading">
      <div>
        <h1>Calendar</h1>
        <p>Every saved publication on the day it goes live, in your time zone ({zone}).</p>
      </div>
      <nav className="calendar-month" aria-label="Month">
        <Cushion asChild size="control" className="calendar-step"><Link href={calendarHref(shiftMonth(month, -1), campaign)} aria-label="Previous month">
          <ChevronLeft size={18} strokeWidth={2.6} aria-hidden="true" /></Link></Cushion>
        <strong>{title}</strong>
        <Cushion asChild size="control" className="calendar-step"><Link href={calendarHref(shiftMonth(month, 1), campaign)} aria-label="Next month">
          <ChevronRight size={18} strokeWidth={2.6} aria-hidden="true" /></Link></Cushion>
        <Cushion asChild size="control"><Link href={calendarHref(today.slice(0, 7), campaign)}>Today</Link></Cushion>
      </nav>
    </header>
    {campaigns.length > 1 && <nav className="calendar-campaigns" aria-label="Campaign">
      <Link href={calendarHref(month)} aria-current={!campaign ? "page" : undefined}>All campaigns</Link>
      {campaigns.map(({ id, name }) => <Link key={id} href={calendarHref(month, id)} aria-current={campaign === id ? "page" : undefined}>{name}</Link>)}
    </nav>}
    {error && <p role="alert" className="ds-problem">{error}</p>}
    {calendar.truncated && <p className="calendar-note">Only the first 500 publications are shown. Choose one campaign to see the rest.</p>}
    {calendar.unavailableCampaigns.length > 0 && <p className="calendar-note">
      Couldn’t read publications for {calendar.unavailableCampaigns.join(", ")}.</p>}
    {step && <OpenStepNote step={step}>Your posts and emails will show here on the day they go out.</OpenStepNote>}
    <div className="calendar-layout" data-selected={Boolean(selected)}>
      <div className="calendar-grid" role="grid" aria-label={title}>
        {weekdays.map((day) => <div key={day} className="calendar-weekday" role="columnheader">{day}</div>)}
        {days.map((day) => {
          const items = byDay.get(day) ?? [];
          return <div key={day} role="gridcell" className="calendar-day" data-outside={!day.startsWith(month)} data-today={day === today}>
            <span className="calendar-date">{Number(day.slice(8))}</span>
            {items.map((item) => <button key={item.campaignId + item.id} type="button" className="calendar-item"
              data-status={item.status} aria-pressed={selected === item} onClick={() => select(item)}
              title={`${headline(item)} · ${statusLabel(item)}`}>
              <time dateTime={item.at ?? undefined}>{formats.time.format(new Date(item.at!))}</time>
              <span>{platformName(item.platform)} · {headline(item)}</span>
            </button>)}
          </div>;
        })}
      </div>
      {selected && <PublicationDetail item={selected} zone={zone} full={formats.full} onClose={() => setSelectedId(undefined)} />}
    </div>
    {blocked.length > 0 && <section className="calendar-unscheduled" aria-labelledby="calendar-blocked-title">
      <h2 id="calendar-blocked-title">Blocked <span>{blocked.length}</span></h2>
      <p>The publisher couldn’t finish these. Each waits for you: try it again now or at a time you pick, or drop it.</p>
      <ul>
        {blocked.map((item) => <li key={item.campaignId + item.id}>
          <button type="button" className="calendar-item" data-status={item.status} aria-pressed={selected === item} onClick={() => select(item)}>
            <span>{statusLabel(item)}</span>
            <span>{platformName(item.platform)} · {headline(item)}</span>
            <span className="calendar-campaign-name">{item.campaignName}</span>
          </button>
        </li>)}
      </ul>
    </section>}
    <section className="calendar-unscheduled" aria-labelledby="calendar-unscheduled-title">
      <h2 id="calendar-unscheduled-title">No release time yet <span>{unscheduled.length}</span></h2>
      <p>Saved before every publication needed a release time. These go out as soon as they are approved, unless you give them a time.</p>
      {unscheduled.length ? <ul>
        {unscheduled.map((item) => <li key={item.campaignId + item.id}>
          <button type="button" className="calendar-item" data-status={item.status} aria-pressed={selected === item} onClick={() => select(item)}>
            <span>{statusLabel(item)}</span>
            <span>{platformName(item.platform)} · {headline(item)}</span>
            <span className="calendar-campaign-name">{item.campaignName}</span>
          </button>
        </li>)}
      </ul> : <p className="calendar-note">Every open publication has a release time.</p>}
    </section>
  </div>;
}

export function PublicationDetail({ item, zone, full, onClose }: {
  item: CalendarPublication; zone: string; full: Intl.DateTimeFormat; onClose: () => void;
}) {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  // A draft has no destination yet, so it can't be approved or cancelled from here.
  const cancellable = item.status === "draft" ? null
    : { id: item.id, revision: item.revision, status: item.status, deliveryState: item.deliveryState };
  const when = item.at ? full.format(new Date(item.at)) : "";
  // The owner posts it from their own account: no release time, only when it is still worth posting.
  const person = personPosts(item);
  const by = person && item.postBy ? full.format(new Date(item.postBy)) : "";
  const delivery = item.deliveryState && !person ? deliveryStatus({ state: item.deliveryState, at: item.scheduledAt,
    wait: item.platformWait, step: item.personStep, error: item.blockedReason }, (at) => full.format(at)) : null;
  return <aside className="calendar-detail" aria-label="Publication">
    <div className="calendar-detail-heading">
      <span className="calendar-status" data-status={item.status}>{delivery?.label ?? statusLabel(item)}</span>
      <button type="button" className="ds-icon-btn" aria-label="Close" onClick={onClose}><X size={17} strokeWidth={2.4} aria-hidden="true" /></button>
    </div>
    <h2>{headline(item)}</h2>
    <dl>
      <dt>Campaign</dt><dd>{item.campaignName}</dd>
      <dt>Where</dt><dd>{platformName(item.platform)} · {kindLabels[item.kind]}{item.account && ` · ${item.account}`}</dd>
      {person ? item.basis === "published"
        ? <><dt>You posted it</dt><dd>{when ? <time dateTime={item.at ?? undefined}>{when}</time> : "Yes"}</dd></>
        : <><dt>Who posts it</dt><dd>You, from your own account{by && <> · by <time dateTime={item.postBy ?? undefined}>{by}</time></>}</dd></>
        : <><dt>{item.basis === "published" ? "Went live" : "Goes live"}</dt>
          <dd>{when ? <time dateTime={item.at ?? undefined}>{when}</time> : item.basis === "blocked" ? "When you try it again"
            : "As soon as it is approved"}</dd></>}
      {item.approvalSource && <><dt>Approval</dt><dd>{item.approvalSource === "human" ? "Approved by a person" : "Approved automatically"}</dd></>}
    </dl>
    {item.status === "pending_approval" && item.remadeAfter && <p className="calendar-note">{remadeLine(item.remadeAfter)}</p>}
    <PublicationNote note={item.note} />
    {item.excerpt && <p className="calendar-excerpt">{item.excerpt}{item.excerpt.length >= 280 && "…"}</p>}
    {item.mediaCount > 0 && <p className="calendar-note">{item.mediaCount} media file{item.mediaCount === 1 ? "" : "s"}</p>}
    {delivery?.detail && item.deliveryState !== "blocked" && <p className="calendar-note">{delivery.detail}</p>}
    {item.error && <p className="ds-problem">{item.error}</p>}
    {item.blocked && <BlockedDelivery key={`${item.id}:${item.revision}`} campaignId={item.campaignId} id={item.id}
      revision={item.revision} blocked={item.blocked} onDone={onClose} />}
    {item.status === "draft" && <p className="calendar-note">A draft still needs its exact destination before it can be approved.</p>}
    {person && item.status === "pending_approval" && <p className="calendar-note">{youPostNote}</p>}
    {person && item.status === "approved" && <p className="calendar-note">{youPostApproved}</p>}
    {item.scheduleEditable && !person && <CalendarSchedule key={`${item.id}:${item.scheduleVersion}`} publication={item} zone={zone} />}
    <div className="calendar-detail-actions">
      {item.status === "pending_approval" && <Cushion asChild tone="navy" size="control"><Link href={approvalPath(item.campaignId, item.id)}>Review and approve</Link></Cushion>}
      {person && item.status === "approved" && <Cushion asChild tone="navy" size="control">
        <Link href={approvalPath(item.campaignId, item.id)}>Post it yourself</Link></Cushion>}
      {item.status !== "draft" && item.status !== "pending_approval" && !(person && item.status === "approved") && <Cushion asChild size="control">
        <Link href={approvalPath(item.campaignId, item.id)}>Open in Approvals</Link></Cushion>}
      {canUnapprove({ status: item.status, human: item.approvalSource === "human", delivery: item.delivery,
        deliveryState: item.deliveryState }) && <UndoApproval campaignId={item.campaignId} id={item.id} revision={item.revision}
        scheduleVersion={item.scheduleVersion} className="cb wh" onDone={onClose} />}
      {item.status === "pending_approval" ? <SkipDraft draft={{ id: item.id, revision: item.revision, platform: item.platform,
        media: item.mediaCount, remade: Boolean(item.remadeAfter) }} className="cb wh" send={(form) => updateCampaignPublicationAction(item.campaignId, item.id, {}, form)}
        onDone={() => { onClose(); router.refresh(); }} />
        : cancellable && canDelete(cancellable) && <DeletePublication campaignId={item.campaignId} publication={cancellable}
          className="cb wh" onDone={() => { onClose(); router.refresh(); }} onError={setProblem} />}
      {item.url && <Cushion asChild size="control"><a href={item.url} target="_blank" rel="noreferrer">View live <ArrowUpRight size={16} strokeWidth={2.4} aria-hidden="true" /></a></Cushion>}
    </div>
    {problem && <p role="alert" className="ds-problem">{problem}</p>}
  </aside>;
}
