/** Verifies that a newsletter written as HTML is drawn as an email, in a frame where nothing can run. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { HtmlArticle } from "../components/html-article";
import { NativePreview } from "../components/native-preview";
import { draftSummary } from "../lib/draft-identity";
import { emailDocument, htmlText, isHtmlArticle, isHtmlEmail, plainWords } from "../lib/email-html";
import type { CampaignPublication } from "../lib/server/agent-publications";

const html = `<!-- PRESENTATION PULSE - daily issue -->
<div style="display:none">Cora rolls out today &amp; keeps everything editable.&nbsp;&#8203;</div>
<style>.x { color: red }</style>
<table role="presentation"><tr><td><h1>Canva&rsquo;s new agent</h1><p>One agent for the whole suite.</p></td></tr></table>`;

function newsletter(text: string, title = ""): CampaignPublication {
  return {
    id: "n1", revision: 1, status: "published", platform: "listmonk", kind: "post", awaitingPublisher: false, createdAt: "2035-01-01T08:00:00+00:00",
    account: { id: "list-5", displayName: "Presentation Pulse", handle: "", avatar: "" }, accountChoice: null, accountOptions: [],
    content: { text, ...(title && { title }), media: [] }, target: null, approval: null, result: null, answers: null, rationale: "", checks: [],
    author: "", scheduledAt: null, scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false,
  };
}

test("tells an HTML email from Markdown and reads its words", () => {
  assert.equal(isHtmlEmail(html), true);
  assert.equal(isHtmlEmail("## Setup\n\nRun it **locally**."), false);
  assert.equal(isHtmlEmail("<b>Hi</b> there"), false, "a little inline markup in Markdown is still Markdown");
  assert.equal(htmlText(html), "Cora rolls out today & keeps everything editable. Canva’s new agent One agent for the whole suite.");
  assert.equal(plainWords("Run it **locally**."), "Run it locally.");
  assert.equal(draftSummary(newsletter(html)), "Cora rolls out today & keeps everything editable. Canva’s new agent…");
});

test("draws an HTML newsletter in a frame where nothing runs, and lists it by its words", () => {
  const page = emailDocument("<p>Hi</p>");
  assert.match(page, /Content-Security-Policy" content="default-src 'none'; img-src https: data:;/);
  assert.match(page, /<body><p>Hi<\/p><\/body>/);

  const preview = renderToStaticMarkup(createElement(NativePreview, { item: newsletter(html, "Canva replaces its AI tools") }));
  assert.match(preview, /<iframe class="np-email-html" title="The email" sandbox="allow-same-origin" referrerPolicy="no-referrer" srcDoc="/);
  assert.doesNotMatch(preview, /allow-scripts/);
  assert.match(preview, /<span class="np-inbox-from">Presentation Pulse<\/span><span class="np-inbox-subject"><b>Canva replaces its AI tools<\/b><span class="np-inbox-snippet"> - Cora rolls out today &amp; keeps everything editable\./,
    "the Gmail row shows the sender, the subject and the first words, not tags");
  assert.doesNotMatch(preview.replace(/srcDoc="[^"]*"/, ""), /&lt;!-- PRESENTATION PULSE|&lt;table/, "outside the frame, the markup is never shown as text");

  const untitled = renderToStaticMarkup(createElement(NativePreview, { item: newsletter(html) }));
  assert.match(untitled, /<b>\(no subject\)<\/b>/, "as Gmail does, an email without a subject says so");

  const markdown = renderToStaticMarkup(createElement(NativePreview, { item: newsletter("## Setup\n\nRun it **locally**.", "Local LLM") }));
  assert.doesNotMatch(markdown, /<iframe/);
  assert.match(markdown, /<strong>locally<\/strong>/);

  // On a card, the opened email alone: no inbox around it, and no desktop and phone switch.
  const tile = renderToStaticMarkup(createElement(NativePreview, { item: newsletter("Run it **locally**.", "Local LLM"), tile: true }));
  assert.match(tile, /<h3>Local LLM<\/h3><span aria-hidden="true">Inbox<\/span>[^]*?<b>Presentation Pulse<\/b><br\/><span>to your subscribers<\/span>[^]*?<strong>locally<\/strong>/);
  assert.doesNotMatch(tile, /np-inbox|Desktop/);
  assert.match(renderToStaticMarkup(createElement(NativePreview, { item: newsletter(html, "Canva"), tile: true })), /<div class="np-mt-body" data-html="true"><iframe class="np-email-html"/);
});

const article = `<p>If you only know your U.S. half size, size down.</p>
<h2>If your shoe label shows an EU size</h2> <p>Look under the tongue. <a href="https://www.clozva.shop/help?utm_source=clozva-journal&amp;utm_medium=referral#sizing">CLOZVA’s sizing Help</a> lists each size.</p>
<ul>
  <li>Half sizes round down</li>
  <li>Wide feet <strong>size up</strong></li>
</ul>
<figure><img src="https://cdn.clozva.shop/clog.jpg" alt="A clog" onerror="alert(1)"><figcaption>The Classic</figcaption></figure>`;

test("draws a blog article stored as HTML as formatted prose, counts its words, and edits its source", () => {
  assert.equal(isHtmlArticle(article), true);
  assert.equal(isHtmlArticle("Clogs run **big**. Size down."), false);
  const blog = { ...newsletter(article, "Do Clogs Run Big or Small?"), platform: "wordpress" };
  const preview = renderToStaticMarkup(createElement(NativePreview, { item: blog }));
  assert.match(preview, /<div class="doc-prose np-html np-prose"><p>If you only know your U\.S\. half size, size down\.<\/p>/);
  assert.match(preview, /<h2>If your shoe label shows an EU size<\/h2>/);
  assert.match(preview, /<a href="https:\/\/www\.clozva\.shop\/help\?utm_source=clozva-journal&amp;utm_medium=referral#sizing" target="_blank" rel="noopener noreferrer nofollow">CLOZVA’s sizing Help<\/a>/,
    "a link is a link, opened safely in a new tab");
  assert.match(preview, /<ul><li>Half sizes round down<\/li><li>Wide feet <strong>size up<\/strong><\/li><\/ul>/);
  assert.match(preview, /<figure><img src="https:\/\/cdn\.clozva\.shop\/clog\.jpg" alt="A clog" loading="lazy" referrerPolicy="no-referrer"\/><figcaption>The Classic<\/figcaption><\/figure>/);
  assert.doesNotMatch(preview, /&lt;(?:p|h2|a|ul|li)\b|onerror/, "no markup is shown as text, and no handler survives");
  assert.match(preview, /1 min read · 38 words/, "the byline counts the words, not the tags");

  // In the editor the article shows the same way, and a click opens its HTML source (Words' textarea holds the raw text).
  const editing = renderToStaticMarkup(createElement(NativePreview, { item: blog, edit: { setText: () => {}, setTitle: () => {} } }));
  assert.match(editing, /role="button" tabindex="0" aria-label="Change the article"[^>]*><div class="doc-prose np-html np-prose"><p>/);
});

test("an HTML article keeps only safe markup: no scripts, frames, styles, handlers or script links", () => {
  const hostile = `<p onclick="steal()" style="color:red">Hi <a href="javascript:alert(1)">there</a></p><script>alert(1)</script>
<iframe src="https://evil.test"></iframe><style>body{display:none}</style><img src="javascript:alert(2)"><div><span class="x">kept</span></div>`;
  const shown = renderToStaticMarkup(createElement(HtmlArticle, { html: hostile }));
  assert.equal(shown, `<div class="doc-prose np-html"><p>Hi <span>there</span></p>\n<div><span>kept</span></div></div>`);
});

test("a profile change draws the agent's steps as Markdown: numbered steps and links", () => {
  const steps = "Add a clickable catalog link.\n\n1. In YouTube Studio, open **Customization > Profile > Links**.\n2. Copy the Link title and URL below.\n3. Return to [OMA Approvals](http://localhost:3000/approvals?campaign=social-community) and confirm.";
  const profile: CampaignPublication = { ...newsletter(steps), platform: "youtube", kind: "profile-update",
    content: { text: steps, media: [], fields: [{ label: "Link title", value: "Catalog", current: null }] } };
  const shown = renderToStaticMarkup(createElement(NativePreview, { item: profile }));
  assert.match(shown, /<div class="doc-prose np-profile-why"><p>Add a clickable catalog link\.<\/p><ol class="doc-steps" start="1"><li><div>In YouTube Studio, open <strong>Customization &gt; Profile &gt; Links<\/strong>\.<\/div><\/li>/);
  assert.match(shown, /<a href="http:\/\/localhost:3000\/approvals\?campaign=social-community" target="_blank" rel="noopener noreferrer nofollow">OMA Approvals<\/a>/);
  assert.doesNotMatch(shown, /\]\(http|\*\*/, "no raw Markdown");
});
