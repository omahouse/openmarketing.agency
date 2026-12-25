/**
 * The plan drawing of the setup chat: the campaign's own steps, the same ones as on its Plan page, on the cards the design
 * has (Onboarding Flow V2, plan step).
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  GRAPH_WIDTH, layoutPlanFlow, layoutPlanGraph, loopRhythm, loopStart, parsePlanFlow, type Glyph, type GraphEdge, type PlanFlow, type PlanFlowStep, type PlanGraphLayout,
} from "@/lib/plan-flow";

const require = createRequire(import.meta.url);
require.extensions[".css"] = () => {};
const { PlanWindow } = require("../components/plan-graph.tsx") as typeof import("../components/plan-graph");

const plays = new URL("../../oma-agent/oma-bundle/skills/oma/oma-campaigns/plays/", import.meta.url);
const step = (title: string, glyph: Glyph, more: Partial<PlanFlowStep> = {}): PlanFlowStep => ({ title, text: `${title} in a line.`, agent: "writer", glyph, ...more });
const you = step("You approve", "approve", { agent: "you" });
const flow = (...steps: PlanFlowStep[]): PlanFlow => ({ goal: "Be found.", steps });

const social: PlanFlow = {
  ...flow(
    step("Material", "brand-kit", { when: "First" }), step("Ideas", "schedule", { when: "Weekly", agent: "orchestrator" }), step("Scripts", "script"),
    step("Videos", "video", { agent: "video-maker", handoff: "Drafts" }), you, { ...step("Posting", "publish", { when: "On approval" }), glyph: undefined, tool: ["x", "youtube"] },
    step("Comments", "reply", { when: "Daily" }), step("Review", "results"),
  ),
  loop: "Next week",
};

test("every play's short plan is drawn step by step, in the order its Plan page has", () => {
  const ids = readdirSync(plays).filter((id) => existsSync(new URL(`${id}/play.yaml`, plays)));
  assert.ok(ids.length >= 9, `${ids.length} plays`);
  for (const id of ids) {
    const read = parsePlanFlow(readFileSync(new URL(`${id}/play.yaml`, plays), "utf8"));
    assert.ok(read.ok, id);
    const drawn = layoutPlanGraph(read.flow).nodes;
    assert.deepEqual(drawn.map((node) => node.step), read.flow.steps, id);
    assert.deepEqual(drawn.map((node) => node.step), layoutPlanFlow(read.flow).cards.map((card) => card.step), id);
    assert.deepEqual(drawn.filter(({ approval }) => approval).map((node) => node.step.agent), ["you"], `${id}: one approval`);
  }
});

test("a plan starts over at its first card that isn't set-up or the approval", () => {
  assert.equal(loopStart(social), 1);
  assert.equal(loopStart(flow(step("Picks", "schedule", { when: "Daily" }), you)), 0);
  assert.equal(loopStart(flow(step("Kit", "graphic", { when: "First" }), step("Copy", "draft", { when: "first" }), step("Picks", "schedule"))), 2);
  assert.equal(loopStart(flow(step("Kit", "graphic", { when: "First" }), you, step("Posting", "publish", { when: "Daily" }))), 2);
  assert.equal(loopStart(flow(step("Your week", "notes", { agent: "you", when: "Weekly" }), step("Drafts", "draft"))), 0, "the owner's own work can open a round");
  assert.equal(loopStart(flow(step("Kit", "graphic", { when: "First" }))), 0, "a plan that is all set-up");
});

test("how often it comes round is what the loop says, or else how often its first or last card happens", () => {
  const rhythm = (loop: string, first?: string, last?: string) => loopRhythm({ ...flow(step("Pick", "schedule", { when: first }), you, step("Review", "results", { when: last })), loop });
  assert.equal(rhythm("Next week", "Daily"), "weekly");
  assert.equal(rhythm("Every Monday"), "every Monday");
  assert.equal(rhythm("Next article", "Daily", "Weekly"), "daily");
  assert.equal(rhythm("Next clip", "Per clip", "Every Friday"), "every Friday");
  assert.equal(rhythm("Next clip", "Per clip", "On approval"), undefined);
});

test("the chat draws each step as a card, says which tool is still to connect, and opens the whole plan", () => {
  const show = (unconnected?: string[]) => renderToStaticMarkup(createElement(PlanWindow, { name: "Listings", plan: { flow: social, agents: {}, tools: {}, unconnected } }))
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;|\s+/g, " ").replace(/ +/g, " ").trim();
  assert.match(show(), /^8 steps · repeats weekly Material Now Material in a line\. W Writer First Ideas Next Ideas in a line\. O Orchestrator Weekly Scripts Next /);
  assert.match(show(), /You You approve In Approvals · nothing goes out Approve Ask for changes Posting Next /);
  assert.match(show(), /Drafts Approved Your notes Next week Open full plan · 8 steps$/);
  assert.doesNotMatch(show(), /Connect in step 4/);
  assert.match(show(["youtube"]), /Posting in a line\. Connect in step 4 W Writer On approval/);
});

/** The design draws it at this size in the chat. */
const scale = 598 / GRAPH_WIDTH;
const drawn = (...agents: string[]): PlanFlowStep[] => agents.map((agent, index) => (
  { agent, title: `Step ${index + 1}`, text: "Does it.", glyph: agent === "you" ? "approve" : "draft", handoff: `Hand ${index + 1}` }));
const eight: PlanFlow = { ...flow(...drawn("researcher", "writer", "designer", "lead", "you", "publisher", "lead", "publisher")), loop: "Next batch" };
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
  assert.equal(layoutPlanGraph(flow(...drawn("a", "b", "you", "c"))).width, GRAPH_WIDTH, "four cards are drawn as large as eight");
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
  const above = layoutPlanGraph(flow(...drawn("a", "b", "writer", "you", "c", "d", "e")));
  const up = above.edges.find(({ tone }) => tone === "notes")!;
  assert.equal(up.ends[0].x, up.ends[1].x);
  // A decision that isn't made in Approvals, such as merging a pull request, is a card like any other.
  const merge = layoutPlanGraph(flow(step("Fix", "fix"), step("You merge", "deploy", { agent: "you" }), step("Check", "re-check")));
  assert.deepEqual([merge.nodes[1].approval, merge.pills.length], [false, 0]);
});

type Point = { x: number; y: number };
/** The corners of a line, from its path. */
const corners = ({ path }: GraphEdge): Point[] => [...path.matchAll(/[MLQ] ([\d.-]+) ([\d.-]+)(?: ([\d.-]+) ([\d.-]+))?/g)]
  .flatMap(([, x, y, endX, endY]) => [{ x: Number(x), y: Number(y) }, ...(endX ? [{ x: Number(endX), y: Number(endY) }] : [])]);
type Box = { left: number; right: number; top: number; bottom: number };
const boxes = (points: Point[]): Box[] => points.slice(1).map((point, i) => (
  { left: Math.min(point.x, points[i].x), right: Math.max(point.x, points[i].x), top: Math.min(point.y, points[i].y), bottom: Math.max(point.y, points[i].y) }));
const meets = (a: Box, b: Box, room = 0) => a.left < b.right + room && a.right > b.left - room && a.top < b.bottom + room && a.bottom > b.top - room;
/** About the size a label is drawn at. */
const label = ({ x, y, text, side }: PlanGraphLayout["pills"][number]): Box => {
  const width = text.length * 5.9 + 24;
  const left = side === "start" ? x : side === "end" ? x - width : x - width / 2;
  return { left, right: left + width, top: y - 13, bottom: y + 13 };
};

test("whatever the plan's length, approval and set-up, nothing leaves the drawing, crosses a card or covers a label", () => {
  for (let count = 1; count <= 12; count++) {
    for (const [approval, second] of Array.from({ length: count }, (_, at) => [[at, -1], [at, at + 1], [at, at + 2], [at, at + 3]]).flat()) {
      for (const setUp of [0, 1, 2, 3]) {
        const steps = drawn(...Array.from({ length: count }, (_, i) => i === approval || i === second ? "you" : "writer"))
          .map((each, i) => ({ ...each, handoff: "Drafts", ...(i < setUp && { when: "First" }) }));
        for (const width of [GRAPH_WIDTH, 320]) {
          const plan = layoutPlanGraph({ ...flow(...steps), loop: "Next article" }, width);
          const where = `${count} steps, approvals ${approval + 1} and ${second + 1}, ${setUp} set-up, width ${width}`;
          assert.equal(plan.nodes.length, count, where);
          const cards = plan.nodes.map(({ x, y, w, h }) => ({ left: x, right: x + w, top: y, bottom: y + h }));
          cards.forEach((card, i) => cards.slice(i + 1).forEach((other) => assert.ok(!meets(card, other), `${where}: cards`)));
          const lines = plan.edges.map((edge) => ({ edge, parts: boxes(corners(edge)) }));
          for (const { edge, parts } of lines) {
            assert.ok(!/NaN|undefined/.test(edge.path), where);
            for (const part of parts) {
              assert.ok(part.left >= 0 && part.right <= plan.width && part.top >= 0 && part.bottom <= plan.height, `${where}: ${edge.tone} leaves the drawing`);
              assert.ok(cards.every((card) => !meets(part, card, -0.01)), `${where}: ${edge.tone} crosses a card`);
            }
          }
          const loop = lines.find(({ edge }) => edge.tone === "loop");
          for (const { edge, parts } of loop ? lines.filter((line) => line !== loop) : []) {
            assert.ok(parts.every((part) => loop!.parts.every((other) => !meets(part, other, 0.01))), `${where}: the loop crosses ${edge.tone}`);
          }
          const labels = plan.pills.map(label);
          labels.forEach((each, i) => {
            assert.ok(each.left >= 0 && each.right <= plan.width && each.top >= 0 && each.bottom <= plan.height, `${where}: "${plan.pills[i].text}" leaves the drawing`);
            labels.slice(i + 1).forEach((other) => assert.ok(!meets(each, other), `${where}: "${plan.pills[i].text}" covers a label`));
          });
        }
      }
    }
  }
});

test("a row with a tool to connect has room for saying so, and a long hand-off isn't squeezed between two cards", () => {
  const plain = layoutPlanGraph(eight);
  const needs = layoutPlanGraph(eight, GRAPH_WIDTH, ({ title }) => title === "Step 2");
  assert.equal(needs.nodes[0].h - plain.nodes[0].h, 28);
  assert.equal(needs.nodes[3].h, plain.nodes[3].h);
  for (const { nodes, pills } of [plain, needs]) {
    const back = pills.find(({ tone }) => tone === "loop")!;
    assert.equal(back.y - nodes[0].y - nodes[0].h, nodes[3].y - back.y, "the way back is named halfway between the rows");
  }
  const long = drawn("a", "b", "c", "d", "you", "e");
  long[3].handoff = "Listing drafts";
  assert.deepEqual(layoutPlanGraph(flow(...long)).pills.map(({ text }) => text), ["Approved", "Your notes"]);
});
