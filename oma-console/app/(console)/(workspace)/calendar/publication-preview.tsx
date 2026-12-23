/**
 * What a post says and shows, in the calendar's opened card: who posts it, its words, and its pictures as a row of slides
 * to swipe. The calendar only counts a post's media, so the pictures are read when its card opens.
 */

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { approvalPath } from "@/lib/console-links";
import { documentPost } from "@/lib/document-pages";
import type { CalendarPublication } from "@/lib/server/agent-publications";
import { cardTile, destinationLabel, platformName, type CampaignLook } from "./calendar-board";

type Media = { assetId: string; kind: string; url: string; alt: string; role?: string; title?: string };
/** `undefined` while they are being read, `null` when they couldn't be. */
type Slides = Media[] | null | undefined;

/** A slide and the gap after it. */
const step = 120;
/** With more slides than this, the dots become a count. */
const dots = 8;

/** A post's pictures and films in order: a LinkedIn document's pages, or what the post carries, without its cover. */
export function slidesOf(platform: string, media: Media[]) {
  const file = documentPost(platform, media);
  if (file) return file.shown;
  return media.filter(({ kind, url, role }) => url && (kind === "image" || kind === "video") && role !== "cover");
}

export function useSlides({ campaignId, id, platform, mediaCount }: CalendarPublication): Slides {
  const [slides, setSlides] = useState<Slides>();
  useEffect(() => {
    if (!mediaCount) return;
    const stop = new AbortController();
    fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/publications/${encodeURIComponent(id)}`, { cache: "no-store", signal: stop.signal })
      .then(async (response) => {
        const { media } = await response.json() as { media?: Media[] };
        setSlides(response.ok && media ? slidesOf(platform, media) : null);
      })
      .catch(() => { if (!stop.signal.aborted) setSlides(null); });
    return () => stop.abort();
  }, [campaignId, id, platform, mediaCount]);
  return mediaCount ? slides : [];
}

const carousels = new Set(["instagram", "linkedin"]);
/** "LinkedIn carousel" for several slides on a network that swipes them, else where it goes. */
export const placeLabel = (item: CalendarPublication, slides: Slides) =>
  item.kind === "post" && slides && slides.length > 1 && carousels.has(item.platform)
    ? `${platformName(item.platform)} carousel` : destinationLabel(item);
/** "5 slides", "1 picture", "1 video", or nothing for words alone. */
export function slidesLabel(slides: Slides) {
  if (!slides?.length) return "";
  if (slides.length > 1) return `${slides.length} slides`;
  return slides[0].kind === "video" ? "1 video" : "1 picture";
}

export function PublicationPreview({ item, look, when, slides }: {
  item: CalendarPublication; look?: CampaignLook;
  /** "Mon 8:00 AM" */
  when: string; slides: Slides;
}) {
  const row = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const by = item.account || item.campaignName;
  const several = slides && slides.length > 1;
  return <div className="cal-peek">
    <div className="cal-peek-by">
      <span aria-hidden="true">{(by || "O").replace(/^@/, "")[0]?.toUpperCase()}</span>
      <span><strong>{by}</strong><small>{[item.platform ? platformName(item.platform) : destinationLabel(item), when].filter(Boolean).join(" · ")}</small></span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a platform tile from public/ */}
      <img src={cardTile(item, look)} alt="" width={14} height={14} />
    </div>
    <p>{item.excerpt}{item.excerpt.length >= 280 && "…"}</p>
    {slides === undefined && <div className="cal-slides" aria-hidden="true">
      {Array.from({ length: Math.min(item.mediaCount, 3) }, (_, index) => <span key={index} className="cal-slide" data-waiting="" />)}
    </div>}
    {slides === null && <small>{item.mediaCount} media file{item.mediaCount === 1 ? "" : "s"}</small>}
    {slides && slides.length > 0 && <ul ref={row} className="cal-slides" data-one={!several || undefined} tabIndex={several ? 0 : undefined}
      aria-label={slidesLabel(slides)} onScroll={() => {
        const box = row.current;
        if (!box || !several) return;
        // The last slide never reaches the left edge, so the end of the row counts as it.
        const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 2;
        setAt(end ? slides.length - 1 : Math.min(slides.length - 1, Math.round(box.scrollLeft / step)));
      }}>
      {slides.map((slide, index) => <li key={slide.assetId || index} className="cal-slide">
        {slide.kind === "video" ? <video src={slide.url} muted playsInline preload="metadata" controls={!several} aria-label={slide.alt || "Video"} />
          // eslint-disable-next-line @next/next/no-img-element -- the post's own picture, from wherever it is kept
          : <img src={slide.url} alt={slide.alt || `Slide ${index + 1}`} loading="lazy" />}
      </li>)}
    </ul>}
    <div className="cal-peek-foot">
      {several && (slides.length > dots ? <small>{at + 1} of {slides.length}</small>
        : <span className="cal-slide-dots" aria-hidden="true">{slides.map((slide, index) => <i key={slide.assetId || index} data-on={index === at || undefined} />)}</span>)}
      <Link href={approvalPath(item.campaignId, item.id)}>Open full preview ↗</Link>
    </div>
  </div>;
}
