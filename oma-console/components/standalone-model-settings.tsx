/** Configures the shared model and the required Composio router for the built-in agents. */

"use client";

import type { ReactNode } from "react";
import type { StandaloneModels } from "@/lib/server/agent-workspace";

import { Check } from "lucide-react";
import { AgentSettings } from "@/components/agent-settings";
import { reasoningOptions, speedLabels, useAgentModelForm } from "@/components/agent-model-form";
import { CamofoxSettings } from "@/components/camofox-settings";
import { Cushion } from "@/components/design-system";
import { keyFieldLabel, ModelPicker } from "@/components/model-picker";
import { composioDashboard, defaultComposioUrl } from "@/lib/campaign-tools-view";
import type { Speed } from "@/lib/model-catalog";

import "./standalone-model-settings.css";

/** One labelled control. A hint renders as `${id}-hint`, which the control references. */
function Field({ id, label, hint, wide = false, children }: {
  id: string; label: string; hint?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className="ds-field" data-wide={wide || undefined}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <small id={id + "-hint"}>{hint}</small>}
    </div>
  );
}

/**
 * First-run setup asks for everything in one column of panels. Settings → Agents draws the same form as status tiles
 * and a card with a menu of panels (`AgentSettings`); `maintenance` is whether the host's Maintenance agent is on,
 * `hostKeys` whether the hosting service supplies the keys (Settings then asks for none).
 */
export function StandaloneModelSettings({ models, setup = false, maintenance = null, hostKeys = false }: {
  models: StandaloneModels; setup?: boolean; maintenance?: boolean | null; hostKeys?: boolean;
}) {
  const form = useAgentModelForm(models, setup);
  if (!setup) return <AgentSettings form={form} maintenance={maintenance} hostKeys={hostKeys} />;
  const { result, action, pending, refreshing, camofoxBusy, setCamofoxBusy, reloadModels, current, selection, setSelection,
    modelCatalog: { catalog, failed, reload, refreshing: refreshingModels }, takesKey, claudeKey, setClaudeKey, reasoningEffort, setReasoningEffort,
    setSpeed, speedOptions, shownSpeed, composioUrl, setComposioUrl, composioKeyRequired } = form;
  return (
    <form action={action} className="ds-group settings-agents" aria-label="Agent settings">
      <input type="hidden" name="revision" value={current.revision} />
      <fieldset className="ds-panel ds-section" disabled={pending}>
        <legend className="sr-only">Model</legend>
        <h3 aria-hidden="true">Model</h3>
        <p className="ds-lead">Agents use this provider, model and key.</p>
        <div className="ds-two">
          <ModelPicker idPrefix="standalone" catalog={catalog} failed={failed} reload={reload} refreshing={refreshingModels}
            value={selection} onChange={setSelection} Field={Field} claudeKey={claudeKey} onClaudeKey={setClaudeKey} />
        </div>
        <div className="ds-two">
          {takesKey && !claudeKey ? (
            <Field id="standalone-model-key" label={keyFieldLabel(catalog, selection, "Provider API key")}>
              <input className="ds-input" id="standalone-model-key" name="modelKey" type="password" autoComplete="new-password"
                maxLength={4096} required />
            </Field>
          ) : <input type="hidden" name="modelKey" value={claudeKey} />}
          <Field id="standalone-reasoning" label="Reasoning effort">
            <select className="ds-input" id="standalone-reasoning" name="reasoningEffort"
              value={reasoningEffort} onChange={(event) => setReasoningEffort(event.target.value)}>
              {reasoningOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field id="standalone-speed" label="Speed"
            hint={speedOptions.length > 1 ? "Faster speeds cost more per token." : "This model runs at Standard speed only."}>
            <select className="ds-input" id="standalone-speed" name="speed" aria-describedby="standalone-speed-hint"
              value={shownSpeed} onChange={(event) => setSpeed(event.target.value as Speed)} disabled={speedOptions.length < 2}>
              {speedOptions.map((value) => <option key={value} value={value}>{speedLabels[value]}</option>)}
            </select>
            {/* A disabled select isn't submitted; send Standard explicitly. */}
            {speedOptions.length < 2 && <input type="hidden" name="speed" value="" />}
          </Field>
        </div>
      </fieldset>
      <fieldset className="ds-panel ds-section" disabled={pending}>
        <legend className="sr-only">Composio tools</legend>
        <h3 aria-hidden="true">Composio tools</h3>
        <p className="ds-lead">
          Your agents reach Gmail, Notion, Instagram and your other apps through Composio. Paste your Composio API key;
          the MCP endpoint is already filled in.{" "}
          <a className="ds-quiet" data-tone="link" href={composioDashboard} target="_blank" rel="noreferrer">Open Composio</a>
        </p>
        <div className="ds-two">
          <Field id="composio-key" label="Composio API key"
            hint={current.hasComposioKey ? "Saved. Leave blank to keep it." : "Starts with ck_ or ak_."}>
            <input className="ds-input" id="composio-key" name="composioKey" type="password" autoComplete="new-password"
              placeholder={current.hasComposioKey ? "••••••••" : "ck_…"}
              maxLength={4096} required={composioKeyRequired} aria-describedby="composio-key-hint" />
          </Field>
          <Field id="composio-url" label="MCP endpoint">
            <input className="ds-input" id="composio-url" name="composioUrl" type="url" value={composioUrl}
              onChange={(event) => setComposioUrl(event.target.value)} placeholder={defaultComposioUrl}
              maxLength={2048} spellCheck={false} required />
          </Field>
        </div>
      </fieldset>
      <CamofoxSettings blocked={pending || refreshing} onBusy={setCamofoxBusy} onSettled={reloadModels} />
      <div className="ds-savebar">
        {!result.error && <p className="ds-note setup-later">You can change these later in Settings.</p>}
        {result.error && <p className="ds-problem" role="alert">{result.error}</p>}
        {result.models && !result.error && !pending && <p className="ds-saved" role="status"><Check size={15} strokeWidth={3} aria-hidden="true" />Saved to both agents</p>}
        <Cushion type="submit" tone="coal" size="control" disabled={pending || camofoxBusy || refreshing}>
          {pending ? "Syncing both agents…" : "Sync and continue"}
        </Cushion>
      </div>
    </form>
  );
}
