/** The days a calendar shows, a week's seven or a whole month's, and the range to read for them, independent of any time zone. */

const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = 86_400_000;

/** Seven days from a picked one, or a whole month (`?view=month`). */
export type CalendarMode = "week" | "month";
export const modeParam = (view: string | undefined): CalendarMode => view === "month" ? "month" : "week";

/** `YYYY-MM` from the query, or the month of `now` in UTC. */
export function monthParam(value: string | undefined, now: Date) {
  if (value && monthPattern.test(value)) return value;
  return now.toISOString().slice(0, 7);
}

/** The month before or after, as `YYYY-MM`. */
export function shiftMonth(month: string, by: number) {
  const [year, index] = month.split("-").map(Number);
  return new Date(Date.UTC(year, index - 1 + by, 1)).toISOString().slice(0, 7);
}

const dayPattern = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
/** The Monday on or before a `YYYY-MM-DD` day. */
function mondayOf(day: string) {
  const time = Date.parse(`${day}T00:00:00Z`);
  return isoDay(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY);
}

/** What to read for a run of days: one extra day either side, so every time zone's view of them is covered. */
const rangeOf = (first: string, last: string) => ({
  start: new Date(Date.parse(`${first}T00:00:00Z`) - DAY).toISOString(),
  end: new Date(Date.parse(`${last}T00:00:00Z`) + 2 * DAY).toISOString(),
});

/**
 * The first of the seven days a calendar shows: `?week=` itself, so picking the 15th shows the 15th to the 21st, else
 * the 1st of `?month=`, else the Monday of `today`'s week (the reader's own day when the browser said it, else UTC's).
 */
export function weekParam(week: string | undefined, month: string | undefined, today: string) {
  // A day the calendar doesn't have, such as Feb 31, would roll over into March: it falls back to today's week.
  if (week && dayPattern.test(week) && isoDay(Date.parse(`${week}T00:00:00Z`)) === week) return week;
  if (month && monthPattern.test(month)) return `${month}-01`;
  return mondayOf(today);
}

/** The seven days before or after, as their first day. */
export function shiftWeek(week: string, by: number) {
  return isoDay(Date.parse(`${week}T00:00:00Z`) + by * 7 * DAY);
}

/** The seven days from a first day, and the range to read for them. */
export function weekGrid(week: string) {
  const start = Date.parse(`${week}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, offset) => isoDay(start + offset * DAY));
  return { days, ...rangeOf(days[0], days[6]) };
}

/** A month's Monday-first weeks: whole weeks, from the one holding the 1st to the one holding its last day. */
export function miniMonth(month: string) {
  const first = mondayOf(`${month}-01`);
  const [year, index] = month.split("-").map(Number);
  const last = Date.UTC(year, index, 0);
  const weeks: string[][] = [];
  for (let start = Date.parse(`${first}T00:00:00Z`); start <= last; start += 7 * DAY) {
    weeks.push(Array.from({ length: 7 }, (_, offset) => isoDay(start + offset * DAY)));
  }
  return weeks;
}

/** The month board's weeks, and the range to read for them. */
export function monthGrid(month: string) {
  const weeks = miniMonth(month);
  return { weeks, ...rangeOf(weeks[0][0], weeks.at(-1)![6]) };
}

/** The week to show when the month view turns into the week view: today's when the month holds today, else its first days. */
export const weekOfMonth = (month: string, today: string) =>
  today.startsWith(month) ? weekParam(undefined, undefined, today) : `${month}-01`;

/** The address of seven days, by the first of them, and of a month. */
export const weekHref = (day: string) => "/calendar?" + new URLSearchParams({ week: day });
export const monthHref = (month: string) => "/calendar?" + new URLSearchParams({ view: "month", month });

const written = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
  return (day: string) => format.format(Date.parse(`${day}T12:00:00Z`));
};
/** "Mon" and "March" for a `YYYY-MM-DD` day. */
export const dayName = written({ weekday: "short" });
export const monthName = written({ month: "long" });
/** "Mon 7 March" */
export const longDay = (day: string) => `${dayName(day)} ${Number(day.slice(8))} ${monthName(day)}`;
