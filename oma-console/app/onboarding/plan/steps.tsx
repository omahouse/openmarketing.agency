/**
 * OMA's messages in the setup chat: the campaigns to pick from, how the picked one works, who works on it, and that it
 * runs, with the row under them that leads back and on. The instructions and the tools have files of their own.
 */

"use client";

import { Check, ChevronLeft, Info, Plus } from "lucide-react";
import { useId, useSyncExternalStore, type CSSProperties } from "react";

import { agents as mascots, Cushion, HarborWord } from "@/components/design-system";
import { PlanOutline, type PlanDrawing } from "@/components/plan-outline";
import { flowAgents } from "@/lib/campaign-plan";
import { campaignTone } from "@/lib/campaign-tone";
import { guideSteps, type GuidedCampaign, type GuideStep, type Idea } from "@/lib/first-campaign";
import { PERSON } from "@/lib/plan-flow";

import { campaignWord } from "../campaign-look";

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

/** A button of the row under a step. `busy` turns a ring in it; both keep it from being pressed. */
export type StepMove = { label: string; busy?: boolean; disabled?: boolean; press?: () => void };

/** The row under a step: the way back, or a campaign of the owner's own to ask for, then where they are and the way on. */
export function StepFoot({ step, back, custom, next }: {
  /** None while the owner picks a campaign, and once it runs. */
  step?: GuideStep;
  back?: Omit<StepMove, "label">;
  custom?: Omit<StepMove, "label">;
  next?: StepMove;
}) {
  const at = step ? guideSteps.indexOf(step) : -1;
  return (
    <div className="fc-foot">
      {at > 0 && back && (
        <button type="button" className="fc-foot-link" disabled={back.disabled} onClick={back.press}>
          <ChevronLeft size={16} strokeWidth={2.1} aria-hidden="true" />Back to {guideSteps[at - 1]}
        </button>
      )}
      {custom && (
        <button type="button" className="fc-foot-link" disabled={custom.disabled} onClick={custom.press}>
          <Plus size={16} strokeWidth={1.9} aria-hidden="true" />Custom campaign
        </button>
      )}
      {at >= 0 && <span className="fc-foot-count">Step {at + 1} of {guideSteps.length}</span>}
      {next && (
        <Cushion type="button" tone="navy" size="sm" disabled={next.disabled || next.busy} aria-busy={next.busy || undefined} onClick={next.press}>
          {next.busy && <span className="ds-ring" style={{ "--ring-size": "14px" } as CSSProperties} aria-hidden="true" />}<span>{next.label}</span>
        </Cushion>
      )}
    </div>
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

/** The plan's campaigns: OMA suggests the first one to pick, and the ones not picked stay for later. */
export function PickStep({ ideas, pick, chosen, done, later, revising, onChoose }: {
  ideas: Idea[];
  /** OMA's own pick. */
  pick?: Idea;
  chosen?: string;
  /** One was picked in this chat already, so this message only shows which. */
  done: boolean;
  /** Another campaign was picked before this one, so the owner knows what they came for and OMA suggests none. */
  later: boolean;
  revising: boolean;
  onChoose: (id: string) => void;
}) {
  const name = useId();
  const draftsBy = useDraftsBy();
  const notice = ideas.find(({ id }) => id === chosen)?.notice;
  if (!pick) {
    return revising ? <Working>I’m changing your plan now. Your campaigns show up here in a few minutes.</Working>
      : <p>Tell me what campaign you want, and I’ll add it to your plan.</p>;
  }
  return (
    <>
      <p>Which one do you want {later ? "next?" : `first? My pick is ${pick.name}.`} You’ll see the first drafts {draftsBy}.</p>
      <fieldset className="fc-ideas" disabled={done || revising}>
        <legend className="sr-only">Your campaigns</legend>
        {ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} name={name} mine={!later && idea.id === pick.id}
          chosen={idea.id === chosen} onChoose={() => onChoose(idea.id)} />)}
      </fieldset>
      {notice && !done && <Notice>{notice}</Notice>}
      {revising && !done && <Working>I’m changing your plan now. It takes a few minutes, and these campaigns update by themselves.</Working>}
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
      {drawing && <PlanOutline name={campaign.name} plan={drawing} />}
      {campaign.notice && <Notice>{campaign.notice}</Notice>}
      {writing && !plan?.own && (
        <Working>
          {plan ? "This is the short version. I’m writing the full plan for your brand now, and you’ll see it before anything starts."
            : "I’m writing the plan now, and you’ll see it before anything starts. You can go on meanwhile."}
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

/** The campaign started: what happens now. */
export function RunningStep({ campaign }: { campaign: GuidedCampaign }) {
  const draftsBy = useDraftsBy();
  const [first, ...rest] = campaign.plan?.flow.steps.filter(({ agent }) => agent !== PERSON) ?? [];
  const who = flowAgents(campaign.agentIds, campaign.orchestrator);
  const label = (role: string) => who[role]?.label ?? role;
  const next = rest.find(({ agent }) => agent !== first?.agent);
  return (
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
  );
}
