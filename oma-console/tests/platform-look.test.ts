/** A campaign card's tools: every tool the campaign uses, then the platforms its posts went to that aren't among them. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { campaignChannels } from "../lib/platform-look";

test("a card adds only the post platforms its tools don't already show, each once", () => {
  assert.deepEqual(campaignChannels(["reddit", "dataforseo"], []), [], "a new campaign shows its tools alone");
  assert.deepEqual(campaignChannels(["reddit", "x"], ["Reddit", "twitter", "linkedin", "linkedin", ""]), ["linkedin"]);
  assert.deepEqual(campaignChannels([], ["instagram"]), ["instagram"]);
});
