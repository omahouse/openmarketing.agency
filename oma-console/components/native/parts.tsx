/**
 * The pieces every platform's look is built from: rich text coloured the platform's way, faces, media, folded copy,
 * and the words of a draft, which the draft editor lets the reviewer click and change in place.
 */

"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { useNow } from "@/components/use-now";
import { feedCrops, feedFrame, feedLayout, feedShows, frameBounds, linkedinCollage, pairCollage } from "@/lib/picture-frame";
import { platformName } from "@/lib/publication-labels";
import type { CampaignPublication } from "@/lib/server/agent-publications";

export type Item = CampaignPublication;
export type Target = NonNullable<Item["target"]>;
export type Stats = Target["stats"];
/** A post or comment by someone else: the target a reply answers, or the post that target is under. */
export type TheirPost = { title?: string; text: string; authorName: string; handle: string; avatar?: string; author?: string;
  url?: string; postedAt: string | null; stats: Stats };

/** The words a reviewer is changing in the draft editor; without it the look is read-only. */
export type DraftEdit = {
  setText: (text: string) => void;
  setTitle?: (title: string) => void;
  /** Tools the editor floats under words while they are being changed: hashtags, mentions, emoji, Ask OMA. */
  tools?: (words: WordsTools) => ReactNode;
  /** Tells the editor which words are being changed, so the chat beside it works on those. */
  focus?: (label: string) => void;
};

/** What the tools under words being changed can do to them. */
export type WordsTools = {
  /** What the words are, for "Ask OMA about the caption". */
  label: string;
  value: string;
  /** Puts words where the cursor is, and keeps the cursor after them. */
  insert: (words: string) => void;
  /** Replaces all the words, such as a hashtag added at the end. */
  set: (value: string) => void;
};

export const linkPattern = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/g;

export function shortLink(url: string) {
  const bare = url.replace(/^https?:\/\/(www\.)?/, "");
  return bare.length > 32 ? bare.slice(0, 31) + "…" : bare;
}

/** Text with its links, mentions and hashtags coloured the way the platform colours them. */
/** `whole` keeps each link as it is written, where the platform shows all of it. */
export function Rich({ text, mentions = true, whole }: { text: string; mentions?: boolean; whole?: boolean }) {
  const parts: ReactNode[] = [];
  const pattern = mentions ? /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])|((?:^|(?<=\s))[@#][\p{L}\p{N}_]+)/gu : linkPattern;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) parts.push(text.slice(last, index));
    const value = match[0];
    parts.push(<span key={index} className="np-link">{value.startsWith("http") && !whole ? shortLink(value) : value}</span>);
    last = index + value.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** A page's address as a browser's bar shows it: no scheme, no "www.", no trailing slash. */
export function address(url: string | undefined) {
  const page = url ? URL.parse(url) : null;
  return page ? (page.host.replace(/^www\./, "") + page.pathname).replace(/\/$/, "") : "";
}

export function host(url: string | undefined) {
  return url ? URL.parse(url)?.host.replace(/^www\./, "") ?? "" : "";
}

/** Who posts: the brand's account name, its handle, and the first letter for a face when the platform gave no picture. */
export function who(item: Item) {
  const { account, platform } = item;
  const handle = account.handle.replace(/^@/, "");
  // One the owner posts themselves may name no account: it goes out as them.
  const name = account.displayName || handle || (item.accountChoice === "choose" ? "Your account"
    : item.delivery === "person" ? "You" : platformName(platform));
  return { name, handle, avatar: account.avatar, initial: initialOf(name) };
}

export const initialOf = (name: string) => name.replace(/^[@#]|^u\//, "").trim().slice(0, 1).toUpperCase() || "·";

/** The brand's own face: its picture from the platform, or its first letter. */
export function Face({ item, size, square }: { item: Item; size: number; square?: boolean }) {
  const { avatar, initial } = who(item);
  return (
    <span className="np-face" data-square={square || undefined} style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}
      aria-hidden="true">
      <Picture link={avatar} letter={initial} />
    </span>
  );
}

/** A profile picture from the platform, or the first letter when there is none or its link no longer loads. */
function Picture({ link, letter }: { link?: string; letter: string }) {
  const [broken, setBroken] = useState<string>();
  if (!link || broken === link) return letter;
  // Account pictures come from the platform, which signs its links and lets some of them run out.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={link} alt="" referrerPolicy="no-referrer" onError={() => setBroken(link)}
    // A link that failed before the page came alive fired its error with no one listening.
    ref={(img) => { if (img?.complete && !img.naturalWidth) setBroken(link); }} />;
}

const tones = ["peach", "sky", "mint", "lilac", "sun", "sand"];

/** Someone else's face: their picture, or their first letter on a soft colour picked by their name. */
export function OtherFace({ name, avatar, size, square }: { name: string; avatar?: string; size: number; square?: boolean }) {
  const tone = tones[[...name].reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % tones.length];
  return (
    <span className="np-face np-face-other" data-tone={tone} data-square={square || undefined}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }} aria-hidden="true">
      <Picture link={avatar} letter={initialOf(name)} />
    </span>
  );
}

export function images(item: Item) {
  return item.content.media.filter(({ kind, url, role }) => kind === "image" && url && role !== "cover");
}

/** The image a video post shows before it plays (an Instagram Reel's cover, a YouTube thumbnail). */
export function cover(item: Item) {
  return item.content.media.find(({ kind, url, role }) => kind === "image" && url && role === "cover")?.url;
}

/** The pictures and videos a reviewer can see, in the post's order; a video's cover shows on its video. */
export function visuals(item: Item) {
  return item.content.media.filter(({ kind, url, role }) => (kind === "image" || kind === "video") && url && role !== "cover");
}

/** A video's shape from its own size: taller than wide, square, or wide. */
export function videoShape(width: number, height: number) {
  if (!(width > 0 && height > 0)) return undefined;
  const ratio = width / height;
  return Math.abs(ratio - 1) < 0.02 ? "square" : ratio < 1 ? "vertical" : "landscape";
}

type Size = [width: number, height: number];

/**
 * A video that shows whole. The files carry no size, so the frame waits for the video's own: then it gets its shape
 * (`data-shape`) and its ratio (`--np-ratio`) for each look to size its frame by.
 */
function Film({ media, className, poster }: { media: Item["content"]["media"][number]; className?: string; poster?: string }) {
  const [size, setSize] = useState<Size>();
  const measure = ({ videoWidth: width, videoHeight: height }: HTMLVideoElement) => {
    if (width && height) setSize((last) => last?.[0] === width && last[1] === height ? last : [width, height]);
  };
  return <video className={className} src={media.url} poster={poster} aria-label={media.alt || "Video"} controls muted loop playsInline preload="metadata"
    data-shape={size && videoShape(...size)} style={size && { "--np-ratio": `${size[0]} / ${size[1]}` } as CSSProperties}
    onLoadedMetadata={(event) => measure(event.currentTarget)}
    // A video that knew its size before the page came alive fired its event with no one listening.
    ref={(video) => { if (video && video.readyState >= 1) measure(video); }} />;
}

/** One picture or video as it shows in the post; a video plays muted in place, as the feed plays it. */
export function Visual({ media, className, poster }: { media: Item["content"]["media"][number]; className?: string; poster?: string }) {
  if (media.kind === "video") return <Film media={media} className={className} poster={poster} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={media.url} alt={media.alt} referrerPolicy="no-referrer" />;
}

/** Pictures' own sizes, each read once it loads: `[width, height]`, or nothing until then or for no picture. */
export function usePictureSizes(urls: (string | undefined)[]) {
  const [sizes, setSizes] = useState<ReadonlyMap<string, Size>>(new Map());
  const key = urls.join("\n");
  useEffect(() => {
    const probes = key.split("\n").filter(Boolean).map((url) => {
      const probe = new Image();
      probe.referrerPolicy = "no-referrer";
      probe.onload = () => {
        const { naturalWidth: width, naturalHeight: height } = probe;
        if (width && height) setSizes((last) => last.has(url) ? last : new Map(last).set(url, [width, height]));
      };
      probe.src = url;
      return probe;
    });
    return () => probes.forEach((probe) => { probe.onload = null; });
  }, [key]);
  return urls.map((url) => url ? sizes.get(url) : undefined);
}

/** A picture's own size, read once it loads: `[width, height]`, or nothing until then or for no picture. */
export function usePictureSize(url: string | undefined) {
  return usePictureSizes([url])[0];
}

/** The slide an editor beside the preview has picked, and how a step in the preview picks another. `overlay` draws the
 * editor's own actions over the picture shown, such as "Replace photo". */
export type PickedSlide = { index: number; pick: (index: number) => void; overlay?: (index: number) => ReactNode };

/**
 * The post's pictures and videos one at a time, in its order, with "2/5" and arrows to the one before and the next.
 * With `picked`, the slide shown is the editor's, and stepping through the slides picks them there too.
 */
export function Slides({ item, className, style, start = 0, picked, children }: {
  item: Item; className?: string; style?: CSSProperties; start?: number; picked?: PickedSlide; children?: ReactNode;
}) {
  const shown = visuals(item);
  const [own, setOwn] = useState(start);
  const at = picked ? picked.index : own;
  const setAt = picked ? picked.pick : setOwn;
  const index = Math.min(at, Math.max(0, shown.length - 1));
  const picture = shown[index];
  if (!picture) return null;
  return <div className="np-slides" style={style}>
    <Visual key={picture.assetId + picture.url} media={picture} poster={cover(item)} className={className} />
    {children}
    {picked?.overlay?.(index)}
    {shown.length > 1 && <>
      <span className="np-slides-count" aria-hidden="true">{index + 1}/{shown.length}</span>
      {index > 0 && <button type="button" className="np-slides-step" data-side="left" aria-label="Previous slide" onClick={() => setAt(index - 1)}>
        <ChevronLeft size={16} /></button>}
      {index < shown.length - 1 && <button type="button" className="np-slides-step" data-side="right" aria-label="Next slide" onClick={() => setAt(index + 1)}>
        <ChevronRight size={16} /></button>}
    </>}
  </div>;
}

/** "3 more pictures": what the post holds past the few its grid shows, the way the platform counts them. */
function moreVisuals(hidden: Item["content"]["media"]) {
  const noun = hidden.every(({ kind }) => kind === "image") ? ["picture", "pictures"]
    : hidden.every(({ kind }) => kind === "video") ? ["video", "videos"] : ["picture or video", "pictures and videos"];
  return `${hidden.length} more ${hidden.length === 1 ? noun[0] : noun[1]}`;
}

/** One picture of a grid. The network crops it to its cell; a click shows it whole. */
function Cell({ media, poster, index, more, open, style }: {
  media: Item["content"]["media"][number]; poster?: string; index: number; more: number; open: (index: number) => void; style?: CSSProperties;
}) {
  const extra = more > 0 && <span className="np-cell-more" aria-hidden="true">+{more}</span>;
  // A video plays in its cell, whole; only a picture opens.
  if (media.kind === "video") return <div className="np-cell" style={style}><Visual media={media} poster={poster} />{extra}</div>;
  return <button type="button" className="np-cell" style={style} aria-label={`See picture ${index + 1} whole`} onClick={() => open(index)}>
    <Visual media={media} />{extra}
  </button>;
}

/**
 * Pictures placed in a block the way the network places them (`pairCollage`, `linkedinCollage`), each tile sized from
 * the pictures' own shapes. Until every picture is measured, each one is taken as 4:5, the shape the makers draw, and
 * shows whole inside its tile.
 */
function Collage({ shown, layout, className, poster, more, open }: {
  shown: Item["content"]["media"]; layout: "pair" | "linkedin"; className: string; poster?: string; more: number;
  open: (index: number) => void;
}) {
  const sizes = usePictureSizes(shown.map(({ kind, url }) => kind === "image" ? url : undefined));
  // A video's shape is read by its player; a feed shows a video whole in its tile.
  const ratios = shown.map(({ kind }, index) => kind === "video" ? 16 / 9 : sizes[index] ? sizes[index][0] / sizes[index][1] : 4 / 5);
  const measured = shown.every(({ kind }, index) => kind === "video" || sizes[index]);
  const block = layout === "pair" ? pairCollage(ratios[0], ratios[1]) : linkedinCollage(ratios);
  const percent = (value: number) => `${+(value * 100).toFixed(3)}%`;
  return <div className={className} data-count={shown.length} data-layout={layout} data-arrangement={block.arrangement}
    data-measured={measured ? "" : undefined} style={{ aspectRatio: `1 / ${+block.height.toFixed(4)}` }}>
    {shown.map((media, index) => {
      const tile = block.tiles[index];
      return <Cell key={media.assetId + media.url} media={media} poster={poster} index={index} open={open}
        more={index === shown.length - 1 ? more : 0} style={{ left: percent(tile.x), top: percent(tile.y / block.height),
          width: percent(tile.width), height: percent(tile.height / block.height) }} />;
    })}
  </div>;
}

/**
 * The post's pictures and videos laid out as its network's feed lays them out (`feedLayout`). The preview crops a
 * picture only where the network crops it, and exactly as much; then the reviewer can still open every picture whole.
 */
export function Media({ item, className }: { item: Item; className?: string }) {
  const all = visuals(item);
  const network = item.platform;
  const layout = feedLayout(network, all.length);
  const shown = all.slice(0, feedShows(layout, all.length));
  const poster = cover(item);
  const [whole, setWhole] = useState<number>();
  const lone = layout === "single" && all[0]?.kind === "image" ? all[0].url : undefined;
  const size = usePictureSize(lone);
  // Files the Console has no picture of (no address); pictures past the grid are counted apart, as "more".
  const files = item.content.media.filter(({ role }) => role !== "cover").length - all.length;
  if (!shown.length && !files) return null;
  const name = platformName(network);
  const classes = "np-media" + (className ? " " + className : "");
  const back = <button type="button" className="np-whole-back" onClick={() => setWhole(undefined)}><ChevronLeft size={14} aria-hidden="true" />
    Back to the feed view</button>;
  let pictures: ReactNode = null;
  if (whole !== undefined) {
    pictures = <>{back}<Slides item={item} start={whole} className="np-whole" /></>;
  } else if (layout === "slides") {
    pictures = <Slides item={item} className="np-whole" />;
  } else if (layout === "single") {
    const media = shown[0];
    // A network with a frame shows a lone picture at its own shape, kept between the frame's bounds (Facebook's
    // frame is in the CSS). Until the picture is measured it shows whole.
    const framed = media?.kind === "image" && frameBounds(network) !== undefined && network !== "facebook";
    const frame = size && feedFrame(network, ...size);
    const cut = size !== undefined && feedCrops(network, ...size);
    pictures = <>
      {media && <div className={classes} data-count={1} data-frame={framed ? "" : undefined}
        style={framed && frame ? { "--np-frame": frame } as CSSProperties : undefined}>
        <Visual media={media} poster={poster} />
      </div>}
      {cut && <p className="np-media-note">{name} crops this picture in the feed.{" "}
        <button type="button" onClick={() => setWhole(0)}>See it whole</button></p>}
    </>;
  } else if (layout === "pair" || layout === "linkedin") {
    pictures = <>
      <Collage shown={shown} layout={layout} className={classes} poster={poster} more={all.length - shown.length} open={setWhole} />
      {layout === "linkedin" && <p className="np-media-note">This is how {name} lays them out in the feed.{" "}
        <button type="button" onClick={() => setWhole(0)}>See each one whole</button></p>}
    </>;
  } else if (layout === "row") {
    pictures = <>
      <div className={classes} data-count={shown.length} data-layout="row">
        {shown.map((media, index) => <Cell key={media.assetId + media.url} media={media} poster={poster} index={index} more={0} open={setWhole} />)}
      </div>
      {shown.length > 2 && <p className="np-media-note">Scroll sideways to see all {shown.length}.{" "}
        <button type="button" onClick={() => setWhole(0)}>Step through them</button></p>}
    </>;
  } else {
    pictures = <>
      <div className={classes} data-count={shown.length} data-layout={layout}>
        {shown.map((media, index) => <Cell key={media.assetId + media.url} media={media} poster={poster} index={index}
          more={0} open={setWhole} />)}
      </div>
      <p className="np-media-note">This is how {name} lays them out in the feed.{" "}
        <button type="button" onClick={() => setWhole(0)}>See each one whole</button></p>
    </>;
  }
  return <>
    {shown.length > 0 && pictures}
    {all.length > shown.length && whole === undefined && layout !== "linkedin" && <p className="np-files">{moreVisuals(all.slice(shown.length))}</p>}
    {files > 0 && <p className="np-files">{files} {files === 1 ? "attachment" : "attachments"} without a preview</p>}
  </>;
}

/** On where a draft is read in full, as in its open view in Approvals: its own long copy shows whole there. */
const WholeContext = createContext(false);
export const Whole = WholeContext.Provider;

/** Long copy folds after a few lines, as the platform folds it, and opens in place. */
export function Folded({ children, lines, label = "more", className, theirs = false }: {
  children: ReactNode; lines: number; label?: string; className?: string;
  /** Someone else's words, there for context: they fold even where the draft is read in full. */
  theirs?: boolean;
}) {
  const whole = useContext(WholeContext) && !theirs;
  const [opened, setOpen] = useState(false);
  const open = opened || whole;
  const [cut, setCut] = useState(false);
  const text = useRef<HTMLDivElement>(null);
  // Only copy the clamp actually cuts offers "more"; it is measured again whenever the box changes size.
  useEffect(() => {
    const box = text.current;
    if (!box || open) return;
    const measure = () => setCut(box.scrollHeight > box.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [open, children]);
  return <div className={"np-fold" + (className ? " " + className : "")}>
    <div ref={text} className="np-fold-text" data-open={open || undefined} style={{ WebkitLineClamp: open ? "unset" : lines }}>{children}</div>
    {!open && cut && <button type="button" className="np-fold-more" onClick={() => setOpen(true)}>{label}</button>}
  </div>;
}

export function Icon({ children, label }: { children: ReactNode; label?: string | number }) {
  return <span className="np-act">{children}{label !== undefined && label !== "" && <span>{label}</span>}</span>;
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** A count as platforms print it: "86", "2.1K", "84K". */
export function count(value: number | undefined) {
  return value === undefined ? "" : compact.format(value);
}

/** How long ago someone posted, the platform's short way ("5h", "3d"), in the reader's browser; empty before that. */
export function useAgo(at: string | null | undefined, style: "short" | "long" = "short") {
  const now = useNow();
  const time = at ? Date.parse(at) : NaN;
  if (now === null || !Number.isFinite(time)) return "";
  const minutes = Math.max(0, Math.round((now - time) / 60_000));
  const long = style === "long";
  if (minutes < 1) return long ? "just now" : "now";
  if (minutes < 60) return long ? `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago` : `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return long ? `${hours} ${hours === 1 ? "hour" : "hours"} ago` : `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return long ? `${days} ${days === 1 ? "day" : "days"} ago` : `${days}d`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The editor's tools under words being changed, drawn as their own part so the box's handlers reach them as props. */
function ToolsSlot({ tools, words }: { tools: (words: WordsTools) => ReactNode; words: WordsTools }) {
  return tools(words);
}

/**
 * Words of the draft. Read-only, they show as the platform shows them. In the draft editor a click turns them into a
 * box with the same type, and every change goes back to the editor as it is typed.
 */
export function Words({ value, edit, field = "text", label, className, single, show, placeholder }: {
  value: string;
  edit?: DraftEdit;
  field?: "text" | "title";
  /** What the words are, for "Change the reply". */
  label: string;
  className?: string;
  /** A title: one line, and Enter finishes. */
  single?: boolean;
  show?: (value: string) => ReactNode;
  placeholder?: string;
}) {
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  // The box grows with what it holds, so the post keeps its shape while it is changed.
  useLayoutEffect(() => {
    const box = area.current;
    if (!box) return;
    box.style.height = "0px";
    box.style.height = box.scrollHeight + "px";
  }, [editing, value]);
  const shown = value ? (show ? show(value) : <Rich text={value} />) : null;
  const set = field === "title" ? edit?.setTitle : edit?.setText;
  if (!edit || !set) return <div className={className}>{shown}</div>;
  const finish = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape" || (single && event.key === "Enter")) {
      event.preventDefault();
      setEditing(false);
    }
  };
  const start = () => {
    setEditing(true);
    edit.focus?.(label);
  };
  if (editing) {
    const write = (next: string) => set(single ? next.replace(/\s*\n\s*/g, " ") : next);
    const insert = (words: string) => {
      const box = area.current;
      const [from, to] = box ? [box.selectionStart, box.selectionEnd] : [value.length, value.length];
      write(value.slice(0, from) + words + value.slice(to));
      requestAnimationFrame(() => {
        box?.focus();
        box?.setSelectionRange(from + words.length, from + words.length);
      });
    };
    // Focus may move into the tools under the box (a hashtag field, the emoji list) without ending the edit.
    return <div className="np-edit-wrap" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setEditing(false);
    }}>
      <textarea ref={area} className={(className ? className + " " : "") + "np-edit-area"} aria-label={`Change ${label}`}
        value={value} rows={1} autoFocus spellCheck onKeyDown={finish}
        onChange={(event) => write(event.target.value)} />
      {!single && edit.tools && <ToolsSlot tools={edit.tools} words={{ label, value, insert, set: write }} />}
    </div>;
  }
  return <div className={(className ? className + " " : "") + "np-edit"} role="button" tabIndex={0} aria-label={`Change ${label}`}
    title="Click to change" onClick={start}
    onKeyDown={(event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      start();
    }}>{shown ?? <span className="np-edit-empty">{placeholder ?? `Write ${label}`}</span>}</div>;
}
