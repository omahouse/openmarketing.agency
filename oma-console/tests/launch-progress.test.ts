/** Verifies how Approvals describes a product launch or a directory listing on its way to the board or directory. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { directoryProgress } from "../app/(console)/(workspace)/approvals/directory-progress";
import type { CampaignPublication } from "../lib/server/agent-publications";

const launch = (extra: Partial<CampaignPublication>) => ({
  kind: "product-launch", platform: "tinylaunch", status: "publishing", ...extra,
}) as CampaignPublication;

test("a booked launch names its day and a live one is done", () => {
  const booked = directoryProgress(launch({ directoryState: "queued", launchDate: "2026-12-09" }), "TinyLaunch");
  assert.equal(booked?.owner, "directory");
  assert.equal(booked?.label, "Launches December 9");
  assert.match(booked?.explanation ?? "", /sends you the launch page/);
  assert.deepEqual(directoryProgress(launch({ directoryState: "live" }), "TinyLaunch"),
    { owner: "done", label: "Live", explanation: "The product is live on TinyLaunch." });
  assert.equal(directoryProgress(launch({ directoryState: "prepared" }), "TinyLaunch")?.label, "OMA is about to launch");
  assert.equal(directoryProgress(launch({ directoryState: "blocked" }), "TinyLaunch")?.owner, "you");
  assert.equal(directoryProgress({ ...launch({ directoryState: "queued" }), kind: "post" }, "X"), null);
});

test("a listing sent through the directory's form waits for its review; a live one is done", () => {
  const listing = (extra: Partial<CampaignPublication>) => ({ kind: "directory-listing", platform: "verifiedtools-info",
    status: "published", result: { providerId: "vt", url: "https://www.verifiedtools.info/preview/244c",
      publishedAt: "2026-12-20T09:10:00Z" }, ...extra }) as CampaignPublication;
  const sent = directoryProgress(listing({ listingState: "sent" }), "Verified Tools", Date.parse("2026-12-20T10:00:00Z"));
  assert.equal(sent?.owner, "directory");
  assert.equal(sent?.label, "Sent to Verified Tools · waiting for its review");
  assert.match(sent?.explanation ?? "", /^OMA sent the listing at .+\. Verified Tools reviews new listings before they go live\.$/);
  assert.doesNotMatch(`${sent?.label} ${sent?.explanation}`, /published|went out/i);
  assert.deepEqual(directoryProgress(listing({ platform: "toolfound-mcp", listingState: "live", directoryState: "live" }), "Toolfound"),
    { owner: "done", label: "Live", explanation: "Toolfound published the listing." });
  // A post never gets a directory's progress, whatever it carries.
  assert.equal(directoryProgress(listing({ kind: "post", listingState: "sent" }), "X"), null);
});
