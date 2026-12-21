/**
 * Step 3: campaign ideas. The campaigns oma-agent drafted from the playbook, each a card to tick, with its channels
 * and its agents. Down the left, the team lead's thread: ask for changes, which oma-agent applies before anything is
 * set up, then draft the ticked campaigns. Drafting sets sail (Step 4) and lands on Home.
 */

"use client";

import { Info, MessageSquare, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useState } from "react";

import { leaveSetup } from "@/app/actions/leave-setup";
import {
  confirmPlan, requestPlanChanges, steerPlanChanges, type ChangesState, type ConfirmState,
} from "@/app/actions/onboarding";
import {
  AgentTeam, ChannelMark, findings, HarborWord, roleLabel,
} from "@/components/design-system";
import type { ChatAttachment } from "@/lib/chat-attachments";
import type { CampaignPreview } from "@/lib/onboarding-findings";
import type { OnboardingProgress } from "@/lib/server/onboarding-progress";

import { CalmSea } from "../calm-sea";
import { campaignLook, campaignWord, campaignWordTone } from "../campaign-look";
import { asked, DraftButton, landed, leftOut, placed, PlanThread, steered, toggled, unsteered, usePlanChat } from "./plan-chat";
import { SettingSail } from "./setting-sail";
import { useOnboardingProgress, useTabTitle } from "../use-onboarding-progress";

/** How long the boat sails before Home opens: the design's whole 12 second voyage, so it reaches the lighthouse (11.4s). */
const voyageMs = 12_000;

const noChanges: ChangesState = {};
const notConfirmed: ConfirmState = {};

const teamOf = (campaign: CampaignPreview) => campaign.team.map(({ role, lead }) => lead ? "Team lead" : roleLabel(role));

export function PlanView({ initial, site }: { initial: OnboardingProgress; site: string }) {
  const { progress = initial } = useOnboardingProgress(initial);
  const playbook = progress.findings?.find(({ step }) => step === "playbook");
  const campaigns = playbook?.campaigns ?? [];
  const name = progress.brandName ?? site;
  useTabTitle(`Campaign ideas · ${name}`);

  const [changes, send, sending] = useActionState(requestPlanChanges, noChanges);
  const [confirmation, confirm, confirming] = useActionState(confirmPlan, notConfirmed);
  const router = useRouter();
  const elsewhere = !confirmation.confirmed && !confirming && (progress.phase === "launching" || progress.phase === "saved");
  // When the user pressed Draft: the boat sets sail then, and Home opens once it's near the shore.
  const [sailed, setSailed] = useState<number | null>(null);

  // Confirmed in another tab: the first session goes on at Home.
  useEffect(() => {
    if (elsewhere) router.replace("/home");
  }, [elsewhere, router]);
  // Confirmed here: Home opens once the voyage has run, at once for reduced motion.
  useEffect(() => {
    if (!confirmation.confirmed) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const left = still || sailed === null ? 0 : Math.max(0, voyageMs - (Date.now() - sailed));
    const timer = setTimeout(() => router.replace("/home"), left);
    return () => clearTimeout(timer);
  }, [confirmation.confirmed, sailed, router]);

  // Bumped by Custom campaign: the thread's box takes the next message as a campaign to add.
  const [adding, setAdding] = useState(0);
  // Between sending a change and the next poll, the board hasn't shown the revision yet.
  const [awaiting, setAwaiting] = useState(false);
  const [drafts, setDrafts] = useState<string[]>([]);
  const [shown, setShown] = useState(changes);
  const [shownConfirmation, setShownConfirmation] = useState(confirmation);
  const chat = usePlanChat(site);
  const [steering, setSteering] = useState(false);
  const [steerError, setSteerError] = useState<string>();

  if (changes !== shown) {
    setShown(changes);
    if (changes.sent) {
      setAwaiting(true);
      const added = /^Add a campaign: (.+)$/s.exec(changes.sent)?.[1];
      if (added) setDrafts([...drafts, added.length > 60 ? `${added.slice(0, 57)}…` : added]);
    }
  }
  // A failed confirm brings the plan back, with the error beside the button.
  if (confirmation !== shownConfirmation) {
    setShownConfirmation(confirmation);
    if (confirmation.error) setSailed(null);
  }
  if (awaiting && progress.revising) setAwaiting(false);
  const revising = progress.revising || awaiting;
  if (!revising && drafts.length) setDrafts([]);

  // The request reached oma-agent (or failed); once its revision lands, the team lead says what changed.
  const { pending } = chat.state;
  useEffect(() => {
    if (!pending) return;
    if (changes.error) chat.update((state) => ({ ...state, pending: null }));
    else if (changes.sent && !pending.sent) chat.update((state) => state.pending ? { ...state, pending: { ...state.pending, sent: true } } : state);
  }, [changes]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new answer from the action moves the request on
  useEffect(() => {
    if (pending?.sent && !revising && !sending) chat.update((state) => landed(state, campaigns));
  }, [pending?.sent, revising, sending]); // eslint-disable-line react-hooks/exhaustive-deps -- the plan is read as it stands when the revision lands

  const opening = campaigns.length
    ? `I turned your playbook into ${campaigns.length} campaign ${campaigns.length === 1 ? "idea" : "ideas"}. I’ll draft the ones you tick. Fewer drafts means a faster setup, and you can draft the rest later.`
    : "Tell me what campaigns you want, and I’ll draft the ones you tick.";
  const ask = (text: string, files: ChatAttachment[] = []) => {
    setSteerError(undefined);
    chat.update((state) => asked(state, text, campaigns, opening, files));
    const form = new FormData();
    form.set("changes", text);
    if (files.length) form.set("files", JSON.stringify(files));
    startTransition(() => send(form));
  };
  const steer = async (text: string, files: ChatAttachment[]) => {
    setSteering(true);
    setSteerError(undefined);
    // Shown at once, so a revision that lands meanwhile replies after it.
    chat.update((state) => steered(state, text, files));
    try {
      const result = await steerPlanChanges(text, files);
      if (result.ok) return true;
      setSteerError(result.idle ? "The revision already finished. Send that as a new change." : result.error);
    } catch {
      setSteerError("Couldn’t send your guidance. Try again.");
    } finally {
      setSteering(false);
    }
    chat.update((state) => unsteered(state, text));
    return false;
  };
  const removed = chat.state.removed.filter(({ name }) => !campaigns.some((campaign) => campaign.name === name));
  // Unticking is instant and only on this screen: the campaign stays in the plan until Draft leaves it out.
  const left = leftOut(chat.state, campaigns);
  const ticked = campaigns.filter(({ id }) => !left.includes(id));
  // Cards keep the place and colour they first had, so a campaign taken out stays where it was, greyed.
  const order = placed(chat.state.order, [...campaigns, ...removed]);
  const cards = [
    ...campaigns.map((campaign) => ({ campaign, off: left.includes(campaign.id), removedInChat: false })),
    ...removed.map((campaign) => ({ campaign, off: true, removedInChat: true })),
  ].map((card) => ({ ...card, place: order.indexOf(card.campaign.name) })).sort((a, b) => a.place - b.place);
  const sailing = sailed !== null && (confirming || Boolean(confirmation.confirmed));
  const heading = findings.campaigns.src;

  return (
    <div className="flow-ideas-page">
      <CalmSea />
      <form action={leaveSetup} className="flow-topbar-out">
        <button type="submit" className="flow-topbar-close flow-ideas-close" aria-label="Leave setup for now" title="Leave setup for now">
          <X size={16} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </form>
      <div className="flow-ideas">
        <PlanThread total={campaigns.length} ticked={ticked} opening={chat.state.opening ?? opening} messages={chat.state.messages}
          revising={revising} sending={sending} steering={steering} error={steerError ?? changes.error ?? confirmation.error}
          adding={adding}
          onSend={ask} onSteer={steer} onUntick={(id) => chat.update((state) => toggled(state, id))}
          draft={(
            <form action={confirm} onSubmit={(event) => {
              if (revising || !ticked.length) event.preventDefault();
              else setSailed(Date.now());
            }}>
              {left.map((id) => <input key={id} type="hidden" name="leaveOut" value={id} />)}
              <DraftButton count={ticked.length} revising={revising} confirming={confirming} />
            </form>
          )} />

        <main id="main-content" tabIndex={-1} className="flow-ideas-board" aria-labelledby="flow-ideas-title">
          <div className="flow-ideas-head">
            <h1 id="flow-ideas-title">
              {/* A decorative picture from public/; next/image would add nothing here. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {heading && <img src={heading} alt="" aria-hidden="true" />}Campaign ideas
            </h1>
            <button type="button" className="flow-ideas-custom" onClick={() => setAdding((count) => count + 1)} disabled={revising}>
              <Plus size={16} strokeWidth={2} aria-hidden="true" />Custom campaign
            </button>
          </div>
          <ol className="flow-ideas-grid">
            {cards.map(({ campaign, off, removedInChat, place }) => <IdeaCard key={`${removedInChat ? "chat" : "plan"}-${campaign.id}`}
              campaign={campaign} index={place} mark={off ? undefined : chat.state.marks[campaign.name]} off={off}
              removedInChat={removedInChat} busy={removedInChat && (revising || sending)}
              onToggle={() => removedInChat ? ask(`Bring back the ${campaign.name} campaign.`)
                : chat.update((state) => toggled(state, campaign.id))} />)}
            {drafts.map((title) => <DraftCard key={title} title={title} />)}
          </ol>
        </main>
      </div>

      {sailing && <SettingSail count={ticked.length} />}
    </div>
  );
}

const markLabels = { added: "Added in chat", updated: "Updated in chat" } as const;

function IdeaCard({ campaign, index, mark, off, removedInChat, busy, onToggle }: {
  campaign: CampaignPreview; index: number; mark?: "added" | "updated"; off?: boolean; removedInChat?: boolean; busy: boolean;
  onToggle: () => void;
}) {
  const word = campaignWord(campaign.name, campaign.description);
  const tone = campaignWordTone(word) ?? campaignLook(index).tone;
  const team = teamOf(campaign);
  const tag = removedInChat ? "Removed in chat" : !off && mark && markLabels[mark];
  return (
    <li className="flow-idea" data-tint={tone} data-off={off || undefined} data-removed={removedInChat || undefined}>
      <div className="flow-idea-band">
        <HarborWord word={word} tone={tone} />
        {tag && <span className="flow-idea-mark"><MessageSquare size={12} strokeWidth={2.6} aria-hidden="true" />{tag}</span>}
        <button type="button" role="checkbox" className="flow-idea-tick" aria-checked={!off} disabled={busy}
          aria-label={removedInChat ? `Bring ${campaign.name} back into the plan` : `Draft ${campaign.name}`}
          title={busy ? "Wait for the team lead to finish revising the plan" : removedInChat ? "Bring it back" : undefined} onClick={onToggle}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>
        </button>
      </div>
      <div className="flow-idea-body">
        <h2>{campaign.name}</h2>
        {campaign.description && <p>{campaign.description}</p>}
        {campaign.notice && <p className="flow-idea-notice"><Info size={14} strokeWidth={2.4} aria-hidden="true" />{campaign.notice}</p>}
        {campaign.tools.length > 0 && (
          <section>
            <h3>Channels</h3>
            <ul className="flow-idea-tools">
              {campaign.tools.map((tool) => (
                <li key={tool} title={tool} data-channel={tool.toLowerCase().replace(/[^a-z]/g, "")}>
                  <ChannelMark name={tool} size={13} /><span className="sr-only">{tool}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {team.length > 0 && (
          <section>
            <h3>Agents</h3>
            <AgentTeam team={campaign.team} size={28} label={`Agents: ${team.join(", ")}`} />
          </section>
        )}
      </div>
    </li>
  );
}

/** A campaign the user asked for, shown while oma-agent drafts it into the plan. */
function DraftCard({ title }: { title: string }) {
  return (
    <li className="flow-idea ds-card-in" data-tint="lemon">
      <div className="flow-idea-band">
        <HarborWord word={campaignWord(title)} tone="lemon" />
        <span className="flow-idea-mark">Yours</span>
      </div>
      <div className="flow-idea-body">
        <h2>{title}</h2>
        <p>From your note. You can edit the plan from Campaigns after setup.</p>
        <span role="status" className="flow-idea-drafting">
          <span className="flow-spinner" aria-hidden="true" />oma-agent is drafting this campaign
        </span>
      </div>
    </li>
  );
}
