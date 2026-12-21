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
