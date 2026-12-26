/** Verifies the profile kit: which parts OMA wrote it picks out, what the card says, and the popup that copies and downloads. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ProfileKit, hasProfile, isProfileKit, kitHowTo, kitMinutes, kitParts, profileKit, profileNoun } from "../components/profile-kit";
import type { CampaignPublication } from "../lib/server/agent-publications";

// The popup's server action needs a request, and these tests render without one.
const require = createRequire(import.meta.url);
const actions = require.resolve("../app/actions/workspace.ts");
const stub = new Module(actions);
stub.exports = { updateCampaignPublicationAction: async () => ({}) };
stub.loaded = true;
require.cache[actions] = stub;
const { ProfileKitReview } = require("../app/(console)/(workspace)/approvals/profile-kit-review.tsx") as
  typeof import("../app/(console)/(workspace)/approvals/profile-kit-review");

const field = (label: string, value: string, current: string | null = null) => ({ label, value, current });
const avatar = { assetId: "a", kind: "image" as const, url: "https://cdn.example/logo.png", alt: "", role: "avatar" };
const banner = { assetId: "b", kind: "image" as const, url: "https://cdn.example/banner.jpg", alt: "", role: "banner" };

function kit(platform: string, fields: ReturnType<typeof field>[], media: typeof avatar[] = [avatar, banner]): CampaignPublication {
  return {
    id: "p1", revision: 3, status: "pending_approval", platform, kind: "profile-update", awaitingPublisher: false, createdAt: "2035-01-01T08:00:00+00:00",
    account: { id: "acct", displayName: "Driftwood", handle: "driftwood.studio", avatar: "" }, accountChoice: null, accountOptions: [],
    content: { text: "1. Open settings.\n2. Paste each part.", media, fields }, target: null, approval: null, result: null, answers: null,
    rationale: "", checks: [], author: "", scheduledAt: null, scheduleVersion: 1, scheduleEditable: false, scheduledHold: false, canPostNow: false,
  } as unknown as CampaignPublication;
}

const x = kit("x", [field("Name", "Driftwood Studio"), field("Username", "@driftwoodstudio"), field("Bio", "Linen shirts, made to last."),
  field("Location", "Porto"), field("Website", "https://driftwood.studio/"), field("Pronouns", "they/them", "")]);

test("a profile change picks out each part OMA wrote by what it is called, and keeps the rest under their own names", () => {
  const parts = profileKit(x);
  assert.equal(parts.name?.value, "Driftwood Studio");
  assert.equal(parts.username?.value, "@driftwoodstudio");
  assert.equal(parts.bio?.value, "Linen shirts, made to last.");
  assert.equal(parts.location?.value, "Porto");
  assert.deepEqual(parts.links.map(({ value }) => value), ["https://driftwood.studio/"]);
  assert.deepEqual(parts.rest.map(({ label }) => label), ["Pronouns"]);
  assert.equal(parts.avatar?.url, avatar.url);
  assert.equal(parts.banner?.url, banner.url);
  assert.equal(isProfileKit(x), true);
  assert.equal(isProfileKit({ kind: "post" }), false);
});

test("a photo to add or a check to pass is there to read, not to copy, and Product Hunt lists a site's own field with its links", () => {
  const item = kit("product-hunt", [field("Headline", "Building Driftwood"), field("Photo", "Add your own real photo.", ""),
    field("Phone verification", "Verify it at youtube.com/verify."), field("Cover image", "https://cdn.example/cover.png"),
    field("Banner alt text", "Linen shirts on a line"),
    field("Website", "https://driftwood.studio/"), field("X", "x.com/driftwood"), field("Pronouns", "they/them")], []);
  const parts = profileKit(item);
  assert.deepEqual(parts.steps.map(({ label }) => label), ["Photo", "Phone verification"]);
  assert.deepEqual(parts.rest.map(({ label }) => label), ["Cover image", "Banner alt text", "X", "Pronouns"],
    "a link can be copied, whatever it is to, and so can words about a picture");
  assert.equal(kitParts(item).includes("photo"), false, "the card asks nobody to copy a photo that isn't there");
  assert.equal(hasProfile(item), true);
  assert.equal(hasProfile(kit("product-hunt", [field("Your comment", "Which numbers come first?")], [])), false);

  const html = renderToStaticMarkup(createElement(ProfileKit, { item, live: true }));
  const links = html.match(/<ul class="pk-ph-links">.*?<\/ul>/)?.[0] ?? "";
  assert.deepEqual([...links.matchAll(/class="pk-ph-site">([^<]+)</g)].map(([, site]) => site), ["Website", "X"]);
  assert.match(html, /<dt>Cover image<\/dt><dd><button/);
  assert.match(html, /<dt>Pronouns<\/dt><dd><button/);
  assert.match(html, /<dt>Photo<\/dt><dd>Add your own real photo\.<small>Now: empty<\/small><\/dd>/);
  assert.equal([...html.matchAll(/x\.com\/driftwood/g)].length, 1, "it is there once");
});

test("the card says what to copy in, roughly how long it takes, and the popup says OMA can't make the change", () => {
  assert.equal(kitParts(x), "photo, banner, name, username, bio, location, link and pronouns");
  assert.equal(kitMinutes(x), 8);
  assert.equal(kitMinutes(kit("x", [field("Bio", "Hi")], [])), 2);
  assert.equal(kitHowTo(x), "OMA can’t edit your X profile. Download the images, then click any part to copy it.");
  assert.equal(kitHowTo(kit("instagram", [field("Bio", "Hi")], [avatar])),
    "OMA can’t edit your Instagram profile. Download the photo, then click any part to copy it.");
  assert.equal(kitHowTo(kit("reddit", [field("Bio", "Hi")], [])), "OMA can’t edit your Reddit profile. Click any part to copy it.");
  assert.equal(profileNoun("linkedin"), "LinkedIn page");
  assert.equal(profileNoun("youtube"), "YouTube channel");
});

test("open, every part copies and each picture downloads; the handle shows its @ without copying it", () => {
  const html = renderToStaticMarkup(createElement(ProfileKit, { item: x, live: true }));
  for (const label of ["Copy name", "Copy username", "Copy bio", "Copy location", "Copy website", "Copy pronouns"]) {
    assert.match(html, new RegExp(`aria-label="${label}"`), label);
  }
  assert.match(html, /aria-label="Download the profile photo"/);
  assert.match(html, /aria-label="Download the banner"/);
  assert.match(html, /title="Download driftwood-studio-banner\.jpg"/);
  assert.match(html, /@driftwoodstudio/);
  assert.doesNotMatch(html, /@@/);
});

test("on a card the profile is only a picture: nothing copies or downloads", () => {
  const html = renderToStaticMarkup(createElement(ProfileKit, { item: x }));
  assert.doesNotMatch(html, /pk-copy/);
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /Driftwood Studio/);
});

test("every platform the design draws has its own look, and any other a plain one", () => {
  const looks = { instagram: "pk-ig", linkedin: "pk-li", x: "pk-x", reddit: "pk-rd", youtube: "pk-yt", "product-hunt": "pk-ph", tiktok: "pk-plain" };
  for (const [platform, look] of Object.entries(looks)) {
    const html = renderToStaticMarkup(createElement(ProfileKit, { item: kit(platform, [field("Name", "Driftwood"), field("Bio", "Linen.")]), live: true }));
    assert.match(html, new RegExp(`class="pk ${look}"`), platform);
  }
});

test("the open view shows the profile to copy from, how to change it, Mark as done and the settings link", () => {
  const html = renderToStaticMarkup(createElement(ProfileKitReview, {
    entry: { campaignId: "winter", campaignName: "Winter linen drop",
      publication: { ...x, target: { url: "https://x.com/settings/profile" } } as unknown as CampaignPublication },
    head: "X · Winter linen drop", onDone: () => {},
  }));
  assert.match(html, /<div class="apx-open-head">X · Winter linen drop<\/div>/, "the head every open item has");
  assert.match(html, /class="apx-open-sheet"[^]*?class="pk pk-x"/);
  assert.match(html, /Set this up yourself/);
  assert.match(html, /How to make the change/);
  assert.match(html, /href="https:\/\/x\.com\/settings\/profile"[^>]*>Open your X settings/);
  assert.match(html, />Mark as done</);
});
