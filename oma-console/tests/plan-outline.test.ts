/** How the setup chat tells a plan: in at most five stages that hold every step, with the full list one press away. */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { parsePlanFlow, planStages, type Glyph, type PlanFlow, type PlanFlowStep } from "@/lib/plan-flow";

const require = createRequire(import.meta.url);
require.extensions[".css"] = () => {};
const { PlanOutline } = require("../components/plan-outline.tsx") as typeof import("../components/plan-outline");

const plays = new URL("../../oma-agent/oma-bundle/skills/oma/oma-campaigns/plays/", import.meta.url);
const step = (title: string, glyph: Glyph, more: Partial<PlanFlowStep> = {}): PlanFlowStep => ({ title, text: `${title} in a line.`, agent: "writer", glyph, ...more });
const you = step("You approve", "approve", { agent: "you" });
const flow = (...steps: PlanFlowStep[]): PlanFlow => ({ goal: "Be found.", steps });
const told = (plan: PlanFlow) => planStages(plan).map(({ kind, steps }) => [kind, ...steps.map(({ title }) => title)]);

const social = flow(
  step("Material", "brand-kit", { when: "First" }), step("Ideas", "schedule", { when: "Weekly", agent: "orchestrator" }), step("Scripts", "script"),
  step("Videos", "video", { agent: "video-maker" }), you, { ...step("Posting", "publish"), glyph: undefined, tool: ["x", "youtube"] }, step("Comments", "reply"), step("Review", "results"),
);

test("every play is told in at most five stages, with all of its steps and the approval on its own", () => {
  const ids = readdirSync(plays).filter((id) => existsSync(new URL(`${id}/play.yaml`, plays)));
  assert.ok(ids.length >= 9, `${ids.length} plays`);
  for (const id of ids) {
    const read = parsePlanFlow(readFileSync(new URL(`${id}/play.yaml`, plays), "utf8"));
    assert.ok(read.ok, id);
    const stages = planStages(read.flow);
    assert.ok(stages.length <= 5, `${id}: ${stages.length} stages`);
    assert.deepEqual(stages.flatMap(({ steps }) => steps), read.flow.steps, id);
    assert.deepEqual(stages.find(({ kind }) => kind === "approve")?.steps.map(({ agent }) => agent), ["you"], id);
    assert.deepEqual([stages[0].kind, stages[1].kind], ["prepare", "make"], id);
  }
});

test("each step goes to the stage it belongs to", () => {
  assert.deepEqual(told(social), [["prepare", "Material", "Ideas"], ["make", "Scripts", "Videos"], ["approve", "You approve"], ["release", "Posting", "Comments"], ["review", "Review"]]);
  assert.deepEqual(told(flow(step("Crawl", "crawl"), step("Fixes", "fix"), step("Shipping", "deploy"), step("Report", "report"))),
    [["prepare", "Crawl"], ["make", "Fixes"], ["release", "Shipping"], ["review", "Report"]], "nobody approves");
  assert.deepEqual(told(flow(step("Listening", "listening"), step("Report", "report"))), [["prepare", "Listening"], ["review", "Report"]], "nothing goes out");
});

test("no step is lost, moved or told twice, whatever the plan looks like", () => {
  const glyphs: Glyph[] = ["crawl", "draft", "publish", "results"];
  for (let count = 1; count <= 4; count++) {
    for (let mix = 0; mix < glyphs.length ** count; mix++) {
      const steps = Array.from({ length: count }, (_, i) => step(`Step ${i}`, glyphs[Math.floor(mix / glyphs.length ** i) % glyphs.length]));
      for (let approval = -1; approval <= count; approval++) {
        const plan = flow(...(approval < 0 ? steps : [...steps.slice(0, approval), you, ...steps.slice(approval)]));
        const stages = planStages(plan);
        assert.deepEqual(stages.flatMap((stage) => stage.steps), plan.steps);
        assert.equal(new Set(stages.map(({ kind }) => kind)).size, stages.length);
        assert.ok(stages.every((stage) => stage.steps.length));
      }
    }
  }
});

test("the chat shows the stages, and a way to every step only when a stage holds more than one", () => {
  const show = (plan: PlanFlow) => renderToStaticMarkup(createElement(PlanOutline, { name: "Listings", plan: { flow: plan, agents: {}, tools: {}, approves: true } }))
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(show({ ...social, loop: "Next week" }), "Get ready Material and Ideas. Make the drafts Scripts and Videos. You You approve You approve in a line. "
    + "Go live Posting and Comments. Review Review in a line. Then it starts again: next week See all 8 steps");
  assert.equal(show(flow(step("Copy", "draft"), you, step("Sending", "submit-url"))),
    "Make the drafts Copy in a line. You You approve You approve in a line. Go live Sending in a line.");
  assert.match(show(flow(step("Fixes", "fix"), step("Shipping", "deploy"))), /^Do the work Fixes in a line\./, "what nobody approves isn't a draft");
});
