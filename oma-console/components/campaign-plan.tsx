/**
 * The Plan tab, as the design lays it out: what the campaign does (its goal, its main loop and how it comes back
 * round), then the plan in full as the team lead wrote it, its tools, and what the team lead learned.
 */

"use client";

import { useContext, useState, type ReactNode } from "react";
import Link from "next/link";

import { PlanDesign } from "@/components/plan-design";
import { PlanFlowView } from "@/components/plan-flow";
import { PlanEdit, PlanHistory } from "@/components/plan-history";
import { ToolLogo } from "@/components/tool-logo";
import { MarkdownInline } from "@/components/workspace-document";
import { flowAgents } from "@/lib/campaign-plan";
import { readSavedPlanFlow } from "@/lib/plan-flow";
import type { SavedCampaign } from "@/lib/server/agent-workspace";
import type { DocumentLayoutState } from "@/lib/server/document-layout";

export function CampaignPlan({ campaign, agentIds, original, planLayout }: {
  campaign: Pick<SavedCampaign, "id" | "description" | "goals" | "plans" | "orchestrator" | "requiredIntegrations" | "flow">
    & Partial<Pick<SavedCampaign, "learnings" | "planChanges">>;
  /** The campaign's agents, which the steps name by role. */
  agentIds: string[];
  /** The goals and steps exactly as written, shown beside the plan. */
  original: ReactNode;
  /** The saved OpenUI layout of the whole plan, read on the server. */
  planLayout?: DocumentLayoutState;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const edit = useContext(PlanEdit);
  const tools = campaign.requiredIntegrations ?? [];
  // The team lead's flow, when it saved one that reads, including one in the format before the overview.
  const read = campaign.flow === undefined ? null : readSavedPlanFlow(campaign.flow);
  const flow = read?.ok ? read.flow : null;
  const editButton = edit && <button type="button" className="pln-soft" onClick={edit}>Edit plan</button>;
  const asWritten = (
    <button type="button" className="pp-quiet" aria-pressed={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>
      {showOriginal ? "Hide as written" : "As written"}
    </button>
  );
  return (
    <div className="pln" data-original={showOriginal || undefined}>
      <div className="pln-main">
        {flow ? (
          <PlanFlowView flow={flow} plans={campaign.plans} agents={flowAgents(agentIds, campaign.orchestrator)} heading="What it does"
            intro={campaign.description || "The campaign at a glance. Open a step to see that part of the plan."}
            tools={Object.fromEntries(tools.map((tool) => [tool.id, { name: tool.name, slug: tool.slug }]))} />
        ) : campaign.description && (
          <section className="pln-intro" aria-labelledby="pln-title">
            <h2 id="pln-title">What it does</h2>
            <p>{campaign.description}</p>
          </section>
        )}
        {/* The plan in full shows the goals with the steps; without steps, they stand alone. */}
        {campaign.goals.length > 0 && !campaign.plans.length && (
          <div className="pln-callout">
            <strong>{campaign.goals.length === 1 ? "Goal" : "Goals"}</strong>
            {campaign.goals.length === 1 ? <p><MarkdownInline text={campaign.goals[0]} /></p>
              : <ul>{campaign.goals.map((goal, index) => <li key={index}><MarkdownInline text={goal} /></li>)}</ul>}
          </div>
        )}
        {campaign.plans.length > 0 && (
          <section className="pln-card" aria-labelledby="pln-full">
            <PlanDesign campaignId={campaign.id} goals={campaign.goals} plans={campaign.plans} agentIds={agentIds}
              orchestrator={campaign.orchestrator} state={planLayout}
              head={<div className="pln-head"><h2 id="pln-full">The plan in full</h2>
                <span>Every step as the team lead wrote it, with who does it and when.</span></div>}
              actions={<>{asWritten}{editButton}</>} />
          </section>
        )}
        {tools.length > 0 && (
          <section className="pln-card" aria-labelledby="pln-tools">
            <div className="pln-head">
              <h2 id="pln-tools">Tools</h2>
              <span>What the agents work with. Connect them in <Link href={`/campaigns/${campaign.id}?view=tools`}>Setup</Link>.</span>
            </div>
            <ul className="pln-tools">
              {tools.map((tool) => (
                <li key={tool.id} className="pln-tag" data-kind="who">
                  <span className="pln-tool-logo"><ToolLogo row={{ id: tool.id, name: tool.name, composio: tool.slug }} letterClass="pln-tool-letter" /></span>
                  {tool.name}
                </li>
              ))}
            </ul>
          </section>
        )}
        <PlanHistory learnings={campaign.learnings} changes={campaign.planChanges} />
        {/* Without steps there is no plan card, so its buttons sit here. */}
        {!campaign.plans.length && (
          <div className="pln-none">
            {!campaign.description && !campaign.goals.length && <p className="pln-empty">No plan saved yet. Use Edit plan to add goals and steps.</p>}
            {campaign.goals.length > 0 && asWritten}
            {editButton}
          </div>
        )}
      </div>
      {showOriginal && <aside className="pln-src" aria-label="The plan as written">{original}</aside>}
    </div>
  );
}
