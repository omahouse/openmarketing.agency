/**
 * Lays a plan flow out as nodes joined by hand-off lines. Pure geometry in pixels, so it can be tested and drawn by
 * any renderer.
 *
 * Wide: nodes snake through rows of up to three, left to right and then right to left, so each row continues from
 * the node above. Each hand-off line runs from one node's edge to the next's, with its label on it. When the last
 * node lands right under the one the work starts over at, the loop closes with a line of its own back up to it.
 * Narrow (one column): nodes stack top to bottom with the hand-offs between them.
 */

import { loopStart } from "./loop";
import type { PlanFlow, PlanFlowStep } from "./spec";

export type FlowBox = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

export type FlowCard = FlowBox & {
  step: PlanFlowStep;
  /** 0-based position along the flow. */
  index: number;
  /** Where the flow passes the node: its distance from the first node's centre, along the centres. */
  at: number;
};

/** A hand-off line from one node's edge to the next's: after node `after`, or the loop back to where the work starts over. */
export type FlowEdge = { x1: number; y1: number; x2: number; y2: number; after: number; loop?: true };

/** A hand-off label, on the middle of its line. */
export type FlowPill = Point & { text: string; after: number; loop?: true };

export type PlanFlowLayout = {
  /** Nodes to a row: 1 when narrow, else up to three. */
  columns: number;
  width: number; height: number;
  cards: FlowCard[];
  /** The line between each node and the next, then the loop's when it closes. */
  edges: FlowEdge[];
  pills: FlowPill[];
  /** True when the last node sits right under the one the work starts over at, so the loop is drawn as a line back up to it. */
  loopCloses: boolean;
  /** The flow through every node centre, as an SVG path; its length paces the run. */
  path: string;
  length: number;
};

export const WIDE = { columns: 3, padY: 8, cardW: 224, cardH: 64, colGap: 99.5, rowGap: 96 } as const;
export const NARROW = { padY: 8, cardH: 64, gap: 56 } as const;

/** The width the wide layout needs at three columns; narrower containers get one column. */
export const WIDE_WIDTH = WIDE.cardW * WIDE.columns + WIDE.colGap * (WIDE.columns - 1);

const centre = (box: FlowBox): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** Two nodes a row for four, so the loop can close; otherwise up to three. */
function columnsFor(count: number) {
  return count === 4 ? 2 : Math.min(WIDE.columns, count);
}

function wide(flow: PlanFlow) {
  const { padY, cardW, cardH, colGap, rowGap } = WIDE;
  const columns = columnsFor(flow.steps.length);
  const rows = Math.ceil(flow.steps.length / columns);
  const width = cardW * columns + colGap * (columns - 1);
  const cards = flow.steps.map((step, index) => {
    const row = Math.floor(index / columns);
    const place = index % columns;
    const column = row % 2 === 0 ? place : columns - 1 - place;
    return { step, index, at: 0, x: column * (cardW + colGap), y: padY + row * (cardH + rowGap), w: cardW, h: cardH };
  });
  return { columns, width, cards, height: padY * 2 + rows * cardH + (rows - 1) * rowGap };
}

function narrow(flow: PlanFlow, width: number) {
  const { padY, cardH, gap } = NARROW;
  const cardW = Math.max(width, 260);
  const cards = flow.steps.map((step, index) => ({ step, index, at: 0, x: 0, y: padY + index * (cardH + gap), w: cardW, h: cardH }));
  return { columns: 1, width: cardW, cards, height: padY * 2 + cards.length * cardH + (cards.length - 1) * gap };
}

/** The line between two nodes in line with each other: from the edge of `a` facing `b` to the edge of `b` facing back. */
function between(a: FlowBox, b: FlowBox): Omit<FlowEdge, "after"> {
  const [from, to] = [centre(a), centre(b)];
  if (from.y === to.y) {
    const right = to.x > from.x;
    return { x1: right ? a.x + a.w : a.x, y1: from.y, x2: right ? b.x : b.x + b.w, y2: to.y };
  }
  const down = to.y > from.y;
  return { x1: from.x, y1: down ? a.y + a.h : a.y, x2: to.x, y2: down ? b.y : b.y + b.h };
}

const middle = ({ x1, y1, x2, y2 }: Omit<FlowEdge, "after">): Point => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 });

/** Lays out a plan flow: wide when `width` fits three columns, else one column of that width. */
export function layoutPlanFlow(flow: PlanFlow, width: number = WIDE_WIDTH): PlanFlowLayout {
  const placed = width >= WIDE_WIDTH ? wide(flow) : narrow(flow, width);
  const points = placed.cards.map(centre);
  // Consecutive nodes are always in line, so the flow is straight from centre to centre; it turns at a node.
  let length = 0;
  const cards = placed.cards.map((card, i) => {
    if (i > 0) length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    return { ...card, at: length };
  });
  const edges: FlowEdge[] = cards.slice(0, -1).map((card, i) => ({ ...between(card, cards[i + 1]), after: i }));
  const pills: FlowPill[] = edges.flatMap((edge) => {
    const text = cards[edge.after].step.handoff;
    return text ? [{ text, after: edge.after, ...middle(edge) }] : [];
  });
  const start = cards[loopStart(flow)];
  const last = cards.at(-1)!;
  const loopCloses = Boolean(flow.loop) && placed.columns > 1 && last.index > start.index + 1
    && last.x === start.x && last.y === start.y + start.h + WIDE.rowGap;
  if (loopCloses) {
    const loop: FlowEdge = { ...between(last, start), after: cards.length - 1, loop: true };
    edges.push(loop);
    pills.push({ text: flow.loop!, after: cards.length - 1, loop: true, ...middle(loop) });
  }
  return {
    columns: placed.columns, width: placed.width, height: placed.height, cards, edges, pills, loopCloses,
    path: points.map((point, i) => `${i ? "L" : "M"} ${point.x} ${point.y}`).join(" "),
    length,
  };
}
