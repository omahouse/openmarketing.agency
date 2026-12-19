import assert from "node:assert/strict";
import test from "node:test";

import { WorkspaceRequestError } from "../lib/server/agent-workspace";
import { ownerTimeZoneResponse } from "../lib/server/owner-time-zone-http";
import { browserTimeZone, currentTimeZoneName, firstGuessSettled, timeZoneChoices } from "../lib/time-zone";

const origin = "http://localhost:3000";
const url = `${origin}/api/settings/time-zone`;
const post = (body: unknown, source = origin) => new Request(url, {
  method: "POST", headers: { "Content-Type": "application/json", Origin: source, "Sec-Fetch-Site": "same-origin" },
  body: JSON.stringify(body),
});
const owner = async () => ({ id: "owner" });

test("the time zone needs a signed-in owner and a same-origin, valid change before reaching OMA", async () => {
  const unexpected = async () => assert.fail("must not contact Workspace");
  assert.equal((await ownerTimeZoneResponse(new Request(url), async () => null, unexpected)).status, 401);
  assert.equal((await ownerTimeZoneResponse(post({ timezone: "Asia/Kathmandu" }, "https://other.example.test"), owner, unexpected)).status, 403);
  for (const body of [{ timezone: "" }, { timezone: "../etc" }, { zone: "UTC" }, { timezone: "UTC", onlyIfEmpty: "yes" }]) {
    assert.equal((await ownerTimeZoneResponse(post(body), owner, unexpected)).status, 422);
  }
});

test("the time zone reads and saves through OMA, forwarding the first guess as only-if-empty", async () => {
  const sent: unknown[] = [];
  const send = async (body?: unknown) => {
    sent.push(body);
    return { timezone: body ? "Asia/Kathmandu" : "" };
  };
  const read = await ownerTimeZoneResponse(new Request(url), owner, send);
  assert.deepEqual(await read.json(), { timezone: "" });
  const saved = await ownerTimeZoneResponse(post({ timezone: "Asia/Kathmandu", onlyIfEmpty: true }), owner, send);
  assert.deepEqual(await saved.json(), { timezone: "Asia/Kathmandu" });
  assert.deepEqual(sent, [undefined, { timezone: "Asia/Kathmandu", onlyIfEmpty: true }]);
});

test("OMA's refusal keeps its message; an older agent asks for an update", async () => {
  const refuse = async () => { throw new WorkspaceRequestError(422, "Choose a time zone from the list."); };
  const refused = await ownerTimeZoneResponse(post({ timezone: "Mars/Base" }), owner, refuse);
  assert.equal(refused.status, 422);
  assert.equal((await refused.json()).error, "Choose a time zone from the list.");
  const old = async () => { throw new WorkspaceRequestError(404, "Unknown workspace request."); };
  assert.match((await (await ownerTimeZoneResponse(new Request(url), owner, old)).json()).error, /Update OMA/);
});

test("the browser's zone is a first guess only when it says something", () => {
  assert.equal(browserTimeZone(() => "Asia/Kathmandu"), "Asia/Kathmandu");
  assert.equal(browserTimeZone(() => "UTC"), undefined);
  assert.equal(browserTimeZone(() => "Etc/GMT+5"), undefined);
  assert.equal(browserTimeZone(() => { throw new Error("no Intl"); }), undefined);
  assert.deepEqual(timeZoneChoices("Asia/Calcutta", () => ["Europe/Berlin", "Asia/Kolkata"]),
    ["Asia/Calcutta", "Asia/Kolkata", "Europe/Berlin", "UTC"]);
});

test("old names that Chrome reports become current names in the first guess and the list", () => {
  assert.equal(browserTimeZone(() => "Asia/Katmandu"), "Asia/Kathmandu");
  assert.equal(browserTimeZone(() => "Asia/Calcutta"), "Asia/Kolkata");
  assert.equal(currentTimeZoneName("Europe/Kiev"), "Europe/Kyiv");
  assert.equal(currentTimeZoneName("Europe/Oslo"), "Europe/Oslo");
  assert.equal(currentTimeZoneName("toString"), "toString");
  assert.deepEqual(timeZoneChoices("", () => ["Asia/Calcutta", "Asia/Katmandu", "Asia/Kolkata"]),
    ["Asia/Kathmandu", "Asia/Kolkata", "UTC"]);
});

test("the first guess stops once OMA saved or refused it, and tries again while OMA starts", () => {
  for (const status of [200, 422]) assert.equal(firstGuessSettled(status), true);
  for (const status of [401, 404, 500, 503]) assert.equal(firstGuessSettled(status), false);
});
