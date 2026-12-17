/** A blog article's page fields show beside the article in Approvals, never as article text. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BlogLook } from "../components/native/pages";
import type { Item } from "../components/native/parts";

const article = {
  id: "a".repeat(32), revision: 1, status: "pending_approval", kind: "post", platform: "wordpress",
  account: { id: "blog.example.com", name: "Example blog", handle: "blog.example.com" }, target: null, result: null,
  content: {
    title: "How many slides for a 10-minute talk?", text: "Plan **6 to 10** slides.", media: [],
    fields: [{ label: "Slug", value: "slides-10-minute-talk", current: null },
             { label: "Description", value: "Plan 6 to 10 slides.", current: "A guide to slide counts." },
             { label: "Byline", value: "The Example team", current: "The Example team" }],
  },
} as unknown as Item;

test("the page fields show as page details, with a live page's value now when it changes", () => {
  const html = renderToStaticMarkup(createElement(BlogLook, { item: article }));
  assert.match(html, /<dl class="np-blog-fields" aria-label="Page details">/);
  assert.match(html, /<dt>Slug<\/dt><dd>slides-10-minute-talk<\/dd>/);
  assert.match(html, /<dt>Description<\/dt><dd>Plan 6 to 10 slides\.<small>Now: A guide to slide counts\.<\/small><\/dd>/);
  assert.match(html, /<dt>Byline<\/dt><dd>The Example team<\/dd>/, "an unchanged field shows no old value");
  assert.ok(html.indexOf("np-blog-fields") < html.indexOf("np-blog-body"), "the details come before the article");
});

test("an article without page fields shows no details", () => {
  const html = renderToStaticMarkup(createElement(BlogLook, { item: { ...article, content: { ...article.content, fields: undefined } } }));
  assert.doesNotMatch(html, /np-blog-fields/);
});
