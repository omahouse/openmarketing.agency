/**
 * An icon button that opens a preview full size in a modal, for a preview drawn in a narrow card or column. Its styles
 * are in native-preview.css, which every page with a preview loads.
 */

"use client";

import type { ReactNode, SyntheticEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Maximize2, X } from "lucide-react";

// The modal is portalled, but React still bubbles its events to the card around the button. A card that opens its draft
// on a click must not get a click on the backdrop.
const keep = (event: SyntheticEvent) => event.stopPropagation();

export function ExpandPreview({ title, children }: { title: string; children: ReactNode }) {
  return <Dialog.Root>
    <Dialog.Trigger className="np-expand" aria-label={`Open ${title} full size`} title="Open full size">
      <Maximize2 size={15} aria-hidden="true" />
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="np-expand-overlay" onClick={keep} />
      <Dialog.Content className="np-expand-modal" aria-describedby={undefined} onClick={keep} onKeyDown={keep}>
        <header className="np-expand-head">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close className="np-expand" aria-label="Close"><X size={17} aria-hidden="true" /></Dialog.Close>
        </header>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
