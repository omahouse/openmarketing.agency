/**
 * The panel beside the board: every post that goes out in the same minute, or a day of the month with all it holds. A
 * card in it opens in place, where it was, and folds back the same way; the others stay as they are around it.
 */

"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";

import { OmaIcon } from "@/components/oma-icons";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import { useBeside, useDismiss } from "./calendar-beside";
import { boardStatus, type CampaignLook, type Slot } from "./calendar-board";
import { CardEdge, cardLabel, CardLine, keyOf } from "./calendar-card";
import { PublicationDetails, type CalendarFormats } from "./calendar-popover";

function PanelCard({ item, look, zone, formats, open, onToggle, onClose }: {
  item: CalendarPublication; look?: CampaignLook; zone: string; formats: CalendarFormats; open: boolean; onToggle: () => void; onClose: () => void;
}) {
  const titleId = useId();
  // Once opened its details stay in the page, out of reach while folded, so folding can run its motion to the end.
  const [seen, setSeen] = useState(open);
  if (open && !seen) setSeen(true);
  return <li className="cal-row" data-status={boardStatus(item)} data-open={open || undefined}
    // Grown past the panel's end, it is brought back into view.
    onTransitionEnd={({ target, currentTarget, propertyName }) => {
      if (open && target === currentTarget && propertyName === "grid-template-rows") currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }}>
    <CardEdge />
    <div className="cal-row-line">
      <button type="button" aria-expanded={open} aria-label={cardLabel(item, formats.time)} tabIndex={open ? -1 : undefined} onClick={onToggle}>
        <CardLine item={item} look={look} />
      </button>
    </div>
    <div className="cal-row-more" inert={!open} role={open ? "group" : undefined} aria-labelledby={open ? titleId : undefined}>
      <div>{seen && <div className="cal-pop-body">
        <PublicationDetails item={item} look={look} zone={zone} formats={formats} titleId={titleId} onClose={onClose} onFold={onToggle} />
      </div>}</div>
    </div>
  </li>;
}

export function CalendarPanel({ title, line, slots, timed, looks, zone, formats, anchor, week, onClose }: {
  /** "Mon 7 March · 8:00 AM", or the day alone. */
  title: string;
  /** "3 posts go out together", "4 plans · all being planned" */
  line: string;
  slots: Slot[];
  /** Names each time, for a whole day. */
  timed?: boolean;
  looks: Map<string, CampaignLook>; zone: string; formats: CalendarFormats;
  /** What the board names the stack or the day it opened from. */
  anchor: string | null;
  /** Where the day shows in its week. */
  week?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [open, setOpen] = useState<string>();
  useBeside(ref, anchor, 111);
  useDismiss(ref, onClose);
  const opened = slots.some(({ cards }) => cards.some(({ item }) => keyOf(item) === open));
  return <div ref={ref} className="cal-float cal-panel" role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}
    data-opened={opened || undefined}>
    <span className="cal-pointer" aria-hidden="true" />
    <header>
      <div><h2 id={titleId}>{title}</h2><p>{line}</p></div>
      <button type="button" className="cal-icon-btn" aria-label="Close" onClick={onClose}><OmaIcon name="close16" /></button>
    </header>
    <div className="cal-panel-list" data-timed={timed || undefined}>
      {slots.map(({ key, cards }) => <section key={key}>
        {timed && <h3 className="cal-time">{formats.time.format(cards[0].at)}</h3>}
        <ul>{cards.map(({ item }) => <PanelCard key={keyOf(item)} item={item} look={looks.get(item.campaignId)} zone={zone} formats={formats}
          open={open === keyOf(item)} onToggle={() => setOpen((last) => last === keyOf(item) ? undefined : keyOf(item))} onClose={onClose} />)}</ul>
      </section>)}
    </div>
    {week && <Link className="cal-panel-week" href={week}>Open in week view<OmaIcon name="arrowRight" /></Link>}
  </div>;
}
