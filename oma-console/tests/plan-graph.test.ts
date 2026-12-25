/**
 * The plan drawing of the setup chat: at most five cards that hold every step, placed as the design has them (Onboarding
 * Flow V2, plan step).
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { GRAPH_WIDTH, layoutPlanGraph, parsePlanFlow, planCards, planRhythm, planStages, type Glyph, type PlanCard, type PlanFlow, type PlanFlowStep } from "@/lib/plan-flow";

const require = createRequire(import.meta.url);
require.extensions[".css"] = () => {};
const { PlanWindow } = require("../components/plan-graph.tsx") as typeof import("../components/plan-graph");

const plays = new URL("../../oma-agent/oma-bundle/skills/oma/oma-campaigns/plays/", import.meta.url);
const step = (title: string, glyph: Glyph, more: Partial<PlanFlowStep> = {}): PlanFlowStep => ({ title, text: `${title} in a line.`, agent: "writer", glyph, ...more });
const you = step("You approve", "approve", { agent: "you" });
const flow = (...steps: PlanFlowStep[]): PlanFlow => ({ goal: "Be found.", steps });
const staged = (plan: PlanFlow) => planStages(plan).map(({ kind, steps }) => [kind, ...steps.map(({ title }) => title)]);

const social = flow(
  step("Material", "brand-kit", { when: "First" }), step("Ideas", "schedule", { when: "Weekly", agent: "orchestrator" }), step("Scripts", "script"),
  step("Videos", "video", { agent: "video-maker" }), you, { ...step("Posting", "publish", { when: "On approval" }), glyph: undefined, tool: ["x", "youtube"] },
  step("Comments", "reply", { when: "Daily" }), step("Review", "results"),
);

test("every play is told in at most five cards that hold all of its steps, with the approval on its own", () => {
  const ids = readdirSync(plays).filter((id) => existsSync(new URL(`${id}/play.yaml`, plays)));
  assert.ok(ids.length >= 9, `${ids.length} plays`);
  for (const id of ids) {
    const read = parsePlanFlow(readFileSync(new URL(`${id}/play.yaml`, plays), "utf8"));
    assert.ok(read.ok, id);
    const stages = planStages(read.flow);
    assert.deepEqual(stages.flatMap(({ steps }) => steps), read.flow.steps, id);
    const cards = planCards(read.flow);
    assert.ok(cards.length <= 5, `${id}: ${cards.length} cards`);
    assert.deepEqual(cards.map(({ kind }) => kind).slice(0, 3), ["prepare", "make", "approve"], id);
    assert.deepEqual(cards.find(({ kind }) => kind === "approve")?.agents, ["you"], id);
    assert.ok(cards.every(({ kind, when }) => kind === "approve" || when), `${id}: when each happens`);
  }
});

test("each step goes to the stage it belongs to", () => {
  assert.deepEqual(staged(social), [["prepare", "Material", "Ideas"], ["make", "Scripts", "Videos"], ["approve", "You approve"], ["release", "Posting", "Comments"], ["review", "Review"]]);
  assert.deepEqual(staged(flow(step("Crawl", "crawl"), step("Fixes", "fix"), step("Shipping", "deploy"), step("Report", "report"))),
    [["prepare", "Crawl"], ["make", "Fixes"], ["release", "Shipping"], ["review", "Report"]], "nobody approves");
  assert.deepEqual(staged(flow(step("Listening", "listening"), step("Report", "report"))), [["prepare", "Listening"], ["review", "Report"]], "nothing goes out");
  const using = (title: string, tool: string, when: string): PlanFlowStep => ({ ...step(title, "results", { when, tool }), glyph: undefined });
  assert.deepEqual(staged(flow(step("Drafts", "draft"), you, using("Posting", "wordpress", "On approval"), using("Visits", "google-analytics", "Weekly"))),
    [["make", "Drafts"], ["approve", "You approve"], ["release", "Posting"], ["review", "Visits"]], "a review drawn with its tool");
  assert.deepEqual(staged(flow(step("Drafts", "draft"), you, using("Posting", "x", "Daily"))), [["make", "Drafts"], ["approve", "You approve"], ["release", "Posting"]], "what goes out isn't a review");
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

test("a stage's several steps are one card with everyone who does them, and a step on its own keeps its words", () => {
  const [ready, make, , live, review] = planCards(social);
  assert.deepEqual([ready.title, ready.text, ready.agents, ready.when], ["Get ready", "Material and Ideas.", ["writer", "orchestrator"], "Weekly"]);
  assert.deepEqual([make.title, make.handoff], ["Make the drafts", "Drafts"]);
  assert.deepEqual([live.title, live.tool, live.glyph, live.when], ["Go live", ["x", "youtube"], undefined, "On approval"], "it goes live once approved");
  assert.deepEqual([review.title, review.text, review.glyph], ["Review", "Review in a line.", "results"]);
  const [alone] = planCards(flow(step("Copy", "draft", { when: "Per page" }), you));
  assert.deepEqual([alone.title, alone.text, alone.when], ["Copy", "Copy in a line.", "Per page"]);
  assert.equal(planCards(flow(step("Fixes", "fix"), step("Tests", "bug"), step("Shipping", "deploy")))[0].title, "Do the work", "what nobody approves isn't a draft");
  assert.equal(planCards(flow(step("Account and reach", "baseline"), step("Launch plan", "plan"), you))[0].text, "Account and reach, Launch plan.");
});

test("a plan starts over as often as its last card happens, when that goes by the calendar", () => {
  const rhythm = (when?: string) => planRhythm(planCards(flow(step("Copy", "draft", { when: "Daily" }), you, step("Review", "results", { when }))));
  assert.deepEqual(["Weekly", "Every Friday", "Per post", "Launch day", undefined].map(rhythm), ["weekly", "every Friday", undefined, undefined, undefined]);
});

test("the chat draws those cards, says which tool is still to connect, and opens the whole plan", () => {
  const show = (unconnected?: string[]) => renderToStaticMarkup(createElement(PlanWindow, { name: "Listings", plan: { flow: { ...social, loop: "Next week" }, agents: {}, tools: {}, unconnected } }))
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|\s+/g, " ").replace(/ +/g, " ").trim();
  assert.match(show(), /^5 steps · repeats Get ready Now Material and Ideas\. W Writer \+1 Weekly Make the drafts Next Scripts and Videos\. W Writer \+1 /);
  assert.match(show(), /Drafts Approved Your notes Next week Open full plan · 5 steps$/);
  assert.doesNotMatch(show(), /Connect in step 4/);
  assert.match(show(["youtube"]), /Go live Next Posting and Comments\. Connect in step 4 W Writer On approval/);
});

/** The design draws it at this size in the chat. */
const scale = 598 / GRAPH_WIDTH;
const drawn = (...agents: string[]): PlanCard[] => agents.map((agent, index) => (
  { kind: agent === "you" ? "approve" : "make", agents: [agent], title: `Step ${index + 1}`, text: "Does it.", glyph: "draft", handoff: `Hand ${index + 1}` }));
const eight = { cards: drawn("researcher", "writer", "designer", "lead", "you", "publisher", "lead", "publisher"), loop: "Next batch" };
const near = (value: number, design: number, what: string) => assert.ok(Math.abs(value - design) <= 1, `${what}: ${value.toFixed(1)} instead of ${design}`);

test("the cards stand where the design has them", () => {
  const { nodes, width, columns } = layoutPlanGraph(eight);
  assert.deepEqual([width, columns], [GRAPH_WIDTH, 3]);
  // Left edges and width in the frame, from the drawing's own left at 421; the first row's top from its own top at 262.
  const lefts = [437.6, 645.1, 852.6];
  nodes.slice(0, 3).forEach((node, i) => near(node.x * scale + 421, lefts[i], `card ${i + 1}`));
  near(nodes[0].w * scale, 153.3, "card width");
  near(nodes[0].h * scale, 111.2, "card height");
  near(nodes[0].y * scale + 262, 292.4, "first row");
  near((nodes[3].y - nodes[0].y - nodes[0].h) * scale, 45.5, "gap between rows");
  near(nodes[4].h * scale, 61.8, "approval height");
  assert.deepEqual(nodes.slice(3).map(({ x }) => nodes.findIndex((node) => node.x === x)), [2, 1, 0, 0, 1], "the second row runs back");
  assert.equal(nodes[4].y + nodes[4].h / 2, nodes[3].y + nodes[3].h / 2, "the approval is centred in its row");
  assert.equal(layoutPlanGraph({ cards: drawn("a", "b", "you", "c") }).width, GRAPH_WIDTH, "four cards are drawn as large as five");
});

test("the approval goes on to the next step and the notes go back to the one before", () => {
  const { edges, pills, nodes } = layoutPlanGraph(eight);
  assert.deepEqual(edges.map(({ tone }) => tone), ["across", "across", "down", "review", "review", "after", "last", "notes", "loop"]);
  assert.deepEqual(pills.map(({ text }) => text), ["Hand 4", "Approved", "Your notes", "Next batch"]);
  const approved = edges[4];
  const notes = edges[7];
  assert.deepEqual(approved.ends[0], { x: nodes[4].x + nodes[4].w / 4, y: nodes[4].y + nodes[4].h }, "out of the Approve half");
  assert.equal(approved.ends[1].x, nodes[5].x + nodes[5].w);
  assert.equal(notes.ends[1].y, nodes[3].y);
  assert.ok(notes.ends[1].x > nodes[3].x && notes.ends[1].x < nodes[3].x + nodes[3].w, "into the step that made it");
  // Under the step itself, the notes go straight up.
  const above = layoutPlanGraph({ cards: drawn("a", "b", "writer", "you", "c", "d", "e") });
  const up = above.edges.find(({ tone }) => tone === "notes")!;
  assert.equal(up.ends[0].x, up.ends[1].x);
});

test("no line or label leaves the drawing, whatever the plan's length", () => {
  for (let count = 1; count <= 12; count++) {
    for (let approval = 0; approval < count; approval++) {
      const cards = drawn(...Array.from({ length: count }, (_, i) => i === approval ? "you" : "writer"));
      for (const width of [GRAPH_WIDTH, 320]) {
        const plan = layoutPlanGraph({ cards, loop: "Next week" }, width);
        const where = `${count} steps, approval ${approval + 1}, width ${width}`;
        assert.equal(plan.nodes.length, count, where);
        for (const { path, ends } of plan.edges) {
          assert.ok(!/NaN|undefined/.test(path), where);
          const numbers = path.match(/-?[\d.]+/g)!.map(Number);
          numbers.forEach((value, i) => assert.ok(value >= 0 && value <= (i % 2 ? plan.height : plan.width), `${where}: ${path}`));
          assert.equal(ends.length, 2);
        }
        for (const { x, y } of plan.pills) assert.ok(x >= 0 && x <= plan.width && y >= 0 && y <= plan.height, where);
        plan.nodes.forEach((node, i) => plan.nodes.slice(i + 1).forEach((other) => assert.ok(
          node.x + node.w <= other.x || other.x + other.w <= node.x || node.y + node.h <= other.y || other.y + other.h <= node.y, where)));
      }
    }
  }
});

test("a row with a tool to connect has room for saying so, and a long hand-off isn't squeezed between two cards", () => {
  const plain = layoutPlanGraph(eight);
  const needs = layoutPlanGraph(eight, GRAPH_WIDTH, (card) => card.title === "Step 2");
  assert.equal(needs.nodes[0].h - plain.nodes[0].h, 28);
  assert.equal(needs.nodes[3].h, plain.nodes[3].h);
  for (const { nodes, pills } of [plain, needs]) {
    const label = pills.find(({ tone }) => tone === "loop")!;
    assert.equal(label.y - nodes[0].y - nodes[0].h, nodes[3].y - label.y, "the way back is named halfway between the rows");
  }
  const long = drawn("a", "b", "c", "d", "you", "e");
  long[3].handoff = "Listing drafts";
  assert.deepEqual(layoutPlanGraph({ cards: long }).pills.map(({ text }) => text), ["Approved", "Your notes"]);
});
