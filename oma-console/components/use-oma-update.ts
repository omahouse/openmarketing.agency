"use client";

/**
 * Whether an OMA update waits or runs, for the sidebar and the pop-up about a new version. It asks when the Console opens, when the window comes back into
 * focus and every ten minutes, and every few seconds while an update runs. Until it knows, it says nothing.
 */

import { useEffect, useState } from "react";

import { fetchUpdates, isUpdating, type UpdateStatus } from "@/lib/updates";

const tenMinutes = 10 * 60_000, whileUpdating = 5_000;

export function useOmaUpdate(): { updating: boolean; from: string; to: string } | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const updating = isUpdating(status);
  useEffect(() => {
    let stale = false;
    // No answer is normal while an update restarts the host's services, so the last one stays.
    const read = () => { void fetchUpdates().then((answer) => { if (!stale && answer.status) setStatus(answer.status); }); };
    read();
    const timer = window.setInterval(read, updating ? whileUpdating : tenMinutes);
    const onFocus = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      stale = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [updating]);
  if (updating) return { updating, from: status!.operation!.from, to: status!.operation!.to };
  return status?.available && status.latest && status.editable !== false ? { updating, from: status.installed, to: status.latest } : null;
}
