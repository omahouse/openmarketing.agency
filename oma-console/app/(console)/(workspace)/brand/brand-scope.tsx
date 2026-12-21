/** Names the brand on the chip of the chat beside the Brand pages, and lets a page hand the chat something to add. */

"use client";

import type { ReactNode } from "react";

import { useAskOma, useChatScope } from "@/components/ask-oma";

export function BrandScope({ name }: { name: string }) {
  useChatScope(name);
  return null;
}

/** Sent ahead of the owner's words, so oma-agent knows which record an added address belongs in. */
export function addressPrefix(channel: string) {
  return `[About the brand's ${channel}. The brand is in oma/brand/config.yaml: save the address I give as the brand's `
    + `${channel}, check it is the brand's own, then tell me what you saved.]`;
}

/**
 * "Add address": opens the chat beside the page on the channel, with "Our <channel> is " in its box, so the owner
 * pastes the address there. A page with no chat beside it draws no button.
 */
export function AskToAdd({ channel, className, children }: { channel: string; className: string; children: ReactNode }) {
  const ask = useAskOma();
  if (!ask) return null;
  return (
    <button type="button" className={className}
      onClick={() => ask({ label: channel, prefix: addressPrefix(channel), text: `Our ${channel} is ` })}>
      {children}
    </button>
  );
}
