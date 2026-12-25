/** Checks how the Plan tab draws a campaign's plan flow: cards, lanes, the goal, and the fallback. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { CampaignPlan } from "../components/campaign-plan";
import { PlanFlowView } from "../components/plan-flow";
import { flowAgents } from "../lib/campaign-plan";
import { parsePlanFlow, type PlanFlow } from "../lib/plan-flow";

const example = readFileSync(new URL("../lib/plan-flow/example.yaml", import.meta.url), "utf8");
const flow = (parsePlanFlow(example) as { ok: true; flow: PlanFlow }).flow;
const agentIds = ["technical-seo__orchestrator", "technical-seo__technical-auditor", "technical-seo__publisher", "technical-seo__analyst"];
const tools = [
  { id: "google-search-console", name: "Google Search Console", slug: "google_search_console" },
  { id: "github", name: "GitHub", slug: "github" },
  { id: "dataforseo", name: "DataForSEO", slug: "dataforseo" },
];
const plans = Array.from({ length: 14 }, (_, i) => `Plan item ${i + 1} as **written**.`);

test("names the flow's roles after the campaign's agents, with the coordinator as team lead, each with its mascot", () => {
  const agents = flowAgents(agentIds, "technical-seo__orchestrator");
  // The mascots are dealt as on the Agents tab: the team lead first, as the blob.
  assert.deepEqual(agents["technical-auditor"], { label: "Technical auditor", face: "Technical auditor", mascot: "clover" });
  assert.deepEqual(agents.orchestrator, { label: "Team lead", face: "lead", mascot: "blob" });
  assert.equal(agents["team-lead"], agents.orchestrator);
  assert.deepEqual(agents.publisher, { label: "Publisher", face: "Publisher", mascot: "ball" });
});

test("draws what the campaign does: its goal, a node per step saying who does it and how often, the hand-offs and the way back", () => {
  const html = renderToStaticMarkup(createElement(PlanFlowView, {
    flow, plans, agents: flowAgents(agentIds, "technical-seo__orchestrator"), heading: "What it does", intro: "Make the site crawlable.",
    tools: Object.fromEntries(tools.map((tool) => [tool.id, { name: tool.name, slug: tool.slug }])),
  }));
  // Drawn finished before the run starts, so the page reads without motion; the loop closes back to the first node.
  assert.match(html, /<section class="pf" data-state="still" data-columns="3" data-loop="true" aria-labelledby="[^"]+">/);
  assert.match(html, /<h2 id="[^"]+">What it does<\/h2><p>Make the site crawlable\.<\/p>/);
  assert.match(html, /<div class="pf-goal"><svg[^]*?<\/svg><b>Goal<\/b><p>Searchers reach fast, indexed pages that lead to sign-ups\.<\/p><\/div>/);
  assert.equal(html.match(/class="pf-node"/g)?.length, 6);
  // A node is who does the step, as their mascot, the step's name, then who and how often.
  assert.match(html, /<button type="button" class="pf-node" data-mascot="blob"[^>]*><span class="pf-avatar"><img src="\/design-system\/agents\/blob\.webp"[^>]*\/><\/span><span class="pf-words"><b class="pf-title">Search Console<\/b><span class="pf-meta">Team lead · Weekly<\/span><\/span><\/button>/);
  assert.match(html, /data-mascot="clover"[^>]*>.*?<b class="pf-title">Site audit<\/b><span class="pf-meta">Technical auditor · Weeks 0–2<\/span>/);
  // What the step does is read out, and shown when the node is opened.
  assert.match(html, /aria-label="Search Console\. Reads which pages Google indexes and which ones slipped\.\. Team lead\. Weekly"/);
  // The person's step says You.
  assert.match(html, /<button type="button" class="pf-node" data-mascot="you"[^>]*aria-label="Merge and deploy\. You review, merge and deploy\. The team never does\.\. You\. Per fix"/);
  assert.deepEqual([...html.matchAll(/<span class="pf-pill"[^>]*>(?:<svg.*?<\/svg>)?([^<]+)<\/span>/g)].map((m) => m[1]),
    ["Index data", "Findings", "Fixes", "Pull request", "Release", "Next week"]);
  assert.equal(html.match(/<line class="pf-edge"/g)?.length, 6);
  assert.match(html, /<line class="pf-edge" data-loop=""/);
  assert.match(html, /<div class="pf-back"><svg[^]*?<\/svg><p>Next week brings the work back to Search Console, with Team lead\.<\/p><\/div>/);
  // Nothing is open until a node is chosen; there is nothing to replay before a run.
  assert.doesNotMatch(html, /class="pf-detail"|class="pf-play"/);
});

test("the work never goes back to set-up: the way back names the card after it, which lights again", () => {
  const kit = { title: "Site record", text: "Maps every page once.", agent: "technical-auditor", glyph: "crawl" as const, when: "First" };
  const html = renderToStaticMarkup(createElement(PlanFlowView, {
    flow: { ...flow, steps: [kit, ...flow.steps.slice(0, 4)] }, plans, agents: flowAgents(agentIds, "technical-seo__orchestrator"), tools: {}, heading: "What it does",
  }));
  assert.match(html, /<p>Next week brings the work back to Search Console, with Team lead\.<\/p>/);
  // The fifth node stands under the second, so the line back is drawn too.
  assert.match(html, /<line class="pf-edge" data-loop=""/);
  assert.match(html, /<li data-again=""[^>]*><button type="button" class="pf-node" data-mascot="blob"/);
  assert.equal(html.match(/data-again/g)?.length, 1);
});

test("shows the flow on the Plan tab, and falls back when it doesn't read", () => {
  const campaign = {
    id: "technical-seo", orchestrator: "technical-seo__orchestrator", description: "Make the site crawlable.",
    goals: ["A long goal paragraph."], plans, requiredIntegrations: tools, flow,
  };
  const html = renderToStaticMarkup(createElement(CampaignPlan, { campaign, agentIds, original: null }));
  assert.match(html, /<h2 id="[^"]+">What it does<\/h2><p>Make the site crawlable\.<\/p>/);
  assert.match(html, /class="pf"/);
  // The tools list stays.
  assert.match(html, /GitHub<\/li>/);

  // A flow saved in an earlier format, with phases, still draws: one node per phase.
  const short = flow.steps.map((step) => ({ ...step, text: undefined }));
  const old = { goal: { text: flow.goal, measures: ["Pages"] }, scope: "Older format.", phases: [
    { name: "Baseline", when: "Weeks 0-2", steps: short.slice(0, 3) }, { name: "Keep healthy", steps: short.slice(3) },
  ] };
  const older = renderToStaticMarkup(createElement(CampaignPlan, { campaign: { ...campaign, flow: old }, agentIds, original: null }));
  assert.equal(older.match(/class="pf-node"/g)?.length, 2);
  assert.match(older, /aria-label="Baseline\. Search Console, Site audit and Fix list\./);
  assert.doesNotMatch(older, /Older format/);

  const broken = renderToStaticMarkup(createElement(CampaignPlan, {
    campaign: { ...campaign, flow: { steps: "not a list" } }, agentIds, original: null,
  }));
  assert.doesNotMatch(broken, /class="pf"/);
  // Without a flow, the page keeps its heading, and the whole plan still shows below.
  assert.match(broken, /<h2 id="pln-title">What it does<\/h2><p>Make the site crawlable\.<\/p>/);
  assert.match(broken, /The plan in full/);
  assert.equal(broken.match(/class="pp-card"/g)?.length, 14);
});
