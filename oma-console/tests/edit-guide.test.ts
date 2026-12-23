/** Verifies the edit page's show-how: it starts as a quiet "How to edit" in the footer and plays only in the browser, and
 * the example versions it shows are made from the draft's own caption. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { EditGuide } from "../components/edit-guide";
import { demoVersions } from "../lib/edit-guide-story";

test("before the browser plays it, the show-how is only a How to edit button: no ring, pointer or caption", () => {
  const html = renderToStaticMarkup(createElement(EditGuide, { ready: true }));
  assert.match(html, /class="eg-replay"/);
  assert.match(html, /aria-label="How to edit"/);
  assert.match(html, /<span>How to edit<\/span>/);
  assert.doesNotMatch(html, /eg-ring|eg-pointer|eg-say|eg-bar|eg-thread/);
});

test("the example versions come from the draft's own caption, shorter, end with a question and keep its hashtags", () => {
  const caption = "Two venues on one day, and one outfit that works for both. Here are 3 ways to style it for a noon ceremony and dinner ✨\n\n#weddingguest #kathmandu";
  const [first, second] = demoVersions(caption);
  assert.equal(first, "Two venues on one day, and one outfit that works for both. What do you think?\n\n#weddingguest #kathmandu");
  assert.equal(second, "Here are 3 ways to style it for a noon ceremony and dinner ✨ Which part is your favourite?\n\n#weddingguest #kathmandu");
  // A caption's lines are its sentences, and its own question ends the second version.
  assert.deepEqual(demoVersions("Five ways to wear the linen shirt this winter 🤍\n\nLayer it, tuck it, knot it — swipe for all five looks. Which one is yours?\n\n#linen"), [
    "Five ways to wear the linen shirt this winter 🤍 What do you think?\n\n#linen",
    "Layer it, tuck it, knot it — swipe for all five looks. Which one is yours?\n\n#linen",
  ]);
  // One long sentence is cut at a word, and an empty caption still gives two versions.
  const [long] = demoVersions("word ".repeat(60).trim());
  assert.ok(long.length < 120 && long.endsWith("What do you think?"));
  assert.equal(demoVersions("").length, 2);
});
