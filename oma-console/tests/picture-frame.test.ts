/** Verifies how each network frames and lays out a post's pictures, so a preview cuts a picture only where the network does. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { documentPost, pageCount } from "../lib/document-pages";
import { feedCrops, feedFrame, feedLayout, feedShows, linkedinCollage, pairCollage, pictureFrame, tileCrops, type Collage } from "../lib/picture-frame";

/** Every shape a maker draws, as width × height. */
const shapes: Record<string, [width: number, height: number]> = {
  "1:1": [1080, 1080], "4:5": [1080, 1350], "2:3": [1000, 1500], "9:16": [1080, 1920], "1:3": [600, 1800],
  "16:9": [1920, 1080], "1.91:1": [1200, 628], "3:1": [1800, 600], "4:1": [2000, 500],
};

test("a frame keeps a picture's own shape between its bounds, and nothing without bounds", () => {
  assert.equal(pictureFrame(1080, 1350, { tallest: 0.8, widest: 1.91 }), 0.8);
  assert.equal(pictureFrame(1080, 1920, { tallest: 0.8, widest: 1.91 }), 0.8);
  assert.equal(pictureFrame(1800, 600, { tallest: 0.8, widest: 1.91 }), 1.91);
  assert.equal(pictureFrame(600, 1800), 1 / 3, "no bounds: the picture's own shape");
  assert.equal(pictureFrame(0, 1350), undefined);
  assert.equal(pictureFrame(1080, Number.NaN), undefined);
});

test("LinkedIn shows a lone picture whole from 3:1 to 4:5 and cuts a taller or wider one to them", () => {
  for (const shape of ["1:1", "4:5", "16:9", "1.91:1", "3:1"]) {
    assert.equal(feedCrops("linkedin", ...shapes[shape]), false, `${shape} shows whole`);
    assert.ok(Math.abs(feedFrame("linkedin", ...shapes[shape])! - shapes[shape][0] / shapes[shape][1]) < 0.001, `${shape} keeps its shape`);
  }
  assert.equal(feedFrame("linkedin", ...shapes["4:5"]), 0.8, "the drafts' 1080 × 1350 pictures show at full height");
  for (const shape of ["2:3", "9:16", "1:3"] as const) assert.equal(feedFrame("linkedin", ...shapes[shape]), 0.8, `${shape} is cut to 4:5`);
  assert.equal(feedFrame("linkedin", ...shapes["4:1"]), 3, "4:1 is cut to 3:1");
});

test("X shows a lone picture whole at any shape", () => {
  for (const shape of Object.keys(shapes)) {
    assert.equal(feedCrops("x", ...shapes[shape]), false, `${shape} shows whole on X`);
    assert.equal(feedCrops("twitter", ...shapes[shape]), false);
  }
});

test("Facebook cuts only a picture taller than 2:3; Instagram keeps its 4:5 to 1.91:1 frame", () => {
  assert.equal(feedCrops("facebook", ...shapes["2:3"]), false);
  assert.equal(feedCrops("facebook", ...shapes["4:5"]), false);
  assert.equal(feedFrame("facebook", ...shapes["9:16"]), 2 / 3);
  assert.equal(feedFrame("instagram", ...shapes["4:5"]), 0.8);
  assert.equal(feedFrame("instagram", ...shapes["9:16"]), 0.8);
  assert.equal(feedFrame("instagram", ...shapes["3:1"]), 1.91);
});

test("a network without a frame never cuts a lone picture", () => {
  for (const network of ["x", "threads", "reddit", "pinterest", "tiktok", "youtube", "bluesky", "mastodon", "discord", "medium", "constructor"]) {
    for (const [shape, size] of Object.entries(shapes)) {
      assert.equal(feedCrops(network, ...size), false, `${network} shows ${shape} whole`);
      assert.equal(feedFrame(network, ...size), size[0] / size[1]);
    }
  }
});

test("each network lays out several pictures its own way, and one picture alone", () => {
  for (const network of ["linkedin", "x", "threads", "facebook", "reddit", "medium"]) {
    assert.equal(feedLayout(network, 0), "single");
    assert.equal(feedLayout(network, 1), "single");
  }
  for (const count of [2, 3, 4, 5, 9]) {
    assert.equal(feedLayout("linkedin", count), "linkedin");
    assert.equal(feedLayout("x", count), count === 2 ? "pair" : "row", "X: two side by side, more as a strip to scroll");
    assert.equal(feedLayout("twitter", count), count === 2 ? "pair" : "row");
    assert.equal(feedLayout("bluesky", count), "grid");
    assert.equal(feedLayout("mastodon", count), "grid");
    assert.equal(feedLayout("threads", count), "row", "Threads scrolls its pictures sideways");
    assert.equal(feedLayout("facebook", count), "slides");
    assert.equal(feedLayout("reddit", count), "slides", "a Reddit gallery shows one picture at a time");
    assert.equal(feedLayout("instagram", count), "slides");
    assert.equal(feedLayout("tiktok", count), "slides");
    assert.equal(feedLayout("pinterest", count), "slides");
    assert.equal(feedLayout("discord", count), "row", "a network the preview does not know shows every picture whole");
  }
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((count) => feedShows("grid", count)), [1, 2, 3, 4, 4, 4]);
  assert.deepEqual([2, 3, 4, 5, 9].map((count) => feedShows("linkedin", count)), [2, 3, 4, 4, 4]);
  assert.equal(feedShows("row", 20), 20, "X and Threads show all twenty, whole");
  assert.equal(feedShows("pair", 2), 2);
  assert.equal(feedShows("slides", 9), 9);
});

const ratio = (shape: string) => shapes[shape][0] / shapes[shape][1];
const near = (actual: number, expected: number, message?: string) => assert.ok(Math.abs(actual - expected) < 0.0001, message ?? `${actual} ≈ ${expected}`);
/** Every tile sits inside the block, and no two tiles overlap. */
function fits(block: Collage) {
  for (const tile of block.tiles) {
    assert.ok(tile.x >= 0 && tile.y >= 0 && tile.x + tile.width <= 1 + 1e-9 && tile.y + tile.height <= block.height + 1e-9, "inside the block");
  }
  block.tiles.forEach((a, i) => block.tiles.slice(i + 1).forEach((b) => assert.ok(
    a.x + a.width <= b.x + 1e-9 || b.x + b.width <= a.x + 1e-9 || a.y + a.height <= b.y + 1e-9 || b.y + b.height <= a.y + 1e-9, "no overlap")));
}

test("two pictures sit side by side at one height, each whole at its own shape", () => {
  for (const [first, second] of [["4:5", "4:5"], ["16:9", "9:16"], ["1:1", "3:1"]]) {
    const block = pairCollage(ratio(first), ratio(second));
    fits(block);
    assert.equal(block.arrangement, "pair");
    near(block.tiles[0].height, block.tiles[1].height);
    assert.equal(tileCrops(block.tiles[0], ratio(first)), false, `${first} whole`);
    assert.equal(tileCrops(block.tiles[1], ratio(second)), false, `${second} whole`);
    near(block.tiles[1].x + block.tiles[1].width, 1, "the pair fills the width");
  }
  assert.equal(linkedinCollage([0.8, 0.8]).arrangement, "pair", "LinkedIn keeps two pictures' shapes too");
});

test("LinkedIn puts a wide first picture across the top and the others in a row under it, as high as the shortest", () => {
  const block = linkedinCollage([ratio("16:9"), ratio("4:5"), ratio("1:1"), ratio("16:9")]);
  fits(block);
  assert.equal(block.arrangement, "top");
  near(block.tiles[0].width, 1);
  assert.equal(tileCrops(block.tiles[0], ratio("16:9")), false, "the big picture shows whole");
  const row = block.tiles.slice(1);
  assert.ok(row.every((tile) => tile.y === row[0].y && Math.abs(tile.width - row[0].width) < 1e-9), "the row's width is shared equally");
  assert.equal(tileCrops(row[2], ratio("16:9")), false, "the shortest picture of the row shows whole");
  assert.equal(tileCrops(row[0], ratio("4:5")), true, "a taller one is cut to the row");
  assert.ok(block.height <= 1.25 + 1e-9, "never taller than 4:5");
  assert.equal(linkedinCollage([4 / 3, 0.8, 0.8]).arrangement, "top", "4:3 counts as wide");
});

test("LinkedIn puts a square or tall first picture in the left column, whole, and stacks the others on the right", () => {
  // The owner's four 4:5 slides.
  const four = linkedinCollage([0.8, 0.8, 0.8, 0.8]);
  fits(four);
  assert.equal(four.arrangement, "left");
  assert.equal(tileCrops(four.tiles[0], 0.8), false, "the first slide shows whole");
  near(four.tiles[0].height, four.height);
  assert.ok(four.tiles.slice(1).every((tile) => tile.x > four.tiles[0].width && tileCrops(tile, 0.8)), "the others are cut to the column");
  assert.equal(linkedinCollage([1, 0.8, 0.8]).arrangement, "left");
  // A very tall first picture is cut, so the block stays 4:5.
  const tall = linkedinCollage([ratio("1:3"), 0.8, 0.8]);
  fits(tall);
  near(tall.height, 1.25);
  assert.equal(tileCrops(tall.tiles[0], ratio("1:3")), true);
});

const page = (n: number, url = `/preview-files/t/0${n}.jpg`) => ({ assetId: `p${n}`, kind: "image", url, alt: `Page ${n}`, role: "page" });
const pdf = { assetId: "doc", kind: "document", url: "/preview-files/t/carousel.pdf", alt: "Five CMS mistakes", title: "5 CMS mistakes we made" };

test("a LinkedIn document post shows its pages under its title; elsewhere pages are pictures like any other", () => {
  const post = documentPost("linkedin", [pdf, page(1), page(2), page(3)]);
  assert.equal(post?.title, "5 CMS mistakes we made");
  assert.deepEqual(post?.shown.map(({ assetId }) => assetId), ["p1", "p2", "p3"]);
  assert.equal(post?.pages.length, 3);

  const unseen = documentPost("linkedin", [pdf, page(1, ""), page(2, "")]);
  assert.equal(unseen?.pages.length, 2, "pages without a picture still count");
  assert.deepEqual(unseen?.shown, []);
  assert.equal(documentPost("linkedin", [{ ...pdf, title: undefined }])?.title, "Five CMS mistakes");
  assert.equal(documentPost("linkedin", [{ ...pdf, title: undefined, alt: "" }])?.title, "Document");

  assert.equal(documentPost("instagram", [pdf, page(1)]), undefined);
  assert.equal(documentPost("linkedin", [page(1), page(2)]), undefined, "pages without a document are pictures");
  assert.equal(pageCount(1), "1 page");
  assert.equal(pageCount(7), "7 pages");
});
