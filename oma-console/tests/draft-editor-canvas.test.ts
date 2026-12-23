/** Verifies the draft editor's in-place changes: listing lines, launch fields, the hashtags it offers, and every look it draws. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { withTag } from "../components/draft-tools";
import { ReplyCanvas } from "../components/reply-canvas";
import { SubmissionCanvas } from "../components/submission-canvas";
import { campaignHashtags } from "../lib/caption-tags";
import { labelledFields, withLabelledValue } from "../lib/listing-card";
import type { CampaignPublication } from "../lib/server/agent-publications";
import { submissionFields, submissionText, submissionValues, tidySubmission } from "../lib/submission-fields";

function draft(id: string, platform: string, text: string, extra: Partial<CampaignPublication> = {}): CampaignPublication {
  return {
    id, revision: 1, status: "pending_approval", platform, kind: "post", awaitingPublisher: false, createdAt: "2035-01-01T08:00:00+00:00",
    account: { id: "acct", displayName: "Driftwood", handle: "driftwood.studio", avatar: "" }, accountChoice: null, accountOptions: [],
    content: { text, media: [] }, target: null, approval: null, result: null, answers: null, rationale: "", checks: [], author: "",
    scheduledAt: null, scheduleVersion: 0, scheduleEditable: false, scheduledHold: false, canPostNow: false, ...extra,
  };
}

test("a listing written as labelled lines changes one line's answer and keeps every other line as written", () => {
  const text = "Name: Driftwood\nWebsite: https://driftwood.studio\nDescription: Linen shirts\nmade to last.\n\nThanks!";
  assert.deepEqual(labelledFields(text)?.map(({ label }) => label), ["Name", "Website", "Description"]);
  // The paragraph after the blank line is part of the description, as its field shows it, so a new description replaces it.
  assert.equal(labelledFields(text)?.[2].value, "Linen shirts made to last.\n\nThanks!");
  assert.equal(withLabelledValue(text, 2, "One linen shirt, made well."),
    "Name: Driftwood\nWebsite: https://driftwood.studio\nDescription: One linen shirt, made well.");
  assert.equal(withLabelledValue(text, 0, "Driftwood Studio"), text.replace("Name: Driftwood", "Name: Driftwood Studio"));
  assert.equal(labelledFields(JSON.stringify({ name: "x", website: "y" })), null);
});

test("a listing saved with CRLF line breaks still reads as its fields, and changing one keeps its paragraphs once each", () => {
  const about = "Public ad libraries show what a brand says.\n\nIt then gathers those ads, and tags each: hook and offer.\n\nTwo tools need no account.";
  const text = `Project URL: https://useadlume.website/\nName: Adlume\nTagline: Ad research for marketers\nAbout: ${about}\nCategories: Marketing, AI`;
  const crlf = text.replace(/\n/g, "\r\n");
  assert.deepEqual(labelledFields(crlf)?.map(({ label }) => label), ["Project URL", "Name", "Tagline", "About", "Categories"]);
  assert.equal(labelledFields(crlf)?.[3].value, about);
  // A change to the tagline leaves the about as it was, and the copy keeps plain line breaks.
  const tagline = withLabelledValue(crlf, 2, "Ad research for marketing teams");
  assert.equal(tagline, text.replace("for marketers", "for marketing teams"));
  // A change to the about replaces every paragraph of the old one: none is left behind to show twice.
  const edited = withLabelledValue(text, 3, `${about}\n\nMore.`);
  assert.equal(labelledFields(edited)?.[3].value, `${about}\n\nMore.`);
  assert.equal(edited.split("Two tools need no account.").length, 2);
  assert.match(edited, /\nCategories: Marketing, AI$/);
  // A paragraph that would read as a label of its own stays with the answer it belongs to.
  assert.deepEqual(labelledFields(withLabelledValue(text, 3, "One.\n\nNote: two."))?.map(({ label }) => label),
    ["Project URL", "Name", "Tagline", "About", "Categories"]);
});

test("a launch's fields keep their spaces while typed and are trimmed when saved, leaving fields it doesn't show alone", () => {
  const text = JSON.stringify({ tagline: "Linen", description: "One shirt", launch_date: "2035-01-15", extra: 3 });
  const fields = submissionFields("Driftwood", text)!;
  const values = submissionValues(fields, "Driftwood", text);
  assert.equal(values.tagline, "Linen");
  const typed = submissionText(text, fields, { ...values, tagline: "Linen shirts " }, true);
  assert.equal(JSON.parse(typed).tagline, "Linen shirts ");
  assert.equal(JSON.parse(tidySubmission(typed)).tagline, "Linen shirts");
  assert.equal(JSON.parse(typed).extra, 3);
  assert.equal(tidySubmission("plain words "), "plain words ");
});

test("the hashtags offered are the campaign's own, same platform first, never made up and never the draft's own", () => {
  const drafts = [draft("a", "instagram", "One #linen #slowfashion"), draft("b", "instagram", "Two #linen"), draft("c", "x", "Three #ootd #linen"),
    draft("self", "instagram", "Mine #mine")];
  assert.deepEqual(campaignHashtags(drafts, { id: "self", platform: "instagram" }), ["#linen", "#slowfashion", "#ootd"]);
  assert.deepEqual(campaignHashtags([draft("a", "x", "no tags")], { id: "self", platform: "x" }), []);
});

test("a hashtag is added once, to the run of hashtags at the end", () => {
  assert.equal(withTag("Linen in winter", "#linen"), "Linen in winter\n\n#linen");
  assert.equal(withTag("Linen in winter\n\n#linen", "#ootd"), "Linen in winter\n\n#linen #ootd");
  assert.equal(withTag("Linen #Linen in winter", "#linen"), "Linen #Linen in winter");
});

test("a reply is written under the comment it answers, with OMA's rewrites and the platform's count", () => {
  const reply = draft("r", "reddit", "Heavier linen holds up.", { kind: "reply", answers: "comment",
    target: { providerId: "1", url: "", text: "Is linen warm enough?", author: "kdelta", authorName: "", handle: "", avatar: "", title: "",
      community: "r/malefashionadvice", postedAt: null, stats: { score: 42 },
      parent: { title: "Winter linen, worth it?", text: "Thinking about it.", authorName: "", handle: "", author: "op", url: "", postedAt: null,
        stats: { comments: 12 } } } as unknown as CampaignPublication["target"] });
  const html = renderToStaticMarkup(createElement(ReplyCanvas, { item: reply, text: reply.content.text, setText: () => {}, onFocus: () => {},
    chips: createElement("button", { className: "rc-hint" }, "Shorter"), budget: { used: 23, limit: 10000, over: false } }));
  assert.match(html, /r\/malefashionadvice/);
  assert.match(html, /Winter linen, worth it\?/);
  assert.doesNotMatch(html, /Thinking about it/, "a Reddit post shows its title, not its body");
  assert.match(html, /12 comments/);
  assert.match(html, /Is linen warm enough\?/);
  assert.match(html, /Replying to u\/kdelta/);
  assert.match(html, /aria-label="Change the reply"/);
  assert.match(html, /23 \/ 10000/);
});

test("a Product Hunt launch is changed in place: name, tagline, topics, description and the first comment", () => {
  const fields = JSON.stringify({ tagline: "Linen shirts", description: "One shirt.", topics: ["Fashion"], first_comment: "Hi Product Hunt", pricing: "free" });
  const launch = draft("l", "product-hunt", fields, { kind: "product-launch", content: { title: "Driftwood", text: fields, media: [] } });
  const html = renderToStaticMarkup(createElement(SubmissionCanvas, { item: launch, title: "Driftwood", text: launch.content.text, onChange: () => {} }));
  for (const label of ["the name", "the tagline", "the description", "the first comment"]) assert.match(html, new RegExp(`aria-label="Change ${label}"`));
  assert.match(html, /Remove Fashion/);
  assert.match(html, /<select[^>]*aria-label="Pricing"/);
});
