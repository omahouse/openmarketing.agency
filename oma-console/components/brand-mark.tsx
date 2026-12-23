/**
 * The brand's mark (its logo) for previews that draw a product's logo tile, such as a directory listing. A page that
 * loads the workspace hands each campaign's mark down with `BrandMarks`; a part of the page that shows one campaign's
 * drafts says which with `campaign`. A preview reads it with `useBrandMark` and falls back to a letter without one.
 */

"use client";

import { createContext, useContext, type ReactNode } from "react";

type Marks = { marks: Record<string, string>; campaign?: string };

const BrandMarkContext = createContext<Marks>({ marks: {} });

/** Hands the campaigns' marks down, or (with only `campaign`) says which campaign the drafts below belong to. */
export function BrandMarks({ marks, campaign, children }: { marks?: Record<string, string>; campaign?: string; children: ReactNode }) {
  const outer = useContext(BrandMarkContext);
  return <BrandMarkContext.Provider value={{ marks: marks ?? outer.marks, campaign: campaign ?? outer.campaign }}>
    {children}
  </BrandMarkContext.Provider>;
}

/** The mark of the campaign the preview belongs to; when that isn't known, the workspace's one mark if all agree. */
export function useBrandMark(): string | undefined {
  const { marks, campaign } = useContext(BrandMarkContext);
  if (campaign) return marks[campaign];
  const all = new Set(Object.values(marks));
  return all.size === 1 ? [...all][0] : undefined;
}
