/**
 * The edit page's show-how, played the way the design's prototype plays its demo: on its own, with no buttons to press.
 * A pointer glides about the real page and clicks, and each part answers as it does in the demo: the post's words take
 * a blue ring; the chat gets a "Caption" chip, a request types itself out, is sent and rises as the owner's message; a
 * campaign hashtag is picked; the photo shows Replace photo and Edit with OMA; the add-slide tile is pressed; Approve is
 * pressed. A short caption rides beside the pointer, and a bar at the bottom shows how far it has got, with Skip.
 *
 * Nothing is changed for real: no word is typed into the draft, no message is sent, nothing is approved. A step whose part
 * isn't on the page (the chat on a phone, the photo of a post without one) is left out. It plays the first time someone
 * opens a draft to change it, and again from "How to edit" in the footer; a click anywhere, Escape or Skip hands the page
 * back. With reduced motion the pointer stays out and each step shows its ring and caption in turn.
 */

"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { MousePointerClick } from "lucide-react";

const SEEN = "oma.edit-guide.seen.v2";

type Act = "ring" | "ask" | "pick" | "photo" | "press";
type Step = { find: string; say: string; act: Act; edge: number };

/** The demo's story, in its order. `edge` keeps a target clear of the sticky bar and foot before the pointer goes to it. */
const steps: Step[] = [
  { find: ".de-sheet .np-edit, .de-sheet .np-edit-area, .de-sheet textarea, .de-sheet input[type=\"text\"]",
    say: "Click any words to change them", act: "ring", edge: 80 },
  { find: ".chat-compose-box", say: "Or ask OMA to change it for you", act: "ask", edge: 0 },
  { find: ".de-add-tag, .de-adds .de-add, .de-sheet .dt-tool[aria-label=\"Add a hashtag\"]", say: "Add hashtags from your campaign", act: "pick", edge: 80 },
  { find: ".de-canvas .np-slides", say: "Replace a photo, or have OMA make one", act: "photo", edge: 80 },
  { find: ".de-tile-add", say: "Add another slide", act: "press", edge: 80 },
  { find: ".de-approve", say: "Approve it when it reads right", act: "press", edge: 0 },
];

/** What the demo's owner asks OMA for. */
const request = "Make it warmer, and a little shorter";

type Point = { x: number; y: number };
type Say = { step: number; words: string; at: Point };

class Stopped extends Error {}

/** The first element that matches and can be seen on the screen, left to right. */
function element(selector: string, within: ParentNode = document) {
  for (const found of within.querySelectorAll<HTMLElement>(selector)) {
    const rect = found.getBoundingClientRect();
    if (rect.width > 4 && rect.height > 4 && rect.right > 0 && rect.left < window.innerWidth) return found;
  }
  return null;
}

const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A step that can play: its part is on the page, or (the caption's hashtag tool) shows once the words are opened. */
const playable = ({ find, act }: Step) => Boolean(element(find)) || (act === "pick" && Boolean(element(".de-sheet .np-edit")));

/** Plays the show-how on a first visit, and whenever "How to edit" is pressed. */
export function EditGuide({ ready }: { ready: boolean }) {
  const [playing, setPlaying] = useState(false);
  const [say, setSay] = useState<Say | null>(null);
  const [now, setNow] = useState(-1);
  const [count, setCount] = useState(0);
  const [bar, setBar] = useState<CSSProperties>();
  const pointer = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const typed = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDivElement>(null);
  const sent = useRef<HTMLDivElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  /** The reader took the page back with a click of their own: whatever they clicked keeps its focus. */
  const handedBack = useRef(false);

  const stop = useCallback(() => {
    try { window.localStorage.setItem(SEEN, "1"); } catch { /* private mode: it plays again next time */ }
    setPlaying(false);
    setSay(null);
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

  // Escape, or a click anywhere but the bar, hands the page back.
  useEffect(() => {
    if (!playing) return;
    const key = (event: KeyboardEvent) => event.key === "Escape" && stop();
    const press = (event: PointerEvent) => {
      if (controls.current?.contains(event.target as Node)) return;
      handedBack.current = true;
      stop();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", press, true);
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
    let opened: HTMLElement | null = null;
    const motion = !still();
    let at: Point | null = null;

    const pause = async (ms: number) => {
      await new Promise((done) => window.setTimeout(done, ms));
      if (!live) throw new Stopped();
    };
    const parts = () => {
      const all = [pointer.current, ripple.current, ring.current, typed.current, chip.current, sent.current];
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
        { transform: `translate(${to.x}px, ${to.y}px)`, opacity: 1 }], { duration: 700, easing: "cubic-bezier(0.42, 0, 0.58, 1)" });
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
    const aim = (target: HTMLElement): Point => {
      const rect = target.getBoundingClientRect();
      return { x: rect.left + Math.min(rect.width / 2, 120), y: rect.top + Math.min(rect.height / 2, 26) };
    };
    const tell = (step: number, words: string) => at && setSay({ step, words, at });

    /** Each step of the story: point, click, and the page answers. */
    const acts: Record<Act, (target: HTMLElement, step: number, words: string) => Promise<void>> = {
      async ring(target, step, words) {
        await move(aim(target));
        await click();
        // As in the demo, the click opens the words: they take their ring and the caption's tools show under them.
        if (target.matches(".np-edit")) {
          target.click();
          opened = target;
          await pause(80);
        }
        lightUp(element(".de-sheet .np-edit-area") ?? target);
        tell(step, words);
        await pause(1500);
      },
      async ask(target, step, words) {
        const [, , , type, tag, bubble] = parts();
        const box = target.getBoundingClientRect();
        await move({ x: box.left + 48, y: box.top + Math.min(box.height / 2, 28) });
        await click();
        lightUp(target);
        tell(step, words);
        Object.assign(tag.style, { left: `${box.left + 12}px`, top: `${box.top - 34}px` });
        tag.setAttribute("data-on", "");
        Object.assign(type.style, { left: `${box.left + 12}px`, top: `${box.top + 10}px`, width: `${Math.max(box.width - 72, 80)}px` });
        type.setAttribute("data-on", "");
        const line = type.firstElementChild as HTMLElement;
        for (let index = 1; index <= request.length; index++) {
          line.textContent = request.slice(0, index);
          if (motion) await pause(28);
        }
        await pause(250);
        await move({ x: box.right - 26, y: box.bottom - 24 });
        await click();
        type.removeAttribute("data-on");
        tag.removeAttribute("data-on");
        Object.assign(bubble.style, { right: `${window.innerWidth - box.right + 4}px`, bottom: `${window.innerHeight - box.top + 44}px` });
        bubble.textContent = request;
        bubble.setAttribute("data-on", "");
        await pause(1300);
        bubble.removeAttribute("data-on");
        line.textContent = "";
      },
      async pick(target, step, words) {
        await move(aim(target));
        await click();
        tell(step, words);
        // The caption's hashtag tool opens its picker, as in the demo, and the pointer goes to one of the campaign's own
        // hashtags without adding it; a hashtag offered under the post is shown picked in the same colour.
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
        }
        await pause(1300);
        tag?.classList.remove("eg-picked");
        if (tool && target.getAttribute("aria-expanded") === "true") {
          target.click();
          // The picker's field goes with it; the words keep the focus, as they do when the reader closes it.
          element(".de-sheet .np-edit-area")?.focus();
        }
      },
      async photo(target, step, words) {
        await move(aim(target));
        target.setAttribute("data-eg-hover", "");
        undo.push(() => target.removeAttribute("data-eg-hover"));
        lightUp(target);
        tell(step, words);
        await pause(400);
        const replace = element(".de-photo-replace", target);
        if (replace) {
          await move(aim(replace));
          await click();
        }
        await pause(1200);
        target.removeAttribute("data-eg-hover");
      },
      async press(target, step, words) {
        await move(aim(target));
        if (motion) target.animate([{ transform: "scale(1)" }, { transform: "scale(0.93)", offset: 0.3 }, { transform: "scale(1)" }], { duration: 250 });
        await click();
        lightUp(target);
        tell(step, words);
        await pause(1400);
      },
    };

    (async () => {
      await pause(60);
      const story = steps.filter(playable);
      setCount(story.length);
      const page = document.querySelector(".de")?.getBoundingClientRect();
      setBar(page ? { left: page.left + page.width / 2 } : undefined);
      let played = 0;
      for (const { find, act, say: words, edge } of story) {
        const target = element(find);
        if (!target) {
          setCount((count) => count - 1);
          continue;
        }
        const index = played++;
        setNow(index);
        setSay(null);
        lightUp(null);
        await bringIn(target, edge);
        await acts[act](target, index, words);
      }
      lightUp(null);
      setSay(null);
      await pause(400);
      stop();
    })().catch((problem) => {
      if (!(problem instanceof Stopped)) throw problem;
    });

    const dressed = [pointer.current, ring.current, typed.current, chip.current, sent.current];
    return () => {
      live = false;
      for (const put of undo) put();
      for (const part of dressed) {
        if (!part) continue;
        part.removeAttribute("data-on");
        part.getAnimations().forEach((animation) => animation.cancel());
      }
      if (dressed[0]) dressed[0].style.opacity = "0";
      // The words the demo opened close again, unchanged, as Escape closes them; words the reader clicked into stay open.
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
  return <>
    {replay}
    {createPortal(<div className="eg" role="status" aria-live="polite" aria-label="How to edit a draft">
      <div ref={ring} className="eg-ring" aria-hidden="true" />
      <div ref={ripple} className="eg-ripple" aria-hidden="true"><span /></div>
      <div ref={chip} className="eg-chip" aria-hidden="true"><span>#</span>Caption</div>
      <div ref={typed} className="eg-type" aria-hidden="true"><span /><i /></div>
      <div ref={sent} className="eg-sent" aria-hidden="true" />
      <div ref={pointer} className="eg-pointer" aria-hidden="true">
        <svg width="22" height="24" viewBox="0 0 22 24"><path d="M2 1.5 19 12l-7.6 1.6L7.3 21z" fill="#14232e" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
      </div>
      {say && <p key={say.step} className="eg-say" style={sayStyle}>{say.words}</p>}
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
