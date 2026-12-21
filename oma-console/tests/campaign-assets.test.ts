import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { CampaignAssets } from "../components/campaign-assets";
import type { LibraryAsset } from "../lib/asset-library";

const base = { campaign: "social", campaignName: "Occasionwear", brand: "Miss A", version: 1, versions: 1 };
const assets: LibraryAsset[] = [
  { ...base, name: "invite", title: "Invitation to outfit", type: "image", createdAt: "2026-12-19T10:00:00Z",
    status: { tone: "done", text: "Posted" }, image: "https://example.test/invite.png" },
  { ...base, name: "winter", title: "Winter cocktail wedding", type: "image", createdAt: "2026-12-20T09:00:00Z",
    status: { tone: "wait", text: "Waiting for you" }, image: "https://example.test/winter.png" },
  { ...base, name: "brief", title: "Question research brief", type: "doc", kind: "Brief", createdAt: "2026-12-17T08:00:00Z",
    status: { tone: "ref", text: "For reference" } },
];

const render = (query: string, items = assets, error?: string) => renderToStaticMarkup(
  createElement(SearchParamsContext.Provider, { value: new URLSearchParams(query) as never },
    createElement(CampaignAssets, { assets: items, error })));

test("a campaign's assets list every type with its count, newest first, each card opening the asset", () => {
  const html = render("view=assets");
  for (const label of ["All (3)", "Emails (0)", "Videos (0)", "Images (2)", "Pages (0)", "Docs (1)", "Templates (0)"]) {
    assert.match(html, new RegExp(`>${label.replace(/[()]/g, "\\$&")}</button>`));
  }
  assert.match(html, /aria-pressed="true">All \(3\)/);
  assert.match(html, /<h3>All assets<\/h3><p>3 things the agents made for this campaign, newest first\.<\/p>/);
  const titles = [...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map(([, title]) => title);
  assert.deepEqual(titles, ["Winter cocktail wedding", "Invitation to outfit", "Question research brief"]);
  assert.match(html, /href="\/previews\/social\/winter"[^>]*class="cas-card"|class="cas-card"[^>]*href="\/previews\/social\/winter"/);
  assert.match(html, /<span class="cas-type">Brief<\/span>/);
  assert.match(html, /<span class="cas-status" data-tone="wait">Waiting for you<\/span>/);
  assert.match(html, /Your own logos and files live in <a href="\/brand">Brand<\/a>/);
});

test("a campaign's assets open on the type in the link, and say so when a type or the campaign has none", () => {
  const docs = render("view=assets&type=doc");
  assert.match(docs, /aria-pressed="true">Docs \(1\)/);
  assert.match(docs, /<h3>Docs<\/h3><p>1 doc, newest first\.<\/p>/);
  assert.doesNotMatch(docs, /Winter cocktail wedding/);
  assert.match(render("view=assets&type=image"), /<h3>Images<\/h3><p>2 images, newest first\.<\/p>/);
  assert.match(render("view=assets&type=email"), /<h3>Emails<\/h3><p>Nothing here yet\.<\/p>/);
  assert.match(render("view=assets", []), /Nothing yet\. What the agents make for this campaign shows here, newest first\./);
  assert.match(render("view=assets", [], "The agent workspace is offline."), /role="alert"[^>]*>The agent workspace is offline\./);
});
