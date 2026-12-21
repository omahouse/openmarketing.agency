/** A directory listing's copy becomes the card a directory shows: pitch, chips, short facts and the website. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ListingLook } from "../components/native/pages";
import { listingCard } from "../lib/listing-card";
import type { CampaignPublication } from "../lib/server/agent-publications";

test("a listing with fields shows as a product page: name, Visit, chips, About and Details", () => {
  const text = "Name: Adlume\nWebsite URL: https://useadlume.website/\nCategories: Marketing\nIndustries: Digital Marketing, Marketing\n"
    + "Pricing Model: Free\nNote: Adlume is competitor ad research and an AI ad studio for marketers and agencies, built on real ads.";
  const item = { id: "d1", platform: "toolfound-mcp", kind: "directory-listing", target: null,
    content: { title: "Adlume", text, media: [{ assetId: "l", kind: "image", url: "https://x.test/adlume-logo.png", alt: "" }] } } as unknown as CampaignPublication;
  const html = renderToStaticMarkup(createElement(ListingLook, { item }));
  assert.match(html, /<img src="https:\/\/x\.test\/adlume-logo\.png"/, "the listing's own logo");
  assert.match(html, /<h3>Adlume<\/h3>[^]*<span>useadlume\.website<\/span>[^]*href="https:\/\/useadlume\.website\/"[^>]*>Visit/);
  assert.match(html, /aria-label="Categories"><li>Marketing<\/li><li>Digital Marketing<\/li><\/ul>/, "chips from every group, once each");
  assert.match(html, /<h4>About<\/h4>[^]*Adlume is competitor ad research/);
  assert.match(html, /<h4>Details<\/h4>[^]*<dt>Pricing Model<\/dt><dd>Free<\/dd>/);
  assert.match(html, /Listing on <b>/);
  assert.doesNotMatch(html, /Name: Adlume|<pre>/, "no raw lines");
});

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
