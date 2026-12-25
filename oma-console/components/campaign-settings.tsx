/** A campaign's model on its Setup tab: the workspace's own, or one set just for this campaign. */

"use client";

import { useActionState, useRef, useState, type ReactNode } from "react";
import { deployCampaignAction, saveCampaignSettingsAction } from "@/app/actions/workspace";
import { PauseCircle } from "lucide-react";
import type { CampaignConfiguration } from "@/lib/server/agent-workspace";
import { keyFieldLabel, ModelPicker, pickerTakesKey, useClaudeKey, useModelCatalog } from "@/components/model-picker";

function CampaignField({ id, label, hint, wide = false, children }: {
  id: string; label: string; hint?: string; wide?: boolean; children: ReactNode;
}) {
  return (
    <div className="campaign-model-field" data-wide={wide || undefined}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <p id={id + "-hint"}>{hint}</p>}
    </div>
  );
}

export function CampaignSettings({
  campaignId, configuration, firstStart = false, canStart = true, running = false,
}: {
  campaignId: string;
  configuration: CampaignConfiguration;
  firstStart?: boolean;
  canStart?: boolean;
  /** A running campaign pauses briefly while a change syncs. */
  running?: boolean;
}) {
  const [selection, setSelection] = useState({
    provider: configuration.provider, modelId: configuration.modelId, baseUrl: configuration.baseUrl,
  });
  const { provider, modelId, baseUrl } = selection;
  const modelKey = useRef<HTMLInputElement>(null);
  const { catalog, failed, reload, refreshing } = useModelCatalog();
  const takesKey = pickerTakesKey(catalog, selection);
  const [result, action, pending] = useActionState((firstStart ? deployCampaignAction : saveCampaignSettingsAction).bind(null, campaignId), {});
  const { claudeKey, setClaudeKey } = useClaudeKey(catalog, selection, reload);
  // A save used the sign-in, so the next one keeps the saved key.
  const [settled, setSettled] = useState(result);
  if (result !== settled) {
    setSettled(result);
    if (result.synced || result.state === "resumed") setClaudeKey("");
  }
  const saved = configuration;
  const modelMatches = provider.trim() === saved.provider
    && modelId === saved.modelId && baseUrl === saved.baseUrl;
  const override = Boolean(saved.provider || saved.modelId || saved.baseUrl);
  const [editing, setEditing] = useState(false);
  const host = (() => { try { return saved.baseUrl ? new URL(saved.baseUrl).host : ""; } catch { return saved.baseUrl; } })();
  const savedName = catalog?.providers.find((row) => row.provider === saved.provider && row.id !== "custom"
    && (saved.provider !== "custom" || row.baseUrl === saved.baseUrl))?.name ?? saved.provider;
  function useWorkspaceModel() {
    setSelection({ provider: "", modelId: "", baseUrl: "" });
    if (modelKey.current) modelKey.current.value = "";
  }

  return (
    <section className="set-section set-card" aria-labelledby="set-model">
      <div className="set-card-top">
        <div className="set-head">
          <h2 id="set-model" className="cmp-h2">Model</h2>
          <span>{editing ? "Leave these blank to use your workspace’s model."
            : override ? [saved.modelId || "Custom model", savedName, host, saved.hasModelKey ? "API key saved" : "No API key"].filter(Boolean).join(" · ")
              : "Same as the rest of your workspace. You can run this campaign on a different one."}</span>
        </div>
        <button type="button" className="set-soft" aria-expanded={editing} aria-controls="campaign-model-form" onClick={() => setEditing(!editing)}>
          {editing ? "Close" : "Change"}
        </button>
      </div>
      {editing && <form action={action} className="set-form set-card-form" id="campaign-model-form">
        <input type="hidden" name="revision" value={saved.revision} />
        <fieldset disabled={pending}>
          {(provider || modelId || baseUrl) && <p className="set-fine">
            <button type="button" className="set-quiet" onClick={useWorkspaceModel}>Use the workspace model</button></p>}
          <div className="set-fields campaign-model-fields">
            <ModelPicker idPrefix="campaign-model" catalog={catalog} failed={failed} reload={reload} refreshing={refreshing}
              value={selection} onChange={setSelection} Field={CampaignField} optional
              claudeKey={claudeKey} onClaudeKey={setClaudeKey} />
          </div>
          {takesKey && !claudeKey ? <div className="campaign-model-field" data-wide="">
            <label htmlFor="campaign-model-key">{keyFieldLabel(catalog, selection, "Model API key")}</label>
            <input id="campaign-model-key" className="ds-input" name="modelKey" type="password" ref={modelKey} autoComplete="new-password"
              maxLength={4096} placeholder="Paste a key" aria-describedby="model-api-key-hint" />
            <p id="model-api-key-hint">{saved.hasModelKey ? "Leave blank to keep the saved key for this model."
              : "Only needed if this model asks for one."}</p>
          </div> : <input type="hidden" name="modelKey" value={claudeKey} />}
        </fieldset>
        {result.error && <p className="cmp-problem" role="alert">{result.error}</p>}
        {(result.state === "resumed" || (result.synced && modelMatches)) &&
          <p className="set-saved" role="status">{firstStart ? "Campaign started." : "Model saved."}</p>}
        {firstStart && !canStart && <p className="set-fine">Set up the required tools before starting with a different model.</p>}
        <div className="set-card-foot">
          {running && <p className="set-note" role="note"><PauseCircle size={14} strokeWidth={2} aria-hidden="true" />
            Saving pauses the campaign briefly. It picks up again once the agents sync.</p>}
          <button type="submit" className="set-primary" disabled={pending || (firstStart && !canStart)}>
            {pending ? "Saving…" : firstStart ? "Save model and start" : "Save model"}
          </button>
        </div>
      </form>}
      {!editing && result.error && <p className="cmp-problem" role="alert">{result.error}</p>}
    </section>
  );
}
