/** Which answers of the Console refuse to be shown in another site's frame. */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import nextConfig from "../next.config";

const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as
  { pathToRegexp: (source: string) => RegExp };

test("Console pages can't be framed by another site, and published files still can", async () => {
  const rules = await nextConfig.headers?.() ?? [];
  const headersFor = (path: string) => Object.fromEntries(rules.filter(({ source }) => pathToRegexp(source).test(path))
    .flatMap(({ headers }) => headers.map(({ key, value }) => [key, value])));
  for (const page of ["/", "/login", "/register", "/campaigns", "/approvals", "/settings/agents", "/docs", "/apiary", "/statics"]) {
    assert.deepEqual(headersFor(page), { "Content-Security-Policy": "frame-ancestors 'self'", "X-Frame-Options": "SAMEORIGIN" }, page);
  }
  // These set their own policy, which a header here would replace.
  for (const file of ["/static/launch/index.html", "/preview-files/token/index.html", "/api/uploads/0123456789abcdef", "/mcp"]) {
    assert.deepEqual(headersFor(file), {}, file);
  }
});
