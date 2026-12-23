/**
 * Where a card's popover and the calendar's panel sit: beside the column or the day they opened from, on whichever side
 * has room, with their pointer on the card and never off the screen. They look for the card again each time, so they
 * follow it while the page scrolls, as they grow and when a new time moves it, and close on Escape or a press anywhere
 * else. On a phone they are a sheet along the bottom of the screen (calendar.css).
 */

"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

const phone = "(max-width: 640px)";
/** How far they keep from the screen's edges. */
const edge = 16;

/** The card, stack or day the board names `key` (`data-cal-card`), and the cell it is in, which says how much room to leave. */
function anchorOf(key: string) {
  const opener = document.querySelector(`[data-cal-card="${CSS.escape(key)}"]`);
  if (!opener) return null;
  const cell = opener.closest("[data-cal-cell]");
  // A day opens from its date: the pointer is on its first card.
  const at = opener.matches(".cal-card, .cal-stack") ? opener : cell?.querySelector(".cal-card") ?? opener;
  return { box: (cell ?? opener).getBoundingClientRect(), at: at.getBoundingClientRect(), gap: Number(cell?.getAttribute("data-cal-cell") ?? 14) };
}

function place(panel: HTMLElement, key: string | null, lift: number) {
  const { offsetWidth: width, offsetHeight: height } = panel;
  const lowest = Math.max(edge, window.innerHeight - height - edge);
  const from = key === null ? null : anchorOf(key);
  if (window.matchMedia(phone).matches) {
    panel.style.removeProperty("left");
    panel.style.removeProperty("top");
    delete panel.dataset.side;
  } else if (from) {
    const { box, at, gap } = from;
    const right = box.right + gap + width <= window.innerWidth - edge;
    const middle = at.top + Math.min(at.height, 106) / 2;
    const top = Math.min(lowest, Math.max(edge, middle - lift));
    panel.style.left = `${right ? box.right + gap : Math.max(edge, box.left - gap - width)}px`;
    panel.style.top = `${top}px`;
    panel.style.setProperty("--pointer", `${Math.min(Math.max(24, middle - top), height - 24)}px`);
    panel.dataset.side = right ? "right" : "left";
  } else if (!("placed" in panel.dataset)) {
    panel.style.left = `${(window.innerWidth - width) / 2}px`;
    panel.style.top = `${Math.min(lowest, Math.max(edge, (window.innerHeight - height) / 2))}px`;
  } else {
    // Its card has left the days shown: it stays where it was, pointing at nothing.
    delete panel.dataset.side;
  }
  panel.dataset.placed = "";
}

/** `lift` is how far down it its pointer sits when there is room. */
export function useBeside(ref: RefObject<HTMLElement | null>, key: string | null, lift = 88) {
  // The board may have moved the card with any new read, so every render places it again.
  useLayoutEffect(() => { if (ref.current) place(ref.current, key, lift); });
  useEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const again = () => place(panel, key, lift);
    const watch = new ResizeObserver(again);
    watch.observe(panel);
    window.addEventListener("scroll", again, { capture: true, passive: true });
    window.addEventListener("resize", again);
    return () => {
      watch.disconnect();
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("resize", again);
    };
  }, [ref, key, lift]);
}

/** Closes on Escape or a press outside it, and hands focus back to what opened it. `onClose` must keep its identity. */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const from = document.activeElement;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    const press = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // Its own card toggles it, and the dialogs it opens (skip, confirm) sit outside it.
      if (ref.current?.contains(target) || target?.closest?.("[data-cal-card], [role='dialog'], [role='alertdialog']")) return;
      onClose();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    ref.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", press);
      // Focus went with it, unless the person has already moved on, such as to another card.
      if (document.activeElement === document.body && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, [ref, onClose]);
}
