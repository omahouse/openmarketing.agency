/** Verifies that the old addresses of the brand's and the playbook's own pages open the matching Brand tab. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { brandPageFor } from "../lib/brand-paths";

test("old brand and playbook record addresses open the matching Brand tab", () => {
  const at = (href: string) => {
    const url = new URL(href, "http://console.test");
    return brandPageFor(url.pathname, url.searchParams);
  };
  assert.equal(at("/workspace/brands/fernway"), "/brand");
  assert.equal(at("/workspace/brands/fernway/"), "/brand");
  assert.equal(at("/workspace/brands/fernway?view=overview"), "/brand");
  assert.equal(at("/workspace/brands/fernway?view=channels"), "/brand/channels");
  assert.equal(at("/workspace/brands/fernway?view=assets"), "/brand/assets");
  assert.equal(at("/workspace/brands/fernway?view=research"), "/brand/research");
  assert.equal(at(`/workspace/brands/fernway?view=research&document=${"a".repeat(16)}`), `/brand/research?document=${"a".repeat(16)}`);
  assert.equal(at("/workspace/brands/fernway?document=nope"), "/brand/research", "an unknown document id isn't carried over");
  assert.equal(at("/workspace/brands/fernway?edit=knowledge"), "/brand?edit=knowledge");
  assert.equal(at("/workspace/brands/fernway?saved=1"), "/brand?saved=1");
  assert.equal(at("/workspace/playbooks/fernway-plan"), "/brand/playbook");
  assert.equal(at("/workspace/playbooks/fernway-plan?edit=1"), "/brand/playbook?edit=1");
  assert.equal(at("/workspace/agents/writer"), undefined, "an agent's page stays where it is");
  assert.equal(at("/workspace/brands/fernway/assets/x"), undefined, "only the record pages move");
  assert.equal(at("/brand"), undefined);
});
