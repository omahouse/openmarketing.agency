"use client";

/**
 * Whether anything waits in Approvals, for the rail's red dot. It asks on the first page, again on each page the person
 * opens, when the window comes back into focus, and once a minute. Until it knows, and when it can't tell, it says no.
 */

import { useEffect, useState } from "react";

const everyMinute = 60_000;

export function useApprovalsWaiting(pathname: string) {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    let stale = false;
    const read = () => {
      fetch("/api/approvals/waiting", { cache: "no-store" })
        .then((response) => response.ok ? response.json() as Promise<{ waiting?: unknown }> : null)
        .then((body) => { if (!stale && body) setWaiting(typeof body.waiting === "number" && body.waiting > 0); })
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, everyMinute);
    const onFocus = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stale = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [pathname]);
  return waiting;
}
