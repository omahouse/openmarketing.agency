/** Verifies the words "Copy text" copies from a draft open in Approvals. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { launchFormFields } from "../components/launch-preview";
import { draftWords } from "../lib/draft-words";
import { openWidth } from "../lib/look-width";

test("copies a post's title and words, a thread's posts one after another, and an HTML email's words alone", () => {
  assert.equal(draftWords({ kind: "post", content: { text: "Our words\n\nSecond line", media: [] } }), "Our words\n\nSecond line");
  assert.equal(draftWords({ kind: "post", content: { title: "A title", text: "Our words", media: [] } }), "A title\n\nOur words");
  assert.equal(draftWords({ kind: "post", content: { text: "One\n---\nTwo", media: [] } }), "One\n\nTwo");
  assert.equal(draftWords({ kind: "post", content: { title: "News", text: "<table><tr><td><p>Three things &amp; more</p></td></tr></table>", media: [] } }),
    "News\n\nThree things & more");
});

test("copies a listing's and a launch's fields under their names, never as JSON", () => {
  const listing = draftWords({ kind: "directory-listing", content: { title: "Adlume", text: JSON.stringify({ category: "AI Marketing", tags: ["Ads", "AI"], notes: "" }), media: [] } });
  assert.equal(listing, "Name\nAdlume\n\nCategory\nAI Marketing\n\nTags\nAds\nAI");
  const launch = draftWords({ kind: "product-launch", content: { title: "Adlume", text: JSON.stringify({ tagline: "See their ads", pricing: "free_options" }), media: [] } },
    launchFormFields("product-hunt"));
  assert.match(launch, /Tagline\nSee their ads/);
  assert.doesNotMatch(launch, /free_options|[{}]/, "a choice reads as the board names it");
  assert.equal(draftWords({ kind: "directory-listing", content: { title: "Adlume", text: "Plain words", media: [] } }), "Adlume\n\nPlain words");
});

test("a Product Hunt launch opens at its page's full width, and other launches at their form's", () => {
  const launch = (platform: string) => ({ platform, kind: "product-launch" as const, content: { text: "{}", media: [] }, target: null, answers: null,
    account: { id: "", displayName: "", handle: "", avatar: "" } });
  assert.equal(openWidth(launch("product-hunt")), 1040);
  assert.equal(openWidth(launch("tinylaunch")), 784);
});
