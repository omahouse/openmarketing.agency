/** History's filters: one labelled group each (what it was as tabs; the campaign and who did it at the right), so
 * they never read as one row of pills, and a campaign list that opens that campaign's History. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// The page's server actions need a request, and these tests render without one.
const require = createRequire(import.meta.url);
for (const [path, exports] of Object.entries<Record<string, unknown>>({
  "../app/actions/workspace.ts": { updateCampaignPublicationAction: async () => ({}) },
  "../app/actions/history.ts": { loadMoreHistoryAction: async () => ({ items: [], nextBefore: null }) },
  "../components/use-now.ts": { useNow: () => Date.parse("2035-01-02T12:00:00Z") },
})) {
  const resolved = require.resolve(path);
  const stub = new Module(resolved);
  stub.exports = exports;
  stub.loaded = true;
  require.cache[resolved] = stub;
}
const { HistoryView } = require("../app/(console)/(workspace)/history/history-view.tsx") as
  typeof import("../app/(console)/(workspace)/history/history-view");

function render(element: ReactElement) {
  const noop = () => {};
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, {
    value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
  }, element));
}

const page = { items: [], nextBefore: null, unavailable: [], skipped: 0 };
const viewer = { id: "user-1", email: "owner@example.com" };
const campaigns = [{ id: "seo-blog-engine", name: "SEO blog engine" }, { id: "social", name: "Social posts" }];

test("each filter is its own labelled group: what it was, the campaign, and who did it", () => {
  const html = render(createElement(HistoryView, { viewer, campaigns, first: page }));
  const filters = html.match(/<div class="history-filters"[^]*?<\/div><\/div><\/div><\/div>/)?.[0] ?? "";
  assert.match(filters, /<label class="history-filter history-campaign" for="([^"]+)">[^]*?<span class="sr-only">Campaign<\/span><span class="history-campaign-name" aria-hidden="true">All campaigns<\/span><select id="\1" class="ds-input">/);
  assert.match(filters, /<option value="" selected="">All campaigns<\/option><option value="seo-blog-engine">SEO blog engine<\/option><option value="social">Social posts<\/option>/);
  assert.match(filters, /<div class="history-filter history-who" role="group" aria-labelledby="([^"]+)"><span id="\1" class="sr-only">Done by<\/span><div class="history-seg"><button type="button" aria-pressed="true">Everyone<\/button><button type="button" aria-pressed="false">You<\/button><button type="button" aria-pressed="false">OMA<\/button><\/div><\/div>/,
    "who did it: one labelled box, the chosen choice pressed");
  assert.match(filters, /<div class="history-filter history-show" role="group" aria-labelledby="([^"]+)"><span id="\1" class="sr-only">Show<\/span><div class="history-seg"><button type="button" aria-pressed="true">Everything<\/button><button type="button" aria-pressed="false">Posts<\/button><button type="button" aria-pressed="false">Answers<\/button><\/div>/,
    "what it was: its own labelled box");
  assert.doesNotMatch(html, /history-campaigns/, "no separate row of campaign pills");
});

test("the campaign list shows the campaign being read, and is there with one campaign too", () => {
  const chosen = render(createElement(HistoryView, { viewer, campaigns, campaign: "social", first: page }));
  assert.match(chosen, /<option value="social" selected="">Social posts<\/option>/);
  assert.match(chosen, /<span class="history-campaign-name" aria-hidden="true">Social posts<\/span>/, "the picker names it");
  const one = render(createElement(HistoryView, { viewer, campaigns: campaigns.slice(0, 1), first: page }));
  assert.match(one, /<span class="sr-only">Campaign<\/span><span[^>]*>All campaigns<\/span><select[^>]*><option value="" selected="">All campaigns<\/option><option value="seo-blog-engine">SEO blog engine<\/option><\/select>/);
  const none = render(createElement(HistoryView, { viewer, campaigns: [], first: page }));
  assert.doesNotMatch(none, />Campaign<\/span>/, "no campaigns, nothing to pick");
});

test("a skipped post's row links to the better one OMA made, by words, not by ID", async () => {
  const { historyItem } = await import("../lib/history");
  const [skipped, made] = ["a", "b"].map((letter) => letter.repeat(32));
  const items = [historyItem.parse({ key: "s:1:stopped", at: "2035-01-02T09:12:00+00:00", event: "skipped", actor: "person",
    by: "user-1", campaign_id: "social", campaign_name: "Social posts", reason: "Too salesy · “Feels like an ad.”",
    publication: { id: skipped, revision: 1, status: "stopped", kind: "post", platform: "linkedin", excerpt: "Buy now!" },
    remade_as: { id: made, status: "pending_approval" } })];
  const html = render(createElement(HistoryView, { viewer, campaigns, first: { ...page, items } }));
  assert.match(html, /<p class="history-detail">Too salesy · “Feels like an ad\.”<\/p><p class="history-detail">OMA made a new one\. <a href="\/approvals\/social\/b{32}">See it<\/a><\/p>/);
  assert.doesNotMatch(html.replace(/href="[^"]*"/g, ""), /[a-f0-9]{32}/, "no ids in the row's words");
});
