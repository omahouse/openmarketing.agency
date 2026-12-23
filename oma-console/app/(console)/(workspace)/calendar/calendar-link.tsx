/**
 * A link to other days of the calendar. While they are being read it marks itself, so the Week and Month switch moves
 * and the board dims at once (calendar.css).
 */

"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";

function Going() {
  return useLinkStatus().pending ? <i data-going="" hidden /> : null;
}

export function CalendarLink({ children, ...link }: ComponentProps<typeof Link>) {
  return <Link {...link}>{children}<Going /></Link>;
}
