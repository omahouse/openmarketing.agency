/** What an error report and Home's survey send: a class, a place and a number, never a message, a path or a name. */

import assert from "node:assert/strict";
import { test } from "node:test";

import { browserReport, stackFrames } from "../lib/error-reports";
import { scrubEvent } from "../lib/product-analytics";
import { rememberAnalytics } from "../lib/server/product-analytics";
import { reportServerError, routeOf } from "../lib/server/error-reports";
import { SURVEY, surveyEvent, surveyScores } from "../lib/survey";

const installId = "0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11";
const live = { OMA_ENVIRONMENT: "production", OMA_VERSION: "1.2.3" };

test("a server stack keeps the Console's own files and drops every path on the host", () => {
  const frames = stackFrames(`TypeError: Acme launch is missing
    at readPlan (/app/.next/server/app/(console)/campaigns/[id]/plan/page.js:12:345)
    at async Promise.all (index 0)
    at render (/app/node_modules/next/dist/server/render.js:9:1)
    at acmeSecret (/home/acme/acme.js:3:1)
    at node:internal/process/task_queues:105:5`);
  assert.deepEqual(frames.map(({ function: name, filename, lineno, in_app }) => [name, filename, lineno, in_app]), [
    ["<anonymous>", "node:internal/process/task_queues", 105, false],
    ["other", "other", 3, false],
    ["render", "node_modules/next/dist/server/render.js", 9, false],
    ["readPlan", ".next/server/app/(console)/campaigns/[id]/plan/page.js", 12, true],
  ]);
});

test("a browser report leaves without its message or the Console's address, and an extension's error isn't sent", () => {
  const event = (filename: string) => ({
    event: "$exception",
    properties: {
      $current_url: "https://console.acme.example/campaigns/acme-launch/plan", $pathname: "/campaigns/acme-launch/plan",
      $exception_list: [{ type: "TypeError", value: "Cannot read 'Acme launch'", module: "acme",
        stacktrace: { type: "raw", frames: [{ filename, function: "render", lineno: 1, colno: 2, context_line: "const acme = 1" }] } }],
      $exception_steps: [{ $message: "Acme" }], $exception_values: ["Cannot read 'Acme launch'"],
    } as Record<string, unknown>,
  });
  const sent = scrubEvent(event("https://console.acme.example/_next/static/chunks/a1b2.js?dpl=1"));
  assert.ok(sent);
  assert.doesNotMatch(JSON.stringify(sent), /acme/i);
  assert.equal(sent.properties.$issue_name, "console: TypeError on /campaigns/:id/plan");
  assert.equal(sent.properties.$exception_fingerprint, "console:browser:TypeError:/campaigns/:id/plan");
  assert.deepEqual(sent.properties.$exception_list, [{
    type: "TypeError", value: "Message not sent", mechanism: { type: "generic", handled: false, synthetic: false },
    stacktrace: { type: "raw", frames: [{ platform: "custom", lang: "javascript", filename: "_next/static/chunks/a1b2.js", in_app: true,
      resolved: true, lineno: 1, colno: 2, function: "render" }] },
  }]);
  assert.equal(scrubEvent(event("chrome-extension://abc/content.js")), null);
  assert.equal(browserReport({}), null);
});

test("the server reports an error once an hour, by its route, and not while analytics is off", async () => {
  const sent: Array<{ batch: Array<{ event: string; distinct_id: string; properties: Record<string, unknown> }> }> = [];
  const fetcher = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}");
  }) as unknown as typeof fetch;
  const context = { routePath: "/(console)/(workspace)/campaigns/[id]/plan/page", routeType: "render" as const };
  const error = new RangeError("Acme's draft is too long");
  rememberAnalytics({ enabled: false, installId });
  assert.equal(await reportServerError(error, context, { env: live, fetcher, now: 0 }), false);
  rememberAnalytics({ enabled: true, installId });
  assert.equal(await reportServerError(error, context, { env: live, fetcher, now: 1 }), true);
  assert.equal(await reportServerError(error, context, { env: live, fetcher, now: 2 }), false);
  assert.equal(await reportServerError(error, context, { env: live, fetcher, now: 3_600_002 }), true);
  assert.equal(await reportServerError("a string", context, { env: live, fetcher }), false);
  assert.equal(sent.length, 2);
  const [event] = sent[0].batch;
  assert.deepEqual([event.event, event.distinct_id, event.properties.route, event.properties.part],
    ["$exception", installId, "/campaigns/:id/plan", "page"]);
  assert.doesNotMatch(JSON.stringify(event), /acme/i);
});

test("a route file becomes the address it answers", () => {
  assert.equal(routeOf("/api/apps/[[...segments]]/route"), "/api/apps/:segments");
  assert.equal(routeOf("/(console)/@chat/home/page"), "/home");
  assert.equal(routeOf("/page"), "/");
});

test("the survey sends its ID and one of five numbers", () => {
  assert.deepEqual(surveyScores, [1, 2, 3, 4, 5]);
  assert.deepEqual(surveyEvent("shown"), ["survey shown", { $survey_id: SURVEY.id }]);
  assert.deepEqual(surveyEvent("dismissed"), ["survey dismissed", { $survey_id: SURVEY.id }]);
  assert.deepEqual(surveyEvent(4), ["survey sent", {
    $survey_id: SURVEY.id, $survey_questions: [{ id: SURVEY.questionId, question: SURVEY.question }], $survey_completed: true,
    [`$survey_response_${SURVEY.questionId}`]: 4,
  }]);
});
