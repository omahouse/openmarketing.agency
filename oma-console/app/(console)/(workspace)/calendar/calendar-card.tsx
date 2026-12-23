/**
 * A publication's card on the calendar: a dot in its campaign's colour, the tile of where it goes and what it is called,
 * inside an edge drawn for its status. The week and month boards, the stack of posts that share a time and the panel all
 * draw this one card.
 */

"use client";

import { OmaIcon } from "@/components/oma-icons";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import {
  boardStatus, boardStatusLabels, boardTime, cardTile, cardTitle, destinationLabel, headline, type CampaignLook,
} from "./calendar-board";

export const keyOf = (item: Pick<CalendarPublication, "campaignId" | "id">) => `${item.campaignId}/${item.id}`;

/** The edge in its status's colour, drawn so its dashes are the design's 4 and 3, which a CSS border can't set. */
export function CardEdge() {
  return <svg className="cal-edge" aria-hidden="true"><rect width="100%" height="100%" rx="11.25" /></svg>;
}

/** The dot, the tile and the name. */
export function CardLine({ item, look }: { item: CalendarPublication; look?: CampaignLook }) {
  return <span className="cal-card-line">
    <i className="cal-tint" data-tint={look?.tone} aria-hidden="true" />
    {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
    <img src={cardTile(item, look)} alt="" width={16} height={16} />
    <strong>{cardTitle(item, look)}</strong>
  </span>;
}

/** What a card says to someone who can't see it: its name, its status, when it goes and its campaign. */
export function cardLabel(item: CalendarPublication, time: Intl.DateTimeFormat) {
  const status = boardStatus(item);
  const name = status === "planning" ? [destinationLabel(item), item.title].filter(Boolean).join(": ") : headline(item);
  const at = boardTime(item);
  return [name, boardStatusLabels[status], at && time.format(new Date(at)), item.campaignName].filter(Boolean).join(" · ");
}

export function CalendarCard({ item, look, time, open, short, onOpen }: {
  item: CalendarPublication; look?: CampaignLook; time: Intl.DateTimeFormat; open: boolean;
  /** One line with only its name, as the month draws it. */
  short?: boolean;
  onOpen: () => void;
}) {
  const status = boardStatus(item);
  return <button type="button" className="cal-card" data-status={status} data-short={short || undefined} data-open={open || undefined}
    aria-expanded={open} aria-haspopup="dialog" aria-label={cardLabel(item, time)}
    data-cal-card={keyOf(item)} onClick={onOpen}>
    <CardEdge />
    <CardLine item={item} look={look} />
    {!short && status === "published" && <span className="cal-card-state"><OmaIcon name="checkCircle" />Published</span>}
    {!short && status === "blocker" && <span className="cal-card-state">Blocked</span>}
  </button>;
}
