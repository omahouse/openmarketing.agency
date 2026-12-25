/**
 * Places a plan's steps as the setup chat draws them, each a card, snaking through rows of up to three like the Plan
 * page's, with the lines between them. The owner's approval is a smaller card: "Approve" goes on to the next step, and
 * their notes go back to the step before it. Pure geometry in the design's own pixels; the drawing is scaled to fit.
 */

import type { FlowBox } from "./layout";
import { loopLabel, loopStart } from "./loop";
import { isApproval, type PlanFlow, type PlanFlowStep } from "./spec";

type Point = { x: number; y: number };

/** What a line stands for, which gives it its colour. */
export type GraphTone = "across" | "down" | "review" | "notes" | "after" | "last" | "loop";
/** `approval` is a step the owner decides in Approvals; `needs` marks a card with a line more: one of its tools isn't connected yet. */
export type GraphNode = FlowBox & { step: PlanFlowStep; index: number; approval: boolean; needs: boolean };
export type GraphEdge = { path: string; tone: GraphTone; ends: Point[] };
/** A label on the middle of its line; one on a line along the drawing's edge starts, or ends, at `x`. */
export type GraphPill = Point & { text: string; tone: GraphTone; side?: "start" | "end" };

export type PlanGraphLayout = {
  columns: number; width: number; height: number;
  nodes: GraphNode[]; edges: GraphEdge[]; pills: GraphPill[];
};

export const GRAPH = {
  columns: 3, left: 24, right: 19, top: 44, bottom: 28, cardW: 222, cardH: 161, approveH: 89.5, needsH: 28, colGap: 78.5, rowGap: 66,
} as const;
const NARROW = { side: 14, gap: 48 } as const;
/** How far outside the cards the loop runs, how far off a card a line turns, and how round its corners are. */
const LOOP = 14;
const TURN = 24;
const ROUND = 12;
/** The loop under the last row when its label stands on it, and the room both take. */
const UNDER = { line: 21, room: 40 } as const;
/** How near a label at the drawing's edge comes to it. */
const EDGE = 4;
/** A longer hand-off doesn't fit between two cards side by side. */
const ACROSS_LETTERS = 10;

/** The width the drawing needs at three columns. */
export const GRAPH_WIDTH = GRAPH.left + GRAPH.cardW * GRAPH.columns + GRAPH.colGap * (GRAPH.columns - 1) + GRAPH.right;

/** A line through right-angled corners, each rounded off. */
function bent(points: Point[]) {
  return points.map((point, i) => {
    const before = points[i - 1];
    const next = points[i + 1];
    if (!before) return `M ${point.x} ${point.y}`;
    if (!next) return `L ${point.x} ${point.y}`;
    const towards = (to: Point) => {
      const length = Math.hypot(to.x - point.x, to.y - point.y) || 1;
      const round = Math.min(ROUND, length / 2);
      return `${point.x + ((to.x - point.x) / length) * round} ${point.y + ((to.y - point.y) / length) * round}`;
    };
    return `L ${towards(before)} Q ${point.x} ${point.y} ${towards(next)}`;
  }).join(" ");
}

const edge = (tone: GraphTone, ...points: Point[]): GraphEdge => ({ path: bent(points), tone, ends: [points[0], points.at(-1)!] });
const midX = ({ x, w }: FlowBox) => x + w / 2;
const midY = ({ y, h }: FlowBox) => y + h / 2;

/** Where a row of cards starts and ends, whatever their own heights. */
type Row = { top: number; end: number };

function place(steps: PlanFlowStep[], width: number, needs: (step: PlanFlowStep) => boolean) {
  const wide = width >= GRAPH_WIDTH;
  const columns = wide ? Math.min(GRAPH.columns, steps.length) : 1;
  const cardW = wide ? GRAPH.cardW : Math.max(width, 240) - NARROW.side * 2;
  const left = wide ? GRAPH.left : NARROW.side;
  const nodes: GraphNode[] = [];
  const rows: Row[] = [];
  let y: number = GRAPH.top;
  for (let row = 0; row * columns < steps.length; row++) {
    const inRow = steps.slice(row * columns, (row + 1) * columns);
    const alone = inRow.length === 1 && columns === 1 && isApproval(inRow[0]);
    const height = alone ? GRAPH.approveH : GRAPH.cardH + (inRow.some(needs) ? GRAPH.needsH : 0);
    inRow.forEach((step, i) => {
      const column = row % 2 === 0 ? i : columns - 1 - i;
      const approval = isApproval(step);
      const h = approval ? GRAPH.approveH : height;
      nodes.push({ step, index: row * columns + i, approval, needs: needs(step), x: left + column * (cardW + GRAPH.colGap), y: y + (height - h) / 2, w: cardW, h });
    });
    rows.push({ top: y, end: y + height });
    y += height + (wide ? GRAPH.rowGap : NARROW.gap);
  }
  const right = wide ? GRAPH.right : NARROW.side;
  return { columns, nodes, rows, width: left + cardW * columns + GRAPH.colGap * (columns - 1) + right, height: rows.at(-1)!.end + GRAPH.bottom };
}

/** The colour of the line after card `i`: blue across and pink down on the way to the approval, then its own. */
function toneAfter(nodes: GraphNode[], i: number, down: boolean): GraphTone {
  if (nodes[i].approval || nodes[i + 1].approval) return "review";
  const approval = nodes.findLastIndex((node, at) => at < i && node.approval);
  if (approval < 0) return down ? "down" : "across";
  return (i - approval) % 2 ? "after" : "last";
}

/** The line from the approval's "Approve" half, out under its card, to the next step. */
function approved(from: GraphNode, to: GraphNode): { edge: GraphEdge; pill: Point } {
  const start = { x: from.x + from.w / 4, y: from.y + from.h };
  if (to.y > from.y + from.h) return { edge: edge("review", start, { x: start.x, y: to.y }), pill: { x: start.x, y: (start.y + to.y) / 2 } };
  const right = to.x > from.x;
  const under = start.y + TURN;
  const turn = right ? to.x - GRAPH.colGap / 3 : to.x + to.w + GRAPH.colGap / 3;
  const enter = midY(to) + TURN - 2;
  return {
    edge: edge("review", start, { x: start.x, y: under }, { x: turn, y: under }, { x: turn, y: enter }, { x: right ? to.x : to.x + to.w, y: enter }),
    pill: { x: right ? from.x + from.w * 0.75 : from.x + 8, y: under },
  };
}

/** The dashed line that takes the owner's notes back to the step before the approval. */
function notesBack(from: GraphNode, to: GraphNode): { edge: GraphEdge; pill: Point } {
  if (to.y + to.h < from.y) {
    const x = from.x + from.w * 0.75;
    return { edge: edge("notes", { x, y: from.y }, { x, y: to.y + to.h }), pill: { x, y: (from.y + to.y + to.h) / 2 } };
  }
  const right = to.x > from.x;
  const start = { x: from.x + from.w * (right ? 0.75 : 0.25), y: from.y };
  const end = { x: to.x + to.w * (right ? 0.25 : 0.75), y: to.y };
  const over = Math.min(from.y, to.y) - TURN - 2;
  return { edge: edge("notes", start, { x: start.x, y: over }, { x: end.x, y: over }, end), pill: { x: (start.x + end.x) / 2, y: over } };
}

/** Between two cards in line with each other, from edge to edge. Down into the approval it leaves room for the notes going up. */
function between(a: GraphNode, b: GraphNode, tone: GraphTone, notes: boolean): { edge: GraphEdge; down: boolean; pill: Point } {
  const down = b.y >= a.y + a.h;
  const x = notes && b.approval ? a.x + a.w / 4 : midX(a);
  const right = b.x > a.x;
  const ends = down ? [{ x, y: a.y + a.h }, { x, y: b.y }]
    : [{ x: right ? a.x + a.w : a.x, y: midY(a) }, { x: right ? b.x : b.x + b.w, y: midY(a) }];
  return { edge: edge(tone, ...ends), down, pill: { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 } };
}

/**
 * The way back from the last card to the one the work starts over at, clear of every card and every other line. A card in an
 * outer column is entered from outside, and one in the middle from the space under its row. Of the spaces between two
 * rows, each has the step down to the next row on one side only, so the loop and its label keep to the other.
 */
function loopBack(nodes: GraphNode[], rows: Row[], columns: number, start: number): { points: Point[]; pill: Omit<GraphPill, "text" | "tone">; below?: true } {
  const to = nodes[start];
  const last = nodes.at(-1)!;
  const rowOf = ({ index }: GraphNode) => Math.floor(index / columns);
  const [toRow, lastRow] = [rowOf(to), rowOf(last)];
  const outer = { left: nodes[0].x, right: nodes[columns - 1].x };
  const under = rows[lastRow].end + UNDER.line;
  const halfway = (row: number) => (rows[row].end + rows[row + 1].top) / 2;
  /** Out of the last card to a lane outside the cards: straight out when it stands beside that lane, else round under its row. */
  const out = (left: boolean, lane: number, beside: boolean): Point[] => beside
    ? [{ x: left ? last.x : last.x + last.w, y: midY(last) }, { x: lane, y: midY(last) }]
    : [{ x: midX(last), y: last.y + last.h }, { x: midX(last), y: rows[lastRow].end + LOOP }, { x: lane, y: rows[lastRow].end + LOOP }];
  const lanes = { left: outer.left - LOOP, right: outer.right + to.w + LOOP };

  if (to.x === outer.left || to.x === outer.right) {
    const left = to.x === outer.left;
    const lane = left ? lanes.left : lanes.right;
    const home = [{ x: lane, y: midY(to) }, { x: left ? to.x : to.x + to.w, y: midY(to) }];
    const free = rows.findIndex((_, row) => row >= toRow && row < lastRow && row % 2 === (left ? 0 : 1));
    if (free >= 0) {
      return { points: [...out(left, lane, last.x === to.x), ...home], pill: { x: left ? EDGE : lane + GRAPH.right - LOOP - EDGE, y: halfway(free), side: left ? "start" : "end" } };
    }
    return { points: [{ x: midX(last), y: last.y + last.h }, { x: midX(last), y: under }, { x: lane, y: under }, ...home], pill: { x: (midX(last) + lane) / 2, y: under }, below: true };
  }

  const into = { x: midX(to), y: to.y + to.h };
  if (lastRow === toRow) {
    return { points: [{ x: midX(last), y: last.y + last.h }, { x: midX(last), y: under }, { x: into.x, y: under }, into], pill: { x: (midX(last) + into.x) / 2, y: under }, below: true };
  }
  // An approval that ends the next row sends the owner's notes back through this space too, a little lower.
  const notes = nodes[(toRow + 2) * columns - 1]?.approval;
  const y = notes ? rows[toRow].end + LOOP : halfway(toRow);
  if (lastRow > toRow + 1) {
    const left = toRow % 2 === 0;
    const lane = left ? lanes.left : lanes.right;
    return {
      points: [...out(left, lane, last.x === (left ? outer.left : outer.right)), { x: lane, y }, { x: into.x, y }, into],
      pill: { x: left ? EDGE : lane + GRAPH.right - LOOP - EDGE, y, side: left ? "start" : "end" },
    };
  }
  if (last.x === to.x) return { points: [{ x: into.x, y: last.y }, into], pill: { x: into.x, y } };
  // The first card of its row already has a line on top, and nothing else beside it.
  if (last.index % columns === 0) {
    return { points: [{ x: last.x > to.x ? last.x : last.x + last.w, y: midY(last) }, { x: into.x, y: midY(last) }, into], pill: { x: into.x, y } };
  }
  return { points: [{ x: midX(last), y: last.y }, { x: midX(last), y }, { x: into.x, y }, into], pill: { x: (midX(last) + into.x) / 2, y } };
}

/** Lays out the drawing: three to a row when `width` fits them, else one column. */
export function layoutPlanGraph(flow: PlanFlow, width: number = GRAPH_WIDTH, needs: (step: PlanFlowStep) => boolean = () => false): PlanGraphLayout {
  const { rows, ...placed } = place(flow.steps, width, needs);
  const { nodes, columns } = placed;
  const edges: GraphEdge[] = [];
  const pills: GraphPill[] = [];
  nodes.slice(0, -1).forEach((node, i) => {
    const next = nodes[i + 1];
    const tone = toneAfter(nodes, i, next.y >= node.y + node.h);
    const straight = between(node, next, tone, columns > 1);
    if (node.approval && columns > 1) {
      const line = approved(node, next);
      edges.push(line.edge);
      pills.push({ ...line.pill, text: "Approved", tone });
      return;
    }
    edges.push(straight.edge);
    // Only what the owner is asked to approve is named: the other hand-offs read from the cards themselves.
    const text = node.approval ? "Approved" : next.approval ? node.step.handoff : undefined;
    if (text && (straight.down || text.length <= ACROSS_LETTERS)) pills.push({ ...straight.pill, text, tone });
  });
  let height = placed.height;
  if (columns > 1) {
    nodes.forEach((node, i) => {
      const before = nodes[i - 1];
      if (!node.approval || !before || before.approval) return;
      const line = notesBack(node, before);
      edges.push(line.edge);
      pills.push({ ...line.pill, text: "Your notes", tone: "notes" });
    });
    const start = loopStart(flow);
    const text = loopLabel(flow);
    if (text && nodes.length > columns && start < nodes.length - 1) {
      const { points, pill, below } = loopBack(nodes, rows, columns, start);
      edges.push(edge("loop", ...points));
      pills.push({ ...pill, text, tone: "loop" });
      if (below) height = rows.at(-1)!.end + UNDER.room;
    }
  }
  return { ...placed, height, edges, pills };
}
