/** Times in the reader's own time zone; the server renders UTC, so these fill in after hydration. */
"use client";

import { useSyncExternalStore } from "react";

import { useNow } from "@/components/use-now";

const format = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const utc = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" });
const subscribe = () => () => {};

export function LocalTime({ at }: { at: number }) {
  const date = new Date(at * 1000);
  const text = useSyncExternalStore(subscribe, () => format.format(date), () => `${utc.format(date)} UTC`);
  return <time dateTime={date.toISOString()}>{text}</time>;
}

const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const utcDay = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

/** A day, such as "Dec 10", in the reader's own time zone; the server renders the UTC day. */
export function LocalDate({ at }: { at: number }) {
  const date = new Date(at * 1000);
  const text = useSyncExternalStore(subscribe, () => day.format(date), () => utcDay.format(date));
  return <time dateTime={date.toISOString()}>{text}</time>;
}

/**
 * A time in words that depend on the reader's clock, such as "Tomorrow 9:00 AM": `words` gets the time and the
 * reader's now. The server and the first render in the browser show the UTC date and time, so both agree; the
 * words follow once the browser knows its own time zone, and keep up as the day turns.
 */
export function LocalWhen({ at, words }: { at: Date; words: (at: Date, now: Date) => string }) {
  const now = useNow();
  return <time dateTime={at.toISOString()}>{now === null ? `${utc.format(at)} UTC` : words(at, new Date(now))}</time>;
}
