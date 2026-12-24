/**
 * Settings → Agents: three tiles saying what each agent runs on now (default, maintenance, browser), then one card with
 * a menu of four panels: Model, Composio tools, Agent browser and Time zone. Model and Composio save together as one
 * form; the browser and the time zone save on their own. When the hosting service supplies the keys, only those two show.
 */

"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check } from "lucide-react";

import { reasoningOptions, type AgentModelForm } from "@/components/agent-model-form";
import { useCamofox, type CamofoxState } from "@/components/camofox-settings";
import { ClaudeSubscriptionGuide } from "@/components/claude-subscription";
import { agents, type Art } from "@/components/design-system";
import { acceptsClaudeToken, keyFieldLabel, ModelPicker } from "@/components/model-picker";
import { TimeZoneSettings } from "@/components/time-zone-settings";
import { CAMOFOX_MANAGEMENT_GUIDANCE } from "@/lib/apps";
import { composioDashboard, defaultComposioUrl } from "@/lib/campaign-tools-view";
import { catalogRowFor, type Speed } from "@/lib/model-catalog";

const panels = [
  { id: "model", label: "Model" },
  { id: "composio", label: "Composio tools" },
  { id: "browser", label: "Agent browser" },
  { id: "time-zone", label: "Time zone" },
] as const;
type Panel = (typeof panels)[number]["id"];

/** Each speed as an option card: its name and what it costs. */
const speedCards: Record<Speed, [string, string]> = {
  "": ["Standard", "The usual speed and price"],
  fast: ["Fast", "Always fast. Costs more"],
  ultrafast: ["Ultrafast", "Fastest. Costs the most"],
  auto: ["Auto", "Fast for a minute after each message"],
  cold: ["Cold start", "Fast for the first message only"],
};

/** One labelled control; a wide one takes the whole row. A hint renders as `${id}-hint`. */
function Field({ id, label, hint, wide = false, children }: {
  id: string; label: string; hint?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className="agt-field" data-wide={wide || undefined}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small id={id + "-hint"}>{hint}</small>}
    </div>
  );
}

function Tile({ label, on, value, detail, face }: { label: string; on: boolean; value: string; detail: string; face: Art }) {
  return (
    <div className="agt-tile">
      <div>
        <span><i data-on={on || undefined} aria-hidden="true" />{label}</span>
        <strong title={value}>{value}</strong>
        <small>{detail}</small>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- a small mascot from the design system */}
      {face.src && <span className="agt-face" aria-hidden="true"><img src={face.src} alt="" /></span>}
    </div>
  );
}

function PanelHead({ id, title, lead, children }: { id: string; title: string; lead: string; children?: ReactNode }) {
  return (
    <div className="agt-panel-head">
      <div>
        <h2 id={id}>{title}</h2>
        <p>{lead}</p>
      </div>
      {children}
    </div>
  );
}

function Tick({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d="M3.75 10.5L6.375 13.125L14.25 4.875" stroke="#2F7A45" strokeWidth="1.125" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function Lock({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M11 6C11 8.76 8.76 11 6 11C3.235 11 1 8.76 1 6C1 3.235 3.235 1 6 1C8.76 1 11 3.235 11 6Z" stroke="#6B7680" strokeWidth="0.75" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M6 6.5C6.55 6.5 7 6.05 7 5.5C7 4.945 6.55 4.5 6 4.5C5.445 4.5 5 4.945 5 5.5C5 6.05 5.445 6.5 6 6.5ZM6 6.5V8" stroke="#6B7680" strokeWidth="0.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

function effortLabel(value: string) {
  const label = reasoningOptions.find(([option]) => option === value)?.[1];
  return !value || !label ? "Default effort" : `${label} effort`;
}

function browserDetail(camofox: CamofoxState) {
  const { status, statusError, unavailable } = camofox;
  if (unavailable) return "Managed on the host";
  if (statusError) return "Couldn’t check";
  if (!status) return "Checking…";
  if (!status.enabled) return "Switched off";
  return status.healthy ? "On and ready" : status.running ? "On · not ready yet" : "On · stopped";
}

export function AgentSettings({ form, maintenance, hostKeys = false }: { form: AgentModelForm; maintenance: boolean | null; hostKeys?: boolean }) {
  const shownPanels = hostKeys ? panels.filter(({ id }) => id !== "model" && id !== "composio") : panels;
  const { result, action, pending, refreshing, camofoxBusy, setCamofoxBusy, reloadModels, current, selection, setSelection,
    modelCatalog: { catalog, failed, reload, refreshing: refreshingModels }, takesKey, providerName, reasoningEffort,
    setReasoningEffort, setSpeed, speedOptions, shownSpeed, composioUrl, setComposioUrl, composioKeyRequired } = form;
  const [panel, setPanel] = useState<Panel>(shownPanels[0].id);
  const [claudeOpen, setClaudeOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const camofox = useCamofox({ blocked: pending || refreshing, onBusy: setCamofoxBusy, onSettled: reloadModels });
  const claude = acceptsClaudeToken(catalog ? catalogRowFor(catalog, selection) : undefined, selection.baseUrl);
  const name = (provider: string) => providerName(provider) ?? provider;

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = shownPanels.findIndex((item) => item.id === panel);
    const next = shownPanels[(index + step + shownPanels.length) % shownPanels.length].id;
    setPanel(next);
    menu.current?.querySelector<HTMLButtonElement>(`[data-panel-tab="${next}"]`)?.focus();
  }

  const saveBar = (note: string) => (
    <div className="agt-foot">
      {result.error ? <p className="agt-problem" role="alert">{result.error}</p>
        : result.models && !pending ? <p className="agt-saved" role="status"><Check size={15} strokeWidth={3} aria-hidden="true" />Saved to both agents</p>
        : <p>{note}</p>}
      <button type="submit" className="agt-primary" disabled={pending || camofoxBusy || refreshing}>
        {pending ? "Syncing both agents…" : "Save changes"}
      </button>
    </div>
  );

  const { status, plan, operationId } = camofox;
  const switchable = Boolean(status) && !plan && !operationId;
  return (
    <div className="agt">
      <div className="agt-tiles" role="group" aria-label="Your agents now">
        <Tile label="Default" on={Boolean(current.default.modelId)} face={agents.ball}
          value={hostKeys ? "Ready" : current.default.modelId || "No model yet"}
          detail={hostKeys ? "AI included" : current.default.provider ? `${name(current.default.provider)} · ${effortLabel(current.default.reasoningEffort)}` : "Not set up"} />
        <Tile label="Maintenance" on={maintenance === true && Boolean(current.maintenance.modelId)} face={agents.clover}
          value={hostKeys ? maintenance === null ? "Ready" : maintenance ? "Switched on" : "Switched off" : current.maintenance.modelId || "No model yet"}
          detail={hostKeys ? "AI included" : [current.maintenance.provider && name(current.maintenance.provider),
            maintenance === null ? "" : maintenance ? "Switched on" : "Switched off"].filter(Boolean).join(" · ") || "Not set up"} />
        <Tile label="Browser" on={Boolean(status?.enabled && status.healthy)} face={agents.puff} value="Camofox" detail={browserDetail(camofox)} />
      </div>

      <div className="agt-card">
        <div className="agt-menu" role="tablist" aria-orientation="vertical" aria-label="Agent settings" ref={menu} onKeyDown={moveFocus}>
          {shownPanels.map((item) => (
            <button key={item.id} type="button" role="tab" id={`agt-tab-${item.id}`} data-panel-tab={item.id}
              aria-selected={panel === item.id} aria-controls={`agt-panel-${item.id}-body`} tabIndex={panel === item.id ? 0 : -1}
              onClick={() => setPanel(item.id)}>{item.label}</button>
          ))}
        </div>

        {!hostKeys && <form action={action} className="agt-form" aria-label="Model and Composio"
          onInvalidCapture={(event) => {
            // A required field on the other panel blocks the save: show that panel, then point at the field.
            const owner = (event.target as HTMLElement).closest<HTMLElement>("[data-panel]")?.dataset.panel as Panel | undefined;
            if (owner && owner !== panel) {
              setPanel(owner);
              const field = event.target as HTMLInputElement;
              window.setTimeout(() => field.reportValidity(), 0);
            }
          }}>
          <input type="hidden" name="revision" value={current.revision} />
          <section className="agt-panel" role="tabpanel" id="agt-panel-model-body" data-panel="model" aria-labelledby="agt-tab-model"
            hidden={panel !== "model"}>
            <PanelHead id="agt-panel-model" title="Model" lead="Every agent on your crew thinks with this." />
            <fieldset className="agt-cols" disabled={pending}>
              <legend className="sr-only">Provider, model and thinking effort</legend>
              <ModelPicker idPrefix="standalone" catalog={catalog} failed={failed} reload={reload} refreshing={refreshingModels}
                value={selection} onChange={setSelection} Field={Field} modelLabel="Model" claudeGuide={false} />
              <Field id="standalone-reasoning" label="Thinking effort">
                <select className="agt-input" id="standalone-reasoning" name="reasoningEffort"
                  value={reasoningEffort} onChange={(event) => setReasoningEffort(event.target.value)}>
                  {reasoningOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
            </fieldset>
            <fieldset className="agt-speed" disabled={pending || speedOptions.length < 2} aria-describedby="standalone-speed-hint">
              <legend>Speed</legend>
              <div>
                {speedOptions.map((value) => (
                  <label key={value} className="agt-option" data-selected={shownSpeed === value || undefined}>
                    <input type="radio" name="speed" value={value} checked={shownSpeed === value} onChange={() => setSpeed(value)} />
                    <b>{speedCards[value][0]}</b>
                    <span>{speedCards[value][1]}</span>
                  </label>
                ))}
              </div>
              <small id="standalone-speed-hint" className={speedOptions.length > 1 ? "sr-only" : undefined}>
                {speedOptions.length > 1 ? "Faster speeds cost more per token." : "This model runs at Standard speed only."}
              </small>
            </fieldset>
            {/* A disabled radio isn't submitted; send Standard explicitly. */}
            {speedOptions.length < 2 && <input type="hidden" name="speed" value="" />}
            {takesKey ? (
              <fieldset className="agt-plain" disabled={pending}>
                <Field id="standalone-model-key" label={keyFieldLabel(catalog, selection, "API key")} hint="Saved. Leave blank to keep it.">
                  <input className="agt-input" id="standalone-model-key" name="modelKey" type="password" autoComplete="new-password"
                    maxLength={4096} aria-describedby="standalone-model-key-hint" placeholder="••••••••••••" />
                </Field>
              </fieldset>
            ) : <input type="hidden" name="modelKey" value="" />}
            {claude && <div className="agt-callout">
              <div>
                <strong>Already pay for Claude?</strong>
                <span>Use your Pro or Max plan instead of an API key. It needs extra usage credits.</span>
              </div>
              <button type="button" className="agt-soft agt-white" aria-expanded={claudeOpen} aria-controls="standalone-claude"
                onClick={() => setClaudeOpen((open) => !open)}>{claudeOpen ? "Hide steps" : "Set it up"}</button>
            </div>}
            {claude && claudeOpen && <ClaudeSubscriptionGuide id="standalone-claude" keyField="above" intro={false} />}
            {saveBar("Changes apply to every agent.")}
          </section>

          <section className="agt-panel" role="tabpanel" id="agt-panel-composio-body" data-panel="composio" aria-labelledby="agt-tab-composio"
            hidden={panel !== "composio"}>
            <PanelHead id="agt-panel-composio" title="Composio tools" lead="Lets your agents work in apps like Gmail and Notion." />
            <fieldset className="agt-two" disabled={pending}>
              <legend className="sr-only">Composio</legend>
              <Field id="composio-key" label="Composio API key">
                <input className="agt-input" id="composio-key" name="composioKey" type="password" autoComplete="new-password"
                  placeholder={current.hasComposioKey ? "••••••••" : "ck_…"}
                  maxLength={4096} required={composioKeyRequired} aria-describedby="composio-note" />
              </Field>
              <Field id="composio-url" label="MCP endpoint">
                <input className="agt-input" id="composio-url" name="composioUrl" type="url" value={composioUrl}
                  onChange={(event) => setComposioUrl(event.target.value)} placeholder={defaultComposioUrl}
                  maxLength={2048} spellCheck={false} required />
              </Field>
            </fieldset>
            <div className="agt-note-box">
              <Lock size={20} />
              <p id="composio-note">
                {current.hasComposioKey ? "Your key is saved. Leave it blank to keep it." : "Paste your key from Composio. It starts with ck_ or ak_."}{" "}
                The endpoint is already filled in for Composio’s own router.{" "}
                <a href={composioDashboard} target="_blank" rel="noreferrer">Open Composio ↗</a>
              </p>
            </div>
            {saveBar("Changes apply to every agent.")}
          </section>
        </form>}

        <section className="agt-panel" role="tabpanel" id="agt-panel-browser-body" data-panel="browser" aria-labelledby="agt-tab-browser"
          hidden={panel !== "browser"}>
          <PanelHead id="agt-panel-browser" title="Agent browser" lead="Your crew uses Camofox to work on the web like a person would.">
            {status && <button type="button" role="switch" className="agt-switch" aria-checked={status.enabled}
              aria-label="Camofox, your agents’ browser" disabled={!switchable || camofox.pending || pending || refreshing}
              onClick={camofox.review} />}
          </PanelHead>
          <figure className="agt-browser">
            <div className="agt-window" aria-hidden="true">
              <div className="agt-window-bar">
                <i /><i /><i />
                <span><Lock size={12} />instagram.com</span>
              </div>
              <div className="agt-window-page">
                {/* eslint-disable-next-line @next/next/no-img-element -- a small mascot from the design system */}
                {agents.stone.src && <span className="agt-face" data-size="lg"><img src={agents.stone.src} alt="" /></span>}
                <div>
                  <strong>Publisher is posting your carousel</strong>
                  <span>Example of what you’ll see in Approvals</span>
                </div>
                <em>Live</em>
              </div>
            </div>
            <figcaption className="sr-only">An example: in Approvals you can watch the tab an agent is working in.</figcaption>
          </figure>
          <ul className="agt-ticks">
            <li><Tick size={18} /><strong>Signs in and publishes</strong><span>On sites that need a real browser</span></li>
            <li><Tick size={18} /><strong>Gets past most bot checks</strong><span>A plain browser is blocked more often</span></li>
            <li><Tick size={18} /><strong>Stays in view</strong><span>Watch the tab from Approvals</span></li>
          </ul>
          {camofox.unavailable ? <p className="agt-note" role="status">{CAMOFOX_MANAGEMENT_GUIDANCE}</p>
            : camofox.statusError ? <div className="agt-foot">
              <p className="agt-problem" role="alert">{camofox.statusError}</p>
              <button type="button" className="agt-soft" onClick={camofox.recheck}>Retry status</button>
            </div>
            : !status ? <p className="agt-note" role="status">Checking Camofox…</p>
            : <p className="sr-only" role="status">{camofox.state}</p>}
          {plan && <div className="agt-plan">
            <strong>{plan.enabled ? "Turn on Camofox?" : "Turn off Camofox?"}</strong>
            <ol>{plan.preview.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
            <div className="agt-foot">
              <p>Running agent work may be interrupted while services restart.</p>
              <button type="button" className="agt-soft" disabled={camofox.pending} onClick={camofox.cancel}>Cancel</button>
              <button type="button" className="agt-primary" disabled={camofox.pending || pending || refreshing} onClick={camofox.apply}>
                {camofox.pending ? "Confirming…" : "Confirm"}
              </button>
            </div>
          </div>}
          {camofox.progress && <p className="agt-saved" role="status">{camofox.progress}</p>}
          {camofox.failure && <p className="agt-problem" role="alert">{camofox.failure}</p>}
          {camofox.error && <div className="agt-foot">
            <p className="agt-problem" role="alert">{camofox.error}</p>
            {operationId && <button type="button" className="agt-soft" onClick={camofox.retryProgress}>Retry progress</button>}
          </div>}
        </section>

        <section className="agt-panel" role="tabpanel" id="agt-panel-time-zone-body" data-panel="time-zone" aria-labelledby="agt-tab-time-zone"
          hidden={panel !== "time-zone"}>
          <TimeZoneSettings />
        </section>
      </div>
    </div>
  );
}
