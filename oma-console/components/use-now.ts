/** The reader's clock, to the minute, for "2 h ago" and "Tue 09:00": null while the server renders, so both agree. */

"use client";

import { useSyncExternalStore } from "react";

const second = 1_000;
const minute = 60_000;

function subscribe(notify: () => void) {
  const timer = window.setInterval(notify, minute / 2);
  return () => window.clearInterval(timer);
}

const browserMinute = () => Math.floor(Date.now() / minute) * minute;
const serverMinute = () => null;

export function useNow() {
  return useSyncExternalStore(subscribe, browserMinute, serverMinute);
}

function subscribeSecond(notify: () => void) {
  const timer = window.setInterval(notify, second / 2);
  return () => window.clearInterval(timer);
}

const browserSecond = () => Math.floor(Date.now() / second) * second;

/** The same clock to the second, for a timer that runs on screen, such as "Thinking · 1:12"; to the minute when off. */
export function useSeconds(on: boolean) {
  return useSyncExternalStore(on ? subscribeSecond : subscribe, on ? browserSecond : browserMinute, serverMinute);
}
