/**
 * Lets a page hand something to the workspace chat beside it, such as the calendar's "How should OMA unblock this?":
 * the chat unfolds with a chip naming what it is about and the words waiting in its box.
 */

"use client";

import { createContext, useContext } from "react";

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
