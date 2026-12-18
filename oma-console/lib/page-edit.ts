/**
 * A draft that changes a page that is already live (a title fix, a refresh, a rewrite, a thumbnail, a technical fix):
 * what changes, where a person sees it, what stays, and what could hurt the page. The page fields carry the page's
 * value now in `current`; a new page has no `current` anywhere, so it never reads as an edit.
 */

import type { PageField } from "@/lib/article-page";
import { blogs, docsPage, type Draft } from "@/lib/draft-identity";

/** Where a change shows: in search results, when the link is shared, on the page, only to search engines, or the address. */
export type EditPlace = "search" | "social" | "page" | "behind" | "address";
export type EditKind = "title" | "refresh" | "rewrite" | "thumbnail" | "edit";
export type FieldChange = PageField & { place: EditPlace; changed: boolean; added: boolean; section: boolean };

const PLACES: Record<string, EditPlace> = {
  title: "search", "seo title": "search", description: "search", "meta description": "search",
  url: "address", slug: "address", redirect: "address",
  "social title": "social", "social description": "social", "social image": "social",
  "og title": "social", "og description": "social", "og image": "social",
  h1: "page", byline: "page", author: "page", updated: "page", changelog: "page", thumbnail: "page", "featured image": "page",
  schema: "behind", canonical: "behind", index: "behind", robots: "behind", categories: "behind", category: "behind", tags: "behind",
};

const key = (label: string) => label.trim().toLowerCase();
const sectionLabel = (label: string) => /^(section|body)\b/i.test(label.trim());

export function placeOf(label: string): EditPlace {
  return sectionLabel(label) ? "page" : PLACES[key(label)] ?? "page";
}

/** Whether this blog or docs draft changes a live page rather than adding a new one. */
export function changesLivePage(fields: readonly PageField[] | undefined | null): boolean {
  return Boolean(fields?.some((field) => field.current != null));
}

/** A blog or docs draft whose page fields carry the live page's values: it changes that page. */
export function livePageEdit(item: Pick<Draft, "platform" | "kind"> & { content: { fields?: readonly PageField[] | null } }): boolean {
  return (blogs.has(item.platform) || docsPage(item)) && changesLivePage(item.content.fields);
}

/** The last part of a page address: the slug a live page has now, when the draft does not say it. */
function slugOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname.split("/").filter(Boolean).pop() ?? null;
  } catch {
    return null;
  }
}

export function fieldChanges(fields: readonly PageField[]): FieldChange[] {
  // A live page always has a slug: when the draft leaves out its value now, it is the last part of the live address.
  const liveUrl = fields.find((field) => key(field.label) === "url")?.current;
  return fields.map((field) => {
    const derived = field.current == null && key(field.label) === "slug" ? slugOf(liveUrl) : null;
    if (derived !== null) field = { ...field, current: derived };
    const added = field.current == null;
    return {
      ...field, place: placeOf(field.label), section: sectionLabel(field.label), added,
      changed: added ? Boolean(field.value) : field.current !== field.value,
    };
  });
}

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** What kind of edit it is, for the card's label. */
export function editKind(changes: readonly FieldChange[], text: string, newCover: boolean): EditKind {
  const changed = changes.filter((change) => change.changed);
  if (changed.some((change) => change.section)) return "refresh";
  if (changed.some((change) => ["updated", "changelog"].includes(key(change.label))) && words(text) > 150) return "rewrite";
  if (changed.length && changed.every((change) => change.place === "search" || change.place === "social")) return "title";
  if (!changed.length && newCover) return "thumbnail";
  return "edit";
}

export const editKindLabel: Record<EditKind, string> = {
  title: "Title fix", refresh: "Refresh", rewrite: "Rewrite", thumbnail: "New thumbnail", edit: "Edit",
};

export type EditRisk = { level: "high" | "medium"; text: string };

/** What could hurt the page, in plain words, the worst first. */
/** Whether the change takes the page out of search results. */
export function hidesFromSearch(changes: readonly FieldChange[]): boolean {
  return changes.some((change) => ["index", "robots"].includes(key(change.label)) && change.changed && /noindex/i.test(change.value));
}

export function editRisks(changes: readonly FieldChange[]): EditRisk[] {
  const risks: EditRisk[] = [];
  const changed = (...labels: string[]) => changes.find((change) => change.changed && !change.added && labels.includes(key(change.label)));
  const index = changes.find((change) => ["index", "robots"].includes(key(change.label)) && change.changed);
  if (index && /noindex/i.test(index.value)) {
    risks.push({ level: "high", text: "Hides the page from search results." });
  }
  if (changed("url", "slug")) {
    risks.push({ level: "high", text: "Changes the page's address. Old links and search results point to the old address until a redirect is in place." });
  }
  if (changed("canonical")) {
    risks.push({ level: "high", text: "Tells search engines that another address is the main version of this page." });
  }
  const removed = changes.filter((change) => change.section && change.changed && !change.value.trim());
  if (removed.length) risks.push({ level: "medium", text: `Removes ${removed.length === 1 ? "a section" : `${removed.length} sections`} of the page.` });
  return risks;
}

/** Google cuts a title near 60 characters and a description near 160: the part a searcher sees, and whether it is cut. */
export function cutAt(text: string, limit: number): { shown: string; cut: boolean } {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return { shown: clean, cut: false };
  const room = clean.slice(0, limit - 1);
  const space = room.lastIndexOf(" ");
  return { shown: (space > limit * 0.6 ? room.slice(0, space) : room).replace(/[\s,.;:–—-]+$/, "") + " …", cut: true };
}

export const SEARCH_LIMITS = { title: 60, description: 160 } as const;

/** "presenton.ai › blogs › async-presentation-api" for the search result's address line. */
export function searchAddress(url: string): string {
  try {
    const { host, pathname } = new URL(url);
    const parts = pathname.split("/").filter(Boolean);
    return [host.replace(/^www\./, ""), ...parts].join(" › ");
  } catch {
    return url;
  }
}
