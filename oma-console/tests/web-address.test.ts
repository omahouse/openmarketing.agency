import assert from "node:assert/strict";
import { test } from "node:test";

import { needsWebAddress, unencryptedPage } from "../lib/web-address";

test("only OMA with no lasting web address asks for one", () => {
  assert.equal(needsWebAddress("local"), true);
  assert.equal(needsWebAddress("public-http"), true);
  for (const mode of ["tunnel", "managed-tunnel", "direct", "external", undefined, 3]) assert.equal(needsWebAddress(mode), false);
});

test("the token warning shows on plain HTTP to another machine only", () => {
  assert.equal(unencryptedPage({ protocol: "http:", hostname: "203.0.113.10" }), true);
  assert.equal(unencryptedPage({ protocol: "http:", hostname: "oma.example.com" }), true);
  assert.equal(unencryptedPage({ protocol: "http:", hostname: "localhost" }), false);
  assert.equal(unencryptedPage({ protocol: "http:", hostname: "127.0.0.1" }), false);
  assert.equal(unencryptedPage({ protocol: "https:", hostname: "oma.example.com" }), false);
});
