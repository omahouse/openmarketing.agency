/** The AI model account ran out of money: the campaign says so once, in plain words, and a held task says why it waits. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ModelBudgetAlert } from "../components/campaign-overview";
import { plainFailure } from "../lib/campaign-overview";

const budget = {
  text: "Your AI model account (OpenRouter) reached its spending limit, so campaign work is paused. "
    + "Raise the limit or add credits with your model provider. OMA tries again by itself.",
  provider: "OpenRouter", since: 1797577500, lastSeen: 1797579300, cards: 3,
};

test("the campaign says the model account ran out, in OMA's words, with the way to its model settings", () => {
  const html = renderToStaticMarkup(createElement(ModelBudgetAlert, { budget }));
  assert.match(html, /role="alert"/);
  assert.match(html, /Campaign work is paused/);
  assert.match(html, /Your AI model account \(OpenRouter\) reached its spending limit/);
  assert.match(html, /href="\/settings"/);
  assert.doesNotMatch(html, /pid|403|openrouter\.ai/i, "no worker records, codes or the provider's links");
});

test("a task held by the spending limit says so plainly; any other failure keeps its own words", () => {
  const held = "pid 4242 stopped: the model provider account reached its spending or credit limit — "
    + "requeued without counting a failure";
  assert.equal(plainFailure(held), "Paused: your AI model account reached its spending limit. OMA tries again by itself.");
  const crash = "pid 4242 exited with code 1";
  assert.equal(plainFailure(crash), crash);
  const throttled = "pid 4242 exited rate-limited or on an unreachable service — requeued without counting a failure";
  assert.equal(plainFailure(throttled), throttled);
});
