/** OMA's thoughts as the setup chat writes them out: whole when they come in, bit by bit on the screen. */

import assert from "node:assert/strict";
import test from "node:test";

import { addThoughts, noThoughts, writeOn, written, type Thought, type ThoughtStream } from "@/lib/thinking-stream";

const thought = (text: string): Thought => ({ kind: "thought", name: "", text });
const tool = (text: string): Thought => ({ kind: "tool", name: "web_search", text });
const words = (stream: ThoughtStream) => written(stream).map(({ text }) => text);

/** Writes until nothing is left, and counts the goes it took. */
function finish(stream: ThoughtStream, each: (stream: ThoughtStream) => void = () => {}) {
  let goes = 0;
  for (let next = writeOn(stream); next !== stream; next = writeOn(stream)) {
    stream = next;
    each(stream);
    assert.ok(++goes < 5000, "it never ends");
  }
  return { stream, goes };
}

test("thoughts from before the screen opened are there at once, and the newest one is written out", () => {
  let stream = addThoughts(noThoughts, [thought("First."), tool("Opened example.com"), thought("Second thought."), tool("Read it")], true);
  assert.deepEqual(words(stream), ["First.", "Opened example.com"]);
  stream = writeOn(stream);
  assert.deepEqual(words(stream), ["First.", "Opened example.com", "Se"]);
  stream = finish(stream).stream;
  assert.deepEqual(words(stream), ["First.", "Opened example.com", "Second thought.", "Read it"]);
  assert.deepEqual(words(addThoughts(stream, [thought("Again.")], true)), [], "opened again, they replace what was there");
});

test("what comes later goes on after it, and a tool isn't told twice in a row", () => {
  let { stream } = finish(addThoughts(noThoughts, [thought("One."), tool("Checked your workspace")]));
  stream = addThoughts(stream, [tool("Checked your workspace"), thought("Two."), tool("Checked your workspace")]);
  assert.deepEqual(words(stream), ["One.", "Checked your workspace"], "nothing new is written yet");
  assert.deepEqual(words(finish(stream).stream), ["One.", "Checked your workspace", "Two.", "Checked your workspace"]);
  assert.equal(writeOn(noThoughts), noThoughts, "and with nothing to write, nothing is drawn again");
});

test("a long thought is written faster, so the screen never falls far behind", () => {
  const goes = (length: number) => finish(addThoughts(noThoughts, [thought("a".repeat(length))])).goes;
  assert.ok(goes(300) * 40 >= 4000, "a short one takes a few seconds");
  assert.ok(goes(3000) * 40 <= 25_000, "the longest one is done before the next few come");
});

test("an emoji is never shown in half", () => {
  finish(addThoughts(noThoughts, [thought("a 👍👍👍👍 b")]), (stream) => {
    for (const text of words(stream)) assert.ok(text.isWellFormed(), JSON.stringify(text));
  });
});
