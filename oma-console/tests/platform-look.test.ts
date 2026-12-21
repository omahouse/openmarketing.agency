/** A campaign card's channels: what the campaign is set up to post to, before and after it posts. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { campaignChannels } from "../lib/platform-look";

test("a campaign's channels are its publishing tools first, then where its posts went, each once", () => {
  assert.deepEqual(campaignChannels(["reddit", "dataforseo", "x"], []), ["reddit", "x"], "a new campaign shows its tools, not its research ones");
  assert.deepEqual(campaignChannels(["reddit"], ["Reddit", "twitter", "linkedin", ""]), ["reddit", "x", "linkedin"]);
  assert.deepEqual(campaignChannels([], ["instagram"]), ["instagram"]);
  assert.deepEqual(campaignChannels(["constructor"], []), []);
});
