/**
 * Connect a campaign's tools before it starts. Each tool is a card: connect it through Composio, run it on your own
 * server, or keep the External MCP it already uses. A tool the campaign shouldn't use is removed from it; every tool
 * that stays is needed, and Start opens once they are all connected. A campaign that lists on badge directories also
 * asks once how badges go; choosing GitHub adds it to the tools.
 */

"use client";

import { useActionState, useCallback, useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check } from "lucide-react";

import type { changeCampaignRunAction, composioSignInAction, saveBadgeChoiceAction, saveCampaignIntegrationConnectionAction, updateCampaignToolAction } from "@/app/actions/workspace";
import { AppLoginCard, type UpdateAppLogin } from "@/components/app-login";
import { BadgeChoiceCard } from "@/components/badge-choice";
import { ComposioWalletNote } from "@/components/composio-wallet-note";
import { Cushion, objects, type HarborTone } from "@/components/design-system";
import { ToolAccountPicker, useToolAccount } from "@/components/tool-account";
import { ToolLogo } from "@/components/tool-logo";
import { anotherAccount, choosesAccount, localAppPreview, needsAppLogin, reuseChoices, signInFallback, spendsOwnWallet, toolConnected, toolStep, toolVia, toolWay, type ToolWay } from "@/lib/campaign-tools-view";
import { openComposioSignIn } from "@/lib/open-composio-sign-in";
import { readToolsLaterCookie, toolsLaterCookieValue } from "@/lib/tools-later";
import { useCampaignTools } from "@/lib/use-campaign-tools";
import type { BadgeHandling, CampaignAppLogin, CampaignConfigurationResult, CampaignMode, CampaignToolConnections, IntegrationBinding, ToolIntegration } from "@/lib/server/agent-workspace";
import { SectionSkeleton } from "@/components/skeleton-parts";

type Save = typeof saveCampaignIntegrationConnectionAction;
type SignIn = typeof composioSignInAction;
type Remove = typeof updateCampaignToolAction;
type StartRun = typeof changeCampaignRunAction;
export type ConnectCampaign = { id: string; name: string; revision?: string; installed: boolean; running: boolean };

/** Each card's ring, in turn. */
const tones: HarborTone[] = ["peach", "lilac", "sky", "mint", "lemon"];

export function CampaignConnect({ campaign, initial, appLogin, badges, saveBadges, save, signIn, remove, startRun, updateAppLogin }: {
  campaign: ConnectCampaign;
  initial?: CampaignToolConnections;
  /** The product the campaign signs in to, when it opens one. */
  appLogin?: CampaignAppLogin;
  /** A campaign that lists on badge directories: its mode, and the owner's badge choice once made. */
  badges?: { mode: CampaignMode; chosen: BadgeHandling | null };
  saveBadges?: typeof saveBadgeChoiceAction;
  save: Save;
  /** Asks OMA for a tool's Composio sign-in link. */
  signIn: SignIn;
  remove: Remove;
  startRun: StartRun;
  updateAppLogin: UpdateAppLogin;
}) {
  const router = useRouter();
  // The page checked on the server, so the first check here is when the person comes back or asks.
  const { status, refresh, expectSignIn } = useCampaignTools(campaign.id, initial,
    "Couldn’t check the tools. Check that oma-agent is running, then try again.");

  const { data } = status;
  const rows = data?.integrations ?? [];
  const connected = data ? rows.filter((row) => toolConnected(row, data)) : [];
  const signsIn = appLogin && !needsAppLogin(appLogin);
  const total = rows.length + (appLogin ? 1 : 0) + (badges ? 1 : 0);
  const done = connected.length + (signsIn ? 1 : 0) + (badges?.chosen ? 1 : 0);
  // A choice adds GitHub to the tools (OMA adds the badges), so the list is read again once it is saved.
  const badgesSaved = useCallback(() => { void refresh(true); router.refresh(); }, [refresh, router]);
  const ready = Boolean(data) && done === total;

  // Remember the choice, so opening this campaign goes straight to it. It can't start until its tools are connected or
  // removed; its Overview lists what's missing and its Setup tab connects it.
  function setUpLater() {
    document.cookie = toolsLaterCookieValue(readToolsLaterCookie(document.cookie), campaign.id);
    router.push(`/campaigns/${campaign.id}`);
  }
  const revision = data?.revision ?? campaign.revision;

  return (
    <div className="cnx-page">
      <header className="cnx-top"><Link href="/campaigns">Back to campaigns</Link></header>
      <main className="cnx-main">
        <div className="cnx-title">
          <span className="cnx-object" aria-hidden="true">
            {/* A decorative object from public/; next/image would add nothing here. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ds-bob" src={objects.connect.src ?? undefined} alt="" />
            <span className="cnx-object-shadow" />
          </span>
          <span className="cnx-campaign">{campaign.name}</span>
          <h1>Connect these to start</h1>
        </div>

        {!data && status.loading && <SectionSkeleton label="Checking the campaign’s tools…" shape="cards" count={3} />}
        {status.error && (
          <p className="cnx-problem" role="alert">{status.error}
            <button type="button" className="ds-quiet-link" onClick={() => void refresh(true)}>Try again</button></p>
        )}

        {total > 0 && data && (
          <section className="cnx-group" aria-labelledby="cnx-needed">
            <h2 id="cnx-needed">Needed to start</h2>
            <div className="cnx-cards">
              {rows.map((row, index) => (
                <ConnectCard key={row.id} row={row} status={data} tone={tones[index % tones.length]} campaignId={campaign.id}
                  revision={revision} busy={status.loading} save={save} signIn={signIn} remove={remove} refresh={refresh}
                  expectSignIn={expectSignIn} />
              ))}
              {appLogin && <AppLoginCard campaignId={campaign.id} login={appLogin} update={updateAppLogin} />}
              {badges && saveBadges && <BadgeChoiceCard campaignId={campaign.id} revision={revision} mode={badges.mode}
                chosen={badges.chosen} save={saveBadges} onSaved={badgesSaved} />}
            </div>
          </section>
        )}

        {data && (
          <>
            <div className="cnx-pebbles" role="status">
              {rows.map((row) => <span key={row.id} className="cnx-pebble" data-on={toolConnected(row, data) || undefined} aria-hidden="true" />)}
              {appLogin && <span className="cnx-pebble" data-on={signsIn || undefined} aria-hidden="true" />}
              {badges && <span className="cnx-pebble" data-on={badges.chosen ? true : undefined} aria-hidden="true" />}
              <span>{ready ? "All set" : appLogin || badges ? `${done} of ${total} ready` : `${done} of ${total} connected`}</span>
            </div>
            {ready ? <StartControl campaign={campaign} revision={revision} startRun={startRun}
              onStarted={() => router.push(`/campaigns/${campaign.id}`)} />
              : <span className="cnx-start-idle" aria-disabled="true">{startLabel(campaign)}</span>}
          </>
        )}
        {!ready && (data || status.error) && (
          <button type="button" className="cnx-later" onClick={setUpLater}>Set up later</button>
        )}
      </main>
    </div>
  );
}

function startLabel({ installed, running }: ConnectCampaign) {
  return running ? "Open campaign" : installed ? "Resume campaign" : "Start campaign";
}

function StartControl({ campaign, revision, startRun, onStarted }: {
  campaign: ConnectCampaign; revision?: string; startRun: StartRun; onStarted: () => void;
}) {
  const [result, action, pending] = useActionState<CampaignConfigurationResult, FormData>(startRun.bind(null, campaign.id), {});
  const started = Boolean(result.configuration) && !result.error;
  useEffect(() => { if (started) onStarted(); }, [started, onStarted]);
  if (campaign.running || !revision) {
    return (
      <Cushion asChild tone="navy" className="cnx-start ds-pop">
        <Link href={`/campaigns/${campaign.id}`}>Open campaign<ArrowRight size={17} strokeWidth={2.6} aria-hidden="true" /></Link>
      </Cushion>
    );
  }
  return (
    <form action={action} className="cnx-start-form">
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="state" value="resumed" />
      <Cushion tone="navy" className="cnx-start ds-pop" disabled={pending || started}>
        {pending || started ? "Starting…" : startLabel(campaign)}<ArrowRight size={17} strokeWidth={2.6} aria-hidden="true" />
      </Cushion>
      {result.error && !pending && <p className="cnx-problem" role="alert">{result.error}</p>}
    </form>
  );
}

function ConnectCard({ row, status, tone, campaignId, revision, busy, save, signIn, remove, refresh, expectSignIn }: {
  row: ToolIntegration; status: CampaignToolConnections; tone: HarborTone; campaignId: string; revision?: string;
  busy: boolean; save: Save; signIn: SignIn; remove: Remove; refresh: (fresh?: boolean) => Promise<void>; expectSignIn: () => void;
}) {
  const local = localAppPreview(row);
  const canSelf = row.local && local.state !== "unsupported";
  const canConnect = Boolean(row.composio);
  const [way, setWay] = useState<ToolWay>(toolWay(row));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState<string>();
  const done = toolConnected(row, status);
  const name = row.name;

  // A tool the campaign shouldn't use leaves it, so it no longer stands between the campaign and Start.
  async function removeTool() {
    if (!revision || saving) return;
    if (!window.confirm(`Remove ${name} from this campaign? The agents won’t use it, and you can add it again from Setup.`)) return;
    setSaving(true);
    setRemoving(true);
    setError(undefined);
    try {
      const result = await remove(campaignId, row.id, "remove", revision);
      if (result.staged) await refresh();
      else setError(result.error ?? `Couldn’t remove ${name}. Try again.`);
    } catch {
      setError(`Couldn’t remove ${name}. Try again.`);
    } finally {
      setSaving(false);
      setRemoving(false);
    }
  }

  async function choose(binding: IntegrationBinding) {
    if (!revision || saving) return false;
    setSaving(true);
    setError(undefined);
    try {
      const result = await save(campaignId, row.id, binding, revision);
      if (!result.staged) {
        setError(result.error ?? "Couldn’t save the connection. Try again.");
        return false;
      }
      await refresh();
      return true;
    } catch {
      setError("Couldn’t save the connection. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  const { chosen, choose: chooseAccount } = useToolAccount(row, choose);
  const step = done ? undefined : toolStep(row, status, campaignId, way);
  // The same tool connected in another campaign or by OMA: reuse it, or connect another account the card's own way.
  const choices = done ? [] : reuseChoices(status, row.id, row.binding);
  const another = anotherAccount(step, choices);
  function act() {
    if (!step) return;
    if (step.check) return void refresh();
    // Choosing Composio first means it's used as soon as the account is signed in.
    if (step.binding) void choose(step.binding);
    if (step.composio) {
      // Opens its tab inside this click, before any wait, so no pop-up blocker stops it.
      void openComposioSignIn(() => signIn(campaignId, row.id), status.hostKeys).then((result) => {
        if (result.signedIn) void refresh(true);
        else if (!result.url) setError(signInFallback(result, name, status.hostKeys));
      });
      expectSignIn();
      setSignedOut(true);
    }
  }
  const via = done ? toolVia(row, status) : "";

  return (
    <article className="cnx-card" data-on={done || undefined}>
      <span className="cnx-tile">
        <span className="cnx-ring" data-tint={tone}><span className="cnx-ball"><ToolLogo row={row} letterClass="cnx-letter" /></span></span>
        {done && <span className="cnx-tick ds-pop" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>}
      </span>
      <strong className="cnx-name">{name}</strong>
      {!done && canConnect && canSelf && (
        <div className="cnx-ways" role="radiogroup" aria-label={`How to connect ${name}`}>
          {([["connect", "Connect"], ["self", "Self-host"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={way === id} data-on={way === id || undefined}
              onClick={() => { setWay(id); setError(undefined); }}>{label}</button>
          ))}
        </div>
      )}
      {!(done && choosesAccount(row)) && <p className="cnx-caption">{done ? via : choices.length ? choices[0].note : step?.note}</p>}
      <ToolAccountPicker row={row} chosen={chosen} disabled={saving || busy || !revision} onChoose={chooseAccount} />
      {way === "connect" && spendsOwnWallet(row, status) && !choices.length && <ComposioWalletNote name={name} className="cnx-wallet" />}
      {done ? (
        <span className="cnx-done ds-cushion" data-tone="white"><Check size={14} strokeWidth={3} aria-hidden="true" />Connected</span>
      ) : choices.length ? <>
        {choices.map((choice) => (
          <Cushion key={choice.label} type="button" tone="navy" className="cnx-go" disabled={saving || busy || !revision}
            onClick={() => void choose(choice.binding)} title={choice.label}>
            {saving && !removing ? <span className="ds-ring" style={{ "--ring-size": "16px" } as CSSProperties} aria-hidden="true" /> : choice.label}
          </Cushion>
        ))}
        {another && (another.href
          ? <Link className="cnx-again" href={another.href} title={another.label}>Connect another account</Link>
          : <button type="button" className="cnx-again" disabled={saving || busy || !revision} title={another.label}
            onClick={act}>Connect another account</button>)}
      </> : step?.unavailable ? null : step?.href ? (
        <Cushion asChild tone="navy" className="cnx-go"><Link href={step.href}>{step.label}</Link></Cushion>
      ) : (
        <Cushion type="button" tone="navy" className="cnx-go" disabled={saving || busy || !revision} onClick={act}>
          {saving && !removing ? <span className="ds-ring" style={{ "--ring-size": "16px" } as CSSProperties} aria-hidden="true" /> : step?.label}
        </Cushion>
      )}
      {!done && signedOut && way === "connect" && (
        <button type="button" className="cnx-again" disabled={busy} onClick={() => void refresh(true)}>
          {busy ? "Checking…" : "I’ve signed in · Check again"}
        </button>
      )}
      <button type="button" className="cnx-remove" disabled={saving || busy || !revision} onClick={() => void removeTool()}>
        {removing ? "Removing…" : "Remove from campaign"}
      </button>
      {error && <p className="cnx-card-problem" role="alert">{error}</p>}
    </article>
  );
}
