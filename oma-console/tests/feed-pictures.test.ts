/** Verifies that every look shows a post's pictures the way its network does, and never cuts one where the network shows it whole. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { FeedLook } from "../components/native/feeds";
import { MicroblogLook } from "../components/native/microblog";
import { GenericLook, PinterestLook } from "../components/native/pages";
import { RedditLook } from "../components/native/reddit";
import { VideoLook } from "../components/native/video";
import type { CampaignPublication } from "../lib/server/agent-publications";

type Media = CampaignPublication["content"]["media"][number];
const picture = (n: number, extra: Partial<Media> = {}): Media =>
  ({ assetId: `a${n}`, kind: "image", url: `/preview-files/t/0${n}.jpg`, alt: `Slide ${n}`, ...extra });
const pictures = (count: number) => Array.from({ length: count }, (_, index) => picture(index + 1));

function post(platform: string, media: Media[], text = "Five things we learned.") {
  return {
    id: "p1", revision: 1, status: "pending_approval", platform, kind: "post", awaitingPublisher: false,
    createdAt: "2035-01-01T08:00:00+00:00", account: { id: "page", displayName: "Presenton", handle: "presentonai", avatar: "" },
    accountChoice: null, accountOptions: [], content: { text, title: "A title", media }, target: null, approval: null, result: null,
    answers: null, rationale: "", checks: [], author: "", scheduledAt: null, scheduleVersion: 0, scheduleEditable: false,
    scheduledHold: false, canPostNow: false,
  } as unknown as CampaignPublication;
}

const linkedin = (media: Media[]) => renderToStaticMarkup(createElement(FeedLook, { item: post("linkedin", media), app: "linkedin" }));
const microblog = (platform: string, media: Media[], text?: string) =>
  renderToStaticMarkup(createElement(MicroblogLook, { item: post(platform, media, text) }));

test("no shared rule cuts a picture to a strip any more", () => {
  const css = readFileSync(new URL("../components/native-preview.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, name]) => /\.np-media\b/.test(name) && !/np-cell|np-facebook/.test(name));
  for (const [, name, body] of rules) {
    if (/object-fit: cover/.test(body)) assert.match(name, /\[data-frame\]/, `${name.trim()} cuts only inside a network's frame`);
    assert.doesNotMatch(body, /max-height: 360px/, name.trim());
  }
});

test("one picture on LinkedIn, X and Threads shows whole, and only LinkedIn draws a frame around it", () => {
  const one = [picture(1)];
  assert.match(linkedin(one), /<div class="np-media np-fd-media" data-count="1" data-frame=""><img src="\/preview-files\/t\/01\.jpg"/);
  assert.match(microblog("x", one), /<div class="np-media np-mb-media" data-count="1"><img src="\/preview-files\/t\/01\.jpg"/);
  assert.match(microblog("threads", one), /<div class="np-media np-mb-media" data-count="1"><img src="\/preview-files\/t\/01\.jpg"/);
  // The picture sits in post 1 of a thread, and only there.
  const thread = microblog("x", one, "First post.\n---\nSecond post.");
  assert.equal(thread.match(/<img src="\/preview-files\/t\/01\.jpg"/g)?.length, 1);
  for (const html of [linkedin(one), microblog("x", one), microblog("threads", one)]) assert.doesNotMatch(html, /crops|See it whole/);
});

test("several pictures on LinkedIn take its layout, and the reviewer can step through each one whole", () => {
  for (const count of [2, 3, 4]) {
    const html = linkedin(pictures(count));
    assert.match(html, new RegExp(`class="np-media np-fd-media" data-count="${count}" data-layout="linkedin" data-arrangement="${count === 2 ? "pair" : "left"}"`));
    assert.equal(html.match(/<button type="button" class="np-cell"/g)?.length, count);
    assert.match(html, /aria-label="See picture 1 whole"/);
    assert.match(html, /This is how LinkedIn lays them out in the feed\. <button type="button">See each one whole<\/button>/);
    assert.doesNotMatch(html, /np-cell-more|more picture/);
  }
  const six = linkedin(pictures(6));
  assert.match(six, /data-count="4" data-layout="linkedin"/, "a big one and three under it");
  assert.match(six, /<span class="np-cell-more" aria-hidden="true">\+2<\/span>/);
  assert.doesNotMatch(six, /2 more pictures/, "LinkedIn counts them on the last tile");
});

test("X puts two side by side and scrolls more, all whole; Threads scrolls them; Reddit and Pinterest step through them", () => {
  assert.match(microblog("x", pictures(2)), /data-count="2" data-layout="pair" data-arrangement="pair"/);
  for (const count of [3, 4, 12, 20]) {
    const html = microblog("x", pictures(count));
    assert.match(html, new RegExp(`data-count="${count}" data-layout="row"`));
    assert.doesNotMatch(html, /more picture|lays them out/);
  }
  for (const count of [2, 3, 4]) assert.match(microblog("bluesky", pictures(count)), /data-layout="grid"/);
  assert.match(microblog("bluesky", pictures(4)), /This is how Bluesky lays them out in the feed\./);

  const threads = microblog("threads", pictures(5));
  assert.match(threads, /<div class="np-media np-mb-media" data-count="5" data-layout="row">/);
  assert.equal(threads.match(/<img src="\/preview-files\/t\/0\d\.jpg"/g)?.length, 5, "every picture, none folded into a count");
  assert.doesNotMatch(threads, /lays them out|more picture/);
  assert.match(threads, /Scroll sideways to see all 5\. <button type="button">Step through them<\/button>/);

  const reddit = renderToStaticMarkup(createElement(RedditLook, { item: post("reddit", pictures(3)) }));
  assert.match(reddit, /<img class="np-whole" src="\/preview-files\/t\/01\.jpg"/);
  assert.match(reddit, /<span class="np-slides-count" aria-hidden="true">1\/3<\/span>/);
  assert.doesNotMatch(reddit, /data-count/);

  const pin = renderToStaticMarkup(createElement(PinterestLook, { item: post("pinterest", pictures(5)) }));
  assert.match(pin, /<img class="np-pin-image" src="\/preview-files\/t\/01\.jpg"/);
  assert.match(pin, /1\/5/, "all five pictures of the pin, one at a time");
});

test("a video shows whole, alone or with pictures, and TikTok and YouTube never cut a still", () => {
  const clip: Media = { assetId: "v", kind: "video", url: "/preview-files/t/clip.mp4", alt: "The clip" };
  assert.match(linkedin([clip]), /<div class="np-media np-fd-media" data-count="1"><video src="\/preview-files\/t\/clip\.mp4"/);
  const mixed = linkedin([clip, picture(1), picture(2)]);
  assert.match(mixed, /<div class="np-cell" style="[^"]*"><video src="\/preview-files\/t\/clip\.mp4"/, "a video plays in its cell, whole");

  const tiktok = renderToStaticMarkup(createElement(VideoLook, { item: post("tiktok", pictures(3)) }));
  assert.match(tiktok, /<img class="np-tt-photo" src="\/preview-files\/t\/01\.jpg"/);
  assert.match(tiktok, /1\/3/);
  const css = readFileSync(new URL("../components/native-preview.css", import.meta.url), "utf8");
  assert.match(css, /\.np-tt-photo \{[^}]*object-fit: contain/);
  assert.match(css, /\.np-yt-player img \{[^}]*object-fit: contain/);
  assert.match(css, /\.np-pin-image \{[^}]*object-fit: contain/);
});

test("an unknown network shows every picture whole", () => {
  const html = renderToStaticMarkup(createElement(GenericLook, { item: post("medium", pictures(3)) }));
  assert.match(html, /data-count="3" data-layout="row"/);
  assert.equal(html.match(/<img src=/g)?.length, 3);
});

const pdf: Media = { assetId: "doc", kind: "document", url: "/preview-files/t/carousel.pdf", alt: "Five CMS mistakes", title: "5 CMS mistakes we made" };

test("a LinkedIn document shows in LinkedIn's viewer: its title, one whole page at a time, and the page count", () => {
  const pages = [1, 2, 3, 4, 5, 6, 7].map((n) => picture(n, { role: "page" }));
  const html = linkedin([pdf, ...pages]);
  assert.match(html, /<div class="np-doc-title"><strong>5 CMS mistakes we made<\/strong><span>7 pages<\/span><\/div>/);
  assert.match(html, /<img class="np-doc-picture" src="\/preview-files\/t\/01\.jpg"/);
  assert.doesNotMatch(html, /02\.jpg/, "one page at a time");
  assert.match(html, /<div class="np-doc-count">1 \/ 7<button type="button" class="np-doc-full" aria-label="Full screen">/);
  assert.match(html, /aria-label="Next page"/);
  assert.doesNotMatch(html, /np-media|attachment/);

  const unseen = linkedin([pdf, picture(1, { role: "page", url: "" }), picture(2, { role: "page", url: "" })]);
  assert.match(unseen, /<div class="np np-doc np-doc-file">|class="np-doc np-doc-file"/);
  assert.match(unseen, /<strong>5 CMS mistakes we made<\/strong>2 pages/);
  assert.doesNotMatch(unseen, /without a preview/);

  // Elsewhere the pages are pictures like any other.
  const threads = microblog("threads", [pdf, ...pages.slice(0, 3)]);
  assert.match(threads, /data-count="3" data-layout="row"/);
  assert.doesNotMatch(threads, /np-doc/);
});
