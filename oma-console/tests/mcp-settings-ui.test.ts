/** Settings → AI clients: the tab and the key panel's first render. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { McpKeySettings } from "../components/mcp-key-settings";
import { SettingsNavigation } from "../components/settings-navigation";

test("Settings navigation links AI clients and marks it current on its page", () => {
  const html = renderToStaticMarkup(createElement(SettingsNavigation, { current: "mcp" }));
  assert.match(html, /<a class="stg-tab" aria-current="page" href="\/settings\/mcp">AI clients<\/a>/);
  assert.match(html, /href="\/settings\/hosting"/);
});

test("AI client keys load before anything can be created", () => {
  const html = renderToStaticMarkup(createElement(McpKeySettings));
  assert.match(html, /Loading AI client keys/);
  assert.doesNotMatch(html, /<form|Create key/);
});
