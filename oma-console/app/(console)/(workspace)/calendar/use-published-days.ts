/**
 * The days something went live, for the green dots on the small calendar. The page reads only the days it shows, since one
 * read holds 500 publications at most and what waits on the owner comes last in it: the small calendar's month, and the
 * year's others for the month view's picker, are read here, when they are looked at.
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { CalendarPublication } from "@/lib/server/agent-publications";
import { monthGrid } from "./calendar-range";

/** When things went live in a month that is over, kept for the visit. One that couldn't be read is asked for again next time. */
const asked = new Map<string, Promise<number[]>>();
function publishedIn(month: string, over: boolean) {
  const kept = asked.get(month);
  if (kept) return kept;
  const { start, end } = monthGrid(month);
  const times = fetch("/api/workspace/calendar?" + new URLSearchParams({ start, end, only: "published" }), { cache: "no-store" })
    .then(async (response) => {
      const { published } = await response.json() as { published?: number[] };
      if (!response.ok || !published) throw new Error("Couldn’t read the month.");
      return published;
    });
  if (over) {
    asked.set(month, times);
    times.catch(() => asked.delete(month));
  }
  return times;
}

/** `months` are the ones on show, `own` the one the page read whole, `day` writes an instant as its day in the reader's zone. */
export function usePublishedDays({ months, own, today, publications, day }: {
  months: string[]; own?: string; today: string | null; publications: CalendarPublication[]; day: Intl.DateTimeFormat;
}) {
  const [more, setMore] = useState<Record<string, number[]>>({});
  // Nothing has gone live in a month that hasn't come yet. Until the browser says what day it is, nothing is asked for.
  const missing = months.filter((month) => month !== own && !more[month] && today && month <= today.slice(0, 7)).join(" ");
  const present = today?.slice(0, 7) ?? "";
  // Each month is asked for once, however the others come in.
  const asking = useRef(new Set<string>());
  useEffect(() => {
    for (const month of missing ? missing.split(" ") : []) {
      if (asking.current.has(month)) continue;
      asking.current.add(month);
      // Without them the month simply has no dots.
      publishedIn(month, month < present).then((times) => setMore((last) => ({ ...last, [month]: times })), () => undefined);
    }
  }, [missing, present]);
  return useMemo(() => new Set([
    ...publications.flatMap(({ basis, at }) => basis === "published" && at ? [new Date(at)] : []),
    ...Object.values(more).flat().map((time) => new Date(time)),
  ].map((time) => day.format(time))), [publications, more, day]);
}
