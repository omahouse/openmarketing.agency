/**
 * A post's pictures and videos under it on its edit page: a strip to pick from, a tile that adds one, and for the one
 * picked the buttons that replace it, move it, take it out, change its cover or hand it to OMA.
 */

"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Play, Plus } from "lucide-react";

import { coverOf, kindsLine, mediaNoun, ownMedia, type MediaKind, type PostMedia } from "@/lib/post-media";

/** One file, small and still: a picture, a video's first moment, or a page for a document. */
export function MediaThumb({ kind, url, alt = "" }: { kind: MediaKind; url: string; alt?: string }) {
  if (kind === "document" || !url) return <FileText size={24} strokeWidth={1.5} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (kind === "image") return <img src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" />;
  return <><video src={`${url}#t=0.5`} muted playsInline preload="metadata" aria-label={alt || "Video"} />
    <i className="de-play" aria-hidden="true"><Play size={12} fill="currentColor" /></i></>;
}

export function MediaStrip({ media, slides, slide, picking, pick, room, cover, onAdd, onReplace, onRemove, onMove, onCover, onAsk }: {
  media: PostMedia[];
  /** What the post shows one by one: its own pictures and videos, or its document's pages. */
  slides: PostMedia[];
  slide: number; picking: boolean; pick: (index: number) => void;
  /** The kinds one more item may be; none when the post is full. */
  room: MediaKind[];
  /** The platform shows a picture before the post's one video plays. */
  cover: boolean;
  /** Without these the strip only picks: the post can't be changed any more. */
  onAdd?: () => void; onReplace?: (item: PostMedia) => void; onRemove?: (item: PostMedia) => void;
  onMove?: (item: PostMedia, by: -1 | 1) => void; onCover?: (change: "pick" | "remove") => void; onAsk?: (index: number) => void;
}) {
  const keys = slides.map(({ assetId }) => assetId);
  // A picture that arrives grows into its place; the ones already there stay still.
  const [known] = useState(() => new Set(keys));
  const own = ownMedia(media);
  const at = Math.min(slide, Math.max(0, slides.length - 1));
  // The pages of a document aren't changed one by one: the document is.
  const item = own.find(({ assetId }) => assetId === keys[at]) ?? own.find(({ kind }) => kind === "document") ?? own[0];
  const add = onAdd && room.length > 0;
  if (!own.length) {
    return add ? <button type="button" className="de-add de-add-media" onClick={onAdd}><Plus size={14} aria-hidden="true" />Add {kindsLine(room)}</button> : null;
  }
  const place = own.indexOf(item);
  const noun = mediaNoun(item.kind);
  const covered = coverOf(media);
  return <div className="de-media">
    {(slides.length > 1 || add) && <div className="de-strip" role="radiogroup" aria-label={slides.length > 1 ? "Slides" : "Pictures"} data-picking={picking || undefined}>
      {slides.map((picture, index) => <button key={keys[index]} type="button" role="radio" aria-checked={at === index}
        className="de-tile" data-new={known.has(keys[index]) ? undefined : ""} aria-label={`Slide ${index + 1}`} onClick={() => pick(index)}>
        <span className="de-thumb"><MediaThumb {...picture} /></span><span className="de-num">{index + 1}</span>
      </button>)}
      {!slides.length && <span className="de-tile"><span className="de-thumb"><FileText size={22} strokeWidth={1.5} aria-hidden="true" /></span>
        <span className="de-num">{item.title || noun}</span></span>}
      {add && <button type="button" className="de-tile de-tile-add" onClick={onAdd} aria-label={`Add ${kindsLine(room)}`}>
        <span className="de-thumb"><Plus size={18} strokeWidth={1.6} aria-hidden="true" /></span><span className="de-num">Add</span></button>}
    </div>}
    {onReplace && <div className="de-media-acts" role="group" aria-label={own.length > 1 ? `Change ${noun} ${place + 1}` : `Change the ${noun}`}>
      {own.length > 1 && <span>{noun[0].toUpperCase() + noun.slice(1)} {place + 1}</span>}
      <button type="button" onClick={() => onReplace(item)}>Replace {noun}</button>
      {cover && item.kind === "video" && own.length === 1 && <>
        <button type="button" onClick={() => onCover?.("pick")}>{covered ? "Change cover" : "Add a cover"}</button>
        {covered && <button type="button" onClick={() => onCover?.("remove")}>Remove cover</button>}
      </>}
      {own.length > 1 && <>
        <button type="button" data-icon="" aria-label="Move earlier" title="Move earlier" disabled={place === 0} onClick={() => onMove?.(item, -1)}>
          <ChevronLeft size={16} aria-hidden="true" /></button>
        <button type="button" data-icon="" aria-label="Move later" title="Move later" disabled={place === own.length - 1} onClick={() => onMove?.(item, 1)}>
          <ChevronRight size={16} aria-hidden="true" /></button>
      </>}
      <button type="button" onClick={() => onRemove?.(item)}>Remove</button>
      {onAsk && <button type="button" onClick={() => onAsk(at)}>Edit with OMA</button>}
    </div>}
  </div>;
}
