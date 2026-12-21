/** A caption's closing hashtags come apart as chips and go back together as the same text. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanTag, hashtagCount, joinTags, splitTags } from "../lib/caption-tags";

test("the closing hashtags split off the caption and join back to the same text", () => {
  const text = "One invitation. Two venues. Swipe for 3 ways to style one look ✨ #weddingguest #kathmandu";
  const parts = splitTags(text);
  assert.deepEqual(parts.tags, ["#weddingguest", "#kathmandu"]);
  assert.equal(parts.body, "One invitation. Two venues. Swipe for 3 ways to style one look ✨");
  assert.equal(joinTags(parts.body, parts.tags, parts.joiner), text);

  const blank = "Which one are you wearing?\n\n#weddingguest #ootd";
  const kept = splitTags(blank);
  assert.equal(kept.body, "Which one are you wearing?");
  assert.equal(joinTags(kept.body, [...kept.tags, "#nepaliwedding"], kept.joiner), "Which one are you wearing?\n\n#weddingguest #ootd #nepaliwedding");
});

test("hashtags inside the words stay words, and a caption with none has no chips", () => {
  assert.deepEqual(splitTags("Our #1 tip: book early.").tags, []);
  assert.deepEqual(splitTags("#launch day is here").tags, []);
  assert.equal(joinTags("Book early.", []), "Book early.");
  assert.equal(joinTags("", ["#a", "#b"]), "#a #b");
});

test("a typed hashtag keeps one word after a single #, and every hashtag counts", () => {
  assert.equal(cleanTag("  ##day to night "), "#daytonight");
  assert.equal(cleanTag("#"), "");
  assert.equal(hashtagCount("Two venues #a, then #b #c"), 3);
});
