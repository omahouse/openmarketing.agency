/** Pieces every Channels connect dialog shares: numbered steps, labelled fields and the footer with the full guide. */

import type { ReactNode } from "react";

import { ChannelGuidePanel } from "@/components/channel-setup-guide";
import type { MessagingApp } from "@/components/design-system";

/** Short numbered steps, each number on a warm pebble. */
export function DialogSteps({ children, className }: { children: ReactNode; className?: string }) {
  return <ol className={className ? `chn-steps ${className}` : "chn-steps"}>{children}</ol>;
}

/** A field's label, with the red star the design puts on fields that must be filled. */
export function FieldLabel({ htmlFor, required, children }: { htmlFor: string; required: boolean; children: ReactNode }) {
  return (
    <label className="chn-label" htmlFor={htmlFor}>
      {children}
      {required && <span className="chn-required" aria-hidden="true">*</span>}
    </label>
  );
}

/** The whole setup guide, shown in place of the short steps while "Full setup guide" is open. */
export function DialogGuide({ platform, open }: { platform: MessagingApp; open: boolean }) {
  return <div className="chn-guide" hidden={!open}><ChannelGuidePanel platform={platform} /></div>;
}

/** The dialog's last row: the full guide on the left, then the dialog's own actions. */
export function DialogFoot({ guide, onGuide, tall, children }: {
  guide: boolean;
  onGuide: () => void;
  /** The row under WhatsApp's QR code, drawn taller while no status line sits above it. */
  tall?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="chn-foot" data-tall={tall || undefined}>
      <button type="button" className="chn-guide-link" aria-expanded={guide} onClick={onGuide}>
        {guide ? "Back to the steps" : <>Full setup guide <span aria-hidden="true">↗</span></>}
      </button>
      <span className="chn-foot-space" />
      {children}
    </div>
  );
}

/** A small turning circle for something still in progress. */
export function Spinner() {
  return (
    <svg className="chn-spinner" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5" stroke="#d9d4cc" strokeWidth="1.5" />
      <path d="M8 1.5A6.5 6.5 0 0 1 14.5 8" stroke="#4a5660" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
