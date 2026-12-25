/** Settings → AI clients and the API keys page: the tab, the sidebar item and each panel's first render. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AiClientSettings, ApiKeys } from "../components/mcp-key-settings";
import { SettingsNavigation } from "../components/settings-navigation";
import { railGroups } from "../lib/console-rail";

test("Settings navigation links AI clients and marks it current on its page", () => {
  const html = renderToStaticMarkup(createElement(SettingsNavigation, { current: "mcp" }));
  assert.match(html, /<a class="stg-tab" aria-current="page" href="\/settings\/mcp">AI clients<\/a>/);
  assert.match(html, /href="\/settings\/hosting"/);
});

test("the sidebar lists API keys under Set up, above Settings", () => {
  assert.deepEqual(railGroups.find(({ title }) => title === "Set up")?.items.map(({ href }) => href), ["/channels", "/api-keys", "/settings"]);
});

test("AI clients load on their own, without the API keys", () => {
  const html = renderToStaticMarkup(createElement(AiClientSettings));
  assert.match(html, /Loading AI clients/);
  assert.doesNotMatch(html, /API keys/);
});

test("API keys load before anything can be created", () => {
  const html = renderToStaticMarkup(createElement(ApiKeys));
  assert.match(html, /Loading API keys/);
  assert.doesNotMatch(html, /<form|Create key/);
});
