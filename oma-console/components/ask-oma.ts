/**
 * Lets a page hand something to the workspace chat beside it, such as the calendar's "How should OMA unblock this?":
 * the chat unfolds with a chip naming what it is about and the words waiting in its box.
 */

"use client";

import { createContext, useContext, useEffect } from "react";

export type AskOma = (about: {
  /** What the chip names, such as "Rewrite the pricing page". */
  label: string;
  /** Sent ahead of the person's words, so OMA knows exactly what they mean. */
  prefix: string;
  /** Words put in the box, ready to send or change. */
  text?: string;
}) => void;

export const AskOmaContext = createContext<AskOma | null>(null);

/** The shell's hand-off to its chat, or null where the page has no chat beside it. */
export const useAskOma = () => useContext(AskOmaContext);

/** Names what the chat beside the page is about for as long as the page shows, such as a campaign on its own page. */
export const ChatScopeContext = createContext<((label: string | undefined) => void) | null>(null);

/** The page names its scope while it is open; the chat shows it on a chip over its box and greets for it. */
export function useChatScope(label: string | undefined) {
  const set = useContext(ChatScopeContext);
  useEffect(() => {
    if (!set) return;
    set(label);
    return () => set(undefined);
  }, [set, label]);
}
