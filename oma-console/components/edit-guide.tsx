/**
 * The edit page's show-how, played as the design's prototype plays its demo: on its own, on the real page, with every
 * part answering the way it would. A pointer glides and clicks: the post's words open and change as it types; in the
 * chat a request types itself out and is sent, OMA's example reply offers two versions and the one picked goes into the
 * caption; a campaign hashtag is added from the picker; the photo shows its actions and is replaced; a slide is added;
 * Approve is pressed and "Approved" drops in. A caption beside the pointer says what each step does, and a bar at the
 * bottom shows how far it has got, with Skip.
 *
 * None of it is real. The words shown come from `demo` (made from the draft's own caption by lib/edit-guide-story), which
 * never reach the draft's history or its save; nothing is sent, replaced, added or approved; and when it ends the page
 * is as it was. A step whose part isn't on the page (the chat on a phone, a photo on a post without one) is left out, and
 * drafts that aren't a caption (a reply, a listing) are pointed at without changing their words. It plays the first time
 * someone opens a draft to change it, and again from "How to edit" in the footer; a click, a key or Skip hands the page
 * back. With reduced motion there is no pointer, and words appear without typing.
 */

"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Check, MousePointerClick } from "lucide-react";

import { withTag } from "@/components/draft-tools";
import { joinTags, splitTags } from "@/lib/caption-tags";
import { demoRequest, demoTyping, demoVersions } from "@/lib/edit-guide-story";

const SEEN = "oma.edit-guide.seen.v3";

type Act = "type" | "ask" | "pick" | "photo" | "slide" | "approve";
type Step = { find: string; say: string; act: Act; edge: number };

/** The demo's story, in its order. `edge` keeps a target clear of the sticky bar and foot before the pointer goes to it. */
const steps: Step[] = [
  { find: ".de-sheet .np-edit, .de-sheet .np-edit-area, .de-sheet textarea, .de-sheet input[type=\"text\"]",
    say: "Click any words to change them", act: "type", edge: 80 },
  { find: ".chat-compose-box", say: "Or ask OMA, then pick the version you like", act: "ask", edge: 0 },
  { find: ".de-add-tag, .de-adds .de-add, .de-sheet .dt-tool[aria-label=\"Add a hashtag\"]", say: "Add hashtags from your campaign", act: "pick", edge: 80 },
  { find: ".de-canvas .np-slides", say: "Replace a photo, or have OMA make one", act: "photo", edge: 80 },
  { find: ".de-tile-add", say: "Add another slide", act: "slide", edge: 80 },
  { find: ".de-approve", say: "Approve it when it reads right", act: "approve", edge: 0 },
];

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };
type Say = { step: number; words: string; at: Point };
/** What the demo draws over the page besides the pointer: the chat's chip and typing, its example thread, the photo
 * that replaces the first, the slide added, and the notice after Approve. */
type Scene = {
  chip?: Box;
  typed?: { box: Box; text: string; fill: string };
  thread?: { box: Box; you?: boolean; writing?: boolean; reply?: boolean; versions?: [string, string]; chosen?: number; follow?: boolean };
  photo?: { box: Box; src: string };
  tile?: { box: Box; src: string; number: number };
  approved?: { left: number };
};
type Demo = { words: string; show: (words?: string) => void };

class Stopped extends Error {}

/** The first element that matches and can be seen on the screen, left to right. */
function element(selector: string, within: ParentNode = document) {
  for (const found of within.querySelectorAll<HTMLElement>(selector)) {
    const rect = found.getBoundingClientRect();
    if (rect.width > 4 && rect.height > 4 && rect.right > 0 && rect.left < window.innerWidth) return found;
  }
  return null;
}

const boxOf = (target: Element): Box => {
  const { left, top, width, height } = target.getBoundingClientRect();
  return { left, top, width, height };
};
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A step that can play: its part is on the page, or (the caption's hashtag tool) shows once the words are opened. */
const playable = ({ find, act }: Step) => Boolean(element(find)) || (act === "pick" && Boolean(element(".de-sheet .np-edit")));

/** Plays the show-how on a first visit, and whenever "How to edit" is pressed. `demo` lets it change a caption's words
 * on the page for a moment; without it the words are pointed at and left as they are. */
export function EditGuide({ ready, demo }: { ready: boolean; demo?: Demo }) {
  const [playing, setPlaying] = useState(false);
  const [say, setSay] = useState<Say | null>(null);
  const [scene, setScene] = useState<Scene>({});
  const [now, setNow] = useState(-1);
  const [count, setCount] = useState(0);
  const [bar, setBar] = useState<CSSProperties>();
  const pointer = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  /** The reader took the page back with a click or key of their own: whatever they reached for keeps its focus. */
  const handedBack = useRef(false);
  const words = useRef(demo);
  useEffect(() => {
    words.current = demo;
  });

  const stop = useCallback(() => {
    words.current?.show(undefined);
    try { window.localStorage.setItem(SEEN, "1"); } catch { /* private mode: it plays again next time */ }
    setPlaying(false);
    setSay(null);
    setScene({});
    setNow(-1);
  }, []);

  // A first visit plays it once the draft has drawn.
  useEffect(() => {
    if (!ready) return;
    let seen = false;
    try { seen = Boolean(window.localStorage.getItem(SEEN)); } catch { seen = true; }
    if (seen) return;
    const timer = window.setTimeout(() => setPlaying(true), 900);
    return () => window.clearTimeout(timer);
  }, [ready]);

  // A key or a click anywhere but the bar hands the page back, the caption's own words in place first.
  useEffect(() => {
    if (!playing) return;
    const leave = (event: Event) => {
      if (controls.current?.contains(event.target as Node)) return;
      handedBack.current = !(event instanceof KeyboardEvent && event.key === "Escape");
      stop();
    };
    window.addEventListener("keydown", leave, true);
    window.addEventListener("pointerdown", leave, true);
    return () => {
      window.removeEventListener("keydown", leave, true);
      window.removeEventListener("pointerdown", leave, true);
    };
  }, [playing, stop]);

  // The demo itself.
  useEffect(() => {
    if (!playing) return;
    let live = true;
    handedBack.current = false;
    /** Parts of the page the demo dressed up for a moment, put back however it ends. */
    const undo: (() => void)[] = [];
    /** The words the demo opened, as the demo's first click does; closed again when it ends unless the reader took over. */
    let opened = false;
    const motion = !still();
    let at: Point | null = null;
    /** The caption as the demo shows it now, and the picture that stood in as the new photo. */
    let caption = words.current?.words ?? "";
    let replaced: string | undefined;
    const show = (next: string) => {
      caption = next;
      words.current?.show(next);
    };
    const draw = (next: Partial<Scene>) => setScene((current) => ({ ...current, ...next }));

    const pause = async (ms: number) => {
      await new Promise((done) => window.setTimeout(done, ms));
      if (!live) throw new Stopped();
    };
    const parts = () => {
      const all = [pointer.current, ripple.current, ring.current];
      if (all.some((part) => !part)) throw new Stopped();
      return all as HTMLDivElement[];
    };
    /** Glides the pointer to a point with the demo's ease-in-out, or puts it there with reduced motion. */
    const move = async (to: Point) => {
      const [hand] = parts();
      const from = at ?? { x: to.x + 160, y: to.y + 120 };
      const shown = at !== null;
      at = to;
      if (!motion) return;
      const glide = hand.animate([{ transform: `translate(${from.x}px, ${from.y}px)`, opacity: shown ? 1 : 0 },
        { transform: `translate(${to.x}px, ${to.y}px)`, opacity: 1 }], { duration: 650, easing: "cubic-bezier(0.42, 0, 0.58, 1)" });
      hand.style.transform = `translate(${to.x}px, ${to.y}px)`;
      hand.style.opacity = "1";
      await glide.finished.catch(() => undefined);
      if (!live) throw new Stopped();
    };
    /** The demo's click: the pointer presses to 0.86 and a ripple grows from 0.3 to 1.5 as it fades from 0.32. */
    const click = async () => {
      const [hand, wave] = parts();
      if (!motion || !at) return pause(120);
      wave.style.transform = `translate(${at.x - 20}px, ${at.y - 20}px)`;
      (hand.firstElementChild as HTMLElement).animate([{ transform: "scale(1)" }, { transform: "scale(0.86)", offset: 0.35 }, { transform: "scale(1)" }],
        { duration: 160, easing: "ease-out" });
      await (wave.firstElementChild as HTMLElement).animate([{ opacity: 0.32, transform: "scale(0.3)" }, { opacity: 0, transform: "scale(1.5)" }],
        { duration: 430, easing: "ease-out" }).finished.catch(() => undefined);
      if (!live) throw new Stopped();
    };
    const lightUp = (target: HTMLElement | null) => {
      const [, , halo] = parts();
      if (!target) return halo.removeAttribute("data-on");
      const rect = target.getBoundingClientRect();
      Object.assign(halo.style, { top: `${rect.top - 5}px`, left: `${rect.left - 5}px`, width: `${rect.width + 10}px`, height: `${rect.height + 10}px` });
      halo.setAttribute("data-on", "");
    };
    /** Brings a target clear of the screen's edges first, as smoothly as the reader allows. */
    const bringIn = async (target: HTMLElement, edge: number) => {
      const rect = target.getBoundingClientRect();
      if (rect.top >= edge && rect.bottom <= window.innerHeight - edge) return;
      target.scrollIntoView({ block: "center", behavior: motion ? "smooth" : "auto" });
      await pause(motion ? 500 : 50);
    };
    const aim = (target: Element): Point => {
      const rect = target.getBoundingClientRect();
      return { x: rect.left + Math.min(rect.width / 2, 120), y: rect.top + Math.min(rect.height / 2, 26) };
    };
    const tell = (step: number, line: string, near = at) => near && setSay({ step, words: line, at: near });
    /** Types `text` letter by letter through `put`, or all at once with reduced motion. */
    const type = async (text: string, put: (typed: string) => void, gap = 30) => {
      if (!motion) return put(text);
      for (let index = 1; index <= text.length; index++) {
        put(text.slice(0, index));
        await pause(gap);
      }
    };
    const press = (target: HTMLElement) => motion
      && target.animate([{ transform: "scale(1)" }, { transform: "scale(0.93)", offset: 0.3 }, { transform: "scale(1)" }], { duration: 250 });

    /** Each step of the story: point, click, and the page answers. */
    const acts: Record<Act, (target: HTMLElement, step: number, line: string) => Promise<void>> = {
      async type(target, step, line) {
        await move(aim(target));
        await click();
        // The click opens the words, with their ring and the caption's tools under them, and the words change as typed.
        if (target.matches(".np-edit")) {
          target.click();
          opened = true;
          await pause(80);
        }
        const area = element(".de-sheet .np-edit-area");
        lightUp(area ?? target);
        // The caption sits above the words, clear of the text being typed.
        const box = (area ?? target).getBoundingClientRect();
        tell(step, line, { x: box.left - 18, y: box.top - 70 });
        if (words.current && area) {
          // The phrase goes at the end of the words, before the caption's hashtags, where a person would type it.
          const { body, tags, joiner } = splitTags(caption);
          const end = body.replace(/\s+$/, "");
          await pause(300);
          await type(demoTyping, (typed) => show(joinTags(end + typed, tags, joiner)));
        }
        await pause(1100);
      },
      async ask(target, step, line) {
        const box = target.getBoundingClientRect();
        const chat = target.closest(".runtime-chat") ?? target.parentElement ?? target;
        const head = chat.querySelector(".chat-side-heading")?.getBoundingClientRect();
        const area = chat.getBoundingClientRect();
        const top = Math.max(head?.bottom ?? area.top, area.top);
        const thread: Box = { left: area.left, top, width: area.width, height: Math.max(box.top - 10 - top, 120) };
        await move({ x: box.left + 48, y: box.top + Math.min(box.height / 2, 28) });
        await click();
        lightUp(target);
        // The caption sits left of the chat, clear of the composer it types into.
        tell(step, line, { x: Math.max(area.left - 330, 12), y: box.top - 30 });
        draw({ chip: { left: box.left + 12, top: box.top - 34, width: 0, height: 0 } });
        await pause(350);
        const typedBox = { left: box.left + 14, top: box.top + 12, width: Math.max(box.width - 80, 80), height: 22 };
        const fill = getComputedStyle(target).backgroundColor || "var(--chat-field)";
        await type(demoRequest, (typed) => draw({ typed: { box: typedBox, text: typed, fill } }), 32);
        await pause(250);
        await move({ x: box.right - 26, y: box.bottom - 24 });
        await click();
        lightUp(null);
        draw({ typed: undefined, chip: undefined, thread: { box: thread, you: true } });
        await pause(600);
        draw({ thread: { box: thread, you: true, writing: true } });
        await pause(900);
        const versions = words.current ? demoVersions(words.current.words) : undefined;
        draw({ thread: { box: thread, you: true, reply: true, versions, chosen: 0 } });
        if (versions) show(versions[0]);
        await pause(1400);
        const second = element(".eg-version[data-index=\"1\"]");
        if (versions && second) {
          await move(aim(second));
          await click();
          draw({ thread: { box: thread, you: true, reply: true, versions, chosen: 1 } });
          show(versions[1]);
          await pause(500);
        }
        draw({ thread: { box: thread, you: true, reply: true, versions, chosen: versions ? 1 : undefined, follow: true } });
        await pause(1500);
        draw({ thread: undefined });
      },
      async pick(target, step, line) {
        await move(aim(target));
        await click();
        tell(step, line);
        // The caption's hashtag tool opens its picker, and the pointer adds one of the campaign's own hashtags.
        const tool = target.matches(".dt-tool");
        if (tool) {
          target.click();
          await pause(260);
        }
        const tag = tool ? element(".dt-tags .dt-chip") : target;
        if (tag) {
          if (tool) {
            await move(aim(tag));
            await click();
          }
          tag.classList.add("eg-picked");
          undo.push(() => tag.classList.remove("eg-picked"));
          lightUp(tag);
          const name = tag.textContent?.trim().match(/#[\p{L}\p{N}_]+/u)?.[0];
          if (words.current && name) show(withTag(caption, name));
        }
        await pause(1300);
        tag?.classList.remove("eg-picked");
        if (tool && target.getAttribute("aria-expanded") === "true") {
          target.click();
          // The picker's field goes with it; the words keep the focus, as they do when the reader closes it.
          element(".de-sheet .np-edit-area")?.focus();
        }
      },
      async photo(target, step, line) {
        await move(aim(target));
        target.setAttribute("data-eg-hover", "");
        undo.push(() => target.removeAttribute("data-eg-hover"));
        lightUp(target);
        tell(step, line);
        await pause(400);
        const replace = element(".de-photo-replace", target);
        if (replace) {
          await move(aim(replace));
          await click();
        }
        target.removeAttribute("data-eg-hover");
        // Another of the post's own pictures stands in as the new photo; a post with one picture keeps it.
        const picture = target.querySelector("img");
        const other = [...document.querySelectorAll<HTMLImageElement>(".de-strip .de-tile img")].find((image) => image.src && image.src !== picture?.src);
        if (picture && other) {
          replaced = other.src;
          draw({ photo: { box: boxOf(picture), src: other.src } });
        }
        await pause(1500);
      },
      async slide(target, step, line) {
        await move(aim(target));
        press(target);
        await click();
        tell(step, line);
        const tiles = document.querySelectorAll(".de-strip .de-tile").length;
        const src = replaced ?? document.querySelector<HTMLImageElement>(".de-strip .de-tile img")?.src;
        if (src) draw({ tile: { box: boxOf(target), src, number: tiles + 1 } });
        await pause(1500);
      },
      async approve(target, step, line) {
        await move(aim(target));
        press(target);
        await click();
        lightUp(target);
        tell(step, line);
        const page = document.querySelector(".de")?.getBoundingClientRect();
        draw({ approved: { left: page ? page.left + page.width / 2 : window.innerWidth / 2 } });
        await pause(1800);
      },
    };

    (async () => {
      await pause(60);
      const story = steps.filter(playable);
      setCount(story.length);
      const page = document.querySelector(".de")?.getBoundingClientRect();
      setBar(page ? { left: page.left + page.width / 2 } : undefined);
      let played = 0;
      for (const { find, act, say: line, edge } of story) {
        const target = element(find);
        if (!target) {
          setCount((total) => total - 1);
          continue;
        }
        const index = played++;
        setNow(index);
        setSay(null);
        lightUp(null);
        await bringIn(target, edge);
        await acts[act](target, index, line);
      }
      lightUp(null);
      setSay(null);
      await pause(400);
      stop();
    })().catch((problem) => {
      if (!(problem instanceof Stopped)) throw problem;
    });

    const dressed = [pointer.current, ring.current];
    return () => {
      live = false;
      for (const put of undo) put();
      words.current?.show(undefined);
      for (const part of dressed) {
        if (!part) continue;
        part.removeAttribute("data-on");
        part.getAnimations().forEach((animation) => animation.cancel());
      }
      if (dressed[0]) dressed[0].style.opacity = "0";
      // The words the demo opened close again, as Escape closes them; words the reader reached for stay open.
      if (opened && !handedBack.current) {
        document.querySelector(".de-sheet .np-edit-area")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      }
    };
  }, [playing, stop]);

  const replay = <button type="button" className="eg-replay" aria-label="How to edit" title="How to edit"
    onClick={(event) => { event.stopPropagation(); setPlaying(true); }}>
    <MousePointerClick size={14} strokeWidth={1.8} aria-hidden="true" /><span>How to edit</span></button>;
  if (!playing) return replay;

  // The caption sits below and right of the pointer, kept on the screen.
  const sayStyle = say ? { left: Math.max(12, Math.min(say.at.x + 18, window.innerWidth - 300)),
    top: Math.max(12, Math.min(say.at.y + 26, window.innerHeight - 60)) } : undefined;
  const { chip, typed, thread, photo, tile, approved } = scene;
  return <>
    {replay}
    {createPortal(<div className="eg" role="status" aria-live="polite" aria-label="How to edit a draft">
      {/* eslint-disable-next-line @next/next/no-img-element -- the post's own picture, shown where the new one would go */}
      {photo && <img className="eg-photo" src={photo.src} alt="" style={photo.box} />}
      {/* eslint-disable-next-line @next/next/no-img-element -- the post's own picture, as the added slide's thumbnail */}
      {tile && <span className="eg-tile" style={tile.box} aria-hidden="true"><span><img src={tile.src} alt="" /></span><b>{tile.number}</b></span>}
      <div ref={ring} className="eg-ring" aria-hidden="true" />
      {thread && <div className="eg-thread" style={thread.box} aria-hidden="true">
        <p className="eg-thread-line"><i /><span>Example · nothing is sent</span><i /></p>
        {thread.you && <p className="eg-you">{demoRequest}</p>}
        {thread.writing && <p className="eg-writing"><b>OMA</b><span><i /><i /><i /></span></p>}
        {thread.reply && <div className="eg-oma">
          <b>OMA</b>
          <p>{thread.versions ? "Here are two shorter captions that end with a question. The one picked is in the caption box now."
            : "OMA writes the change and puts it on the page. You can keep typing over it."}</p>
          {thread.versions && <div className="eg-versions">{thread.versions.map((version, index) =>
            <div key={index} className="eg-version" data-index={index} data-on={thread.chosen === index || undefined}>
              <b>Version {index + 1}{thread.chosen === index && " · in the caption box"}</b><span>{version}</span>
            </div>)}</div>}
        </div>}
        {thread.follow && <div className="eg-follow"><span>Make it warmer<i>→</i></span><span>Add a call to action<i>→</i></span></div>}
      </div>}
      {chip && <div className="eg-chip" style={{ left: chip.left, top: chip.top }} aria-hidden="true"><span>#</span>Caption</div>}
      {typed && <div className="eg-type" style={{ ...typed.box, background: typed.fill }} aria-hidden="true"><span>{typed.text}</span><i /></div>}
      <div ref={ripple} className="eg-ripple" aria-hidden="true"><span /></div>
      <div ref={pointer} className="eg-pointer" aria-hidden="true">
        <svg width="22" height="24" viewBox="0 0 22 24"><path d="M2 1.5 19 12l-7.6 1.6L7.3 21z" fill="#14232e" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
      </div>
      {say && <p key={say.step} className="eg-say" style={sayStyle}>{say.words}</p>}
      {approved && <p className="ds-notice eg-approved" style={{ left: approved.left }}><Check size={16} strokeWidth={2.4} aria-hidden="true" />Approved</p>}
      <div ref={controls} className="eg-bar" style={bar}>
        <span className="eg-steps" aria-label={now >= 0 ? `Step ${now + 1} of ${count}` : undefined}>
          {Array.from({ length: count }, (_, index) => <i key={index}
            data-state={index === now ? "now" : index < now ? "done" : undefined} />)}
        </span>
        <button type="button" className="eg-skip" onClick={stop}>Skip</button>
      </div>
    </div>, document.body)}
  </>;
}
