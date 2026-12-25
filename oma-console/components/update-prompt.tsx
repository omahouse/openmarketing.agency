/**
 * The pop-up that says a new OMA version is out. Each version shows once: opening it is enough, however it is closed, and
 * so is seeing the version in Settings. The sidebar's "Update OMA" stays for later.
 */

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Cushion } from "@/components/design-system";
import { HarborDialog } from "@/components/design-system/dialog";
import { releaseNotesUrl, rememberAnnounced, updateAnnounced } from "@/lib/updates";

/** Give it the version as its `key`, so a newer one starts over. `onUpdatesPage`: the page itself already shows the version. */
export function UpdatePrompt({ from, to, onUpdatesPage }: { from: string; to: string; onUpdatesPage: boolean }) {
  const [open, setOpen] = useState(() => !onUpdatesPage && !updateAnnounced(to));
  useEffect(() => rememberAnnounced(to), [to]);
  if (!open || onUpdatesPage) return null;
  const close = () => setOpen(false);
  return (
    <HarborDialog title={`OMA ${to} is available`} onClose={close}
      // It can open while someone types, so no button takes the focus and a key press can't answer it.
      onOpenAutoFocus={(event) => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
      description={<>You have {from}. <a href={releaseNotesUrl(to)} target="_blank" rel="noreferrer">See what’s new</a></>}>
      <div className="ds-dialog-foot">
        <Cushion type="button" size="control" onClick={close}>Not now</Cushion>
        <Cushion asChild tone="navy" size="control"><Link href="/settings/updates" onClick={close}>Go to update</Link></Cushion>
      </div>
    </HarborDialog>
  );
}
