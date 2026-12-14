/** The provider and model choices this installation's Hermes offers, shared by the server and the pickers. */

import { z } from "zod";

export const modelCatalog = z.object({
  providers: z.array(z.object({
    /** Picker row id: the Hermes provider slug, or a Hermes custom provider's slug. */
    id: z.string(),
    name: z.string(),
    /** The provider value saved for this row; Hermes custom providers save as `custom` plus their base URL. */
    provider: z.string(),
    auth: z.enum(["api_key", "keyless", "account", "unsupported"]),
    signedIn: z.boolean(),
    canSignIn: z.boolean(),
    models: z.array(z.string()),
    needsBaseUrl: z.boolean(),
    baseUrl: z.string(),
    /** The faster speeds each model supports; a model it doesn't list runs at Standard only. Older agents omit it. */
    speeds: z.record(z.string(), z.array(z.string())).optional(),
  })),
});

export type ModelCatalog = z.infer<typeof modelCatalog>;
export type ModelCatalogProvider = ModelCatalog["providers"][number];

/** Agent speeds, saved as Hermes `agent.service_tier`; "" is Standard. Auto and Cold use the fast tier only part of the time. */
export const speeds = ["", "fast", "ultrafast", "auto", "cold"] as const;
export type Speed = (typeof speeds)[number];

/** A saved model selection, as both the agent settings and campaign overrides store it. */
export interface SavedModel {
  provider: string;
  modelId: string;
  baseUrl: string;
}

/** The catalog row a saved selection shows as, matching Hermes custom providers by their endpoint. */
export function catalogRowFor(catalog: ModelCatalog, saved: SavedModel) {
  const rows = catalog.providers;
  if (saved.provider === "custom" || (!saved.provider && saved.baseUrl)) {
    return rows.find((row) => row.provider === "custom" && row.id !== "custom" && row.baseUrl === saved.baseUrl)
      ?? rows.find((row) => row.id === "custom");
  }
  return rows.find((row) => row.id === saved.provider);
}

/** The speeds a selection can run at, in picker order; Standard is always one of them. */
export function speedsFor(catalog: ModelCatalog | undefined, saved: SavedModel): Speed[] {
  const offered = (catalog && catalogRowFor(catalog, saved)?.speeds?.[saved.modelId]) ?? [];
  return speeds.filter((speed) => !speed || offered.includes(speed));
}

/** Check a save against the catalog; an error is the owner's input to fix. */
export function catalogError(catalog: ModelCatalog | undefined, provider: string, modelKey: string) {
  if (!catalog || !provider) return undefined;
  const row = catalog.providers.find((item) => item.provider === provider && (provider !== "custom" || item.id === "custom"));
  if (!row) return "Choose a provider from the list.";
  if (row.auth === "unsupported") return `${row.name} needs a sign-in Console can’t start. Choose another provider.`;
  if (row.auth === "account" || row.auth === "keyless") {
    if (modelKey) return `${row.name} uses account sign-in, not an API key.`;
    if (row.auth === "account" && !row.signedIn) return `Sign in to ${row.name} first.`;
  }
  return undefined;
}

/** True when a provider takes an API key from Console. */
export function takesApiKey(catalog: ModelCatalog | undefined, provider: string) {
  const row = catalog?.providers.find((item) => item.provider === provider);
  return !row || row.auth === "api_key";
}
