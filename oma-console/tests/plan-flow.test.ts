/** Checks the plan flow library: reading JSON/YAML, laying the campaign's loop out wide and narrow, and timing its run. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { layoutPlanFlow, LONGEST_RUN, parsePlanFlow, planFlowTimeline, readSavedPlanFlow, WIDE_WIDTH, type PlanFlow } from "../lib/plan-flow";

const example = readFileSync(new URL("../lib/plan-flow/example.yaml", import.meta.url), "utf8");

function flow(): PlanFlow {
  const result = parsePlanFlow(example);
  assert.ok(result.ok, result.ok ? "" : result.errors.join("; "));
  return result.flow;
}

test("reads the same flow from YAML, JSON, an object or a campaign config that carries it", () => {
  const read = flow();
  assert.equal(read.steps.length, 6);
  assert.deepEqual(read.steps[0], {
    title: "Search Console", text: "Reads which pages Google indexes and which ones slipped.", agent: "orchestrator",
    tool: "google-search-console", when: "Weekly", handoff: "Index data", from: [4],
  });
  assert.equal(read.loop, "Next week");
  assert.deepEqual(parsePlanFlow(JSON.stringify(read)), { ok: true, flow: read });
  assert.deepEqual(parsePlanFlow(read), { ok: true, flow: read });
  assert.deepEqual(parsePlanFlow({ id: "technical-seo", plans: ["…"], flow: read }), { ok: true, flow: read });
  // A step going out on several channels names them all; their logos share its tile.
  const channels = { ...read, steps: [{ ...read.steps[0], tool: ["linkedin", "youtube", "instagram", "x"] }] };
  assert.ok(parsePlanFlow(channels).ok);
  // Dates and other YAML-only types stay text.
  const dated = parsePlanFlow(example.replace("when: Weeks 0–2", "when: 2026-12-10"));
  assert.ok(dated.ok && dated.flow.steps[1].when === "2026-12-10");
});

test("refuses a card that would not read at a glance, saying where", () => {
  const long = parsePlanFlow(example.replace("text: Checks speed, crawling, markup and canonicals on key pages.",
    "text: Checks speed, crawling, markup and canonicals on every key page of the site, then writes it all up."));
  assert.deepEqual(long, { ok: false, errors: ["steps.1.text: Too big: expected string to have <=72 characters"] });
  const bare = structuredClone(flow());
  delete bare.steps[0].tool;
  assert.deepEqual(parsePlanFlow(bare), { ok: false, errors: ["steps.0.glyph: Give the step a tool or a glyph"] });
  const unsaid = structuredClone(flow()) as unknown as { steps: Record<string, unknown>[] };
  delete unsaid.steps[0].text;
  assert.equal(parsePlanFlow(unsaid).ok, false, "every card says what it does");
  assert.equal(parsePlanFlow({ ...flow(), steps: [{ ...flow().steps[0], tool: ["a", "b", "c", "d", "e"] }] }).ok, false);
  assert.equal(parsePlanFlow({ ...flow(), colour: "red" }).ok, false);
  assert.match((parsePlanFlow("steps: [") as { errors: string[] }).errors[0], /^Not valid JSON or YAML: /);
  assert.deepEqual(parsePlanFlow("id: x\nplans: []"), { ok: false, errors: ["No plan flow found"] });
});

test("snakes the nodes through rows of three, each hand-off on the line between two nodes and the loop closing back", () => {
  const layout = layoutPlanFlow(flow());
  assert.equal(layout.columns, 3);
  // The design's loop: 224 by 64 nodes, 99.5px apart, rows 160px apart, on an 871 by 240 board.
  assert.equal(layout.width, WIDE_WIDTH);
  assert.equal(WIDE_WIDTH, 871);
  assert.equal(layout.height, 240);
  // The second row runs right to left, so it starts under the node the first row ended on.
  assert.deepEqual(layout.cards.map(({ x, y }) => [x, y]), [[0, 8], [323.5, 8], [647, 8], [647, 168], [323.5, 168], [0, 168]]);
  assert.ok(layout.cards.every(({ w, h }) => w === 224 && h === 64));
  // Each line runs from one node's edge to the next's; the loop goes back up the first column.
  assert.deepEqual(layout.edges.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]), [
    [224, 40, 323.5, 40], [547.5, 40, 647, 40], [759, 72, 759, 168], [647, 200, 547.5, 200], [323.5, 200, 224, 200], [112, 168, 112, 72],
  ]);
  assert.deepEqual(layout.pills.map(({ text, x, y }) => [text, x, y]), [
    ["Index data", 273.75, 40], ["Findings", 597.25, 40], ["Fixes", 759, 120], ["Pull request", 597.25, 200], ["Release", 273.75, 200],
    ["Next week", 112, 120],
  ]);
  assert.equal(layout.loopCloses, true);
  assert.ok(layout.cards.every((card, i) => i === 0 || card.at > layout.cards[i - 1].at));
  // Four nodes sit two by two so the loop can close; five can't, so it isn't drawn as a line.
  const four = layoutPlanFlow({ ...flow(), steps: flow().steps.slice(0, 4) });
  assert.equal(four.columns, 2);
  assert.ok(four.loopCloses);
  const five = layoutPlanFlow({ ...flow(), steps: flow().steps.slice(0, 5) });
  assert.equal(five.loopCloses, false);
  assert.equal(five.edges.length, 4);
  // Set-up happens once: the loop closes on the card after it when the last one stands under that, and never on set-up.
  const [first, ...rest] = flow().steps;
  const after = (count: number) => layoutPlanFlow({ ...flow(), steps: [{ ...first, when: "First" }, ...rest].slice(0, count) });
  assert.equal(after(6).loopCloses, false);
  assert.deepEqual(after(5).edges.at(-1), { x1: 435.5, y1: 168, x2: 435.5, y2: 72, after: 4, loop: true });
  const noLoop = layoutPlanFlow({ ...flow(), loop: undefined });
  assert.equal(noLoop.pills.length, 5);
  assert.equal(noLoop.loopCloses, false);
});

test("stacks the nodes in one column on a narrow screen, hand-offs between them", () => {
  const layout = layoutPlanFlow(flow(), 390);
  assert.equal(layout.columns, 1);
  assert.equal(layout.width, 390);
  assert.ok(layout.cards.every((card) => card.x === 0 && card.w === 390));
  assert.deepEqual(layout.pills.map(({ x, y }) => [x, y]), [[195, 100], [195, 220], [195, 340], [195, 460], [195, 580]]);
  assert.equal(layout.loopCloses, false);
});

test("times one run: a stop on each card, each hand-off as the bead passes it, then the loop and the goal", () => {
  const layout = layoutPlanFlow(flow());
  const timeline = planFlowTimeline(layout);
  assert.equal(timeline.nodes[0].arrive, 300);
  assert.ok(timeline.nodes.every(({ arrive, leave }, i) => leave - arrive === 900 && (i === 0 || arrive > timeline.nodes[i - 1].leave)));
  // 323.5px between the first two nodes at half a pixel per millisecond.
  assert.equal(timeline.nodes[1].arrive - timeline.nodes[0].leave, 647);
  timeline.pills.slice(0, -1).forEach((at, i) => assert.ok(at > timeline.nodes[i].leave && at < timeline.nodes[i + 1].arrive));
  assert.equal(timeline.pills.at(-1), timeline.total, "the loop appears as the run ends");
  assert.equal(timeline.goal, timeline.nodes.at(-1)!.arrive);
  assert.deepEqual(timeline.bead.at(-1), { offset: 1, distance: layout.length });
  assert.ok(timeline.total < LONGEST_RUN);
});

test("takes as many cards as the team lead writes, and runs a long flow faster instead of longer", () => {
  const many: PlanFlow = { ...flow(), steps: [...flow().steps, ...flow().steps, ...flow().steps] };
  const layout = layoutPlanFlow(many);
  assert.equal(layout.cards.length, 18);
  const timeline = planFlowTimeline(layout);
  assert.ok(Math.abs(timeline.total - LONGEST_RUN) <= 2, `ran ${timeline.total}ms`);
  assert.ok(timeline.nodes.every(({ arrive, leave }, i) => leave > arrive && (i === 0 || arrive >= timeline.nodes[i - 1].leave)));
});

test("still draws a flow saved in an earlier format with phases, as an overview", () => {
  // Before the overview: few steps, each with a description, kept as they are.
  const detailed = {
    scope: "Technical SEO for www.example.com.", notes: ["No search property yet."],
    phases: [{ name: "Baseline", when: "Weeks 0-2", steps: [
      { title: "Speed baseline", text: "Dated mobile lab LCP.", agent: "technical-seo-analyst", glyph: "speed", handoff: "Baseline",
        milestone: "First deliverable", from: [1] },
      { title: "Search Console", text: "Confirm the property.", agent: "orchestrator", tool: "google-search-console", repeat: "Weekly",
        chips: ["Robots"] },
    ] }],
    goal: { text: "Independent practices reach fast, indexed pages whose markup matches the facts.", measures: ["Indexed pages"] },
  };
  assert.equal(parsePlanFlow(detailed).ok, false, "writing a flow accepts only the current format");
  assert.deepEqual(readSavedPlanFlow({ id: "technical-seo", plans: ["…"], flow: detailed }), { ok: true, flow: {
    steps: [
      { title: "Speed baseline", text: "Dated mobile lab LCP.", agent: "technical-seo-analyst", glyph: "speed", handoff: "Baseline", from: [1] },
      { title: "Search Console", text: "Confirm the property.", agent: "orchestrator", tool: "google-search-console", when: "Weekly" },
    ],
    goal: "Independent practices reach fast, indexed pages whose markup matches the facts.",
  } });
  // Phases of steps without descriptions, or too many steps, become one card per phase naming its steps.
  const phased = { goal: "Grow.", phases: [
    { name: "Baseline", when: "Weeks 0-2", steps: [
      { title: "Fix the sample", agent: "analyst", glyph: "baseline", from: [1] },
      { title: "Search Console", agent: "orchestrator", tool: "google-search-console", from: [3] },
    ] },
    { name: "Every week", steps: Array.from({ length: 9 }, (_, i) => ({ title: `Weekly check number ${i + 1}`, agent: "analyst", glyph: "re-check" })) },
  ] };
  const read = readSavedPlanFlow(phased);
  assert.ok(read.ok);
  assert.deepEqual(read.flow.steps, [
    { title: "Baseline", text: "Fix the sample and Search Console.", agent: "analyst", tool: "google-search-console", when: "Weeks 0-2", from: [1, 3] },
    { title: "Every week", text: "Weekly check number 1, Weekly check number 2 and 7 more.", agent: "analyst", glyph: "re-check" },
  ]);
  // An old goal longer than a sentence now fits is cut at a word.
  const long = readSavedPlanFlow({ ...detailed, goal: { text: "Reach ".repeat(30) + "the end." } });
  assert.ok(long.ok && long.flow.goal.length <= 120 && long.flow.goal.endsWith("Reach…"));
  // A current flow reads as is, and a broken one still doesn't.
  assert.deepEqual(readSavedPlanFlow(example), parsePlanFlow(example));
  assert.equal(readSavedPlanFlow({ ...detailed, phases: "not a list" }).ok, false);
});
