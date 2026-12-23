/** Shows every campaign's saved publications on a week or a month of the calendar, by when each goes (or went) live. */

import { Suspense } from "react";
import { CalendarSkeleton } from "@/components/page-skeletons";

import { requireUser } from "@/lib/dal";
import { loadPublicationCalendar, type PublicationCalendar } from "@/lib/server/agent-publications";
import { loadAgentWorkspace, WorkspaceRequestError } from "@/lib/server/agent-workspace";
import { readOpenStep } from "@/lib/server/first-session";

import { CalendarView } from "./calendar-view";
import { modeParam, monthGrid, monthParam, weekGrid, weekParam } from "./calendar-range";
import "./calendar.css";

export const metadata = { title: "Calendar" };
type Props = { searchParams: Promise<{ [name in "view" | "week" | "month" | "campaign"]?: string | string[] }> };
const one = (value: string | string[] | undefined) => typeof value === "string" ? value : undefined;

/** What to show and the range to read for it. Today is UTC's here; the view marks the reader's own day. */
function shownBy(query: Awaited<Props["searchParams"]>) {
  const now = new Date();
  const month = monthParam(one(query.month), now);
  const week = weekParam(one(query.week), one(query.month), now.toISOString().slice(0, 10));
  const mode = modeParam(one(query.view));
  const { start, end } = mode === "month" ? monthGrid(month) : weekGrid(week);
  return { mode, month, week, start, end };
}

async function Calendar({ searchParams }: Props) {
  const user = await requireUser();
  const query = await searchParams;
  const { mode, month, week, start, end } = shownBy(query);
  const { records } = await loadAgentWorkspace();
  const campaigns = (records?.campaigns ?? []).map(({ id, name, description }) => ({ id, name, description }));
  // An address can still name one campaign, as the month calendar's tabs did: the calendar starts with only it ticked.
  const campaign = campaigns.some(({ id }) => id === one(query.campaign)) ? one(query.campaign) : undefined;
  let calendar: PublicationCalendar = { publications: [], skipped: 0, truncated: false, unavailableCampaigns: [] };
  let error: string | undefined;
  try {
    calendar = await loadPublicationCalendar({ start, end });
  } catch (cause) {
    if (!(cause instanceof WorkspaceRequestError)) throw cause;
    error = cause.status === 404 && cause.message === "Unknown workspace request."
      ? "The publication calendar needs a newer oma-agent." : cause.message;
  }
  // Only days with nothing at all on them point back to the first session's open step, so only they read that step.
  const empty = !error && !calendar.publications.length && !calendar.planned?.length && !calendar.skipped && !calendar.unavailableCampaigns.length;
  const step = empty ? await readOpenStep(user.id) : null;
  return <CalendarView mode={mode} week={week} month={month} campaigns={campaigns} campaign={campaign} calendar={calendar} error={error}
    step={step} />;
}

export default function CalendarPage(props: Props) {
  return <Suspense fallback={<CalendarSkeleton />}><Calendar {...props} /></Suspense>;
}
