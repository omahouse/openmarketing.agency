/** A written guide for a docs repository shows as the page its docs site draws, the same way a blog article does. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MarkdownContent } from "../components/workspace-document";
import { previewKind } from "../components/native-preview";
import { BlogLook, GenericLook } from "../components/native/pages";
import type { Item } from "../components/native/parts";
import { articlePage, findPicture, picturesInText } from "../lib/article-page";

const picture = (file: string, alt: string) => ({ assetId: file, kind: "image", url: `/preview-files/t0k3n/${file}`, alt });

const guide = {
  id: "b".repeat(32), revision: 1, status: "pending_approval", kind: "post", platform: "github", delivery: "person",
  account: { id: "tallyloop", name: "Tallyloop", handle: "", displayName: "Tallyloop" }, target: null, result: null,
  content: {
    title: "Split a bill unevenly",
    text: [
      "---", "title: Split a bill unevenly", "description: \"Give each person their own share of one bill.\"",
      "sidebar_position: 4", "tags:", "  - bills", "---", "",
      "# Split a bill unevenly", "", "Open the bill and choose **Split**.", "",
      "![The Split menu on a bill](images/step-1-split.png)", "", "Then set each share.", "",
      "![A chart from another site](https://tracker.example/pixel.png)",
    ].join("\n"),
    media: [picture("images/cover.png", "The bills list."), picture("images/step-1-split.png", "The Split menu.")],
  },
} as unknown as Item;

test("a post on a code host is drawn as a docs page; a pull request keeps its own look", () => {
  assert.equal(previewKind({ platform: "github", kind: "post" }), "blog");
  assert.equal(previewKind({ platform: "gitlab", kind: "post" }), "blog");
  assert.equal(previewKind({ platform: "github", kind: "pull-request" }), "pull-request");
  assert.equal(previewKind({ platform: "linkedin", kind: "post" }), "linkedin");
});

test("the guide shows like the blog: front matter as page details, the title once, pictures in place", () => {
  const html = renderToStaticMarkup(createElement(BlogLook, { item: guide }));
  assert.match(html, /aria-label="Preview as a docs page"/);
  assert.doesNotMatch(html, /---|sidebar_position|description:/, "no front matter in the article");
  assert.match(html, /<dt>Description<\/dt><dd>Give each person their own share of one bill\.<\/dd>/);
  assert.match(html, /<dt>Sidebar position<\/dt><dd>4<\/dd>/);
  assert.doesNotMatch(html, /<dt>Title<\/dt>|<dt>Tags<\/dt>/, "the same title and nested keys stay out");
  assert.equal(html.split("Split a bill unevenly").length - 1, 1, "the title shows once");
  assert.match(html, /<img class="doc-image" src="\/preview-files\/t0k3n\/images\/step-1-split.png" alt="The Split menu on a bill"/);
  assert.match(html, /<img class="np-blog-cover" src="\/preview-files\/t0k3n\/images\/cover.png"/, "the picture the text does not place is the cover");
  assert.equal(html.match(/step-1-split\.png/g)?.length, 1, "a placed picture is not also the cover");
  assert.doesNotMatch(html, /tracker\.example/, "a picture that is not the draft's own file is never loaded");
  assert.match(html, /A chart from another site/);
});

test("a blog article without front matter or pictures shows as before", () => {
  const item = { ...guide, platform: "wordpress", content: { title: "Slides", text: "Plan **6 to 10** slides.", media: [] } } as unknown as Item;
  const html = renderToStaticMarkup(createElement(BlogLook, { item }));
  assert.match(html, /aria-label="Preview as a blog article"/);
  assert.match(html, /Plan <strong>6 to 10<\/strong> slides\./);
  assert.doesNotMatch(html, /np-blog-fields|<img/);
});

test("Markdown outside a draft preview never loads a picture", () => {
  const html = renderToStaticMarkup(createElement(MarkdownContent, { text: "![The Split menu](images/step-1-split.png)" }));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /The Split menu/);
});

test("a post shows how many pictures are past its grid, not that they have no preview", () => {
  const item = { ...guide, platform: "mastodon", content: { text: "Seven steps.", media: Array.from({ length: 7 },
    (_, index) => picture(`images/${index}.png`, `Step ${index}`)) } } as unknown as Item;
  const html = renderToStaticMarkup(createElement(GenericLook, { item }));
  assert.match(html, /data-count="4"/);
  assert.match(html, /3 more pictures/);
  assert.doesNotMatch(html, /without a preview/);
});

test("the page reader keeps a first heading that is not the title, and finds pictures by path", () => {
  const page = articlePage("# Before you start\n\nText.", "Split a bill");
  assert.equal(page.body, "# Before you start\n\nText.");
  assert.deepEqual(page.fields, []);
  assert.equal(articlePage("---\ntitle: 'From the page'\n---\nText.").title, "From the page");
  assert.deepEqual([...picturesInText("![a](./images/a.png) and ![b](<images/b c.png> \"B\")")], ["images/a.png", "images/b c.png"]);
  const pictures = [{ assetId: "images/a.png", url: "/preview-files/x/images/a.png", alt: "A" }];
  assert.deepEqual(findPicture(pictures, "/images/a.png?v=2"), { url: "/preview-files/x/images/a.png", alt: "A" });
  assert.equal(findPicture(pictures, "images/z.png"), undefined);
});
