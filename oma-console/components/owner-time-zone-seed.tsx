/** Gives OMA the browser's time zone once, as a first guess. The agent saves it only when no zone is saved yet. */

"use client";

import { useEffect } from "react";

import { browserTimeZone } from "@/lib/time-zone";

const SENT = "oma-time-zone-sent";

export function OwnerTimeZoneSeed() {
  useEffect(() => {
    const zone = browserTimeZone();
    try {
      if (!zone || localStorage.getItem(SENT) === zone) return;
    } catch {
      return;
    }
    void fetch("/api/settings/time-zone", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timezone: zone, onlyIfEmpty: true }),
    }).then((response) => {
      // Mark it sent only once OMA answered, so a stack that is still starting gets it on the next visit.
      if (response.ok) localStorage.setItem(SENT, zone);
    }, () => undefined);
  }, []);
  return null;
}
