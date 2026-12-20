/** The month a calendar shows and the dates on its grid, independent of any time zone. */

const monthPattern = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY = 86_400_000;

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

/**
 * Six Sunday-first weeks covering the month, as `YYYY-MM-DD` dates, and the range to read: one extra day either side
 * so every time zone's view of those dates is covered.
 */
export function calendarGrid(month: string) {
  const [year, index] = month.split("-").map(Number);
  const first = Date.UTC(year, index - 1, 1);
  const start = first - new Date(first).getUTCDay() * DAY;
  const days = Array.from({ length: 42 }, (_, offset) => new Date(start + offset * DAY).toISOString().slice(0, 10));
  return { days, start: new Date(start - DAY).toISOString(), end: new Date(start + 43 * DAY).toISOString() };
}

const dayPattern = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
/** The Monday on or before a `YYYY-MM-DD` day. */
function mondayOf(day: string) {
  const time = Date.parse(`${day}T00:00:00Z`);
  return isoDay(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY);
}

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

/** The seven days from a first day, and the range to read: one extra day either side for every time zone. */
export function weekGrid(week: string) {
  const start = Date.parse(`${week}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, offset) => isoDay(start + offset * DAY));
  return { days, start: new Date(start - DAY).toISOString(), end: new Date(start + 8 * DAY).toISOString() };
}

/** The mini month's Monday-first weeks for a `YYYY-MM` month: whole weeks, from the one holding the 1st. */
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
