/**
 * Seven days beside each other, each in three parts: morning, afternoon and evening. A day's cards sit in time order, so
 * a part is as tall as its busiest day and nothing overlaps. Posts that share a minute are one stack: it fans out under
 * the pointer and opens the panel that lists them.
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { OmaIcon } from "@/components/oma-icons";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import {
  dayPart, dayParts, daySlots, dayTag, partLabel, smallHours, type CampaignLook, type DayPart, type Placed, type Slot,
} from "./calendar-board";
import { CalendarCard, CardEdge, CardLine, keyOf } from "./calendar-card";

/** The column of the parts' names, and how many of a stack's cards it fans out before it only counts them. */
const [gutter, fanned] = [64, 6];

type WeekDay = { day: string; name: string; long: string };
type Props = {
  days: WeekDay[]; cards: Placed[]; looks: Map<string, CampaignLook>; time: Intl.DateTimeFormat; zone: { name: string; label: string };
  today: string | null;
  /** The minute of today it is now, and how the line's label writes it. */
  now: { minutes: number; label: string } | null;
  /** The card or the stack that is open. */
  open?: string;
  onCard: (item: CalendarPublication) => void;
  onSlot: (slot: Slot) => void;
};

function Stack({ slot, looks, at, open, onOpen }: {
  slot: Slot; looks: Map<string, CampaignLook>; at: string; open: boolean; onOpen: () => void;
}) {
  const shown = slot.cards.slice(0, fanned);
  const rest = slot.cards.length - shown.length;
  return <button type="button" className="cal-stack" data-cal-card={slot.key} data-open={open || undefined} aria-haspopup="dialog" aria-expanded={open}
    aria-label={`${slot.cards.length} posts at ${at}`} onClick={onOpen}
    style={{ "--cards": shown.length, "--behind": Math.min(shown.length - 1, 2), "--rest": rest ? 1 : 0 } as CSSProperties}>
    {shown.map(({ item, status }, index) => <span key={keyOf(item)} className="cal-card" data-status={status} data-short=""
      style={{ "--index": index, "--depth": Math.min(index, 2) } as CSSProperties}>
      <CardEdge /><CardLine item={item} look={looks.get(item.campaignId)} />
    </span>)}
    {rest > 0 && <span className="cal-stack-rest">+{rest} more</span>}
  </button>;
}

function NowLine({ label, first }: { label: string; first: boolean }) {
  return <div className="cal-now" data-first={first || undefined} role="img" aria-label={`Now, ${label}`}>
    <i aria-hidden="true" /><span aria-hidden="true">{label}</span>
  </div>;
}

export function WeekBoard({ days, cards, looks, time, zone, today, now, open, onCard, onSlot }: Props) {
  const slots = useMemo(() => new Map(days.map(({ day }) => [day, daySlots(cards.filter((card) => card.day === day))])), [days, cards]);
  const tags = days.map(({ day }) => dayTag(cards.filter((card) => card.day === day)));
  const early = cards.some(({ minutes }) => smallHours(minutes));
  const todayAt = days.findIndex(({ day }) => day === today);

  // Beside the open chat and on a phone the columns keep their width and the board scrolls sideways: a pill names the
  // days out of sight ("Sat – Sun") and brings them in. It starts with today in sight.
  const scroller = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<{ left?: string; right?: string }>({});
  const measure = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const column = (box.scrollWidth - gutter) / 7;
    const middles = days.map((_, index) => gutter + (index + 0.5) * column);
    const named = (indexes: number[]) => indexes.length === 0 ? undefined
      : indexes.length === 1 ? days[indexes[0]].name : `${days[indexes[0]].name} – ${days[indexes.at(-1)!].name}`;
    const left = named(middles.flatMap((middle, index) => middle < box.scrollLeft ? [index] : []));
    const right = named(middles.flatMap((middle, index) => middle > box.scrollLeft + box.clientWidth ? [index] : []));
    setHidden((last) => last.left === left && last.right === right ? last : { left, right });
  }, [days]);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [measure]);
  useEffect(() => {
    const box = scroller.current;
    if (!box || todayAt < 0) return;
    const column = (box.scrollWidth - gutter) / 7;
    if (gutter + (todayAt + 1) * column > box.clientWidth) box.scrollLeft = gutter + todayAt * column - 8;
  }, [todayAt]);

  const slotCards = (slot: Slot) => {
    const [{ item, at: instant }] = slot.cards;
    const at = time.format(instant);
    return <div key={slot.key} className="cal-slot">
      <span className="cal-time">{at}{slot.cards.length > 1 && <small> · {slot.cards.length} posts</small>}</span>
      {slot.cards.length > 1
        ? <Stack slot={slot} looks={looks} at={at} open={open === slot.key} onOpen={() => onSlot(slot)} />
        : <CalendarCard item={item} look={looks.get(item.campaignId)} time={time} open={open === keyOf(item)}
          onOpen={() => onCard(item)} />}
    </div>;
  };
  const cell = (part: DayPart, { day, long }: WeekDay, column: number) => {
    const here = slots.get(day)!.filter(({ minutes }) => dayPart(minutes) === part);
    const line = now && column === todayAt && dayPart(now.minutes) === part ? now : null;
    return <div key={day} className="cal-cell" data-cal-cell={10} role={here.length ? "group" : undefined} aria-label={here.length ? long : undefined}>
      {here.filter(({ minutes }) => !line || minutes <= line.minutes).map(slotCards)}
      {line && <NowLine label={line.label} first={column === 0} />}
      {line && here.filter(({ minutes }) => minutes > line.minutes).map(slotCards)}
    </div>;
  };

  return <>
    <div className="cal-board-scroll" ref={scroller} onScroll={measure} data-hidden-left={hidden.left ? "" : undefined}
      data-hidden-right={hidden.right ? "" : undefined}>
      <div className="cal-week">
        <div className="cal-week-back" aria-hidden="true">
          <span />
          {days.map(({ day }, column) => <span key={day} data-today={column === todayAt || undefined}
            data-planning={(column !== todayAt && tags[column] === "planning") || undefined} />)}
        </div>
        <div className="cal-week-head">
          <span className="cal-zone" title={zone.name}>{zone.label}</span>
          {days.map(({ day, name }, column) => <div key={day} className="cal-day" data-today={column === todayAt || undefined}>
            <span>{name.toUpperCase()}</span>
            <strong>{Number(day.slice(8))}</strong>
            {tags[column] === "ready" && <span className="cal-day-tag" data-tag="ready"><i aria-hidden="true" />Ready</span>}
            {tags[column] === "planning" && <span className="cal-day-tag" data-tag="planning">
              {/* eslint-disable-next-line @next/next/no-img-element -- the planning dot is a small picture from public/ */}
              <img src="/design-system/calendar/planning-dot.webp" alt="" width={8} height={8} />Planning</span>}
          </div>)}
        </div>
        {dayParts.map((part) => {
          const { name, from, to } = partLabel(part, early);
          return <div key={part} className="cal-part" data-part={part}>
            <div className="cal-part-name"><strong>{name}</strong><span>{from}<br />{to}</span></div>
            {days.map((day, column) => cell(part, day, column))}
            {!cards.some(({ minutes }) => dayPart(minutes) === part) && <p className="cal-part-empty">Nothing planned</p>}
          </div>;
        })}
      </div>
    </div>
    {hidden.left && <button type="button" className="cal-more-days" data-side="left"
      onClick={() => scroller.current?.scrollTo({ left: 0, behavior: "smooth" })}><OmaIcon name="chevL" />{hidden.left}</button>}
    {hidden.right && <button type="button" className="cal-more-days" data-side="right"
      onClick={() => scroller.current?.scrollTo({ left: scroller.current.scrollWidth, behavior: "smooth" })}>
      {hidden.right}<OmaIcon name="chevR" /></button>}
  </>;
}
