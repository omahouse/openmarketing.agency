"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, LoaderCircle } from "lucide-react";

import { HarborDialog, Cushion, logos } from "@/components/design-system";
import type { AppInventory, AppOperation, AppPlanRequest, LocalApp } from "@/lib/apps";
import { AppsApiError, appsClient, appsError, type AppPreview } from "@/lib/apps-client";
import { appCardActions, appState, usedBy, type AppsSelection } from "@/lib/apps-view";
import { appActionName, appActionTitle, appProgressTitle, type AppChoice, useAppOperation } from "@/lib/use-app-operation";
import { OperationProgress, RuntimeSetup } from "./apps-runtime";
import { AppBrandDialog } from "./app-brand";
import { AppConfigDialog } from "./app-config";
import { AppDomainsDialog } from "./app-domains";
import { InstallConfirm } from "./install-confirm";
import { SettingsPage } from "./settings-navigation";
import { SectionSkeleton } from "@/components/skeleton-parts";

function focusAppsHeading() {
  document.querySelector<HTMLHeadingElement>(".local-apps h1")?.focus();
}

export function AppsManager({ selection, usage }: {
  selection: AppsSelection;
  /** The campaigns that use each app, by app id; missing when the workspace couldn't be read. */
  usage?: Record<string, string[]>;
}) {
  const [inventory, setInventory] = useState<AppInventory>();
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string>();
  const [choice, setChoice] = useState<AppChoice>();
  const [domainApp, setDomainApp] = useState<LocalApp>();
  const domainsTrigger = useRef<HTMLButtonElement>(null);
  const [configApp, setConfigApp] = useState<LocalApp>();
  const [brandOpen, setBrandOpen] = useState(false);
  const brandTrigger = useRef<HTMLButtonElement | null>(null);
  const configTrigger = useRef<HTMLButtonElement>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setUnavailable(undefined);
    try {
      const next = await appsClient.inventory(signal);
      if (!signal?.aborted) setInventory(next);
    } catch (error) {
      if (!signal?.aborted) {
        setInventory(undefined);
        setUnavailable(appsError(error, "Couldn’t check local apps. Try again."));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);

  const { operation, tracking, pollError, brand, accept, dismiss, retry } = useAppOperation(() => void load());

  function accepted(current: AppOperation, selectedAction: AppChoice) {
    setChoice(undefined);
    accept(current, selectedAction);
  }

  const installed = inventory?.apps.filter((app) => app.deployment && app.app_id !== "traefik") ?? [];
  const router = inventory?.apps.find((app) => app.app_id === "traefik")?.deployment;
  const routerState = appState(router?.state ?? "unknown");
  const names = new Map(inventory?.apps.map((app) => [app.app_id, app.name] as const));
  names.set("traefik", "Traefik");
  const catalog = inventory?.apps.filter((app) => app.installable) ?? [];
  const selected = inventory?.apps.find((app) => app.app_id === selection.appId);
  const busy = loading || !!tracking || !!choice || !!domainApp;
  const setupInProgress = operation?.choice.action === "init" && Boolean(tracking);
  const choose = (next: AppChoice) => setChoice(next);
  const used = (app: LocalApp) => usage && (usage[app.app_id] ?? []);
  // An install the host is still running shows as a row under On your server rather than as a panel.
  const installing = operation?.choice.action === "install" && tracking && !pollError
    && (operation.receipt.status === "queued" || operation.receipt.status === "running") ? operation.choice.app : undefined;
  const more = catalog.filter((app) => !app.deployment && app.app_id !== installing?.app_id);
  // Apps a campaign uses that are not on the server yet.
  const needed = more.filter((app) => used(app)?.length);
  const waiting = [...new Set(needed.flatMap((app) => used(app) ?? []))];
  const onServer = installed.length > 0 || !!installing;
  const refresh = <button type="button" className="app-soft" disabled={busy} onClick={() => void load()}>Refresh</button>;
  const routing = <em className="app-tag" data-tone={routerState.tone} title={router ? `Traefik ${router.version}` : undefined}>App routing · {routerState.label}</em>;
  const catalogCard = (app: LocalApp) => {
    const highlighted = app.app_id === selection.appId && !app.deployment;
    const campaigns = used(app);
    return <article className="app-card" key={app.app_id} data-selected={highlighted || undefined}>
      <div className="app-card-top">
        <AppLogo app={app} />
        <div><strong>{app.name}</strong><span>Version {app.version}</span></div>
        {campaigns && campaigns.length > 0 && <em className="app-tag" data-tone="needed">Needed</em>}
      </div>
      <p className="app-card-desc">{app.description}</p>
      <div className="app-card-foot">
        <span>{!campaigns ? "" : campaigns.length ? `For ${campaignList.format(campaigns)}` : "Not used yet"}</span>
        <button type="button" className="app-soft" disabled={busy} data-highlight={highlighted && selection.intent === "install" || undefined}
          onClick={() => choose({ action: "install", app })}>Install</button>
      </div>
    </article>;
  };
  return (
    <SettingsPage current="apps" className="local-apps">
      {selection.backHref && <Link href={selection.backHref} className="app-back"><ArrowLeft size={16} aria-hidden="true" /> Back to the campaign’s setup</Link>}
      {selection.invalid && <p className="app-warn" role="status">Some details in the Apps link are invalid. You can still manage local apps here.</p>}
      {selection.backHref && <p className="app-note">Installing or starting an app here doesn’t connect it to your campaign. Go back to the campaign’s setup to connect it.</p>}
      {operation && !installing && <OperationProgress operation={operation.receipt} title={appProgressTitle(operation.choice, operation.receipt.status)} names={names}
        pollError={pollError} brand={brand} onRetry={retry} onDismiss={() => {
          dismiss();
          if (tracking) void load();
        }} />}
      {loading && !operation && !inventory && <SectionSkeleton label="Checking local apps…" shape="tiles" count={6} bare />}
      {unavailable && <section className="app-warn" data-tone="bad" role="alert"><strong>Local apps unavailable.</strong> {unavailable} {refresh}</section>}
      {inventory && !inventory.initialized && !setupInProgress && <RuntimeSetup busy={busy} onReview={() => choose({ action: "init" })} />}
      {inventory?.initialized && <>
        {selection.appId && (!selected || (!selected.deployment && !selected.installable)) &&
          <p className="app-warn" role="status">The requested app is not available in this host’s catalog.</p>}
        {selection.intent === "start" && selected && !selected.deployment &&
          <p className="app-warn" role="status">{selected.name} is not installed. Install it from the catalog before starting it.</p>}
        {needed.length > 0 && <section className="app-needed" aria-labelledby="apps-needed">
          <span className="app-stack" aria-hidden="true">{needed.slice(0, 3).map((app) => <AppLogo key={app.app_id} app={app} />)}</span>
          <div>
            <h2 id="apps-needed">{waiting.length === 1 ? `${waiting[0]} is waiting for ${needed.length === 1 ? "an app" : needed.length === 2 ? "two apps" : `${needed.length} apps`}`
              : `${waiting.length} campaigns are waiting for apps`}</h2>
            <p>Install {campaignList.format(needed.map((app) => app.name))}{needed.length > 1 ? ", one at a time" : ""}. Then connect them in the campaign.</p>
          </div>
          <button type="button" className="app-primary" disabled={busy} onClick={() => choose({ action: "install", app: needed[0] })}>
            {needed.length === 1 ? "Install it" : `Install ${needed[0].name}`}</button>
        </section>}
        {onServer && <section className="app-section" aria-labelledby="installed-apps">
          <div className="app-section-top">
            <div><h2 id="installed-apps">On your server</h2><p>Your agents can use these now.</p></div>
            {routing}
          </div>
          <ul className="app-rows">
            {installed.map((app) => {
              const deployment = app.deployment!;
              const state = appState(deployment.state);
              const highlighted = app.app_id === selection.appId;
              const actions = appCardActions(deployment.state).filter((action) => action !== "init");
              const campaigns = used(app);
              return <li className="app-row" key={deployment.deployment_id} data-selected={highlighted || undefined}>
                <div className="app-row-top">
                  <AppLogo app={app} />
                  <div><strong>{app.name}</strong><span>{campaigns ? usedBy(campaigns) : "On your server"} · Version {deployment.version}</span></div>
                  <em className="app-tag" data-tone={state.tone}>{state.label}</em>
                  {deployment.url && state.open && <a className="app-soft" href={deployment.url} target="_blank" rel="noopener noreferrer">Open</a>}
                </div>
                <div className="app-row-more">
                  <button type="button" className="app-quiet" disabled={busy} onClick={(event) => {
                    domainsTrigger.current = event.currentTarget;
                    setDomainApp(app);
                  }}>Domains</button>
                  {app.configurable && <button type="button" className="app-quiet" disabled={busy} onClick={(event) => {
                    configTrigger.current = event.currentTarget;
                    setConfigApp(app);
                  }}>Settings</button>}
                  {app.app_id === "wordpress" && deployment.state === "running" && <button type="button" className="app-quiet" disabled={busy} onClick={(event) => {
                    brandTrigger.current = event.currentTarget;
                    setBrandOpen(true);
                  }}>Brand design</button>}
                  {actions.map((action) => <button key={action} type="button" className="app-quiet"
                    data-tone={action === "remove" ? "danger" : highlighted && selection.intent === action ? "link" : undefined}
                    disabled={busy} onClick={() => choose({ action, app })}>{appActionName[action]}</button>)}
                </div>
              </li>;
            })}
            {installing && operation && !installed.some((app) => app.app_id === installing.app_id) && <li className="app-row" aria-live="polite">
              <div className="app-row-top">
                <AppLogo app={installing} />
                <div><strong>{installing.name}</strong><span>{operation.receipt.status === "queued" ? "Waiting for the server to start. " : "Setting it up. "}You can leave this page.</span></div>
                <em className="app-tag">Installing</em>
              </div>
              <div className="app-progress" role="progressbar" aria-label={`Installing ${installing.name}`}>
                <span style={{ width: `${installProgress(operation.receipt)}%` }} /></div>
            </li>}
          </ul>
        </section>}
        <section className="app-section" aria-labelledby="catalog-apps">
          <div className="app-section-top">
            <div><h2 id="catalog-apps">{onServer ? "More apps" : "All apps"}</h2>
              {!onServer && <p>They run on your own server. Agents use them to publish, send and track.</p>}</div>
            {!onServer && routing}
            {refresh}
          </div>
          {more.length === 0 ? <p className="app-note">{catalog.length ? "Every app in this host’s catalog is on your server." : "This host’s catalog has no installable apps."}</p>
            : <div className="app-grid" data-columns={onServer ? 2 : 3}>{more.map(catalogCard)}</div>}
        </section>
      </>}
      {choice?.action === "install" ? <InstallConfirm app={choice.app} onClose={() => setChoice(undefined)} restoreFocus={focusAppsHeading}
        onAccepted={(receipt) => accepted(receipt, choice)} />
        : choice && <AppReview choice={choice} onClose={() => setChoice(undefined)} onAccepted={accepted} />}
      {configApp && <AppConfigDialog app={configApp} onClose={() => setConfigApp(undefined)} restoreFocus={() => {
        const trigger = configTrigger.current;
        if (trigger?.isConnected && !trigger.disabled) trigger.focus();
        else focusAppsHeading();
      }} />}
      {brandOpen && <AppBrandDialog onClose={() => setBrandOpen(false)} restoreFocus={() => {
        const trigger = brandTrigger.current;
        if (trigger?.isConnected && !trigger.disabled) trigger.focus();
        else focusAppsHeading();
      }} />}
      {domainApp && <AppDomainsDialog app={domainApp} onClose={() => setDomainApp(undefined)} restoreFocus={() => {
        const trigger = domainsTrigger.current;
        if (trigger?.isConnected && !trigger.disabled) trigger.focus();
        else focusAppsHeading();
      }} />}
    </SettingsPage>
  );
}

const campaignList = new Intl.ListFormat("en", { type: "conjunction" });

/** How far an install has come, by the host steps finished so far. The host doesn't say how many there will be. */
function installProgress(operation: AppOperation) {
  const done = (operation.progress ?? []).filter((step) => step.status === "succeeded").length;
  return operation.status === "queued" ? 6 : Math.min(90, 18 + done * 14);
}

function AppLogo({ app }: { app: Pick<LocalApp, "app_id" | "name"> }) {
  const logo = logos[app.app_id]?.src;
  return <span className="app-icon" aria-hidden="true">
    {/* App logos are small images from the design system. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {logo ? <img src={logo} alt="" /> : <svg width="24" height="24" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="5" fill="none"
      stroke="#C9C2B7" strokeWidth="2" strokeDasharray="3 3" /></svg>}
  </span>;
}

function AppReview({ choice, onClose, onAccepted }: {
  choice: Exclude<AppChoice, { action: "install" }>; onClose: () => void;
  onAccepted: (operation: AppOperation, choice: AppChoice) => void;
}) {
  const autoPreview = choice.action === "init";
  const [plan, setPlan] = useState<AppPreview>();
  const [pending, setPending] = useState(false);
  const [preparing, setPreparing] = useState(autoPreview);
  const [error, setError] = useState<{ text: string; campaigns?: { id: string; name: string }[] }>();
  const title = appActionTitle(choice);
  const deployment = choice.action !== "init" ? choice.app.deployment : undefined;

  useEffect(() => {
    if (!autoPreview) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const next = await appsClient.preview({ action: "init" }, controller.signal);
        if (!controller.signal.aborted) setPlan(next);
      } catch (err) {
        if (!controller.signal.aborted) setError({ text: appsError(err, "Couldn’t load the host plan. Try again.") });
      } finally {
        if (!controller.signal.aborted) setPreparing(false);
      }
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [autoPreview, choice]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || preparing) return;
    setPending(true);
    setError(undefined);
    try {
      if (plan) {
        onAccepted(await appsClient.execute(plan.plan_id), choice);
        return;
      }
      let request: AppPlanRequest;
      if (choice.action === "init") request = { action: "init" };
      else {
        if (!deployment) return;
        request = { action: choice.action, app_id: choice.app.app_id, deployment_id: deployment.deployment_id };
      }
      setPlan(await appsClient.preview(request));
    } catch (err) {
      setError({ text: appsError(err, plan ? "Couldn’t confirm this change. Retrying the same confirmation won’t queue it twice." : "Couldn’t preview this change. Try again."),
        campaigns: err instanceof AppsApiError ? err.campaigns : undefined });
    } finally {
      setPending(false);
    }
  }

  return <HarborDialog title={title} busy={pending} onClose={onClose}
    onCloseAutoFocus={(event) => { event.preventDefault(); focusAppsHeading(); }}
    description={choice.action === "remove" ? "The host will stop and remove this deployment without purging its data. Campaign connections must be switched or disconnected first."
      : choice.action === "init" ? "Review what OMA will configure on this host. Nothing changes until you start setup."
      : "Preview the host changes, then confirm to apply them."}>
    <form onSubmit={submit} className="ds-group">
      {preparing && <p className="ds-note apps-loading" role="status"><LoaderCircle size={16} aria-hidden="true" className="local-apps-spin" /> Getting the plan from the host…</p>}
      {plan && <div className="ds-box" role="status"><h3 className="ds-group-title">What will change</h3>
        {plan.steps.length ? <ol className="ds-list">{plan.steps.map((step, index) => <li key={index}>{step}</li>)}</ol> : <p className="ds-note">The host has no additional steps to show.</p>}
        {choice.action === "remove" && <p className="ds-note">No campaign connections were found. They will be checked again when you confirm.</p>}
      </div>}
      {error && <div className="ds-warn" data-tone="bad" role="alert"><p>{error.text}</p>{error.campaigns?.length ? <ul className="ds-list">
        {error.campaigns.map((campaign) => <li key={campaign.id}><Link href={`/campaigns/${campaign.id}?view=tools`}>{campaign.name}</Link></li>)}
      </ul> : null}</div>}
      <div className="ds-dialog-foot">
        <Cushion type="button" size="control" onClick={onClose} disabled={pending}>Cancel</Cushion>
        {!preparing && <Cushion type="submit" size="control" tone={plan && choice.action === "remove" ? "peach" : "navy"} disabled={pending}>
          {pending ? (plan ? "Starting…" : "Preparing preview…") : plan ? (choice.action === "init" ? "Start setup" : "Confirm") : autoPreview ? "Retry preview" : "Preview changes"}
        </Cushion>}
      </div>
    </form>
  </HarborDialog>;
}
