/**
 * The short note an Instant tool carries: it runs on the organization's prepaid Composio wallet, so it does nothing
 * until Instant Toolkits is on for the Composio project and the wallet has credits. Links go straight to both pages.
 * Composio's API doesn't report the balance to a project key, so the note links to Billing rather than showing it.
 */

import { Wallet } from "lucide-react";
import { composioInstantSettingsUrl, composioWalletUrl } from "@/lib/campaign-tools-view";

/** Styled by `composio-wallet-note.css`, which the pages that show it import (SSR tests can't load CSS). */
export function ComposioWalletNote({ name, className }: { name?: string; className?: string }) {
  const subject = name ?? "Instant tools";
  return (
    <div className={className ? `composio-wallet ${className}` : "composio-wallet"} data-tint="lemon" role="note">
      <Wallet className="composio-wallet-icon" size={16} strokeWidth={2.2} aria-hidden="true" />
      <p>
        <strong>Paid from your Composio wallet.</strong> {subject} {name ? "does" : "do"} nothing until Instant is on
        for your Composio project and the wallet has credits. Each call is charged; calls stop when the credits run out.
        <span className="composio-wallet-links">
          <a href={composioInstantSettingsUrl} target="_blank" rel="noreferrer">Turn on Instant</a>
          <a href={composioWalletUrl} target="_blank" rel="noreferrer">Check wallet &amp; add credits</a>
        </span>
      </p>
    </div>
  );
}
