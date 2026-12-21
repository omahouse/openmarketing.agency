import assert from "node:assert/strict";
import test from "node:test";

import { gapTool, suggestedFromGaps } from "../lib/suggested-tools";

test("reads the tool a measure's gap names", () => {
  assert.equal(gapTool("Needs Google Analytics"), "Google Analytics");
  assert.equal(gapTool("Needs Reddit connected."), "Reddit");
  assert.equal(gapTool("needs a Search Console account"), "Search Console");
  assert.equal(gapTool("Not tracked by the platform"), null);
});

test("suggests each tool once, with every measure it unlocks, and skips tools the campaign has", () => {
  const gaps = [
    { label: "Site visits", reason: "Needs Google Analytics" },
    { label: "Saves", reason: "Needs Instagram" },
    { label: "Sign-ups", reason: "Needs Google Analytics" },
    { label: "Reach", reason: "Only in the app" },
  ];
  assert.deepEqual(suggestedFromGaps(gaps, (name) => name === "Instagram"),
    [{ name: "Google Analytics", measures: ["Site visits", "Sign-ups"] }]);
});
