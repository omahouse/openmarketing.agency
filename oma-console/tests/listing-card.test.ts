/** A directory listing's copy becomes the card a directory shows: pitch, chips, short facts and the website. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NativePreview } from "../components/native-preview";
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

test("on a board card a listing is what its form gets: the product, its short fields, then its answers; the page opens in full", () => {
  const about = "Adlume finds the brands selling to your buyers and labels every ad's hook, offer and call to action. ".repeat(4);
  const text = ["Tool Name: Adlume", "Your Email: useadlume@gmail.com", "Tool Website: https://useadlume.website/",
    "Category: AI Marketing, Advertising, Competitor research, Copywriting", "Pricing Model: Freemium", `Description: ${about}`].join("\n");
  const item = { id: "d2", platform: "aitoolscapital-com", kind: "directory-listing", target: { url: "https://aitoolscapital.com/submit" },
    content: { text, media: [] } } as unknown as CampaignPublication;
  const tile = renderToStaticMarkup(createElement(NativePreview, { item, tile: true }));
  assert.match(tile, /<article class="np np-lt" aria-label="Listing on aitoolscapital\.com">/);
  assert.match(tile, /<strong>Adlume<\/strong><span>useadlume\.website<\/span>/, "the product's site, not the directory's form");
  assert.match(tile, /<dl class="np-lt-facts"><div><dt>Your Email<\/dt><dd>useadlume@gmail\.com<\/dd><\/div><div><dt>Pricing Model<\/dt><dd>Freemium<\/dd><\/div><\/dl>/,
    "the short fields, in the form's order");
  assert.match(tile, /<dl class="np-lt-answers"><div><dt>Category<\/dt>[^]*?<dt>Description<\/dt><dd>Adlume finds the brands/, "then the long ones");
  assert.doesNotMatch(tile, /np-blog-bar|Visit|Tool Name/, "no browser bar or Visit on the card, and its name once");
  // A question is a label too, and a picture's caption is left to the open view.
  const kit = { ...item, content: { text: "Tool Name: Adlume\nLogo: Adlume logo from the listing kit\nWhy should we review it?: Competitor ad research for small agencies.\nYour Name: Adlume Team", media: [] } } as unknown as CampaignPublication;
  const asked = renderToStaticMarkup(createElement(NativePreview, { item: kit, tile: true }));
  assert.match(asked, /<dt>Why should we review it\?<\/dt><dd>Competitor ad research for small agencies\.<\/dd>/);
  assert.doesNotMatch(asked, /listing kit/);
  // Copy with no fields is shown as written.
  const plain = { ...item, content: { title: "Adlume", text: "Competitor ad research.", media: [] } } as unknown as CampaignPublication;
  assert.match(renderToStaticMarkup(createElement(NativePreview, { item: plain, tile: true })), /<p class="np-lt-text">Competitor ad research\.<\/p>/);
  assert.match(renderToStaticMarkup(createElement(NativePreview, { item })), /np-listing-page[^]*<span>useadlume\.website<\/span>[^]*>Visit/,
    "its full page where it opens, with the product's own site");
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
  assert.deepEqual(card.fields.map(({ label }) => label),
    ["Categories", "Industries", "Use Case", "Product Type", "Monetization", "Pricing Model", "Status", "Note"], "every field but the name and the site, in order");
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
