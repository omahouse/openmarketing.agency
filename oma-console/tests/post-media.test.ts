/** Verifies the edit page's pictures and videos: what each platform takes, each change, and the list the agent saves. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { MediaStrip } from "../components/media-strip";
import { SubmissionCanvas } from "../components/submission-canvas";
import {
  addMedia, coverOf, linkedFile, mediaRoom, mediaRule, mediaRules, mediaToSave, moveMedia, ownMedia, removeMedia, replaceMedia, ruleLine, sameMedia, setCover, type PostFile, type PostMedia,
} from "../lib/post-media";
import type { CampaignPublication } from "../lib/server/agent-publications";

const had = (assetId: string, kind: PostMedia["kind"] = "image", extra: Partial<PostMedia> = {}): PostMedia => ({ assetId, kind, url: `/f/${assetId}`, alt: "", ...extra });
const file = (name: string, kind: PostFile["kind"] = "image"): PostFile => ({ name, version: 1, file: `${name}.${kind === "image" ? "png" : kind === "video" ? "mp4" : "pdf"}`, kind, title: name, url: `/n/${name}` });
const saved = (name: string, ext = "png", extra = {}) => ({ preview: { name, version: 1, file: `${name}.${ext}` }, ...extra });
const ids = (media: PostMedia[]) => media.map(({ assetId }) => assetId);

test("offers no kind and no number of items that the agent's own platform rules refuse", () => {
  const rules = JSON.parse(readFileSync(new URL("../../oma-agent/hermes_cli/oma_campaigns/schemas/platform-rules.json", import.meta.url), "utf8")).platforms;
  let compared = 0;
  for (const [platform, rule] of Object.entries(mediaRules)) {
    const post = rules[platform]?.post;
    if (!post) continue;
    compared += 1;
    assert.deepEqual([...rule.kinds].sort(), [...post.media_kinds].sort(), platform);
    // The agent keeps at most 20 items in any post.
    assert.equal(rule.max, Math.min(post.max_media, 20), platform);
    assert.equal(Boolean(rule.cover), Boolean(post.cover), `${platform} cover`);
    if (post.single_video || post.single_document) assert.ok(rule.alone, `${platform}: a video goes alone`);
  }
  assert.equal(compared, Object.keys(rules).length, "every platform the agent has rules for is here");
});

test("a post, and an answer that has a picture, can change them; a listing, a profile and an email can't", () => {
  const item = (kind: CampaignPublication["kind"], platform: string, media: PostMedia[] = []) => mediaRule({ kind, platform, content: { text: "", media } });
  assert.equal(item("post", "x")?.max, 4);
  assert.equal(item("reply", "x"), undefined);
  assert.equal(item("reply", "x", [had("a")])?.max, 1);
  for (const [kind, platform] of [["directory-listing", "toolhub.com"], ["product-launch", "product-hunt"], ["profile-update", "x"], ["post", "listmonk"]] as const) {
    assert.equal(item(kind, platform, [had("a")]), undefined, `${kind} on ${platform}`);
  }
});

test("a video goes alone where the platform takes it alone, and a full post takes no more", () => {
  const [x, instagram, youtube] = [mediaRules.x, mediaRules.instagram, mediaRules.youtube];
  assert.deepEqual(mediaRoom(x, []), ["image", "video"]);
  assert.deepEqual(mediaRoom(x, [had("a")]), ["image"]);
  assert.deepEqual(mediaRoom(x, [had("v", "video")]), []);
  assert.deepEqual(mediaRoom(x, [had("v", "video")], "v"), ["image", "video"], "in its place, anything the post takes");
  assert.deepEqual(mediaRoom(x, ["a", "b", "c", "d"].map((id) => had(id))), []);
  assert.deepEqual(mediaRoom(instagram, [had("v", "video")]), ["image", "video"], "a carousel mixes them");
  assert.deepEqual(mediaRoom(youtube, [had("v", "video"), had("c", "image", { role: "cover" })]), []);
  assert.deepEqual(mediaRoom(undefined, []), []);
  assert.equal(ruleLine("x", x), "X takes up to 4 pictures, or one video.");
  assert.equal(ruleLine("instagram", instagram), "Instagram takes up to 10 pictures and videos.");
  assert.equal(ruleLine("youtube", youtube), "YouTube takes one video.");
  assert.equal(ruleLine("linkedin", mediaRules.linkedin), "LinkedIn takes up to 20 pictures, or one video, or one PDF.");
});

test("each change keeps the rest of the post, and what is saved names kept items by ID and new files by their place", () => {
  const two = [had("a"), had("b")];
  assert.deepEqual(mediaToSave(addMedia(two, file("c"))), [{ asset_id: "a" }, { asset_id: "b" }, saved("c")]);
  assert.deepEqual(mediaToSave(replaceMedia(two, "a", file("c"))), [saved("c"), { asset_id: "b" }]);
  assert.deepEqual(ids(moveMedia(two, "b", -1)), ["b", "a"]);
  assert.equal(moveMedia(two, "a", -1), two, "the first can't go earlier");
  assert.deepEqual(mediaToSave(removeMedia(removeMedia(two, "a"), "b")), []);
  assert.ok(sameMedia(moveMedia(moveMedia(two, "a", 1), "a", -1), two), "moved there and back is no change");
});

test("a video's cover and a document's pages go with it, and stay out of what is changed", () => {
  const film = [had("v", "video"), had("c", "image", { role: "cover" })];
  assert.deepEqual(ids(ownMedia(film)), ["v"]);
  assert.equal(coverOf(replaceMedia(film, "v", file("cut", "video"))), undefined, "another video needs a cover of its own");
  assert.deepEqual(mediaToSave(setCover(film, file("still"))), [{ asset_id: "v" }, saved("still", "png", { role: "cover" })]);
  assert.deepEqual(mediaToSave(setCover(film)), [{ asset_id: "v" }]);
  const deck = [had("d", "document"), had("p1", "image", { role: "page" }), had("p2", "image", { role: "page" })];
  assert.deepEqual(mediaToSave(deck), [{ asset_id: "d" }], "the agent keeps the pages with their document");
  assert.deepEqual(mediaToSave(replaceMedia(deck, "d", file("photo"))), [saved("photo")]);
  assert.equal(replaceMedia(deck, "d", file("Deck", "document"))[0].title, "Deck");
});

test("TikTok takes a link to a file on the brand's own site, and nothing that isn't a full link", () => {
  assert.ok(mediaRules.tiktok.link);
  const link = linkedFile(" https://brand.example/media/cut.mp4?v=2 ", ["image", "video"])!;
  assert.deepEqual(link, { kind: "video", url: "https://brand.example/media/cut.mp4?v=2" });
  assert.deepEqual(mediaToSave(replaceMedia([had("v", "video")], "v", link)), [{ url: link.url, kind: "video" }]);
  assert.equal(linkedFile("https://brand.example/photo.JPG", ["image", "video"])?.kind, "image");
  for (const typed of ["", "brand.example/cut.mp4", "http://brand.example/cut.mp4", "https://brand.example/"]) assert.equal(linkedFile(typed, ["video"]), undefined, typed);
});

test("the owner's own video in the launch film's place is the post's video like any other, and can be changed again", () => {
  const own = [had("cut", "video", { role: "film" })];
  assert.deepEqual(ids(ownMedia(own)), ["cut"]);
  assert.deepEqual(mediaRoom(mediaRules.youtube, own, "cut"), ["video"]);
  assert.deepEqual(mediaToSave(setCover(own, file("still"))), [{ asset_id: "cut" }, saved("still", "png", { role: "cover" })]);
  assert.deepEqual(mediaToSave(replaceMedia(own, "cut", file("newer", "video"))), [saved("newer", "mp4")], "oma-agent marks the new one itself");
});

const strip = (media: PostMedia[], extra: object = {}) => renderToStaticMarkup(createElement(MediaStrip, { media, slides: media.filter(({ role }) => role !== "cover"),
  slide: 0, picking: false, pick() {}, room: [], cover: false, onAdd() {}, onReplace() {}, onRemove() {}, onMove() {}, onCover() {}, onAsk() {}, ...extra }));

test("a video has real buttons to replace it, change its cover and take it out", () => {
  const html = strip([had("v", "video"), had("c", "image", { role: "cover" })], { cover: true });
  for (const label of ["Replace video", "Change cover", "Remove cover", "Remove", "Edit with OMA"]) assert.match(html, new RegExp(`<button type="button">${label}</button>`));
  assert.doesNotMatch(html, /Move earlier|de-tile-add/, "alone, it has nowhere to move and no room beside it");
});

test("a carousel's picked slide can be replaced, moved and removed, an empty post offers a first one, and a sent post only shows", () => {
  const html = strip([had("a"), had("b")], { slide: 1, room: ["image"] });
  assert.match(html, /aria-label="Change picture 2"[^]*?Replace picture[^]*?aria-label="Move earlier" title="Move earlier">[^]*?aria-label="Move later" title="Move later" disabled=""/);
  assert.match(html, /class="de-tile de-tile-add" aria-label="Add a picture"/);
  assert.match(strip([], { room: ["image", "video"] }), /Add a picture or video<\/button>/);
  const sent = strip([had("a"), had("b")], { onAdd: undefined, onReplace: undefined });
  assert.match(sent, /aria-label="Slide 2"/);
  assert.doesNotMatch(sent, /Replace|Remove|de-tile-add/);
});

test("a launch's logo, gallery and video link can be changed on its page", () => {
  const text = JSON.stringify({ tagline: "See their ads", thumbnail_url: "https://a.example/logo.png", gallery_urls: ["https://a.example/1.png", "https://a.example/2.png"] });
  const item = { platform: "product-hunt", kind: "product-launch", content: { title: "Adlume", text, media: [] }, target: null, answers: null,
    account: { id: "", displayName: "", handle: "", avatar: "" } } as unknown as CampaignPublication;
  const html = renderToStaticMarkup(createElement(SubmissionCanvas, { item, title: "Adlume", text, onChange() {}, pickLink() {} }));
  assert.match(html, /aria-label="Replace thumbnail"/);
  assert.doesNotMatch(html, /aria-label="Remove thumbnail"/, "Product Hunt needs one");
  assert.match(html, /aria-label="Replace gallery picture 2"[^]*?aria-label="Remove gallery picture 2"[^]*?aria-label="Add a gallery picture"/);
  assert.match(html, /<span>Video<\/span>[^]*?Add the video’s link/);
});
