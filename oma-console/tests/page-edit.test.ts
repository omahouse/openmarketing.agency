/** A draft that changes a live page shows the change (search result now and after, changed fields, risks), not a new article. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { NativePreview } from "../components/native-preview";
import type { Item } from "../components/native/parts";
import { cutAt, editKind, editRisks, fieldChanges, livePageEdit } from "../lib/page-edit";

const f = (label: string, value: string, current: string | null = value) => ({ label, value, current });
const page = (fields: ReturnType<typeof f>[], text = "One sentence on what changes.", media: unknown[] = [], title = "New title") => ({
  id: "a".repeat(32), revision: 1, status: "pending_approval", kind: "post", platform: "wordpress",
  account: { id: "blog.example.com", name: "Example blog", handle: "blog.example.com" }, target: null, result: null,
  content: { title, text, media, fields },
}) as unknown as Item;
const url = "https://blog.example.com/slides-for-a-talk/";

test("a draft with the live page's values is an edit; a new page is not", () => {
  assert.equal(livePageEdit(page([f("URL", url), f("Title", "New title", "Old title")])), true);
  assert.equal(livePageEdit(page([f("URL", url, null), f("Slug", "new-page", null)])), false);
  assert.equal(livePageEdit({ ...page([f("URL", url)]), platform: "x" }), false, "only blog and docs pages");
});

test("the kind follows what changes", () => {
  const long = "word ".repeat(200);
  assert.equal(editKind(fieldChanges([f("URL", url), f("Title", "New", "Old"), f("Description", "New d", "Old d")]), "Note.", false), "title");
  assert.equal(editKind(fieldChanges([f("URL", url), f("Section: Pricing", "New price", "Old price")]), "Note.", false), "refresh");
  assert.equal(editKind(fieldChanges([f("URL", url), f("Updated", "17 December 2026", null)]), long, false), "rewrite");
  assert.equal(editKind(fieldChanges([f("URL", url)]), "Adds a thumbnail.", true), "thumbnail");
});

test("risks name what could hurt the page, and nothing routine", () => {
  const risks = editRisks(fieldChanges([f("URL", url + "v2/", url), f("Index", "noindex, follow", "index, follow"),
    f("Canonical", "https://blog.example.com/pricing", url), f("Updated", "2 January 2027", "17 December 2026")]));
  assert.deepEqual(risks.map(({ text }) => text.split(" ").slice(0, 3).join(" ")),
    ["Hides the page", "Changes the page's", "Tells search engines"]);
  assert.deepEqual(editRisks(fieldChanges([f("URL", url), f("Updated", "2 January 2027", "17 December 2026")])), []);
});

test("Google's cut is shown where the title runs past 60 characters", () => {
  assert.deepEqual(cutAt("Short title", 60), { shown: "Short title", cut: false });
  const cut = cutAt("python-pptx vs a PowerPoint API: Cost, Control, and Maintenance here", 60);
  assert.equal(cut.cut, true);
  assert.ok(cut.shown.endsWith(" …") && cut.shown.length <= 62);
});

test("a title fix shows the search result now and after, and what stays, not an article", () => {
  const html = renderToStaticMarkup(createElement(NativePreview, { item: page([f("URL", url),
    f("Title", "Slides for a 10-minute talk: how many?", "How many slides should a presentation have? A time-by-time guide"),
    f("Description", "Plan 6 to 10 slides.", "Find the right slide count."), f("H1", "How many slides?"), f("Byline", "The Example team")],
    "One sentence on what changes.", [], "Slides for a 10-minute talk: how many?") }));
  assert.match(html, /Title fix · live page/);
  assert.match(html, /In Google/);
  assert.match(html, /data-when="Now"[\s\S]*How many slides should a presentation have\?/);
  assert.match(html, /data-when="After"[\s\S]*Slides for a 10-minute talk/);
  assert.match(html, /Keeps<\/b>[\s\S]*H1[\s\S]*Byline[\s\S]*Text[\s\S]*Thumbnail/);
  assert.doesNotMatch(html, /min read/, "no article byline for an edit");
  assert.match(html, /href="https:\/\/blog\.example\.com\/slides-for-a-talk\/"/, "links to the live page");
});

test("a refresh shows each changed section old above new; noindex hides the after result", () => {
  const html = renderToStaticMarkup(createElement(NativePreview, { item: page([f("URL", url),
    f("Section: Pricing", "Pro $29/month", "Pro $24/month"), f("Index", "noindex", "index")]) }));
  assert.match(html, /<del class="np-pe-old">Pro \$24\/month<\/del><ins class="np-pe-new">Pro \$29\/month<\/ins>/);
  assert.match(html, /Hides the page from search results\./);
});

test("a new page keeps the article look and shows a thumbnail saved as the cover", () => {
  const html = renderToStaticMarkup(createElement(NativePreview, { item: page([f("URL", url, null), f("Slug", "slides", null)],
    "Plan **6 to 10** slides.", [{ assetId: "cover", kind: "image", url: "https://cdn.example.com/cover.jpg", alt: "Clay easels", role: "cover" }]) }));
  assert.match(html, /min read/);
  assert.match(html, /class="np-blog-cover" src="https:\/\/cdn\.example\.com\/cover\.jpg" alt="Clay easels"/);
});

test("a live page's slug left out of the draft is read from the live address, so it does not show as changed", () => {
  const changes = fieldChanges([f("URL", url), f("Slug", "slides-for-a-talk", null), f("Title", "New title", "Old title")]);
  const slug = changes.find(({ label }) => label === "Slug");
  assert.equal(slug?.changed, false);
  assert.equal(slug?.current, "slides-for-a-talk");
  assert.equal(editKind(changes, "One sentence.", false), "title");
  const moved = fieldChanges([f("URL", url), f("Slug", "new-slides", null)]).find(({ label }) => label === "Slug");
  assert.equal(moved?.changed, true, "a different slug is still a change");
});
