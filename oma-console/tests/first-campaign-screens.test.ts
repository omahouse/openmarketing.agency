/** The setup chat's messages as the owner reads them. */

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { guidedCampaign } from "../lib/first-campaign";

// Stylesheets load as nothing here.
const require = createRequire(import.meta.url);
require.extensions[".css"] = () => {};
const { RunningStep } = require("../app/onboarding/plan/steps.tsx") as typeof import("../app/onboarding/plan/steps");

const noop = () => {};
const render = (element: ReactElement) => renderToStaticMarkup(createElement(AppRouterContext.Provider, {
  value: { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop, bfcacheId: "test" },
}, element));
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

const flow = { goal: "Be found.", steps: [{ title: "Existing listings", text: "Finds where you are listed.", agent: "researcher", glyph: "baseline" }] };
const campaign = (setup: "planning" | "installing" | "installed") => guidedCampaign({
  id: "listings", name: "Directory Listings", description: "", orchestrator: "listings__orchestrator",
  agentIds: ["listings__orchestrator", "listings__researcher"], playFlow: flow,
}, setup);

test("the setup ends with the running campaign and offers nothing more", () => {
  const html = render(createElement(RunningStep, { campaign: { ...campaign("installed"), running: true } }));
  assert.match(text(html), /^Directory Listings is running The first drafts come to Approvals .*\. Researcher starts with Existing listings You approve in Approvals$/);
  assert.doesNotMatch(html, /<button|another one/);
});
