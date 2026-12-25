/**
 * How wide a draft is drawn, so the open view in Approvals and the draft's edit page show the same post at the same size.
 */

import { draftShape, type Draft } from "@/lib/draft-identity";

/** The width of each look, in pixels, as its platform draws it. */
const widths: Record<string, number> = {
  instagram: 484, x: 580, twitter: 580, threads: 580, bluesky: 580, mastodon: 580, linkedin: 560, facebook: 560, reddit: 692,
  youtube: 830, tiktok: 420, pinterest: 760, email: 664, blog: 704, listing: 784, launch: 784, "pull-request": 778, reply: 740,
  profile: 720, "launch-page": 1040,
};

/** Which look a draft gets, by what it is first and its platform second. */
export function lookOf(item: Draft) {
  switch (draftShape(item)) {
    case "launch": return "launch";
    case "listing": return "listing";
    case "pull-request": return "pull-request";
    case "newsletter": return "email";
    case "article": return "blog";
    case "profile": return "profile";
    default: return item.platform;
  }
}

export const lookWidth = (look: string) => widths[look] ?? 600;

/** The width of the open view's post: Product Hunt's is its whole launch page, sidebar and all. */
export function openWidth(item: Draft) {
  const look = lookOf(item);
  return lookWidth(look === "launch" && item.platform === "product-hunt" ? "launch-page" : look);
}
