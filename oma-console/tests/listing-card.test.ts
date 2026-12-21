/** A directory listing's copy becomes the card a directory shows: pitch, chips, short facts and the website. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { listingCard } from "../lib/listing-card";

test("labelled lines become a pitch, chip groups, fact tiles and a website", () => {
  const card = listingCard([
    "Name: Adlume", "Website URL: https://useadlume.website/", "Categories: Marketing", "Industries: Digital Marketing",
    "Use Case: Marketing", "Product Type: SaaS", "Monetization: Freemium", "Pricing Model: Free", "Status: Preview",
    "Note: Adlume is competitor ad research and an AI ad studio for marketers and agencies.",
    "It checks the ads competitors run and drafts ads from that research.",
  ].join("\n"));
  assert.ok(card);
  assert.equal(card.name, "Adlume");
  assert.equal(card.website, "https://useadlume.website/");
  assert.deepEqual(card.pitch, ["Adlume is competitor ad research and an AI ad studio for marketers and agencies. "
    + "It checks the ads competitors run and drafts ads from that research."], "a line without a label carries on the one before");
  assert.deepEqual(card.groups, [
    { label: "Categories", values: ["Marketing"] }, { label: "Industries", values: ["Digital Marketing"] }, { label: "Use Case", values: ["Marketing"] },
  ]);
  assert.deepEqual(card.facts, [
    { label: "Product Type", value: "SaaS" }, { label: "Monetization", value: "Freemium" }, { label: "Pricing Model", value: "Free" },
    { label: "Status", value: "Preview" },
  ]);
});

test("JSON fields read the same way, lists split into chips, and plain text stays plain", () => {
  const card = listingCard(JSON.stringify({ tagline: "Slides from a prompt", website_url: "https://presenton.ai", tags: ["ai", "slides", "ai"],
    pricing: "Open source", long_story: "x".repeat(60) }));
  assert.ok(card);
  assert.deepEqual(card.pitch, ["Slides from a prompt"]);
  assert.equal(card.website, "https://presenton.ai");
  assert.deepEqual(card.groups, [{ label: "Tags", values: ["ai", "slides"] }]);
  assert.deepEqual(card.facts, [{ label: "Pricing", value: "Open source" }]);
  assert.deepEqual(card.more, [{ label: "Long story", value: "x".repeat(60) }]);

  assert.equal(listingCard("Open-source AI presentations"), null);
  assert.equal(listingCard("See https://presenton.ai: it makes slides.\nTry it."), null);
});
