/** Verifies that the Facebook look frames one picture the way Facebook's feed shows it. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FeedLook } from "../components/native/feeds";
import type { CampaignPublication } from "../lib/server/agent-publications";

const post = {
  id: "p1", revision: 1, status: "pending_approval", platform: "facebook", kind: "post", awaitingPublisher: false,
  createdAt: "2035-01-01T08:00:00+00:00", account: { id: "page", displayName: "Rosewood Studio", handle: "", avatar: "" },
  accountChoice: null, accountOptions: [],
  content: { text: "The velvet edit is in.", media: [{ assetId: "a", kind: "image", url: "/preview-files/t/01.jpg", alt: "The velvet dress" }] },
  target: null, approval: null, result: null, answers: null, rationale: "", checks: [], author: "",
  scheduledAt: null, scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false,
} as unknown as CampaignPublication;

test("Facebook shows one picture whole in its own shape, and cuts only a picture taller than 2:3", () => {
  const html = renderToStaticMarkup(createElement(FeedLook, { item: post, app: "facebook" }));
  assert.match(html, /<article class="np np-fd np-facebook"[^]*<div class="np-media np-fd-media" data-count="1"><img src="\/preview-files\/t\/01\.jpg"/);

  const css = readFileSync(new URL("../components/native-preview.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, name]) => name.trim() === selector)?.[2] ?? "";
  const frame = rule('.np-facebook .np-fd-media[data-count="1"]');
  const picture = rule('.np-facebook .np-fd-media[data-count="1"] img');
  // The frame is as wide as the post and the picture keeps its own shape inside it: a 4:5 picture is not cut to a wide band.
  assert.match(frame, /container-type: inline-size/);
  assert.match(frame, /justify-items: center/);
  assert.match(picture, /width: auto/);
  assert.match(picture, /max-width: 100%/);
  assert.doesNotMatch(picture, /aspect-ratio|height: 100%/);
  // Facebook's feed column is 680 wide and a picture is at most 550 high: 81% of the width. Taller than 2:3, it is cut
  // to 2:3 (a 9:16 picture shows 367 × 550), so the picture is never narrower than 2/3 of that height.
  const high = Number(picture.match(/max-height: ([\d.]+)cqw/)?.[1]);
  const narrow = Number(picture.match(/min-width: ([\d.]+)cqw/)?.[1]);
  assert.equal(Math.round((550 / 680) * 100), high);
  assert.equal(Math.round((high * 2) / 3), narrow);
});
