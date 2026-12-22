/** Shows every campaign's saved publications on a week of the calendar, by when each goes (or went) live. */

import { Suspense } from "react";
import { CalendarSkeleton } from "@/components/page-skeletons";

import { requireUser } from "@/lib/dal";
import { loadPublicationCalendar, type PublicationCalendar } from "@/lib/server/agent-publications";
import { loadAgentWorkspace, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { readOpenStep } from "@/lib/server/first-session";

import { CalendarView } from "./calendar-view";
import { weekGrid, weekParam } from "./calendar-range";
import "./calendar.css";

export const metadata = { title: "Calendar" };
type Props = { searchParams: Promise<{ week?: string | string[]; month?: string | string[]; campaign?: string | string[] }> };
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : undefined;

/** The week to show and the range to read for it. Today is UTC's here; the view moves to the reader's own day. */
function weekOf(week: string | undefined, month: string | undefined) {
  const shown = weekParam(week, month, new Date().toISOString().slice(0, 10));
  return { week: shown, grid: weekGrid(shown) };
}

async function Calendar({ searchParams }: Props) {
  const user = await requireUser();
  const query = await searchParams;
  const { week, grid } = weekOf(one(query.week), one(query.month));
  const { records } = await loadAgentWorkspace();
  const campaigns = (records?.campaigns ?? []).map(({ id, name, description }) => ({ id, name, description }));
  // An address can still name one campaign, as the month calendar's tabs did: the week starts with only it ticked.
  const campaign = campaigns.some(({ id }) => id === one(query.campaign)) ? one(query.campaign) : undefined;
  let calendar: PublicationCalendar = { publications: [], skipped: 0, truncated: false, unavailableCampaigns: [] };
  let error: string | undefined;
  try {
    calendar = await loadPublicationCalendar({ start: grid.start, end: grid.end });
  } catch (cause) {
    if (!(cause instanceof WorkspaceRequestError)) throw cause;
    error = cause.status === 404 && cause.message === "Unknown workspace request."
      ? "The publication calendar needs a newer oma-agent." : cause.message;
  }
  // Only a week with nothing at all in it points back to the first session's open step, so only it reads that step.
  const empty = !error && !calendar.publications.length && !calendar.planned?.length && !calendar.skipped && !calendar.unavailableCampaigns.length;
  const step = empty ? await readOpenStep(user.id) : null;
  return <CalendarView week={week} days={grid.days} campaigns={campaigns} campaign={campaign} calendar={calendar} error={error}
    step={step} />;
}

export default function CalendarPage(props: Props) {
  return <Suspense fallback={<CalendarSkeleton />}><Calendar {...props} /></Suspense>;
}
