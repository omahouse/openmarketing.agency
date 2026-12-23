/**
 * A caption's hashtags as the draft editor shows them: the words, then the run of hashtags at the end as chips that
 * can be removed or added to. Splitting and joining give back the same text when nothing changes.
 */

const tagRun = /(\s+)((?:#[\p{L}\p{N}_]+[ \t]*)+)$/u;
const tag = /#[\p{L}\p{N}_]+/gu;

/** The caption's words, its closing hashtags, and what separated them (a space or a blank line). */
export function splitTags(text: string) {
  const match = tagRun.exec(text);
  if (!match || !match[1]) return { body: text, tags: [] as string[], joiner: " " };
  return { body: text.slice(0, match.index), tags: match[2].trim().split(/\s+/), joiner: match[1] };
}

/** The caption again, its hashtags after its words. */
export function joinTags(body: string, tags: string[], joiner = " ") {
  if (!tags.length) return body;
  const words = body.replace(/\s+$/, "");
  return words ? words + (/\n/.test(joiner) ? joiner : " ") + tags.join(" ") : tags.join(" ");
}

/** A typed hashtag as the caption keeps it: one word after a single #, or nothing when there is no word. */
export function cleanTag(typed: string) {
  const word = typed.trim().replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "");
  return word ? "#" + word : "";
}

/** How many hashtags the whole caption holds. */
export const hashtagCount = (text: string) => text.match(tag)?.length ?? 0;

/** How many hashtags a post may carry, where its platform caps them. */
export const hashtagLimits: Partial<Record<string, number>> = { instagram: 30 };

/** The hashtags in some words, as written. */
export const hashtagsIn = (text: string) => text.match(tag) ?? [];

/**
 * Hashtags to offer for a caption: the ones the campaign's other drafts use, those on the same platform first and the
 * most used first, leaving out any the caption has. Nothing is made up: a campaign that uses none offers none.
 */
export function campaignHashtags(drafts: { id: string; platform: string; content: { text: string } }[], item: { id: string; platform: string },
  limit = 12) {
  const counts = new Map<string, { tag: string; same: number; all: number }>();
  for (const draft of drafts) {
    if (draft.id === item.id) continue;
    for (const found of new Set(hashtagsIn(draft.content.text))) {
      const key = found.toLowerCase();
      const entry = counts.get(key) ?? { tag: found, same: 0, all: 0 };
      entry.all++;
      if (draft.platform === item.platform) entry.same++;
      counts.set(key, entry);
    }
  }
  return [...counts.values()].sort((a, b) => b.same - a.same || b.all - a.all).slice(0, limit).map(({ tag: found }) => found);
}
