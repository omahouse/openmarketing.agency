"use client";

import { useEffect, useState } from "react";
import { Cushion } from "@/components/design-system";
import { CAMOFOX_MANAGEMENT_GUIDANCE, type AppOperation, type CamofoxStatus } from "@/lib/apps";
import { AppsApiError, appsClient, appsError, type AppPreview } from "@/lib/apps-client";

const active = (operation: AppOperation) => operation.status === "queued" || operation.status === "running";
const stageLabels: Record<string, string> = {
  pulling_images: "Downloading Camofox…",
  starting_app: "Starting the browser service…",
  pausing_agents: "Pausing agent services…",
  stopping_app: "Stopping the browser service…",
  syncing_agent_profiles: "Syncing agent profiles…",
  resuming_agents: "Restarting agent services…",
};

type CamofoxOptions = { blocked: boolean; onBusy: (busy: boolean) => void; onSettled: () => void };

/**
 * Camofox's status on the host and the plan → confirm → progress flow that turns it on or off. `unavailable` means the
 * host doesn't let the Console manage it.
 */
export function useCamofox({ blocked, onBusy, onSettled }: CamofoxOptions) {
  const [status, setStatus] = useState<CamofoxStatus>();
  const [statusError, setStatusError] = useState<string>();
  const [unavailable, setUnavailable] = useState(false);
  const [plan, setPlan] = useState<{ enabled: boolean; preview: AppPreview }>();
  const [operation, setOperation] = useState<AppOperation>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [retry, setRetry] = useState(0);
  const operationId = operation && active(operation) ? operation.operation_id : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void appsClient.camofox(controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setStatus(next ?? undefined);
      setStatusError(undefined);
      setUnavailable(next === null);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setStatus(undefined);
      setUnavailable(false);
      setStatusError("Couldn’t check whether Camofox is enabled. Try again or ask your operator to check the host app manager.");
    });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (!operationId) return;
    const controller = new AbortController();
    let timer = window.setTimeout(poll, 0);
    async function poll() {
      try {
        const next = await appsClient.status(operationId!, controller.signal);
        if (controller.signal.aborted) return;
        setOperation(next);
        setError(undefined);
        if (active(next)) timer = window.setTimeout(poll, 1250);
        else {
          setStatus(undefined);
          setRefresh((n) => n + 1);
          onSettled();
          onBusy(false);
        }
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (failure instanceof AppsApiError && failure.status === 404) {
          setOperation(undefined);
          setStatus(undefined);
          setRefresh((n) => n + 1);
          onSettled();
          onBusy(false);
          setError("The host lost this operation’s status. Check the current Camofox setting before trying again.");
        } else setError("Couldn’t check progress. The host may still be working.");
      }
    }
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [operationId, retry, onBusy, onSettled]);

  async function review() {
    if (!status || pending || blocked) return;
    const enabled = !status.enabled;
    setPending(true);
    setOperation(undefined);
    setError(undefined);
    try { setPlan({ enabled, preview: await appsClient.preview({ action: "camofox", enabled }) }); }
    catch (failure) { setError(appsError(failure, "Couldn’t load the Camofox plan.")); }
    finally { setPending(false); }
  }

  async function apply() {
    if (!plan || pending || blocked) return;
    setPending(true);
    setError(undefined);
    onBusy(true);
    try {
      const next = await appsClient.execute(plan.preview.plan_id);
      setOperation(next);
      setPlan(undefined);
      if (!active(next)) {
        setStatus(undefined);
        setRefresh((n) => n + 1);
        onSettled();
        onBusy(false);
      }
    } catch {
      // Keep the same plan so retrying confirmation retrieves the original receipt if it was accepted.
      setError("Couldn’t confirm the change. Try again to check whether the host accepted it.");
      onBusy(false);
    } finally { setPending(false); }
  }

  const currentStep = operation?.progress?.at(-1);
  const state = status?.enabled ? (status.healthy ? "Enabled" : status.running ? "Enabled · not ready" : "Enabled · stopped") : "Disabled";
  return {
    status, statusError, unavailable, plan, operation, operationId, pending, error, currentStep, state, review, apply,
    cancel: () => { setPlan(undefined); setError(undefined); },
    recheck: () => setRefresh((n) => n + 1),
    retryProgress: () => setRetry((n) => n + 1),
    progress: operationId ? (currentStep && stageLabels[currentStep.stage]) || "Updating Camofox on the host…" : undefined,
    failure: operation?.status === "failed" ? `${operation.error ?? "Camofox could not be changed."}${
      currentStep?.status === "failed" && stageLabels[currentStep.stage] ? ` Last step: ${stageLabels[currentStep.stage].replace(/…$/, "")}.` : ""}` : undefined,
  };
}

export type CamofoxState = ReturnType<typeof useCamofox>;

/** Camofox's on/off as a section of the agent setup form. Settings draws the same flow as its Agent browser panel. */
export function CamofoxSettings(options: CamofoxOptions) {
  const camofox = useCamofox(options);
  const { status, statusError, unavailable, plan, operationId, pending, error, state } = camofox;
  const { blocked } = options;
  return (
    <fieldset className="ds-panel ds-section" disabled={blocked && !operationId}>
      <legend className="sr-only">Camofox, your agents’ browser (recommended)</legend>
      <div className="ds-section-title">
        <h3 aria-hidden="true">Agent browser <small>recommended</small></h3>
        {status && !plan && !operationId && <span className="ds-status" data-tone={status.enabled ? (status.healthy ? "good" : "warn") : undefined}>
          <i aria-hidden="true" />{state}
        </span>}
      </div>
      <p className="ds-lead">
        Camofox is the browser your campaign agents use when it’s on. They sign in, publish, submit listings and get past most bot checks there, and you can watch the tab in Approvals. When it’s off, they use a plain headless browser that more sites block.
      </p>
      {unavailable ? <p className="ds-note" role="status">{CAMOFOX_MANAGEMENT_GUIDANCE}</p> : statusError ? <div className="ds-row">
        <p className="ds-problem" role="alert">{statusError}</p>
        <Cushion type="button" size="xs" onClick={camofox.recheck}>Retry status</Cushion>
      </div> : !status ? <p className="ds-note" role="status">Checking Camofox…</p> : null}
      {status && !plan && !operationId && <div className="ds-row">
        <p className="sr-only" role="status">{state}</p>
        <Cushion type="button" size="xs" disabled={pending || blocked} onClick={camofox.review}>
          {pending ? "Loading plan…" : status.enabled ? "Turn off the browser" : "Turn on the browser"}
        </Cushion>
      </div>}
      {plan && <div className="ds-box">
        <strong>{plan.enabled ? "Turn on Camofox?" : "Turn off Camofox?"}</strong>
        <ol className="ds-list">{plan.preview.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        <p className="ds-note">Running agent work may be interrupted while services restart.</p>
        <div className="ds-row">
          <Cushion type="button" tone="navy" size="xs" disabled={pending || blocked} onClick={camofox.apply}>{pending ? "Confirming…" : "Confirm"}</Cushion>
          <button type="button" className="ds-quiet" disabled={pending} onClick={camofox.cancel}>Cancel</button>
        </div>
      </div>}
      {camofox.progress && <p className="ds-saved" role="status">{camofox.progress}</p>}
      {camofox.failure && <p role="alert" className="ds-problem">{camofox.failure}</p>}
      {error && <div className="ds-row">
        <p role="alert" className="ds-problem">{error}</p>
        {operationId && <Cushion type="button" size="xs" onClick={camofox.retryProgress}>Retry progress</Cushion>}
      </div>}
    </fieldset>
  );
}
