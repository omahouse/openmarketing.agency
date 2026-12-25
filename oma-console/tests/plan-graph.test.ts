/** The plan drawing of the setup chat, held against the design's measurements (Onboarding Flow V2, plan step). */

import assert from "node:assert/strict";
import test from "node:test";

import { GRAPH_WIDTH, layoutPlanGraph, type PlanFlow } from "@/lib/plan-flow";

/** The design draws it at this size in the chat. */
const scale = 598 / GRAPH_WIDTH;
const flow = (agents: string[], loop?: string): PlanFlow => ({
  goal: "Be found.", ...(loop ? { loop } : {}),
  steps: agents.map((agent, index) => ({ title: `Step ${index + 1}`, text: "Does it.", agent, glyph: "draft", handoff: `Hand ${index + 1}` })),
});
const eight = flow(["researcher", "writer", "designer", "lead", "you", "publisher", "lead", "publisher"], "Next batch");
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
  const above = layoutPlanGraph(flow(["a", "b", "writer", "you", "c", "d", "e"]));
  const up = above.edges.find(({ tone }) => tone === "notes")!;
  assert.equal(up.ends[0].x, up.ends[1].x);
});

test("no line or label leaves the drawing, whatever the plan's length", () => {
  for (let count = 1; count <= 12; count++) {
    for (let approval = 0; approval < count; approval++) {
      const agents = Array.from({ length: count }, (_, i) => i === approval ? "you" : "writer");
      for (const width of [GRAPH_WIDTH, 320]) {
        const plan = layoutPlanGraph(flow(agents, "Next week"), width);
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
  const needs = layoutPlanGraph(eight, GRAPH_WIDTH, (step) => step.title === "Step 2");
  assert.equal(needs.nodes[0].h - plain.nodes[0].h, 28);
  assert.equal(needs.nodes[3].h, plain.nodes[3].h);
  const long = flow(["a", "b", "c", "d", "you", "e"]);
  long.steps[3].handoff = "Listing drafts";
  assert.deepEqual(layoutPlanGraph(long).pills.map(({ text }) => text), ["Approved", "Your notes"]);
});
