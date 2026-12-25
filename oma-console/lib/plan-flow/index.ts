/**
 * Plan flow: reads a campaign's main loop (JSON or YAML), lays it out and times its one run.
 * `spec` is the format, `parse` reads it, `layout` places nodes, hand-off lines and their labels, `timeline` times the
 * animation, and `graph` places the larger cards the setup chat shows.
 */

export { glyphStage, glyphStages, PERSON, planFlowSchema, stepTools, type Glyph, type GlyphStage, type PlanFlow, type PlanFlowStep } from "./spec";
export { parsePlanFlow, readSavedPlanFlow, type PlanFlowResult } from "./parse";
export { layoutPlanFlow, WIDE_WIDTH, type FlowBox, type FlowCard, type FlowEdge, type FlowPill, type PlanFlowLayout } from "./layout";
export { LONGEST_RUN, PACE, planFlowTimeline, type Pace, type PlanFlowTimeline } from "./timeline";
export { GRAPH_WIDTH, layoutPlanGraph, type GraphEdge, type GraphNode, type GraphPill, type GraphTone, type PlanGraphLayout } from "./graph";
