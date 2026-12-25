/**
 * OMA's messages in the setup chat: the campaigns to pick from, how the picked one works, who works on it, and, once it
 * runs, what comes next. The instructions and the tools have files of their own.
 */

"use client";

import { ArrowRight, Check, Info } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";

import { agents as mascots, Cushion, HarborWord } from "@/components/design-system";
import { PlanWindow, type PlanDrawing } from "@/components/plan-graph";
import { flowAgents } from "@/lib/campaign-plan";
import { campaignTone } from "@/lib/campaign-tone";
import { guideSteps, type GuidedCampaign, type GuideStep, type Idea } from "@/lib/first-campaign";
import { PERSON } from "@/lib/plan-flow";

import { campaignWord } from "../campaign-look";

const shownFirst = 3;
const stepNames: Record<GuideStep, string> = { plan: "Plan", agents: "Agents", instructions: "Instructions", connect: "Connect" };

/** Where the person is in the four steps. */
export function Stepper({ step }: { step: GuideStep }) {
  const at = guideSteps.indexOf(step);
  return (
    <ol className="fc-steps" aria-label={`Step ${at + 1} of ${guideSteps.length}: ${stepNames[step]}`}>
      {guideSteps.map((name, index) => (
        <li key={name} data-state={index < at ? "done" : index === at ? "now" : undefined} aria-current={index === at ? "step" : undefined}>
          <span aria-hidden="true">{index < at ? <Check size={10} strokeWidth={3.2} /> : index + 1}</span>{stepNames[name]}
        </li>
      ))}
    </ol>
  );
}

/** Something OMA is busy with, or that went wrong, inside a message. */
export function Working({ children }: { children: React.ReactNode }) {
  return <p className="fc-working" role="status"><span className="flow-spinner" aria-hidden="true" /><span>{children}</span></p>;
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="fc-notice"><Info size={14} strokeWidth={2.2} aria-hidden="true" />{children}</p>;
}

const never = () => () => {};
/** When the first drafts come: a campaign started late in the evening has them by the next day. */
function useDraftsBy() {
  return useSyncExternalStore(never, () => new Date().getHours() < 18, () => true) ? "today" : "by tomorrow";
}

/** The plan's campaigns: OMA suggests one, and the ones not picked stay for later. */
export function PickStep({ ideas, pick, chosen, done, later, revising, onChoose, onCustom }: {
  ideas: Idea[];
  /** OMA's own pick. */
  pick?: Idea;
  chosen?: string;
  /** One was picked in this chat already, so this message only shows which. */
  done: boolean;
  /** Another campaign was picked before this one. */
  later: boolean;
  revising: boolean;
  onChoose: (id: string) => void;
  onCustom: () => void;
}) {
  const name = useId();
  const draftsBy = useDraftsBy();
  const [all, setAll] = useState(false);
  const shown = ideas.filter(({ id }, index) => all || index < shownFirst || id === chosen);
  const more = ideas.length - shown.length;
  const notice = ideas.find(({ id }) => id === chosen)?.notice;
  if (!pick) {
    return revising ? <Working>I’m changing your plan now. Your campaigns show up here in a few minutes.</Working>
      : <p>Tell me what campaign you want, and I’ll add it to your plan.</p>;
  }
  return (
    <>
      <p>Which one do you want {later ? "next" : "first"}? My pick is {pick.name}. You’ll see the first drafts {draftsBy}.</p>
      <fieldset className="fc-ideas" disabled={done || revising}>
        <legend className="sr-only">Your campaigns</legend>
        {shown.map((idea) => <IdeaCard key={idea.id} idea={idea} name={name} mine={idea.id === pick.id}
          chosen={idea.id === chosen} onChoose={() => onChoose(idea.id)} />)}
      </fieldset>
      {notice && !done && <Notice>{notice}</Notice>}
      {revising && !done && <Working>I’m changing your plan now. It takes a few minutes, and these campaigns update by themselves.</Working>}
      {(more > 0 || !done) && (
        <div className="fc-more">
          {more > 0 && <button type="button" onClick={() => setAll(true)}>Show {more} more</button>}
          {!done && <button type="button" onClick={onCustom} disabled={revising}>Custom campaign<ArrowRight size={16} strokeWidth={1.4} aria-hidden="true" /></button>}
        </div>
      )}
    </>
  );
}

function IdeaCard({ idea, name, mine, chosen, onChoose }: {
  idea: Idea; name: string; mine: boolean; chosen: boolean; onChoose: () => void;
}) {
  const word = campaignWord(idea.name, idea.description);
  const tone = campaignTone(idea);
  return (
    <label className="fc-idea" data-tint={tone}>
      <input type="radio" name={name} checked={chosen} onChange={onChoose} />
      <span className="fc-idea-band">
        <HarborWord word={word} tone={tone} />
        {mine && <span className="fc-idea-mine">My pick</span>}
        <span className="fc-idea-tick" aria-hidden="true"><Check size={11} strokeWidth={3.2} /></span>
      </span>
      <span className="fc-idea-body">
        <strong>{idea.name}</strong>
        {idea.description && <span title={idea.description}>{idea.description}</span>}
      </span>
    </label>
  );
}

const sentence = (text: string) => /[.!?…]$/.test(text) ? text : `${text}.`;

export function PlanStep({ campaign, drawing }: { campaign: GuidedCampaign; drawing?: PlanDrawing }) {
  const { plan, setup, approves } = campaign;
  const writing = setup === "planning" || setup === "installing";
  return (
    <>
      <Stepper step="plan" />
      <p>This is how the campaign works. {sentence(plan?.flow.goal ?? campaign.description)}{approves && " Nothing goes out until you approve it."}</p>
      {drawing && <PlanWindow name={campaign.name} plan={drawing} />}
      {campaign.notice && <Notice>{campaign.notice}</Notice>}
      {writing && !plan?.own && (
        <Working>
          {plan ? "This is the short version. Your team lead is writing the full plan for your brand now, and you’ll see it before anything starts."
            : "Your team lead is writing the plan now, and you’ll see it before anything starts. You can go on meanwhile."}
        </Working>
      )}
    </>
  );
}

/** What an agent does when the short plan gives it no step of its own. */
function usualWork(id: string, orchestrator: string) {
  return id === orchestrator ? "Owns the plan and hands out the work." : "Helps when the plan needs it.";
}

export function TeamStep({ campaign }: { campaign: GuidedCampaign }) {
  const { team, agentIds, orchestrator } = campaign;
  const faces = flowAgents(agentIds, orchestrator);
  const count = team.length;
  return (
    <>
      <Stepper step="agents" />
      <p>{count === 1 ? "This agent does the work." : `These ${count} agents do the work. Each one has one job and uses the apps from your plan.`}</p>
      <ol className="fc-team">
        {team.map(({ id, role, does }, index) => {
          const mascot = faces[id.slice(id.indexOf("__") + 2)]?.mascot ?? "stone";
          return (
            <li key={id} data-mascot={mascot}>
              <span className="fc-team-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- the agent's mascot from public/ */}
              <img src={mascots[mascot].src ?? undefined} alt="" />
              <strong>{role}</strong>
              <span>{does || usualWork(id, orchestrator)}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** The campaign started: what happens now, and the campaigns left to start the same way. */
export function RunningStep({ campaign, ideas, busy, onPick }: { campaign: GuidedCampaign; ideas: Idea[]; busy: boolean; onPick: (id: string) => void }) {
  const draftsBy = useDraftsBy();
  const [first, ...rest] = campaign.plan?.flow.steps.filter(({ agent }) => agent !== PERSON) ?? [];
  const who = flowAgents(campaign.agentIds, campaign.orchestrator);
  const label = (role: string) => who[role]?.label ?? role;
  const next = rest.find(({ agent }) => agent !== first?.agent);
  return (
    <>
      <section className="fc-running">
        <span className="fc-running-mark" aria-hidden="true"><Check size={15} strokeWidth={3} /></span>
        <div>
          <strong>{campaign.name} is running</strong>
          <span>{campaign.approves ? `The first drafts come to Approvals ${draftsBy}.` : "Your team is on it now."}</span>
        </div>
        {first && (
          <ul>
            <li><b>{label(first.agent)}</b> starts with {first.title}</li>
            {next && <li><b>{label(next.agent)}</b> goes on with {next.title}</li>}
            {campaign.approves && <li data-you=""><b>You</b> approve in Approvals</li>}
          </ul>
        )}
      </section>
      {ideas.length > 0 && (
        <>
          <p className="fc-again"><strong>Start another one?</strong><span>Same four steps, whenever you want.</span></p>
          <ul className="fc-others">
            {ideas.map(({ id, name, description }) => (
              <li key={id}>
                <span><strong>{name}</strong>{description && <span title={description}>{description}</span>}</span>
                <Cushion type="button" size="control" disabled={busy} aria-label={`Start ${name}`} onClick={() => onPick(id)}>Start</Cushion>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
