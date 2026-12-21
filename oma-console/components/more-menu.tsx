/** A row's quiet ⋮ button and the short list of what can be done to it, as the design draws tool rows. */

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EllipsisVertical } from "lucide-react";

export type MoreItem = { label: string; onSelect: () => void; disabled?: boolean; danger?: boolean };

export function MoreMenu({ label, items, disabled }: { label: string; items: MoreItem[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <span className="more-menu" ref={box}>
      <button type="button" className="more-menu-button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
        aria-controls={id} disabled={disabled} onClick={() => setOpen(!open)}>
        <EllipsisVertical size={18} strokeWidth={2} aria-hidden="true" />
      </button>
      {open && (
        <span className="more-menu-list" id={id} role="menu">
          {items.map((item) => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled} data-danger={item.danger || undefined}
              onClick={() => { setOpen(false); item.onSelect(); }}>{item.label}</button>
          ))}
        </span>
      )}
    </span>
  );
}
