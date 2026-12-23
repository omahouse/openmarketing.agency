/**
 * The words the edit page's show-how plays with, made from the draft's own caption so the example fits every draft:
 * a phrase typed into it, the request asked of OMA, and the two versions OMA's example reply offers. Nothing here is
 * saved or sent; the show-how puts the caption back when it ends.
 */

import { joinTags, splitTags } from "@/lib/caption-tags";

/** What the show-how types into the caption, to show the words change where they are clicked. */
export const demoTyping = " Your own words go here.";

/** What the show-how asks OMA, as the design's demo does. */
export const demoRequest = "Shorter, end with a question";

/** A sentence that ends as one, cut at a word near `limit` characters when it runs long. One ending in an emoji or
 * other mark is left as it is. */
function sentence(text: string, limit: number) {
  let words = text.trim();
  if (words.length > limit) words = words.slice(0, words.lastIndexOf(" ", limit) > 20 ? words.lastIndexOf(" ", limit) : limit).replace(/[\s,;:–—-]+$/, "");
  return /[\p{L}\p{N}]$/u.test(words) ? words + "." : words;
}

/** Two shorter versions of a caption that end with a question, its hashtags kept after the words: its first line, and
 * its next one ending with the caption's own question when it asks one. */
export function demoVersions(text: string): [string, string] {
  const { body, tags, joiner } = splitTags(text.trim());
  const parts = body.split(/\n+|(?<=[.!?…])\s+/).map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
  const first = parts[0] ?? "Here is the post";
  const asked = [...parts].reverse().find((part) => part.endsWith("?") && part !== first);
  const next = parts.find((part, index) => index > 0 && part !== asked) ?? first;
  return [joinTags(`${sentence(first, 90)} What do you think?`, tags, joiner),
    joinTags(`${sentence(next, 70)} ${asked && asked.length <= 60 ? asked : "Which part is your favourite?"}`, tags, joiner)];
}
