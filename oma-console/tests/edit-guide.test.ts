/** Verifies the edit page's show-how: it starts as a quiet "How to edit" in the footer, and plays only in the browser,
 * on its own, with Skip as its only button. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { EditGuide } from "../components/edit-guide";

test("before the browser plays it, the show-how is only a How to edit button: no ring, pointer or caption", () => {
  const html = renderToStaticMarkup(createElement(EditGuide, { ready: true }));
  assert.match(html, /class="eg-replay"/);
  assert.match(html, /aria-label="How to edit"/);
  assert.match(html, /<span>How to edit<\/span>/);
  assert.doesNotMatch(html, /eg-ring|eg-pointer|eg-say|eg-bar/);
});
