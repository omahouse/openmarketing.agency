/**
 * Sailing in from the first screen: sending the start form marks the tab, and the research screen that opens next
 * plays the design's hand-over once — the sea sinks to its low line, the boat shrinks into its corner, the top bar
 * fades in. The mark outlives the hand-over (4.2s) only briefly, so a later visit opens straight on the calm sea.
 */

import { useEffect, useSyncExternalStore } from "react";

const key = "oma-onboarding-sail-in";
/** When the hand-over has finished on the design's timeline: the top bar is in at 4.2s. */
const handOverMs = 4_200;

export function markSailIn() {
  try {
    window.sessionStorage.setItem(key, "1");
  } catch {
    // Without session storage the research screen simply opens on the calm sea.
  }
}

function sailingIn() {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

const noChanges = () => () => {};

/** Whether this screen opened from the start form. Server renders and full reloads open calm. */
export function useSailIn() {
  const sailing = useSyncExternalStore(noChanges, sailingIn, () => false);
  useEffect(() => {
    if (!sailing) return;
    const done = window.setTimeout(() => {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        // Nothing to forget.
      }
    }, handOverMs);
    return () => window.clearTimeout(done);
  }, [sailing]);
  return sailing;
}
