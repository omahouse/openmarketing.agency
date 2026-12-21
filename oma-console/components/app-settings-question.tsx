"use client";

/**
 * An `app_settings` question in a blocked task's form: the settings form of an OMA app, with the values its agent
 * filled in. The person types what only they may enter (a password, an API key) and saves it on the host, as from
 * Apps -> Settings; the agent then reads which settings were saved, never a password.
 */

import { Check, Lock } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";

import { AppConfigForm } from "@/components/app-config";
import { Cushion } from "@/components/design-system";
import type { AppConfig } from "@/lib/apps";
import { appsClient, appsError } from "@/lib/apps-client";
import { appName, settingsAnswer, withProposed, type BlockQuestion } from "@/lib/block-questions";
import { SectionSkeleton } from "@/components/skeleton-parts";


export function AppSettingsQuestion({ question, busy, saved, onSaved }: {
  question: BlockQuestion & { app: string };
  busy: boolean;
  /** The answer once the settings were saved; empty until then. */
  saved: string;
  onSaved: (answer: string) => void;
}) {
  const app = useMemo(() => ({ app_id: question.app }), [question.app]);
  const name = appName(question.app);
  const formId = useId();
  const [config, setConfig] = useState<AppConfig>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  // Once saved, the form shows what the app holds, not the agent's values.
  const [applied, setApplied] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(undefined);
    try {
      const next = await appsClient.config(app, signal);
      if (!signal?.aborted) setConfig(next);
    } catch (err) {
      if (!signal?.aborted) { setConfig(undefined); setError(appsError(err, `Couldn’t load the settings of ${name}. Try again.`)); }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [app, name]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => void load(controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [load]);

  async function save(values: Record<string, string | null>) {
    if (saving || loading || !config?.deployment_id) return false;
    setSaving(true);
    setError(undefined);
    try {
      const next = await appsClient.changeConfig(app, { deployment_id: config.deployment_id, values });
      setConfig(next);
      setApplied(true);
      onSaved(settingsAnswer(name, next.fields, values));
      return true;
    } catch (err) {
      setError(appsError(err, "Couldn’t confirm the settings. Reload them before retrying."));
      return false;
    } finally {
      setSaving(false);
    }
  }

  const proposed = question.values ?? {};
  const shown = config && (applied ? config : withProposed(config, proposed));
  const filled = Object.keys(proposed).length;
  return <section className="bqf-q bqf-app" aria-label={question.label}>
    <p className="bqf-label">{question.label}{question.optional && <span className="bqf-opt"> (optional)</span>}</p>
    {question.hint && <p className="bqf-hint">{question.hint}</p>}
    <p className="bqf-note bqf-private"><Lock size={13} strokeWidth={2.4} aria-hidden="true" />
      Saved on this host and applied to {name} directly. OMA never sees a password you type here.
      {filled > 0 && !applied && ` OMA filled in ${filled} ${filled === 1 ? "setting" : "settings"}: check ${filled === 1 ? "it" : "them"}.`}</p>
    {loading && <SectionSkeleton label={`Loading the settings of ${name}…`} shape="fields" count={2} bare />}
    {error && <p className="ds-problem" role="alert">{error}</p>}
    {!loading && !config && <div className="bqf-acts">
      <Cushion type="button" size="control" disabled={busy} onClick={() => void load()}>Try again</Cushion>
    </div>}
    {shown && !loading && <>
      <AppConfigForm id={formId} config={shown} disabled={busy || saving} onSave={save} />
      <div className="bqf-acts">
        <p className={saving || saved ? "ds-saved" : "sr-only"} role="status">
          {saving ? `Applying in ${name}… This can take a minute: ${name} sends a test email.`
            : saved ? <><Check size={14} strokeWidth={3} aria-hidden="true" /> Saved in {name}.</> : ""}</p>
        <Cushion type="submit" form={formId} tone={saved ? undefined : "navy"} size="control" disabled={busy || saving}>
          {saving ? "Applying…" : saved ? `Save again in ${name}` : `Save in ${name}`}</Cushion>
      </div>
    </>}
  </section>;
}
