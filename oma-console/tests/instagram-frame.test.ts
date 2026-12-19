import assert from "node:assert/strict";
import { test } from "node:test";

import { instagramFrame } from "../lib/instagram-frame";

test("an Instagram post shows at its first picture's shape, kept between 4:5 and 1.91:1", () => {
  assert.equal(instagramFrame(1080, 1350), 0.8, "a 4:5 post shows whole, not cut to a square");
  assert.equal(instagramFrame(1080, 1080), 1);
  assert.equal(instagramFrame(1080, 566), 1080 / 566);
  assert.equal(instagramFrame(1080, 1920), 0.8, "a taller picture is cropped to 4:5, as Instagram crops it");
  assert.equal(instagramFrame(3000, 1000), 1.91, "a wider picture is cropped to 1.91:1");
  assert.equal(instagramFrame(0, 1350), undefined);
  assert.equal(instagramFrame(1080, Number.NaN), undefined);
});
