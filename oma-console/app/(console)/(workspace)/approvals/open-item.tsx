/**
 * The one open view every approval shares, whatever its platform. On the left is what it is about, whole: the post the
 * way its platform shows it, to read and to copy. Nothing is changed here; that is the edit page's. On the right are who
 * it is from, where it stands and what it needs, with the decisions pinned at the bottom. In a narrow room (a phone, the
 * chat) the right side follows under the left.
 */

"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";

import { BrandMarks } from "@/components/brand-mark";
import { launchFormFields } from "@/components/launch-preview";
import { NativePreview } from "@/components/native-preview";
import { draftWords } from "@/lib/draft-words";
import { openWidth } from "@/lib/look-width";
import type { CampaignPublication } from "@/lib/server/agent-publications";

export function OpenItem({ head, sheet, children, dock }: {
  /** Where it goes, its state and its campaign, across the top. */
  head: ReactNode;
  /** What it is about; none leaves the rest in one column. */
  sheet?: ReactNode;
  children: ReactNode;
  /** What the reviewer decides, kept in view while the rest scrolls. */
  dock?: ReactNode;
}) {
  return <>
    <div className="apx-open-head">{head}</div>
    <div className="apx-open-panes" data-alone={sheet ? undefined : ""}>
      {sheet && <div className="apx-open-sheet">{sheet}</div>}
      <div className="apx-open-side">{children}{dock && <div className="ap-dock">{dock}</div>}</div>
    </div>
  </>;
}

/** Copies the words and says so for a moment. */
export function CopyText({ words, label = "Copy text" }: { words: string; label?: string }) {
  const [state, setState] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!state) return;
    const timer = window.setTimeout(() => setState(undefined), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  if (!words.trim()) return null;
  return <button type="button" className="apx-copy" data-state={state} onClick={() => {
    void Promise.resolve(navigator.clipboard?.writeText(words) ?? Promise.reject(new Error("no clipboard")))
      .then(() => setState("copied"), () => setState("failed"));
  }}>
    {state === "copied" ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={14} strokeWidth={2} aria-hidden="true" />}
    <span role="status">{state === "copied" ? "Copied" : state === "failed" ? "Couldn’t copy. Select the text instead." : label}</span>
  </button>;
}

/** The post at its platform's own width, whole, with a button that copies its words. */
export function PostSheet({ campaignId, item }: { campaignId: string; item: CampaignPublication }) {
  const board = item.kind === "product-launch" ? launchFormFields(item.platform) : undefined;
  return <div className="apx-sheet" style={{ "--apx-sheet": `${openWidth(item)}px` } as CSSProperties}>
    <div className="apx-sheet-bar"><CopyText words={draftWords(item, board)} /></div>
    <BrandMarks campaign={campaignId}><NativePreview item={item} full whole /></BrandMarks>
  </div>;
}
