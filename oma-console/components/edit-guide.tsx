/**
 * A short show-how on the edit page, played the first time someone opens a draft to change it, and again from "How to
 * edit" in the footer. A pointer, moving the way the design's prototype moves it, glides onto the post's words and
 * clicks: a ring lights the words and a note says they change in place. It then glides to the chat beside the draft
 * and clicks again: OMA changes anything asked for there. Each note has Next (or Got it) and Skip. With reduced motion
 * the pointer stays out and only the ring and notes show.
 */

"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { MousePointerClick } from "lucide-react";

const SEEN = "oma.edit-guide.seen";

/** Where each step points: the first words that change in place, then the box for writing to OMA. */
const targets = {
  text: ".de-sheet .np-edit, .de-sheet .np-edit-area, .de-sheet textarea, .de-sheet input[type=\"text\"]",
  chat: ".chat-compose-box",
} as const;

type Step = { key: keyof typeof targets; title: string; words: string; edge: number };
const steps: Step[] = [
  // The post's words can sit under the editor's sticky footer, so they are brought in clear of the edges.
  { key: "text", title: "Click the words to change them", edge: 72,
    words: "The post shows the way it will look. Click any part of it and type: it saves when you press Save." },
  { key: "chat", title: "Or ask OMA", edge: 0,
    words: "Tell OMA what to change, like “make it shorter” or “add a photo of the shop”. It rewrites the draft for you." },
];

type Box = { top: number; left: number; width: number; height: number };

/** The first element that matches and can be seen. */
function element(selector: string) {
  for (const found of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = found.getBoundingClientRect();
    if (rect.width > 4 && rect.height > 4 && rect.right > 0 && rect.left < window.innerWidth) return found;
  }
  return null;
}

/** Where an element is on the screen. */
function measure(found: HTMLElement): Box {
  const rect = found.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

/** The first element that matches and can be seen, measured where it is on the screen. */
function find(selector: string): Box | null {
  const found = element(selector);
  return found ? measure(found) : null;
}

/** Brings a target that sits within `edge` of the screen's top or bottom, or off it, into the middle, and says how long
 * that takes. */
function bringIn(found: HTMLElement, edge: number) {
  const rect = found.getBoundingClientRect();
  if (rect.top >= edge && rect.bottom <= window.innerHeight - edge) return 0;
  found.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
  return still() ? 0 : 450;
}

const still = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The design's pointer: glides with ease-in-out, presses to 0.86, and leaves a ripple that grows from 0.3 to 1.5. */
async function glide(pointer: HTMLElement, ripple: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }) {
  const frames = [{ transform: `translate(${from.x}px, ${from.y}px)`, opacity: 0 }, { opacity: 1, offset: 0.25 },
    { transform: `translate(${to.x}px, ${to.y}px)`, opacity: 1 }];
  await pointer.animate(frames, { duration: 750, easing: "cubic-bezier(0.42, 0, 0.58, 1)", fill: "forwards" }).finished;
  ripple.style.transform = `translate(${to.x - 20}px, ${to.y - 20}px)`;
  const arrow = pointer.firstElementChild as HTMLElement;
  arrow.animate([{ transform: "scale(1)" }, { transform: "scale(0.86)", offset: 0.3 }, { transform: "scale(1)" }],
    { duration: 140, easing: "ease-out" });
  await ripple.firstElementChild!.animate([{ opacity: 0.32, transform: "scale(0.3)" }, { opacity: 0, transform: "scale(1.5)" }],
    { duration: 430, easing: "ease-out" }).finished;
}

/** Plays the show-how on a first visit, and whenever "How to edit" is pressed. */
export function EditGuide({ ready }: { ready: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [shown, setShown] = useState(false);
  /** How many steps have something on screen to point at: on a phone the chat isn't beside the draft. */
  const [total, setTotal] = useState(steps.length);
  const pointer = useRef<HTMLDivElement>(null);
  const ripple = useRef<HTMLDivElement>(null);
  const spot = useRef<{ x: number; y: number } | null>(null);

  const finish = useCallback(() => {
    try { window.localStorage.setItem(SEEN, "1"); } catch { /* private mode: it shows again next time */ }
    setStep(null);
    setBox(null);
    setShown(false);
    spot.current = null;
  }, []);
  /** Moves to a step: its note hides until the pointer has clicked its target. */
  const go = useCallback((next: number) => {
    setShown(false);
    setStep(next);
  }, []);

  // A first visit plays it once the draft has drawn.
  useEffect(() => {
    if (!ready) return;
    let seen = false;
    try { seen = Boolean(window.localStorage.getItem(SEEN)); } catch { seen = true; }
    if (seen) return;
    const timer = window.setTimeout(() => go(0), 900);
    return () => window.clearTimeout(timer);
  }, [ready, go]);

  // Each step finds its target (skipping one that isn't on screen, like the chat on a phone) and plays the pointer onto it.
  useEffect(() => {
    if (step === null) return;
    let live = true;
    let timer = 0;
    const frame = requestAnimationFrame(() => {
      const target = element(targets[steps[step].key]);
      if (!target) return step + 1 < steps.length ? go(step + 1) : finish();
      setTotal(steps.filter(({ key }) => element(targets[key])).length);
      timer = window.setTimeout(() => {
        if (!live) return;
        const found = measure(target);
        setBox(found);
        const to = { x: found.left + Math.min(found.width / 2, 120), y: found.top + Math.min(found.height / 2, 28) };
        const from = spot.current ?? { x: to.x + 140, y: to.y + 110 };
        spot.current = to;
        if (still() || !pointer.current || !ripple.current) return setShown(true);
        const show = () => live && setShown(true);
        glide(pointer.current, ripple.current, from, to).then(show, show);
      }, bringIn(target, steps[step].edge));
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [step, go, finish]);

  // The ring and note follow their target as the page scrolls or resizes.
  useEffect(() => {
    if (step === null) return;
    let frame = 0;
    const follow = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const found = find(targets[steps[step].key]);
        if (found) setBox(found);
      });
    };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    const close = (event: KeyboardEvent) => event.key === "Escape" && finish();
    window.addEventListener("keydown", close);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("keydown", close);
    };
  }, [step, finish]);

  const replay = <button type="button" className="eg-replay" aria-label="How to edit" title="How to edit" onClick={() => { spot.current = null; go(0); }}>
    <MousePointerClick size={14} strokeWidth={1.8} aria-hidden="true" /><span>How to edit</span></button>;
  if (step === null) return replay;

  const last = step >= total - 1;
  const { title, words } = steps[step];
  // The note sits under its target, or above it where there is no room below, kept inside the screen.
  const below = box ? box.top + box.height + 190 < window.innerHeight : true;
  const noteStyle = box ? {
    left: Math.max(12, Math.min(box.left, window.innerWidth - 332)),
    top: below ? box.top + box.height + 14 : undefined,
    bottom: below ? undefined : window.innerHeight - box.top + 14,
  } as CSSProperties : undefined;

  return <>
    {replay}
    {createPortal(<div className="eg" data-shown={shown || undefined}>
      {box && <div className="eg-ring" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} aria-hidden="true" />}
      <div ref={ripple} className="eg-ripple" aria-hidden="true"><span /></div>
      <div ref={pointer} className="eg-pointer" aria-hidden="true" data-still={still() || undefined}>
        <svg width="22" height="24" viewBox="0 0 22 24"><path d="M2 1.5 19 12l-7.6 1.6L7.3 21z" fill="#14232e" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
      </div>
      {shown && box && <div key={step} className="eg-note" style={noteStyle} role="dialog" aria-label={title} data-below={below || undefined}>
        <strong>{title}</strong>
        <p>{words}</p>
        <div className="eg-acts">
          {total > 1 && <span className="eg-count">{step + 1} of {total}</span>}
          {!last && <button type="button" className="eg-skip" onClick={finish}>Skip</button>}
          <button type="button" className="eg-next" autoFocus onClick={() => (last ? finish() : go(step + 1))}>{last ? "Got it" : "Next"}</button>
        </div>
      </div>}
    </div>, document.body)}
  </>;
}
