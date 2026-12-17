/**
 * A picture inside agent Markdown. It shows only where a draft preview gives the draft's own files; everywhere else
 * the picture stays its words, as in the VM renderer, so a document never loads an image from an address an agent wrote.
 */

"use client";

import { createContext, useContext } from "react";

/** Finds the draft file a Markdown picture names (`images/step-1.png`), or nothing. */
export type FindImage = (src: string) => { url: string; alt: string } | undefined;

export const MarkdownImages = createContext<FindImage | null>(null);

export function MarkdownImage({ src, alt }: { src: string; alt: string }) {
  const image = useContext(MarkdownImages)?.(src);
  if (!image) return <>{alt}</>;
  // Draft files come from the Console's own preview store.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="doc-image" src={image.url} alt={alt || image.alt} loading="lazy" referrerPolicy="no-referrer" />;
}
