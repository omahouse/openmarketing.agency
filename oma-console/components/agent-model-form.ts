/** The agent model form's state, shared by first-run setup and Settings → Agents. */

"use client";

import { useRouter } from "next/navigation";
import { useActionState, useCallback, useState, useTransition } from "react";

import { saveStandaloneModelAction } from "@/app/actions/workspace";
import { pickerTakesKey, useClaudeKey, useModelCatalog } from "@/components/model-picker";
import { defaultComposioUrl } from "@/lib/campaign-tools-view";
import { speedsFor, type Speed } from "@/lib/model-catalog";
import type { StandaloneModels } from "@/lib/server/agent-workspace";

export const reasoningOptions = [
  ["", "Provider default"],
  ["none", "None"],
  ["minimal", "Minimal"],
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["xhigh", "Extra high"],
  ["max", "Max"],
  ["ultra", "Ultra"],
] as const;

export const speedLabels: Record<Speed, string> = {
  "": "Standard",
  fast: "Fast",
  ultrafast: "Ultrafast",
  auto: "Auto: fast for a minute after each message",
  cold: "Cold start: fast for a conversation’s first message",
};

export function useAgentModelForm(models: StandaloneModels, setup: boolean) {
  const [result, action, pending] = useActionState(saveStandaloneModelAction.bind(null, setup), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [camofoxBusy, setCamofoxBusy] = useState(false);
  const [supersededRevision, setSupersededRevision] = useState<string>();
  const actionRevision = result.models?.revision;
  const reloadModels = useCallback(() => {
    // Camofox changes the same profile files, so the previous model action's revision is stale.
    setSupersededRevision(actionRevision);
    startTransition(() => router.refresh());
  }, [actionRevision, router]);
  const current = actionRevision !== supersededRevision ? result.models ?? models : models;
  // Setup starts unselected: the agents' bootstrap model is a placeholder, not the operator's choice.
  const [selection, setSelection] = useState(setup ? { provider: "", modelId: "", baseUrl: "" } : {
    provider: models.default.provider || models.maintenance.provider,
    modelId: models.default.modelId || models.maintenance.modelId,
    baseUrl: models.default.baseUrl || models.maintenance.baseUrl,
  });
  const modelCatalog = useModelCatalog();
  const { catalog, reload } = modelCatalog;
  const takesKey = pickerTakesKey(catalog, selection);
  const { claudeKey, setClaudeKey } = useClaudeKey(catalog, selection, reload);
  // A save used the sign-in, so the next one keeps the saved key.
  const [settled, setSettled] = useState(result);
  if (result !== settled) {
    setSettled(result);
    if (result.models) setClaudeKey("");
  }
  const providerName = (provider: string) => catalog?.providers.find((row) => row.provider === provider && row.id !== "custom")?.name;
  const [reasoningEffort, setReasoningEffort] = useState<string>(models.default.reasoningEffort);
  const [speed, setSpeed] = useState<Speed>(models.default.speed ?? "");
  // Only speeds the chosen model supports; another model falls back to Standard. Without the catalog, keep the saved one.
  const speedOptions = catalog ? speedsFor(catalog, selection) : [...new Set<Speed>(["", speed])];
  const shownSpeed = speedOptions.includes(speed) ? speed : "";
  const [composioUrl, setComposioUrl] = useState(models.composioUrl || defaultComposioUrl);
  // A saved key stays in the profile; ask again only for a new or changed URL.
  const composioKeyRequired = !(current.hasComposioKey && composioUrl.trim() === current.composioUrl);
  return {
    result, action, pending, refreshing, camofoxBusy, setCamofoxBusy, reloadModels, current, selection, setSelection,
    modelCatalog, takesKey, claudeKey, setClaudeKey, providerName, reasoningEffort, setReasoningEffort, speed, setSpeed, speedOptions, shownSpeed,
    composioUrl, setComposioUrl, composioKeyRequired,
  };
}

export type AgentModelForm = ReturnType<typeof useAgentModelForm>;
