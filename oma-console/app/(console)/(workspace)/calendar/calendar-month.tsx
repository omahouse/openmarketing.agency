/**
 * A month in whole weeks. Each day shows its first two cards and how many more it has; the day itself opens the panel
 * that lists them all.
 */

"use client";

import { useMemo } from "react";

import type { CalendarPublication } from "@/lib/server/agent-publications";
import { dayLine, daySlots, type CampaignLook, type Placed } from "./calendar-board";
import { CalendarCard, keyOf } from "./calendar-card";

const shown = 2;
const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function MonthBoard({ month, weeks, cards, looks, time, today, open, longDay, onCard, onDay }: {
  month: string; weeks: string[][]; cards: Placed[]; looks: Map<string, CampaignLook>; time: Intl.DateTimeFormat; today: string | null;
  /** The card or the day that is open. */
  open?: string;
  /** "Tue 29 March" for a `YYYY-MM-DD` day. */
  longDay: (day: string) => string;
  onCard: (item: CalendarPublication) => void;
  onDay: (day: string) => void;
}) {
  const byDay = useMemo(() => {
    const days = new Map<string, Placed[]>();
    for (const card of cards) days.set(card.day, [...days.get(card.day) ?? [], card]);
    return new Map([...days].map(([day, own]) => [day, daySlots(own).flatMap((slot) => slot.cards)]));
  }, [cards]);
  const todayName = today && weeks.some((week) => week.includes(today)) && today.startsWith(month)
    ? weeks.find((week) => week.includes(today))!.indexOf(today) : -1;

  return <div className="cal-month">
    <div className="cal-month-head" aria-hidden="true">
      {names.map((name, index) => <span key={name} data-today={index === todayName || undefined}>{name.toUpperCase()}</span>)}
    </div>
    {weeks.map((week) => <div key={week[0]} className="cal-month-week">
      {week.map((day) => {
        const own = byDay.get(day) ?? [];
        const rest = own.length - shown;
        const opened = open === day;
        return <div key={day} className="cal-month-day" data-cal-cell={8} data-today={day === today || undefined}
          data-outside={!day.startsWith(month) || undefined} data-planning={(own.length > 0 && own.every(({ status }) => status === "planning")) || undefined}
          data-open={opened || undefined} role={own.length ? "group" : undefined} aria-label={own.length ? longDay(day) : undefined}>
          <span className="cal-month-date">
            {own.length ? <button type="button" data-cal-card={day} aria-haspopup="dialog" aria-expanded={opened}
              aria-label={`${longDay(day)}, ${dayLine(own)}`} onClick={() => onDay(day)}>{day.slice(8)}</button>
              : <span>{day.slice(8)}</span>}
            {day === today && <small>Today</small>}
          </span>
          {own.slice(0, shown).map(({ item }) => <CalendarCard key={keyOf(item)} item={item} look={looks.get(item.campaignId)} time={time} short
            open={open === keyOf(item)} onOpen={() => onCard(item)} />)}
          {rest > 0 && <button type="button" className="cal-month-more" data-cal-card="" aria-label={`${rest} more on ${longDay(day)}`}
            onClick={() => onDay(day)}>+{rest}<span> more</span></button>}
        </div>;
      })}
    </div>)}
  </div>;
}
