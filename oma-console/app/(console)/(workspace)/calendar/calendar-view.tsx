/**
 * A week of campaign publications on an hour grid, the way the owner plans a week: a sidebar with a mini month to pick
 * the week and filters by status and campaign, and a board where each card says what it is, where it goes, which
 * campaign it belongs to, and whether it needs the owner. A card opens a popover with everything that can be done.
 */

"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";

import { useAskOma } from "@/components/ask-oma";
import { OmaIcon } from "@/components/oma-icons";
import { OpenStepNote } from "@/components/open-step-note";
import type { OpenStep } from "@/lib/first-session";
import type { CalendarPublication, PublicationCalendar } from "@/lib/server/agent-publications";
import {
  alwaysListed, boardStatus, boardStatusLabels, campaignLook, destinationLabel, headline, platformTile, type BoardStatus,
  type CampaignLook,
} from "./calendar-board";
import { CalendarPopover, type CalendarFormats } from "./calendar-popover";
import { miniMonth, shiftMonth } from "./calendar-range";

/** The board draws an hour as 112px; a card sits 3px under its line. */
const hourHeight = 112;
const boardTop = 22;
/** "Mon" for a `YYYY-MM-DD` day: the board's columns start on whichever day was picked. */
const dayName = (day: string) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(`${day}T12:00:00Z`).getUTCDay()];

const subscribe = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => "UTC";
/** The minute it is now, in the browser only, so the board's now line never differs between server and browser. */
const subscribeMinute = (change: () => void) => { const timer = setInterval(change, 15_000); return () => clearInterval(timer); };
const thisMinute = () => Math.floor(Date.now() / 60_000);
const noMinute = () => null;

type Campaign = { id: string; name: string; description?: string };
type Props = {
  /** The first of the seven days shown. */
  week: string;
  days: string[];
  campaigns: Campaign[];
  /** One campaign an address named: the week opens with only it ticked. */
  campaign?: string;
  calendar: PublicationCalendar;
  error?: string;
  /** The first-session step still open, which the page passes only for a week with nothing in it. */
  step?: OpenStep | null;
};

const weekHref = (day: string) => "/calendar?" + new URLSearchParams({ week: day });

/** "UTC +1", "UTC −4:30", "UTC" for the board's corner. */
function zoneLabel(zone: string, at: Date) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at)
    .find(({ type }) => type === "timeZoneName")?.value ?? "GMT";
  return name.replace(/^GMT/, "UTC").replace(/^UTC(?=[+-])/, "UTC ");
}

const hourLabel = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;

function Check({ on }: { on: boolean }) {
  return <span className="cal-check" data-on={on || undefined} aria-hidden="true">{on && <OmaIcon name="tick" />}</span>;
}

function StatusDot({ status }: { status: BoardStatus }) {
  // eslint-disable-next-line @next/next/no-img-element -- the planning dot is a small picture from public/
  return status === "planning" ? <img className="cal-dot-planning" src="/design-system/calendar/planning-dot.webp" alt="" width={9} height={9} />
    : <i className="cal-marker" data-status={status} aria-hidden="true" />;
}

export function CalendarView({ week, days, campaigns, campaign, calendar, error, step }: Props) {
  const zone = useSyncExternalStore(subscribe, browserZone, serverZone);
  const minute = useSyncExternalStore(subscribeMinute, thisMinute, noMinute);
  const ask = useAskOma();
  const looks = useMemo(() => new Map(campaigns.map((item) => [item.id, campaignLook(item)])), [campaigns]);
  const formats = useMemo<CalendarFormats & { day: Intl.DateTimeFormat; hm: Intl.DateTimeFormat; month: Intl.DateTimeFormat }>(() => ({
    day: new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }),
    hm: new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    time: new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }),
    monthDay: new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat(undefined, { timeZone: zone, dateStyle: "medium", timeStyle: "short" }),
    month: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" }),
  }), [zone]);
  const today = minute === null ? null : formats.day.format(new Date(minute * 60_000));

  // The filters: every status and campaign ticked, or only the campaign an address named.
  const [statuses, setStatuses] = useState<Set<BoardStatus>>(() => new Set(Object.keys(boardStatusLabels) as BoardStatus[]));
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(campaign ? [campaign] : campaigns.map(({ id }) => id)));
  const [folded, setFolded] = useState<{ status?: boolean; campaigns?: boolean }>({});
  const [shownMonth, setShownMonth] = useState(week.slice(0, 7));
  const [open, setOpen] = useState<{ key: string; anchor: DOMRect | null }>();
  const body = useRef<HTMLDivElement>(null);
  // Beside the open chat the board keeps its columns' width and scrolls sideways: a pill names the days out of sight
  // ("Sat – Sun") and brings them in.
  const scroller = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<{ left?: string; right?: string }>({});
  const dayNames = useMemo(() => days.map(dayName), [days]);
  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const gutter = 63;
    const column = (box.scrollWidth - gutter) / 7;
    const shownFrom = box.scrollLeft;
    const shownTo = box.scrollLeft + box.clientWidth;
    const centres = dayNames.map((_, index) => gutter + (index + 0.5) * column);
    const name = (indexes: number[]) => indexes.length === 0 ? undefined
      : indexes.length === 1 ? dayNames[indexes[0]] : `${dayNames[indexes[0]]} – ${dayNames[indexes.at(-1)!]}`;
    const left = name(centres.flatMap((centre, index) => centre < shownFrom + gutter ? [index] : []));
    const right = name(centres.flatMap((centre, index) => centre > shownTo ? [index] : []));
    setHidden((last) => last.left === left && last.right === right ? last : { left, right });
  }, [dayNames]);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);

  const items = useMemo(() => [...calendar.publications, ...calendar.planned ?? []], [calendar]);
  // Each card's day and minute in the reader's own time zone, for this week's seven days only.
  const placed = useMemo(() => items.flatMap((item) => {
    if (!item.at) return [];
    const at = new Date(item.at);
    const day = formats.day.format(at);
    const column = days.indexOf(day);
    if (column < 0) return [];
    const [hour, minutes] = formats.hm.format(at).split(":").map(Number);
    return [{ item, column, minutes: hour * 60 + minutes, status: boardStatus(item) }];
  }), [items, days, formats]);
  // Off the board: blocked deliveries wait on the owner and the oldest saved ones have no release time.
  const loose = calendar.publications.filter((item) => !item.at);

  const counts = useMemo(() => {
    const byStatus = new Map<BoardStatus, number>();
    const byCampaign = new Map<string, number>();
    for (const { item, status } of placed) {
      byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
      byCampaign.set(item.campaignId, (byCampaign.get(item.campaignId) ?? 0) + 1);
    }
    return { byStatus, byCampaign };
  }, [placed]);
  const listed = (Object.keys(boardStatusLabels) as BoardStatus[])
    .filter((status) => alwaysListed.includes(status) || counts.byStatus.get(status));
  const shows = (item: CalendarPublication, status: BoardStatus) =>
    statuses.has(status) && (ticked.has(item.campaignId) || !looks.has(item.campaignId));
  const visible = placed.filter(({ item, status }) => shows(item, status));
  const looseShown = loose.filter((item) => shows(item, boardStatus(item)));

  // Cards at the same time in a day stack under each other rather than cover each other.
  const cards = useMemo(() => {
    const bottoms = new Map<number, number>();
    return [...visible].sort((a, b) => a.column - b.column || a.minutes - b.minutes).map((card) => {
      const top = Math.max(boardTop + (card.minutes / 60) * hourHeight + 3, (bottoms.get(card.column) ?? 0) + 4);
      bottoms.set(card.column, top + (card.status === "planning" || card.status === "approval" ? 78 : 106));
      return { ...card, top };
    });
  }, [visible]);

  // A day is Ready when everything on it is set to go, and Planning while OMA still makes something for it.
  const dayTags = days.map((day, column) => {
    const on = placed.filter((card) => card.column === column);
    if (!on.length) return null;
    if (on.some(({ status }) => status === "planning")) return "planning" as const;
    return on.every(({ status }) => status === "published" || status === "scheduled") ? "ready" as const : null;
  });

  const keyOf = (item: CalendarPublication) => `${item.campaignId}/${item.id}`;
  const opened = open && items.find((item) => keyOf(item) === open.key);
  const openCard = (item: CalendarPublication, target: HTMLElement) =>
    setOpen((current) => current?.key === keyOf(item) ? undefined : { key: keyOf(item), anchor: target.getBoundingClientRect() });

  const nowAt = minute !== null && today && days.includes(today) ? (() => {
    const [hour, minutes] = formats.hm.format(new Date(minute * 60_000)).split(":").map(Number);
    return { top: boardTop + ((hour * 60 + minutes) / 60) * hourHeight, label: `${hour % 12 || 12}:${String(minutes).padStart(2, "0")}` };
  })() : null;

  // The board opens on now, a third of the way down, when this week holds today; on another week, on its first card or 9 AM.
  // It waits for the reader's own clock and time zone, which the server can't know, so the cards and the line are where they'll stay.
  const earliest = Math.min(9, ...cards.map(({ minutes }) => Math.floor(minutes / 60)));
  const known = minute !== null;
  useEffect(() => {
    const box = body.current;
    if (!box || !known) return;
    box.scrollTop = nowAt ? Math.max(0, nowAt.top - box.clientHeight / 3) : earliest * hourHeight;
    // Only when the week changes or the clock is first known: moving a card, or the next minute, mustn't scroll the board.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, known, zone]);
  const todayColumn = today ? days.indexOf(today) : -1;
  const weekLabel = `${formats.monthDay.format(new Date(`${days[0]}T12:00:00Z`))}`;
  const monthWeeks = miniMonth(shownMonth);
  const monthTitle = `${formats.month.format(new Date(`${shownMonth}-01T00:00:00Z`))}, ${shownMonth.slice(0, 4)}`;

  return <div className="cal-page">
    <aside className="cal-side" aria-label="Calendar filters">
      <nav className="cal-mini" aria-label="Pick a week">
        <div className="cal-mini-head">
          <button type="button" aria-label="Previous month" onClick={() => setShownMonth(shiftMonth(shownMonth, -1))}><OmaIcon name="chevL" /></button>
          <strong aria-live="polite">{monthTitle}</strong>
          <button type="button" aria-label="Next month" onClick={() => setShownMonth(shiftMonth(shownMonth, 1))}><OmaIcon name="chevR" /></button>
        </div>
        <div className="cal-mini-days" aria-hidden="true">{["M", "T", "W", "T", "F", "S", "S"].map((day, index) => <span key={index}>{day}</span>)}</div>
        {monthWeeks.map((row) => {
          // The seven days shown may start mid-row and run into the next: the band covers this row's share of them.
          const from = row.findIndex((day) => days.includes(day));
          const to = row.findLastIndex((day) => days.includes(day));
          return <div key={row[0]} className="cal-mini-week">
            {row.map((day, index) => <Link key={day} href={weekHref(day)} aria-current={day === days[0] ? "date" : undefined}
              aria-label={`7 days from ${day}${day === today ? ", today" : ""}`} data-outside={!day.startsWith(shownMonth) || undefined}
              data-in={(from >= 0 && index >= from && index <= to) || undefined}
              data-end={day === days[0] || day === days[6] || undefined} data-today={day === today || undefined}>
              <span>{Number(day.slice(8))}</span>
            </Link>)}
            {from >= 0 && <i className="cal-mini-band" aria-hidden="true" style={{ "--from": from, "--to": to } as CSSProperties}
              data-open-start={row[from] !== days[0] || undefined} data-open-end={row[to] !== days[6] || undefined} />}
          </div>;
        })}
      </nav>
      <section className="cal-filter" aria-labelledby="cal-status-title">
        <button type="button" className="cal-filter-head" aria-expanded={!folded.status} onClick={() => setFolded({ ...folded, status: !folded.status })}>
          <span id="cal-status-title">STATUS</span><OmaIcon name="chevD" />
        </button>
        {!folded.status && <ul className="cal-status-list">
          {listed.map((status) => <li key={status}>
            <label>
              <input type="checkbox" className="sr-only" checked={statuses.has(status)} onChange={() => {
                const next = new Set(statuses);
                if (!next.delete(status)) next.add(status);
                setStatuses(next);
              }} />
              <Check on={statuses.has(status)} />
              <StatusDot status={status} />
              <span>{boardStatusLabels[status]}</span>
              <b className="cal-count" data-status={status}>{counts.byStatus.get(status) ?? 0}</b>
            </label>
          </li>)}
        </ul>}
      </section>
      {campaigns.length > 0 && <section className="cal-filter cal-filter-campaigns" aria-labelledby="cal-campaigns-title">
        <button type="button" className="cal-filter-head" aria-expanded={!folded.campaigns}
          onClick={() => setFolded({ ...folded, campaigns: !folded.campaigns })}>
          <span id="cal-campaigns-title">CAMPAIGNS</span><OmaIcon name="chevD" />
        </button>
        {!folded.campaigns && <ul className="cal-campaign-list">
          {campaigns.map(({ id, name }) => <li key={id} data-tint={looks.get(id)?.tone}>
            <label>
              <input type="checkbox" className="sr-only" checked={ticked.has(id)} onChange={() => {
                const next = new Set(ticked);
                if (!next.delete(id)) next.add(id);
                setTicked(next);
              }} />
              <Check on={ticked.has(id)} />
              <span>{name}</span>
              <b>{counts.byCampaign.get(id) ?? 0}</b>
            </label>
          </li>)}
        </ul>}
      </section>}
    </aside>

    <div className="cal-main">
      <header className="cal-head">
        <div>
          <h1><OmaIcon name="railCalendar" />Calendar</h1>
          <p>Every Plan OMA will post, publish or send, on the day it goes live.</p>
        </div>
        {ask ? <button type="button" className="cal-add" onClick={() => ask({ label: `Calendar · week of ${weekLabel}`,
          prefix: `About the calendar, for the week starting ${days[0]} (${zone}): `, text: "Add " })}>
          <OmaIcon name="plus" />Add Event</button>
          : <Link className="cal-add" href="/home"><OmaIcon name="plus" />Add Event</Link>}
      </header>
      {error && <p role="alert" className="ds-problem">{error}</p>}
      {calendar.truncated && <p className="cal-note">Only the first 500 publications are shown. Untick some campaigns to see the rest.</p>}
      {calendar.unavailableCampaigns.length > 0 && <p className="cal-note">
        Couldn’t read publications for {calendar.unavailableCampaigns.join(", ")}.</p>}
      {calendar.skipped > 0 && <p className="cal-note">
        {calendar.skipped} publication{calendar.skipped === 1 ? "" : "s"} couldn’t be read and {calendar.skipped === 1 ? "isn’t" : "aren’t"} shown.</p>}
      {step && <OpenStepNote step={step}>Your posts and emails will show here on the day they go out.</OpenStepNote>}

      <section className="cal-board" aria-label={`Week of ${weekLabel}`} data-open={opened ? "" : undefined}
        data-hidden-left={hidden.left ? "" : undefined} data-hidden-right={hidden.right ? "" : undefined}>
        <div className="cal-board-scroll" ref={scroller} onScroll={measure}>
        <div className="cal-board-head">
          <span className="cal-zone" title={zone}>{zoneLabel(zone, new Date(`${days[0]}T12:00:00Z`))}</span>
          {days.map((day, column) => <div key={day} className="cal-day" data-today={day === today || undefined}>
            <span>{dayNames[column].toUpperCase()}</span>
            <strong>{Number(day.slice(8))}</strong>
            {dayTags[column] === "ready" && <span className="cal-day-tag" data-tag="ready"><i aria-hidden="true" />Ready</span>}
            {dayTags[column] === "planning" && <span className="cal-day-tag" data-tag="planning"><StatusDot status="planning" />Planning</span>}
          </div>)}
        </div>
        <div className="cal-board-body" ref={body}>
          <div className="cal-grid" style={{ height: boardTop + 24 * hourHeight + 16 }}>
            {dayTags.map((tag, column) => tag === "planning" && column !== todayColumn && <span key={column} className="cal-planning-tint"
              style={{ "--column": column } as CSSProperties} aria-hidden="true" />)}
            {todayColumn >= 0 && <span className="cal-today-tint" style={{ "--column": todayColumn } as CSSProperties} aria-hidden="true" />}
            {days.map((day, column) => <span key={day} className="cal-column-line" style={{ "--column": column } as CSSProperties}
              aria-hidden="true" />)}
            {Array.from({ length: 24 }, (_, hour) => <div key={hour} aria-hidden="true">
              <span className="cal-hour-line" style={{ top: boardTop + hour * hourHeight }} />
              <span className="cal-half-line" style={{ top: boardTop + hour * hourHeight + hourHeight / 2 }} />
              <span className="cal-hour" style={{ top: boardTop + hour * hourHeight - 7 }}>{hourLabel(hour)}</span>
            </div>)}
            {nowAt && <div className="cal-now" style={{ top: nowAt.top }} aria-label={`Now, ${nowAt.label}`}>
              <span className="cal-now-label">{nowAt.label}</span><i aria-hidden="true" />
            </div>}
            {opened && <span className="cal-veil" aria-hidden="true" />}
            {cards.map(({ item, column, top, status }) => <CalendarCard key={keyOf(item)} item={item} status={status}
              look={looks.get(item.campaignId)} formats={formats} open={opened === item}
              style={{ top, "--column": column } as CSSProperties} onOpen={(target) => openCard(item, target)} />)}
          </div>
        </div>
        </div>
        {hidden.left && <button type="button" className="cal-more-days" data-side="left"
          onClick={() => scroller.current?.scrollTo({ left: 0, behavior: "smooth" })}><OmaIcon name="chevL" />{hidden.left}</button>}
        {hidden.right && <button type="button" className="cal-more-days" data-side="right"
          onClick={() => scroller.current?.scrollTo({ left: scroller.current.scrollWidth, behavior: "smooth" })}>
          {hidden.right}<OmaIcon name="chevR" /></button>}
      </section>

      {looseShown.length > 0 && <section className="cal-loose" aria-labelledby="cal-loose-title">
        <h2 id="cal-loose-title">No time on the board <b>{looseShown.length}</b></h2>
        <p>Blocked deliveries wait for you: try one again now or at a time you pick, or drop it. Ones saved before every
          publication needed a release time go out as soon as they are approved, unless you give them a time.</p>
        <ul>
          {looseShown.map((item) => <li key={keyOf(item)}>
            <CalendarCard item={item} status={boardStatus(item)} look={looks.get(item.campaignId)} formats={formats}
              open={opened === item} onOpen={(target) => openCard(item, target)} />
          </li>)}
        </ul>
      </section>}
    </div>
    {opened && <CalendarPopover key={open.key} item={opened} look={looks.get(opened.campaignId)} zone={zone} formats={formats}
      anchor={open.anchor} onClose={() => setOpen(undefined)} />}
  </div>;
}

function CalendarCard({ item, status, look, formats, open, style, onOpen }: {
  item: CalendarPublication; status: BoardStatus; look?: CampaignLook; formats: CalendarFormats; open: boolean;
  style?: CSSProperties; onOpen: (target: HTMLElement) => void;
}) {
  const time = item.at ? formats.time.format(new Date(item.at)) : "";
  const label = `${headline(item)} · ${boardStatusLabels[status]}${time ? ` · ${time}` : ""} · ${item.campaignName}`;
  return <button type="button" className="cal-card" data-status={status} data-open={open || undefined} style={style}
    aria-expanded={open} aria-haspopup="dialog" aria-label={label} data-cal-card=""
    onClick={(event) => onOpen(event.currentTarget)}>
    {status === "planning" ? <>
      <span className="cal-tag" data-tint={look?.tone} data-plain="">
        <i aria-hidden="true" /><b>{item.campaignName}</b>
      </span>
      <span className="cal-card-where">
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={platformTile(item)} alt="" width={16} height={16} />
        <strong>{destinationLabel(item)}</strong>
      </span>
    </> : <>
      <span className="cal-tag" data-tint={look?.tone}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
        <img src={platformTile(item)} alt="" width={14} height={14} />
        <i aria-hidden="true" /><b>{look?.word ?? item.campaignName}</b>
      </span>
      <strong className="cal-card-title">{headline(item)}</strong>
      {status === "blocker" && <span className="cal-card-time">Blocked</span>}
      {status === "published" && <span className="cal-card-time"><OmaIcon name="checkCircle" />Published</span>}
      {status === "scheduled" && time && <span className="cal-card-time">{time}</span>}
    </>}
  </button>;
}
