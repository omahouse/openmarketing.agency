/**
 * Every campaign's publications by when they go live, the way the owner plans: seven days in mornings, afternoons and
 * evenings, or a whole month. The sidebar picks the days and filters by status and campaign. A card opens everything
 * that can be done with it; posts that share a time, and a day of the month, open a panel that lists them.
 */

"use client";

import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useAskOma } from "@/components/ask-oma";
import { OmaIcon } from "@/components/oma-icons";
import { OpenStepNote } from "@/components/open-step-note";
import type { OpenStep } from "@/lib/first-session";
import type { CalendarPublication, PublicationCalendar } from "@/lib/server/agent-publications";
import {
  alwaysListed, boardStatus, boardStatusLabels, campaignLook, dayLine, daySlots, placeCards, togetherLine, type BoardStatus,
} from "./calendar-board";
import { CalendarCard, keyOf } from "./calendar-card";
import { CalendarLink } from "./calendar-link";
import { MonthBoard } from "./calendar-month";
import { CalendarPanel } from "./calendar-panel";
import { CalendarPopover, type CalendarFormats } from "./calendar-popover";
import { dayName, longDay, monthGrid, monthHref, monthName, weekGrid, weekHref, weekOfMonth, weekParam, type CalendarMode } from "./calendar-range";
import { CalendarSidebar } from "./calendar-sidebar";
import { WeekBoard } from "./calendar-week";

const subscribe = () => () => {};
const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => "UTC";
/** The minute it is now, in the browser only, so the board's now line never differs between server and browser. */
const subscribeMinute = (change: () => void) => { const timer = setInterval(change, 15_000); return () => clearInterval(timer); };
const thisMinute = () => Math.floor(Date.now() / 60_000);
const noMinute = () => null;

type Campaign = { id: string; name: string; description?: string };
type Props = {
  mode: CalendarMode;
  /** The first of the seven days the week view shows. */
  week: string;
  /** The month the month view shows. */
  month: string;
  campaigns: Campaign[];
  /** One campaign an address named: the calendar opens with only it ticked. */
  campaign?: string;
  calendar: PublicationCalendar;
  error?: string;
  /** The first-session step still open, which the page passes only when nothing is on the days shown. */
  step?: OpenStep | null;
};
/** What is open beside the board: one card, the posts that share a time, or a day of the month, by what the board names it. */
type Open = { kind: "card" | "slot" | "day"; key: string };

/** "UTC +1", "UTC −4:30", "UTC" for the board's corner. */
function zoneLabel(zone: string, at: Date) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(at)
    .find(({ type }) => type === "timeZoneName")?.value ?? "GMT";
  return name.replace(/^GMT/, "UTC").replace(/^UTC(?=[+-])/, "UTC ");
}

export function CalendarView({ mode, week, month, campaigns, campaign, calendar, error, step }: Props) {
  const zone = useSyncExternalStore(subscribe, browserZone, serverZone);
  const minute = useSyncExternalStore(subscribeMinute, thisMinute, noMinute);
  const ask = useAskOma();
  const looks = useMemo(() => new Map(campaigns.map((item) => [item.id, campaignLook(item)])), [campaigns]);
  const formats = useMemo<CalendarFormats & { day: Intl.DateTimeFormat; clock: Intl.DateTimeFormat }>(() => ({
    day: new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }),
    clock: new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    time: new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }),
    weekday: new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short" }),
    monthDay: new Intl.DateTimeFormat("en-US", { timeZone: zone, month: "short", day: "numeric" }),
    full: new Intl.DateTimeFormat(undefined, { timeZone: zone, dateStyle: "medium", timeStyle: "short" }),
  }), [zone]);
  const today = minute === null ? null : formats.day.format(minute * 60_000);

  // The filters: every status and campaign ticked, or only the campaign an address named.
  const [statuses, setStatuses] = useState<Set<BoardStatus>>(() => new Set(Object.keys(boardStatusLabels) as BoardStatus[]));
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(campaign ? [campaign] : campaigns.map(({ id }) => id)));
  const [open, setOpen] = useState<Open>();
  // On other days nothing that was open on these stays open.
  const shown = `${mode}/${mode === "month" ? month : week}`;
  const [last, setLast] = useState(shown);
  if (last !== shown) {
    setLast(shown);
    setOpen(undefined);
  }
  const close = useCallback(() => setOpen(undefined), []);
  const show = (next: Open) => setOpen((now) => now?.kind === next.kind && now.key === next.key ? undefined : next);
  const showCard = (item: CalendarPublication) => show({ kind: "card", key: keyOf(item) });

  const { weeks } = useMemo(() => monthGrid(month), [month]);
  const days = useMemo(() => mode === "month" ? weeks.flat() : weekGrid(week).days, [mode, week, weeks]);
  const weekDays = useMemo(() => weekGrid(week).days.map((day) => ({ day, name: dayName(day), long: longDay(day) })), [week]);
  const items = useMemo(() => [...calendar.publications, ...calendar.planned ?? []], [calendar]);
  const placed = useMemo(() => placeCards(items, days, formats), [items, days, formats]);
  // Off the board: what waits on the owner and was meant for another day, and the oldest saved ones, with no release time.
  const loose = useMemo(() => {
    const on = new Set(placed.map(({ item }) => item));
    return calendar.publications.filter((item) => !item.at && !on.has(item));
  }, [calendar, placed]);

  const counts = useMemo(() => {
    const byStatus = new Map<BoardStatus, number>();
    const byCampaign = new Map<string, number>();
    for (const item of [...placed.map((card) => card.item), ...loose]) {
      const status = boardStatus(item);
      byStatus.set(status, (byStatus.get(status) ?? 0) + 1);
      byCampaign.set(item.campaignId, (byCampaign.get(item.campaignId) ?? 0) + 1);
    }
    return { byStatus, byCampaign };
  }, [placed, loose]);
  const listed = (Object.keys(boardStatusLabels) as BoardStatus[])
    .filter((status) => alwaysListed.includes(status) || counts.byStatus.get(status));
  const { visible, looseShown } = useMemo(() => {
    const passes = (item: CalendarPublication) =>
      statuses.has(boardStatus(item)) && (ticked.has(item.campaignId) || !looks.has(item.campaignId));
    return { visible: placed.filter(({ item }) => passes(item)), looseShown: loose.filter(passes) };
  }, [placed, loose, statuses, ticked, looks]);

  const clock = minute === null ? null : formats.clock.format(minute * 60_000).split(":").map(Number);
  const now = clock && { minutes: clock[0] * 60 + clock[1], label: `${clock[0] % 12 || 12}:${String(clock[1]).padStart(2, "0")}` };

  const opened = open?.kind === "card" ? items.find((item) => keyOf(item) === open.key) : undefined;
  const slots = open?.kind === "slot" ? daySlots(visible.filter(({ day, minutes }) => `${day}/${minutes}` === open.key))
    : open?.kind === "day" ? daySlots(visible.filter(({ day }) => day === open.key)) : [];
  const listedCards = slots.flatMap(({ cards }) => cards);
  const lit = opened || slots.length ? open?.key : undefined;

  // Where the switch leads: the week of the month shown, and the month most of the week is in.
  const utcToday = today ?? weekDays[0].day;
  const toWeek = weekHref(mode === "month" ? weekOfMonth(month, utcToday) : week);
  const toMonth = monthHref(mode === "month" ? month : (today && days.includes(today) ? today : days[3]).slice(0, 7));
  const label = mode === "month" ? `${monthName(`${month}-01`)} ${month.slice(0, 4)}` : `week of ${formats.monthDay.format(new Date(`${week}T12:00:00Z`))}`;

  return <div className="cal-page" data-mode={mode}>
    <CalendarSidebar mode={mode} week={week} days={days} month={month} looks={looks} campaigns={campaigns} counts={counts} listed={listed}
      statuses={statuses} ticked={ticked} onStatuses={setStatuses} onTicked={setTicked}
      publications={calendar.publications} today={today} day={formats.day} />

    <div className="cal-main">
      <header className="cal-head">
        <div>
          <h1><OmaIcon name="railCalendar" />Calendar</h1>
          <p>Every Plan OMA will post, publish or send, on the day it goes live.</p>
        </div>
        <div className="cal-head-side">
          <nav className="cal-switch" aria-label="Show" data-mode={mode}>
            <CalendarLink href={toWeek} aria-current={mode === "week" ? "page" : undefined}>Week</CalendarLink>
            <CalendarLink href={toMonth} aria-current={mode === "month" ? "page" : undefined}>Month</CalendarLink>
          </nav>
          {ask ? <button type="button" className="cal-add" onClick={() => ask({ label: `Calendar · ${label}`,
            prefix: `About the calendar, for ${mode === "month" ? label : `the week starting ${week}`} (${zone}): `, text: "Add " })}>
            <OmaIcon name="plus" />Add Event</button>
            : <Link className="cal-add" href="/home"><OmaIcon name="plus" />Add Event</Link>}
        </div>
      </header>
      {error && <p role="alert" className="ds-problem">{error}</p>}
      {calendar.truncated && <p className="cal-note">{mode === "month" ? "Only the first 500 publications of the month are shown. Open a week to see all of its own."
        : "Only the first 500 publications are shown. Untick some campaigns to see the rest."}</p>}
      {calendar.unavailableCampaigns.length > 0 && <p className="cal-note">
        Couldn’t read publications for {calendar.unavailableCampaigns.join(", ")}.</p>}
      {calendar.skipped > 0 && <p className="cal-note">
        {calendar.skipped} publication{calendar.skipped === 1 ? "" : "s"} couldn’t be read and {calendar.skipped === 1 ? "isn’t" : "aren’t"} shown.</p>}
      {step && <OpenStepNote step={step}>Your posts and emails will show here on the day they go out.</OpenStepNote>}

      <section className="cal-board" key={shown} aria-label={mode === "month" ? label : `Week of ${label.slice(8)}`}>
        {mode === "month"
          ? <MonthBoard month={month} weeks={weeks} cards={visible} looks={looks} time={formats.time} today={today} open={lit} longDay={longDay}
            onCard={showCard} onDay={(day) => show({ kind: "day", key: day })} />
          : <WeekBoard days={weekDays} cards={visible} looks={looks} time={formats.time} today={today} now={now} open={lit}
            zone={{ name: zone, label: zoneLabel(zone, new Date(`${week}T12:00:00Z`)) }}
            onCard={showCard} onSlot={(slot) => show({ kind: "slot", key: slot.key })} />}
      </section>

      {looseShown.length > 0 && <section className="cal-loose" aria-labelledby="cal-loose-title">
        <h2 id="cal-loose-title">No time on the board <b>{looseShown.length}</b></h2>
        <p>Blocked deliveries wait for you: try one again now or at a time you pick, or drop it. Ones saved before every
          publication needed a release time go out as soon as they are approved, unless you give them a time.</p>
        <ul>
          {looseShown.map((item) => <li key={keyOf(item)}>
            <CalendarCard item={item} look={looks.get(item.campaignId)} time={formats.time} open={opened === item}
              onOpen={() => showCard(item)} />
          </li>)}
        </ul>
      </section>}
    </div>
    {open && opened && <CalendarPopover key={open.key} item={opened} look={looks.get(opened.campaignId)} zone={zone} formats={formats}
      anchor={open.key} onClose={close} />}
    {open && slots.length > 0 && <CalendarPanel key={open.key} looks={looks} zone={zone} formats={formats} anchor={open.key} slots={slots}
      title={open.kind === "day" ? longDay(open.key) : `${longDay(slots[0].cards[0].day)} · ${formats.time.format(slots[0].cards[0].at)}`}
      line={open.kind === "day" ? dayLine(listedCards) : togetherLine(listedCards)} timed={open.kind === "day"}
      week={open.kind === "day" ? weekHref(weekParam(undefined, undefined, open.key)) : undefined} onClose={close} />}
  </div>;
}
