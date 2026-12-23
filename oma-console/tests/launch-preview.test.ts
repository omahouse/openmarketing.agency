/** Verifies that a product launch is reviewed as its board's own submission form, filled in with what OMA will send. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { LaunchPreview, fieldProblem, launchDay, youtubeId } from "../components/launch-preview";
import { NativePreview } from "../components/native-preview";
import type { CampaignPublication } from "../lib/server/agent-publications";

function launch(platform: string, fields: Record<string, unknown> | string, extra: Partial<CampaignPublication> = {}): CampaignPublication {
  return {
    id: "l1", revision: 1, status: "pending_approval", platform, kind: "product-launch", awaitingPublisher: false,
    createdAt: "2035-01-01T08:00:00+00:00", account: { id: "maker@ledgerkit.app", displayName: "", handle: "", avatar: "" },
    accountChoice: null, accountOptions: [],
    content: { title: "Ledgerkit", text: typeof fields === "string" ? fields : JSON.stringify(fields), media: [] },
    target: { providerId: "", url: "https://ledgerkit.app/", text: "", author: "", authorName: "", handle: "", avatar: "", title: "", community: "",
      postedAt: null, stats: {}, parent: null }, approval: null, result: null, answers: null, rationale: "", checks: [], author: "",
    scheduledAt: null, scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false, ...extra,
  };
}

const productHunt = {
  tagline: "Invoices that send themselves",
  description: "Recurring invoices for freelance designers.",
  pricing: "free_options",
  topics: ["Invoicing", "Freelance"],
  thumbnail_url: "https://ledgerkit.app/logo.png",
  gallery_urls: ["https://ledgerkit.app/one.png", "https://ledgerkit.app/two.png"],
  video_url: "https://www.youtube.com/watch?v=F0n6HjBkfPU",
  additional_links: ["https://ledgerkit.app/pricing"],
  first_comment: "Hi Product Hunt, I'm Priya.\n\nWhat do you bill for first?",
  launch_date: "2035-01-15",
};

test("draws a Product Hunt launch as its launch page, with the film first and the first comment pinned", () => {
  const html = renderToStaticMarkup(createElement(NativePreview, { item: launch("product-hunt", productHunt,
    { account: { id: "maker@ledgerkit.app", displayName: "Priya Nair", handle: "", avatar: "" } }) }));
  assert.match(html, /aria-label="Product Hunt launch page, as it will look"/);
  assert.match(html, /<img src="https:\/\/ledgerkit.app\/logo.png" alt="Ledgerkit thumbnail"/);
  assert.match(html, /<h3>Ledgerkit [^]*Launching Monday, January 15, 2035[^]*Invoices that send themselves/);
  assert.match(html, /aria-label="Gallery"><li data-video=""><iframe src="https:\/\/www.youtube-nocookie.com\/embed\/F0n6HjBkfPU"[^]*one.png[^]*two.png/,
    "the film plays first in the gallery, then the images in order");
  assert.match(html, /Free Options[^]*Launch tags:[^]*Invoicing · Freelance/);
  assert.match(html, /aria-label="Your first comment, pinned"[^]*<strong>Priya Nair<\/strong>[^]*Maker[^]*aria-label="Pinned"[^]*Hi Product Hunt, I&#x27;m Priya\./);
  assert.match(html, /Company Info[^]*ledgerkit.app[^]*ledgerkit.app\/pricing/);
  assert.doesNotMatch(html, /Fix before approving/, "a complete launch has nothing to fix");
  assert.doesNotMatch(html, /&quot;tagline&quot;/, "the raw JSON isn't shown");
  assert.match(html, /<article[^>]*><div class="np-ph-bar"><button[^>]*aria-label="Open Ledgerkit on Product Hunt full size"/,
    "an icon at the top left opens the page full size");
  assert.equal(html.match(/class="np-ph-bar"/g)?.length, 1, "the full-size copy is drawn only when the modal opens");
});

test("draws a Product Hunt launch on a card as the top of its page, with what the board would refuse above it", () => {
  const tile = renderToStaticMarkup(createElement(NativePreview, { tile: true, item: launch("product-hunt",
    { ...productHunt, tagline: "x".repeat(65), gallery_urls: [1, 2, 3, 4, 5].map((n) => `https://ledgerkit.app/${n}.png`) }) }));
  assert.match(tile, /aria-label="Fix before approving"[^]*?Tagline: 5 over the limit[^]*?<h3>Ledgerkit<\/h3>/);
  assert.match(tile, /<img src="https:\/\/i\.ytimg\.com\/vi\/F0n6HjBkfPU\/hqdefault\.jpg" alt="Ledgerkit launch film"/, "the film's still: it plays in the open view");
  assert.equal(tile.match(/alt="Gallery image/g)?.length, 3);
  assert.match(tile, /<span aria-hidden="true">\+2<\/span>/, "and how many more pictures there are");
  assert.match(tile, /aria-label="Your first comment"[^]*?Hi Product Hunt, I&#x27;m Priya\./);
  assert.doesNotMatch(tile, /<iframe|Upvote ·|reviews|followers/, "no numbers a launch that isn't out can't have");
});

test("lists what Product Hunt would refuse above the launch page", () => {
  const over = { ...productHunt, tagline: "x".repeat(65) };
  const missing = Object.fromEntries(Object.entries(over).filter(([key]) => key !== "thumbnail_url"));
  const html = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("product-hunt", missing) }));
  assert.match(html, /aria-label="Fix before approving"[^]*Tagline: 5 over the limit[^]*Thumbnail: Not filled in/);
  assert.equal(fieldProblem({ key: "d", label: "D", kind: "long", limit: [50, 500] }, "short"), "45 short of the minimum");
});

test("reads a YouTube watch, short or embed link as the film's id", () => {
  for (const link of ["https://www.youtube.com/watch?v=F0n6HjBkfPU", "https://youtu.be/F0n6HjBkfPU",
    "https://www.youtube.com/embed/F0n6HjBkfPU", "https://youtube.com/shorts/F0n6HjBkfPU"]) assert.equal(youtubeId(link), "F0n6HjBkfPU");
  for (const link of ["http://youtu.be/F0n6HjBkfPU", "https://vimeo.com/123", "https://youtu.be/bad", undefined]) assert.equal(youtubeId(link), undefined);
});

test("gives every launch board its own form", () => {
  const tiny = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("tinylaunch", {
    tagline: "Invoices that send themselves", description: "Recurring invoices.", category: "Finance",
    logo_url: "https://ledgerkit.app/logo.png", maker: { first_name: "Priya", last_name: "Nair", handle: "priya_n" } }) }));
  assert.match(tiny, /TinyLaunch[^]*Launch your startup[^]*Maker profile[^]*<strong>Priya Nair<\/strong><span>@priya_n<\/span>/);
  assert.match(tiny, /The first open day/, "next-free is the first free date");

  const saas = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("saas-page", {
    tagline: "Invoices that send themselves", description: "d".repeat(60), longDescription: "l".repeat(240),
    logo: "https://ledgerkit.app/logo.png", images: ["https://ledgerkit.app/one.png"], category: "Finance", tags: "invoicing, freelance",
    productType: "Web App", pricingModel: "Freemium", hasFreePlan: true, developmentStage: "Live", weekStart: "next-open" }) }));
  assert.match(saas, /Short description[^]*60\/500[^]*Long description[^]*240\/5000/);
  assert.match(saas, /<li>invoicing<\/li><li>freelance<\/li>/, "comma-separated tags become chips");
  assert.match(saas, /Free plan[^]*Yes/);

  const toolfound = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("toolfound-mcp", "Invoicing for freelance designers.") }));
  assert.match(toolfound, /Submit a tool[^]*Description[^]*Invoicing for freelance designers\./, "a plain-text board shows its text");

  const devhunt = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("devhunt", {
    tagline: "Invoices", description: "Recurring invoices.", logo_url: "https://ledgerkit.app/logo.png",
    github_url: "https://github.com/ledgerkit/ledgerkit" }) }));
  assert.match(devhunt, /DevHunt[^]*GitHub repository[^]*github.com\/ledgerkit/);
});

test("shows the booked launch day once the board confirms it, and the first open day before", () => {
  assert.equal(launchDay("next-open"), "The first open day");
  assert.equal(launchDay(undefined), "The first open day");
  assert.equal(launchDay("2035-01-15"), "Monday, January 15, 2035");
  const booked = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("product-hunt", { ...productHunt, launch_date: "next-open" },
    { launchDate: "2035-01-22" }) }));
  assert.match(booked, /class="np-ph-badge">[^]*Launching Monday, January 22, 2035/);
  const tiny = renderToStaticMarkup(createElement(LaunchPreview, { item: launch("tinylaunch", { launch_date: "2035-01-15" }) }));
  assert.match(tiny, /class="np-launch-day">[^]*Monday, January 15, 2035/, "other boards keep their form's launch day");
});
