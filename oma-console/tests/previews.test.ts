/** Preview links: a signed token stands in for the session on the sandboxed origin, for one version, until it expires. */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  previewFileHeaders, previewFileResponse, previewSandbox, previewToken, readPreviewToken, validPreviewName,
} from "../lib/server/previews";

test("a token opens exactly the version it was minted for", () => {
  const token = previewToken("newsletter", "issue-template", 3);
  assert.deepEqual(readPreviewToken(token), { campaign: "newsletter", name: "issue-template", version: 3 });
});

test("tampered, expired and malformed tokens are refused", () => {
  const now = Date.now();
  const token = previewToken("newsletter", "issue-template", 1, now);
  const [payload, proof] = token.split(".");
  const other = Buffer.from(JSON.stringify(["newsletter", "issue-template", 2, Math.floor(now / 1000) + 3600])).toString("base64url");
  assert.equal(readPreviewToken(`${other}.${proof}`), undefined, "the signature covers the version");
  assert.equal(readPreviewToken(`${payload}.${proof.slice(0, -2)}xx`), undefined);
  assert.equal(readPreviewToken(token, now + 13 * 60 * 60 * 1000), undefined, "links expire after 12 hours");
  for (const bad of ["", "abc", "a.b.c", `${payload}.`]) assert.equal(readPreviewToken(bad), undefined, bad);
});

test("previews run scripts but never on the Console's own origin", () => {
  assert.match(previewSandbox, /allow-scripts/);
  assert.doesNotMatch(previewSandbox, /allow-same-origin/);
  assert.ok(validPreviewName("issue-template"));
  for (const bad of ["Issue", "../x", "a/b", "", "x".repeat(65)]) assert.ok(!validPreviewName(bad), bad);
});

test("the modal opens only links to a preview in this Console", async () => {
  const { previewTarget } = await import("../lib/preview-links");
  const base = "https://console.example.test/chat?chat=1";
  assert.deepEqual(previewTarget("/previews/newsletter/issue-template", base), { campaign: "newsletter", name: "issue-template" });
  assert.deepEqual(previewTarget("https://console.example.test/previews/newsletter/issue-template?version=2", base),
    { campaign: "newsletter", name: "issue-template", version: 2 });
  for (const href of ["/previews", "/previews/newsletter", "/previews/a/b/c", "https://other.test/previews/a/b", "/tasks?task=x", "javascript:alert(1)"]) {
    assert.equal(previewTarget(href, base), undefined, href);
  }
});

test("a framed preview can load its own images and videos", () => {
  // The Console's iframe gives the page an opaque origin, which is never same-site; same-site blocked every <img> and <video>.
  assert.equal(previewFileHeaders["Cross-Origin-Resource-Policy"], "cross-origin");
  assert.equal(previewFileHeaders["Access-Control-Allow-Origin"], "*");
  assert.match(previewFileHeaders["Content-Security-Policy"], /^sandbox /);
});

test("preview files answer byte ranges so videos play and seek", async () => {
  const content = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const whole = previewFileResponse(content, "video/mp4");
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("accept-ranges"), "bytes");
  assert.equal(whole.headers.get("content-length"), "10");
  assert.equal(whole.headers.get("content-type"), "video/mp4");

  const cases: [string, number[], string][] = [
    ["bytes=0-", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], "bytes 0-9/10"],
    ["bytes=2-4", [2, 3, 4], "bytes 2-4/10"],
    ["bytes=8-99", [8, 9], "bytes 8-9/10"],
    ["bytes=-3", [7, 8, 9], "bytes 7-9/10"],
  ];
  for (const [range, bytes, contentRange] of cases) {
    const part = previewFileResponse(content, "video/mp4", range);
    assert.equal(part.status, 206, range);
    assert.equal(part.headers.get("content-range"), contentRange, range);
    assert.equal(part.headers.get("content-length"), String(bytes.length), range);
    assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], bytes, range);
  }

  for (const range of ["bytes=10-", "bytes=5-2"]) {
    const refused = previewFileResponse(content, "video/mp4", range);
    assert.equal(refused.status, 416, range);
    assert.equal(refused.headers.get("content-range"), "bytes */10", range);
  }
  for (const range of ["items=0-1", "bytes=0-1,4-5", "bytes=-"]) {
    assert.equal(previewFileResponse(content, "video/mp4", range).status, 200, `${range} falls back to the whole file`);
  }
});
