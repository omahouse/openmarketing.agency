/**
 * Places a plan's cards as the setup chat draws them, snaking through rows of up to three, with the lines between them.
 * The owner's approval is a smaller card: "Approve" goes on to the next step, and their notes go back to the step before
 * it. Pure geometry in the design's own pixels; the drawing is scaled to fit.
 */

import type { FlowBox } from "./layout";
import type { PlanCard } from "./stages";

type Point = { x: number; y: number };

/** What a line stands for, which gives it its colour. */
export type GraphTone = "across" | "down" | "review" | "notes" | "after" | "last" | "loop";
/** `needs` marks a card with a line more: one of its tools isn't connected yet. */
export type GraphNode = FlowBox & { card: PlanCard; index: number; needs: boolean };
export type GraphEdge = { path: string; tone: GraphTone; ends: Point[] };
/** A label on the middle of its line; the loop's starts at `x`, since its line runs along the drawing's edge. */
export type GraphPill = Point & { text: string; tone: GraphTone };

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
const midY = ({ y, h }: FlowBox) => y + h / 2;
const isReview = ({ kind }: PlanCard) => kind === "approve";

function place(cards: PlanCard[], width: number, needs: (card: PlanCard) => boolean) {
  const wide = width >= GRAPH_WIDTH;
  const columns = wide ? Math.min(GRAPH.columns, cards.length) : 1;
  const cardW = wide ? GRAPH.cardW : Math.max(width, 240) - NARROW.side * 2;
  const left = wide ? GRAPH.left : NARROW.side;
  const nodes: GraphNode[] = [];
  let y: number = GRAPH.top;
  for (let row = 0; row * columns < cards.length; row++) {
    const inRow = cards.slice(row * columns, (row + 1) * columns);
    const alone = inRow.length === 1 && columns === 1 && isReview(inRow[0]);
    const height = alone ? GRAPH.approveH : GRAPH.cardH + (inRow.some(needs) ? GRAPH.needsH : 0);
    inRow.forEach((card, i) => {
      const column = row % 2 === 0 ? i : columns - 1 - i;
      const h = isReview(card) ? GRAPH.approveH : height;
      nodes.push({ card, index: row * columns + i, needs: needs(card), x: left + column * (cardW + GRAPH.colGap), y: y + (height - h) / 2, w: cardW, h });
    });
    y += height + (wide ? GRAPH.rowGap : NARROW.gap);
  }
  const right = wide ? GRAPH.right : NARROW.side;
  return {
    columns, nodes, width: left + cardW * columns + GRAPH.colGap * (columns - 1) + right,
    height: y - (wide ? GRAPH.rowGap : NARROW.gap) + GRAPH.bottom,
  };
}

/** The colour of the line after card `i`: blue across and pink down on the way to the approval, then its own. */
function toneAfter(cards: PlanCard[], i: number, down: boolean): GraphTone {
  if (isReview(cards[i]) || isReview(cards[i + 1])) return "review";
  const approval = cards.findLastIndex((card, at) => at < i && isReview(card));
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

/** Between two cards in line with each other, from edge to edge. */
function between(a: GraphNode, b: GraphNode, tone: GraphTone): { edge: GraphEdge; down: boolean; pill: Point } {
  const down = b.y >= a.y + a.h;
  const x = a.x + a.w / 2;
  const right = b.x > a.x;
  const ends = down ? [{ x, y: a.y + a.h }, { x, y: b.y }]
    : [{ x: right ? a.x + a.w : a.x, y: midY(a) }, { x: right ? b.x : b.x + b.w, y: midY(a) }];
  return { edge: edge(tone, ...ends), down, pill: { x: (ends[0].x + ends[1].x) / 2, y: (ends[0].y + ends[1].y) / 2 } };
}

/** Round the outside, from the last card back to the first. */
function loopBack(last: GraphNode, first: GraphNode): GraphEdge {
  const x = first.x - LOOP;
  const home = [{ x, y: midY(first) }, { x: first.x, y: midY(first) }];
  if (last.x === first.x) return edge("loop", { x: last.x, y: midY(last) }, { x, y: midY(last) }, ...home);
  const under = last.y + last.h + LOOP;
  const start = last.x + last.w / 2;
  return edge("loop", { x: start, y: last.y + last.h }, { x: start, y: under }, { x, y: under }, ...home);
}

/** Lays out the drawing: three to a row when `width` fits them, else one column. `loop` names what brings the work back to the first card. */
export function layoutPlanGraph({ cards, loop }: { cards: PlanCard[]; loop?: string }, width: number = GRAPH_WIDTH,
  needs: (card: PlanCard) => boolean = () => false): PlanGraphLayout {
  const placed = place(cards, width, needs);
  const { nodes, columns } = placed;
  const edges: GraphEdge[] = [];
  const pills: GraphPill[] = [];
  nodes.slice(0, -1).forEach((node, i) => {
    const next = nodes[i + 1];
    const tone = toneAfter(cards, i, next.y >= node.y + node.h);
    const straight = between(node, next, tone);
    if (isReview(node.card) && columns > 1) {
      const line = approved(node, next);
      edges.push(line.edge);
      pills.push({ ...line.pill, text: "Approved", tone });
      return;
    }
    edges.push(straight.edge);
    // Only what the owner is asked to approve is named: the other hand-offs read from the cards themselves.
    const text = isReview(node.card) ? "Approved" : isReview(next.card) ? node.card.handoff : undefined;
    if (text && (straight.down || text.length <= ACROSS_LETTERS)) pills.push({ ...straight.pill, text, tone });
  });
  if (columns > 1) {
    nodes.forEach((node, i) => {
      const before = nodes[i - 1];
      if (!isReview(node.card) || !before || isReview(before.card)) return;
      const line = notesBack(node, before);
      edges.push(line.edge);
      pills.push({ ...line.pill, text: "Your notes", tone: "notes" });
    });
    if (loop && nodes.length > columns) {
      edges.push(loopBack(nodes.at(-1)!, nodes[0]));
      const rowEnd = Math.max(...nodes.slice(0, columns).map(({ y, h }) => y + h));
      pills.push({ x: 4, y: rowEnd + GRAPH.rowGap / 2, text: loop, tone: "loop" });
    }
  }
  return { ...placed, edges, pills };
}
