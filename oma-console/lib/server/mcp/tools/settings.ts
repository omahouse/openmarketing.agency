/** MCP tools for settings: model and agents, time zone, channels, hosting, console domain, default tools, external MCPs and apps. */

import { z } from "zod";

import type { AppConfig, AppInventory } from "../../../apps";
import { appUsage } from "../../../apps-view";
import { defaultComposioUrl } from "../../../campaign-tools-view";
import { channelUpdate, whatsappLinkReceipt, whatsappLinkRequest, whatsappLinkStatus } from "../../../channel-settings";
import { getDb } from "../../../db";
import { takesApiKey } from "../../../model-catalog";
import { hostKeysMessage, hostSuppliesKeys } from "../../host-keys";
import { loadAgentWorkspace, prepareStandaloneModel, saveStandaloneModel, workspaceRequest, WorkspaceRequestError } from "../../agent-workspace";
import { analyticsResponse, appsResponse, backupsResponse, consoleDomainResponse, hostingResponse, updatesResponse } from "../../apps-http";
import { channelSettingsError, loadChannelSettings } from "../../channels";
import { ApiError } from "../../common/api-error";
import { userRead } from "../../common/serialize";
import { defaultAgentToolsResponse } from "../../default-agent-tools-http";
import { externalMcpResponse } from "../../external-mcp-http";
import { findUser } from "../../identity/users";
import type { IntegrationAuth } from "../../integrations/credentials";
import { parseMcpIntegrationCreate, parseMcpIntegrationUpdate } from "../../integrations/input";
import { createIntegration, deleteIntegration, getIntegration, listIntegrations, updateIntegration } from "../../integrations/service";
import { ownerTimeZoneResponse } from "../../owner-time-zone-http";
import { rememberAnalytics } from "../../product-analytics";
import { modelCatalogResponse, providerAuthResponse } from "../../provider-auth-http";
import { loadSettings } from "../../settings";
import { callConsoleHandler, defineTool, McpToolError, refreshConsole, type ToolArea, type ToolContext } from "../registry";
import { readSecretRequest, secretFormToken, type SecretField } from "../secret-requests";
import { askOwner, destinationUrl, ownerOrigin, secretInArguments } from "./ask-owner";

const readTimeZone = defineTool({
  name: "read_time_zone",
  title: "Read time zone",
  description: "Read the owner's time zone, which OMA and every campaign use for dates, schedules and post times.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/time-zone/route.ts#GET"],
  run: (_input, context) => callConsoleHandler(ownerTimeZoneResponse, context, { path: "/api/settings/time-zone" }),
});

const setTimeZone = defineTool({
  name: "set_time_zone",
  title: "Set time zone",
  description: "Change the owner's time zone (an IANA name such as Asia/Kathmandu) for OMA and every campaign role at once.",
  access: "write",
  idempotent: true,
  input: { timezone: z.string().min(1).max(64).describe("IANA time zone name, for example Europe/London.") },
  covers: ["route:app/api/settings/time-zone/route.ts#POST"],
  run: (input, context) => callConsoleHandler(ownerTimeZoneResponse, context, { path: "/api/settings/time-zone", body: { timezone: input.timezone } }),
});

// ---------------------------------------------------------------- Agents: model, provider sign-in

const SETTINGS_PAGE = "page:app/(console)/(workspace)/settings/page.tsx";

async function standaloneModels() {
  const { records, error } = await loadAgentWorkspace();
  if (!records?.standaloneModels) {
    throw new McpToolError(error ?? "Start the full Open Marketing Agency stack to configure the default and maintenance agents.");
  }
  return records.standaloneModels;
}

const readAgentModel = defineTool({
  name: "read_agent_model",
  title: "Read agent model",
  description: "Read the model OMA's two built-in agents (default and maintenance) use: provider, model id, base URL, reasoning effort "
    + "and speed, the Composio MCP URL, and whether a Composio key is saved (keys are never returned). Pass revision to save_agent_model.",
  access: "read",
  input: {},
  covers: [SETTINGS_PAGE],
  run: () => standaloneModels(),
});

const readModelCatalog = defineTool({
  name: "read_model_catalog",
  title: "Read model catalog",
  description: "List the model providers and models this installation's agents can use, how each provider signs in (api_key, keyless or "
    + "account), whether it is signed in, and the speeds each model supports. Use before save_agent_model or start_provider_sign_in.",
  access: "read",
  input: { refresh: z.boolean().optional().describe("Have the agent rediscover models live instead of serving its cache (slower).") },
  covers: ["route:app/api/agent/model-catalog/route.ts#GET"],
  run: (input, context) => callConsoleHandler((_request, getOwner) => modelCatalogResponse(getOwner, undefined, Boolean(input.refresh)),
    context, { path: "/api/agent/model-catalog", query: { refresh: input.refresh ? 1 : undefined } }),
});

const AGENT_KEYS = ["model", "composio"] as const;
type AgentKey = (typeof AGENT_KEYS)[number];

/** Ask for the agents' keys; `checked` is the settings they are saved with. */
function askForAgentKeys(context: ToolContext, checked: Awaited<ReturnType<typeof prepareStandaloneModel>>, keys: AgentKey[]) {
  if (!checked.update) throw new McpToolError(checked.error);
  const { provider, modelId, baseUrl, reasoningEffort, speed, composioUrl } = checked.update;
  let { revision } = checked.update;
  const providerName = provider === "custom" ? "Custom provider"
    : checked.catalog?.providers.find((item) => item.provider === provider)?.name ?? provider;
  const fields: Record<AgentKey, SecretField> = {
    model: { name: "model", label: providerName + " API key", hint: `For ${modelId}.`, destination: baseUrl || providerName, maxLength: 4096 },
    composio: { name: "composio", label: "Composio API key", hint: "Starts with ck_ or ak_.", destination: composioUrl, maxLength: 4096 },
  };
  return askOwner(context, {
    title: keys.length > 1 ? "Add your API keys" : "Add your API key", fields: keys.map((key) => fields[key]), refresh: ["/settings", "/campaigns"],
    save: async (values, { user }) => {
      const { completeAgentSetup, needsAgentSetup } = await import("../../agent-setup");
      const { models, error } = await saveStandaloneModel({ revision, provider, modelId, baseUrl, reasoningEffort, speed, composioUrl,
        modelKey: values.model ?? "", composioKey: values.composio ?? "" }, { requireKey: needsAgentSetup(user.id), requireComposio: true });
      if (models && !error) {
        completeAgentSetup(user.id);
        return undefined;
      }
      if (models && models.revision !== revision) {
        const ours = models.composioUrl === composioUrl && [models.default, models.maintenance].every((saved) =>
          saved.provider === provider && saved.modelId === modelId && saved.baseUrl === baseUrl);
        if (!ours) throw new McpToolError("The agent settings changed after this link was made. Ask your AI client for a new one.");
        // The settings were saved but a key wasn't synced, so a retry continues from the new revision.
        revision = models.revision;
      }
      throw new McpToolError(error ?? "Couldn’t confirm the keys were saved. Try again.");
    },
  });
}

const saveAgentModel = defineTool({
  name: "save_agent_model",
  title: "Save agent model",
  app: "secret",
  description: "Set the provider and model both built-in agents use, and optionally the Composio MCP URL, then sync both agents. "
    + "Omitted reasoning effort, speed and Composio URL keep their saved values. API keys are never taken here. When setup "
    + "or a new Composio URL needs a key, nothing is saved yet: the result has status needs_owner and a Console link where the owner "
    + "enters it, which saves these settings too. Otherwise saved keys are kept; after switching provider, call request_agent_keys if "
    + "its key isn't saved.",
  access: "write",
  idempotent: true,
  input: {
    revision: z.string().regex(/^[a-f0-9]{64}$/).describe("revision from read_agent_model."),
    provider: z.string().min(1).max(80).describe("Provider value from read_model_catalog (providers[].provider), such as openrouter or custom."),
    model_id: z.string().min(1).max(200).describe("Model id from the provider's models list."),
    base_url: z.string().max(2048).optional().describe("HTTPS base URL; required for custom providers. Omit to keep the saved one for the same provider."),
    reasoning_effort: z.enum(["", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]).optional()
      .describe("Reasoning effort; \"\" is the model's default."),
    speed: z.enum(["", "fast", "ultrafast", "auto", "cold"]).optional().describe("Speed; \"\" is Standard. Only speeds the catalog lists for the model."),
    composio_url: z.string().max(2048).optional().describe("Composio MCP URL (HTTPS). Omit to keep the saved one."),
  },
  covers: ["action:app/actions/workspace.ts#saveStandaloneModelAction"],
  run: async (input, context) => {
    // Loaded on use: agent-setup is `server-only`, which plain Node scripts (the parity test) can't import.
    const { completeAgentSetup, needsAgentSetup } = await import("../../agent-setup");
    if (hostSuppliesKeys()) throw new McpToolError(hostKeysMessage);
    // The Console form starts from the saved values; an omitted field keeps its saved value the same way.
    const saved = await standaloneModels();
    const sameProvider = saved.default.provider === input.provider.trim().toLowerCase();
    const setup = needsAgentSetup(context.user.id);
    const update = {
      revision: input.revision, provider: input.provider, modelId: input.model_id,
      baseUrl: input.base_url ?? (sameProvider ? saved.default.baseUrl : ""),
      modelKey: "",
      reasoningEffort: input.reasoning_effort ?? saved.default.reasoningEffort,
      speed: input.speed,
      composioUrl: input.composio_url ?? (saved.composioUrl || defaultComposioUrl), composioKey: "",
    };
    const checked = await prepareStandaloneModel(update, { requireComposio: true });
    if (!checked.update) throw new McpToolError(checked.error);
    const keys = AGENT_KEYS.filter((key) => key === "model" ? setup && takesApiKey(checked.catalog, checked.update.provider)
      : !(saved.hasComposioKey && checked.update.composioUrl === saved.composioUrl));
    if (keys.length) {
      if (input.revision !== saved.revision) throw new McpToolError("The agent settings changed. Read them again with read_agent_model.", { status: 409 });
      return askForAgentKeys(context, checked, keys);
    }
    const result = await saveStandaloneModel(update, { requireKey: setup, requireComposio: true });
    if (result.error || !result.models) throw new McpToolError(result.error ?? "Couldn’t confirm both agent syncs. Reload their settings and retry.");
    completeAgentSetup(context.user.id);
    refreshConsole("/settings", "/campaigns");
    return result.models;
  },
});

const requestAgentKeys = defineTool({
  name: "request_agent_keys",
  title: "Request agent API keys",
  app: "secret",
  description: "Get a Console link where the owner enters a new model provider API key, Composio key or both for the built-in agents, with the "
    + "saved model settings (read_agent_model). Use it to add or replace a key; during first setup use save_agent_model instead. The link "
    + "works once, for 10 minutes, and needs the owner's Console sign-in. Never ask for a key in chat.",
  access: "write",
  input: { keys: z.array(z.enum(AGENT_KEYS)).min(1).max(2).describe("Which keys to ask for: model (the provider's API key), composio, or both.") },
  covers: ["action:app/actions/workspace.ts#saveStandaloneModelAction"],
  run: async (input, context) => {
    const { needsAgentSetup } = await import("../../agent-setup");
    if (hostSuppliesKeys()) throw new McpToolError(hostKeysMessage);
    if (needsAgentSetup(context.user.id)) throw new McpToolError("Choose the model with save_agent_model first; it returns the link for the keys.");
    const saved = await standaloneModels();
    const { provider, modelId, baseUrl, reasoningEffort, speed } = saved.default;
    const checked = await prepareStandaloneModel({ revision: saved.revision, provider, modelId, baseUrl, reasoningEffort, speed,
      composioUrl: saved.composioUrl || defaultComposioUrl }, { requireComposio: true });
    if (checked.update && input.keys.includes("model") && !takesApiKey(checked.catalog, provider)) {
      throw new McpToolError("This provider doesn't take an API key. Accounts sign in with start_provider_sign_in.");
    }
    // Saving needs the Composio key too when none is saved.
    return askForAgentKeys(context, checked, AGENT_KEYS.filter((key) => input.keys.includes(key) || (key === "composio" && !saved.hasComposioKey)));
  },
});

const checkSecretRequest = defineTool({
  name: "check_secret_request",
  title: "Check secret request",
  description: "Check whether the owner has entered the secrets on a link from any tool that answered needs_owner: pending, saving, saved or "
    + "expired. Poll every few seconds while pending. Once saved, `result` is what that tool returns, if anything. Secrets are never returned.",
  access: "read",
  input: { request_id: z.string().regex(/^[A-Za-z0-9_-]{32}$/).describe("request_id from the tool that answered needs_owner.") },
  covers: ["page:app/secrets/[id]/page.tsx"],
  run: async (input, context) => {
    const request = readSecretRequest(context.user.id, input.request_id);
    if (!request) return { status: "expired" };
    return { status: request.status, asks_for: request.fields.map(({ label }) => label), expires_at: request.expiresAt,
      ...(request.result !== undefined && { result: request.result }) };
  },
});

const openSecretForm = defineTool({
  name: "open_secret_form",
  title: "Open secret form",
  description: "For the form OMA shows in the chat, not for the model: what a needs_owner request asks for and, while it is pending, where the "
    + "form sends what the owner types and the one-time token it sends it with.",
  access: "write",
  idempotent: true,
  appVisibility: ["app"],
  input: { request_id: z.string().regex(/^[A-Za-z0-9_-]{32}$/).describe("request_id from the tool that answered needs_owner.") },
  covers: ["route:app/api/secrets/[id]/route.ts#POST"],
  run: async (input, context) => {
    const request = readSecretRequest(context.user.id, input.request_id);
    if (!request) return { status: "expired" };
    const token = secretFormToken(context.user.id, request.id, context.principal.credentialId);
    return { status: request.status, title: request.title, fields: request.fields, expires_at: request.expiresAt,
      ...(token && { submit_url: `${ownerOrigin(context)}/api/secrets/${request.id}`, token }) };
  },
});

const PROVIDER_AUTH = "route:app/api/agent/provider-auth/route.ts#POST";
const providerSlug = z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,63}$/);
const signInSession = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/).describe("sessionId from start_provider_sign_in.");
const providerAuth = (context: ToolContext, body: object) =>
  callConsoleHandler(providerAuthResponse, context, { path: "/api/agent/provider-auth", body });

const startProviderSignIn = defineTool({
  name: "start_provider_sign_in",
  title: "Start provider sign-in",
  description: "Start signing the agents in to a model provider account (providers whose auth is \"account\" and canSignIn in "
    + "read_model_catalog). Returns a verification URL and a user code: the owner opens the URL, enters the code, and you then call "
    + "check_provider_sign_in every pollInterval seconds until it is approved.",
  access: "write",
  openWorld: true,
  input: { provider: providerSlug.describe("Provider id from read_model_catalog, such as openai-codex.") },
  covers: [PROVIDER_AUTH],
  run: (input, context) => providerAuth(context, { action: "start", provider: input.provider }),
});

const checkProviderSignIn = defineTool({
  name: "check_provider_sign_in",
  title: "Check provider sign-in",
  description: "Poll a provider account sign-in started with start_provider_sign_in: pending, approved, denied, expired, cancelled or error.",
  access: "write",
  idempotent: true,
  openWorld: true,
  input: { provider: providerSlug.describe("The provider being signed in."), session_id: signInSession },
  covers: [PROVIDER_AUTH],
  run: (input, context) => providerAuth(context, { action: "poll", provider: input.provider, sessionId: input.session_id }),
});

const cancelProviderSignIn = defineTool({
  name: "cancel_provider_sign_in",
  title: "Cancel provider sign-in",
  description: "Cancel a provider account sign-in started with start_provider_sign_in.",
  access: "write",
  idempotent: true,
  input: { session_id: signInSession },
  covers: [PROVIDER_AUTH],
  run: (input, context) => providerAuth(context, { action: "cancel", sessionId: input.session_id }),
});

const disconnectProvider = defineTool({
  name: "disconnect_provider",
  title: "Disconnect provider account",
  description: "Sign the agents out of a model provider account. Agents using that provider stop working until it is signed in again or another model is chosen.",
  access: "write",
  destructive: true,
  input: { provider: providerSlug.describe("Provider id from read_model_catalog.") },
  covers: [PROVIDER_AUTH],
  run: (input, context) => providerAuth(context, { action: "disconnect", provider: input.provider }),
});

// ---------------------------------------------------------------- Channels

const CHANNELS_PUT = "route:app/api/workspace/channels/route.ts#PUT";

async function channels(update?: unknown) {
  let parsed;
  if (update !== undefined) {
    parsed = channelUpdate.safeParse(update);
    if (!parsed.success) throw new McpToolError("Check the channel settings or chat route and try again.", { status: 422 });
  }
  try {
    return await loadChannelSettings(parsed?.data);
  } catch (error) {
    const { status, message } = channelSettingsError(error);
    throw new McpToolError(message, { status });
  }
}

const readChannels = defineTool({
  name: "read_channels",
  title: "Read channels",
  description: "Read the messaging channels the owner chats with OMA on (Telegram, Slack, WhatsApp, Discord, Signal, Google Chat): "
    + "whether each is configured, enabled and connected, allowed users, which fields are saved (secrets are never returned), "
    + "known chats, and which agent profile answers each chat.",
  access: "read",
  input: {},
  covers: ["route:app/api/workspace/channels/route.ts#GET", "page:app/(console)/(workspace)/channels/page.tsx"],
  run: () => channels(),
});

const setChannelEnabled = defineTool({
  name: "set_channel_enabled",
  title: "Turn channel on or off",
  description: "Turn a configured messaging channel on or off.",
  access: "write",
  idempotent: true,
  input: {
    platform: z.enum(["telegram", "discord", "signal", "whatsapp", "slack"]).describe("Channel to switch."),
    enabled: z.boolean().describe("true to turn it on, false to turn it off."),
  },
  covers: [CHANNELS_PUT],
  run: (input) => channels({ kind: "enabled", platform: input.platform, enabled: input.enabled }),
});

/** Each channel's secret fields, as Console's forms name them. All are needed to connect it, except where `optional`. */
const CHANNEL_SECRETS: Record<string, { name: string; fields: Array<Omit<SecretField, "destination"> & { optional?: boolean }> }> = {
  telegram: { name: "Telegram", fields: [{ name: "botToken", label: "Bot token", hint: "From @BotFather.", maxLength: 160 }] },
  slack: { name: "Slack", fields: [
    { name: "appToken", label: "App-Level Token", hint: "Starts with xapp-.", maxLength: 4096 },
    { name: "botToken", label: "Bot User OAuth Token", hint: "Starts with xoxb-.", maxLength: 4096 },
  ] },
  discord: { name: "Discord", fields: [{ name: "botToken", label: "Discord bot token", maxLength: 512 }] },
  whatsapp_cloud: { name: "WhatsApp Cloud", fields: [
    { name: "accessToken", label: "Access token", maxLength: 4096 },
    { name: "appSecret", label: "App secret", hint: "32 characters.", maxLength: 32 },
    { name: "verifyToken", label: "Webhook verify token", hint: "One you choose: 16 or more letters and numbers.", maxLength: 256 },
  ] },
  google_chat: { name: "Google Chat", fields: [
    { name: "serviceAccountJson", label: "Service account JSON", hint: "Paste the whole key file.", maxLength: 8192, multiline: true, optional: true },
  ] },
  signal: { name: "Signal", fields: [] },
};
const channelSecretNames = ["botToken", "appToken", "accessToken", "appSecret", "verifyToken", "serviceAccountJson"] as const;

const saveChannelConnection = defineTool({
  name: "save_channel_connection",
  title: "Save channel connection",
  app: "secret",
  description: "Connect or update a messaging channel: who may message OMA, and its non-secret fields (whatsapp_cloud phoneNumberId; signal "
    + "httpUrl, account; google_chat subscriptionName). Tokens and secrets are never taken here: when the channel has none saved, or "
    + "`ask_owner_for` names some to replace, nothing is saved yet and the result has status needs_owner and a Console link where the owner "
    + "enters them, which saves the rest too. Otherwise saved secrets are kept. Personal WhatsApp links with start_whatsapp_link instead.",
  access: "write",
  idempotent: true,
  input: {
    platform: z.enum(["telegram", "slack", "whatsapp_cloud", "discord", "signal", "google_chat"]).describe("Channel to connect."),
    allowed_users: z.string().min(1).max(4096).describe("Who may message OMA on this channel: user ids or numbers, comma-separated."),
    values: z.record(z.string(), z.string()).optional().describe("Non-secret fields for this platform (see description), by field name."),
    ask_owner_for: z.array(z.enum(channelSecretNames)).max(3).optional().describe("Secrets the owner should enter or replace through a link: telegram and discord "
      + "botToken; slack botToken, appToken; whatsapp_cloud accessToken, appSecret, verifyToken; google_chat serviceAccountJson. Missing required ones are always asked for."),
  },
  covers: [CHANNELS_PUT],
  run: async (input, context) => {
    if (Object.keys(input.values ?? {}).some((field) => (channelSecretNames as readonly string[]).includes(field))) {
      throw secretInArguments("channel tokens or secrets", "Name them in ask_owner_for and give the owner the link.");
    }
    const { name, fields } = CHANNEL_SECRETS[input.platform];
    const asked = input.ask_owner_for ?? [];
    if (asked.some((field) => !fields.some((item) => item.name === field))) throw new McpToolError(`${name} doesn't use that secret.`, { status: 422 });
    const update = { kind: "connection", platform: input.platform, values: { ...input.values, allowedUsers: input.allowed_users } };
    if (!channelUpdate.safeParse(update).success) throw new McpToolError("Check the channel settings and try again.", { status: 422 });
    const saved: string[] = (await channels()).connections[input.platform]?.savedFields ?? [];
    const needed = fields.filter((field) => asked.some((item) => item === field.name) || (!field.optional && !saved.includes(field.name)));
    if (!needed.length) return channels(update);
    return askOwner(context, {
      title: `Connect ${name}`, fields: needed.map((field) => ({ ...field, destination: name })), refresh: ["/channels"],
      save: async (secrets) => { await channels({ ...update, values: { ...update.values, ...secrets } }); },
    });
  },
});

const profileName = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const setChatRoute = defineTool({
  name: "set_chat_route",
  title: "Route a chat to an agent",
  description: "Choose which agent profile answers one known chat (read_channels chats and profiles), or clear it with profile null.",
  access: "write",
  idempotent: true,
  input: {
    platform: z.enum(["telegram", "slack", "whatsapp_cloud", "whatsapp"]).describe("The chat's channel."),
    chat_id: z.string().min(1).max(64).describe("Chat id from read_channels chats."),
    expected_profile: profileName.nullable().describe("The profile the chat is routed to now (from read_channels routes), or null if none."),
    profile: profileName.nullable().describe("Profile that should answer the chat, or null to remove the route."),
  },
  covers: [CHANNELS_PUT],
  run: (input) => channels({ kind: "route", platform: input.platform, chatId: input.chat_id,
    expectedProfile: input.expected_profile, profile: input.profile }),
});

/** Render a QR matrix of 0/1 rows as text, two rows a line, dark modules drawn. */
export function qrText(rows: string[]) {
  const lines: string[] = [];
  for (let y = 0; y < rows.length; y += 2) {
    let line = "";
    for (let x = 0; x < rows[y].length; x += 1) {
      const top = rows[y][x] === "1";
      const bottom = rows[y + 1]?.[x] === "1";
      line += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

async function whatsappLink(body: unknown) {
  const parsed = whatsappLinkRequest.safeParse(body);
  if (!parsed.success) throw new McpToolError("Invalid WhatsApp setup request.", { status: 422 });
  try {
    const payload = await workspaceRequest("/workspace/channels/whatsapp", parsed.data, "POST");
    if (parsed.data.action !== "start" && parsed.data.action !== "status") {
      if (!whatsappLinkReceipt.safeParse(payload).success) throw new McpToolError("The agent returned an invalid WhatsApp setup response.");
      return { ok: true };
    }
    const result = whatsappLinkStatus.safeParse(payload);
    if (!result.success) throw new McpToolError("The agent returned an invalid WhatsApp setup response.");
    const { qr, ...status } = result.data;
    return { ...status, qrCode: qr ? qrText(qr) : null };
  } catch (error) {
    if (error instanceof McpToolError) throw error;
    if (error instanceof ApiError || (error instanceof WorkspaceRequestError && error.status !== 404)) {
      throw new McpToolError(error.message, { status: error.status });
    }
    throw new McpToolError("Linking WhatsApp requires an updated, running OMA Agent.");
  }
}

const WHATSAPP = "route:app/api/workspace/channels/whatsapp/route.ts#POST";
const pairingId = z.string().regex(/^[A-Za-z0-9_-]{22}$/).describe("pairingId from start_whatsapp_link.");

const startWhatsappLink = defineTool({
  name: "start_whatsapp_link",
  title: "Start WhatsApp link",
  description: "Start linking a personal WhatsApp account to OMA. Returns a pairingId and, once ready, a QR code drawn in text: the owner "
    + "scans it in WhatsApp → Linked devices. Poll read_whatsapp_link until connected, then finish_whatsapp_link with apply.",
  access: "write",
  openWorld: true,
  input: { reset: z.boolean().optional().describe("Forget the currently linked WhatsApp account and link a new one.") },
  covers: [WHATSAPP],
  run: (input) => whatsappLink({ action: "start", reset: Boolean(input.reset) }),
});

const readWhatsappLink = defineTool({
  name: "read_whatsapp_link",
  title: "Read WhatsApp link",
  description: "Check a WhatsApp link started with start_whatsapp_link: its state (starting, waiting, connected, error, expired, cancelled) and the current QR code.",
  access: "read",
  input: { pairing_id: pairingId },
  covers: [WHATSAPP],
  run: (input) => whatsappLink({ action: "status", pairingId: input.pairing_id }),
});

const finishWhatsappLink = defineTool({
  name: "finish_whatsapp_link",
  title: "Finish WhatsApp link",
  description: "Apply a connected WhatsApp link so OMA starts answering on it, or cancel a pending link.",
  access: "write",
  input: { pairing_id: pairingId, action: z.enum(["apply", "cancel"]).describe("apply once connected, or cancel.") },
  covers: [WHATSAPP],
  run: (input) => whatsappLink({ action: input.action, pairingId: input.pairing_id }),
});

// ---------------------------------------------------------------- Hosting and Console URL

const readConsoleUrl = defineTool({
  name: "read_console_url",
  title: "Read Console URL",
  description: "Read the public URL this Console is reached at, and whether the host has applied it.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/console-domain/route.ts#GET"],
  run: (_input, context) => callConsoleHandler(consoleDomainResponse, context, { path: "/api/settings/console-domain" }),
});

const setConsoleUrl = defineTool({
  name: "set_console_url",
  title: "Set Console URL",
  description: "Change the public URL this Console is reached at (scheme and host only, such as https://oma.example.com). The owner "
    + "must then open Console at the new address; a wrong URL can make Console unreachable until fixed on the host.",
  access: "write",
  destructive: true,
  idempotent: true,
  input: { url: z.string().min(1).max(512).describe("New Console URL, without path, query or credentials.") },
  covers: ["route:app/api/settings/console-domain/route.ts#POST"],
  run: (input, context) => callConsoleHandler(consoleDomainResponse, context, { path: "/api/settings/console-domain", body: { url: input.url } }),
});

const analyticsHandler: typeof analyticsResponse = (request, session) => analyticsResponse(request, session, rememberAnalytics);

const readProductAnalytics = defineTool({
  name: "read_product_analytics",
  title: "Read product analytics",
  description: "Whether this installation sends OMA anonymous product analytics (Settings → Privacy), and its anonymous "
    + "installation ID. It covers the Console, the CLI and the agents; no content is ever sent.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/analytics/route.ts#GET", "page:app/(console)/(workspace)/settings/privacy/page.tsx"],
  run: (_input, context) => callConsoleHandler(analyticsHandler, context, { path: "/api/settings/analytics" }),
});

const setProductAnalytics = defineTool({
  name: "set_product_analytics",
  title: "Turn product analytics on or off",
  description: "Turn this installation's anonymous product analytics on or off for the Console, the CLI and the agents "
    + "(the Settings → Privacy switch). Applies at once.",
  access: "write",
  idempotent: true,
  input: { enabled: z.boolean().describe("true to send anonymous usage data to OMA, false to send none.") },
  covers: ["route:app/api/settings/analytics/route.ts#POST"],
  run: async (input, context) => {
    const result = await callConsoleHandler(analyticsHandler, context, { path: "/api/settings/analytics", body: { enabled: input.enabled } });
    refreshConsole("/settings/privacy");
    return result;
  },
});

const readUpdates = defineTool({
  name: "read_updates",
  title: "Read OMA updates",
  description: "Read the installed OMA version, whether a newer release is out (Settings → Updates & backups), and how a running or the last update went. "
    + "Pass check to ask the release server now instead of using the last hourly check.",
  access: "read",
  input: { check: z.boolean().optional().describe("true to look for a newer release now.") },
  covers: ["route:app/api/settings/updates/route.ts#GET", "page:app/(console)/(workspace)/settings/updates/page.tsx"],
  run: (input, context) => callConsoleHandler(updatesResponse, context, { path: "/api/settings/updates", ...(input.check && { body: { action: "check" } }) }),
});

const updateOma = defineTool({
  name: "update_oma",
  title: "Update OMA",
  description: "Update this OMA installation to the newer release read_updates reports. Ask the owner first: agents and chat pause during the switch, "
    + "work in progress stops, and this connection drops while the Console restarts. OMA goes back to the old version if the update fails. "
    + "Returns at once; follow it with read_updates.",
  access: "write",
  destructive: true,
  input: { version: z.string().regex(/^\d+\.\d+\.\d+$/).describe("latest from read_updates.") },
  covers: ["route:app/api/settings/updates/route.ts#POST"],
  run: (input, context) => callConsoleHandler(updatesResponse, context, { path: "/api/settings/updates", body: { action: "apply", version: input.version } }),
});

const backupsPath = "/api/settings/backups";
const backupInput = { id: z.string().min(1).max(80).describe("A backup's id from read_backups.") };

const readBackups = defineTool({
  name: "read_backups",
  title: "Read OMA backups",
  description: "List the backups of OMA's own data on its host (Settings → Updates & backups): when each was made, its OMA version and size, and whether OMA can go back to it. "
    + "Also the free disk space, and how a running or the last backup or rollback went. Hosted apps aren't in these backups.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/backups/route.ts#GET", "page:app/(console)/(workspace)/settings/updates/page.tsx"],
  run: (_input, context) => callConsoleHandler(backupsResponse, context, { path: backupsPath }),
});

const createBackup = defineTool({
  name: "create_backup",
  title: "Back up OMA",
  description: "Make a backup of OMA's data on its host. Agents and the Console pause for a moment at the end, work in progress stops, and this connection may drop. "
    + "Returns at once; follow it with read_backups.",
  access: "write",
  input: {},
  covers: ["route:app/api/settings/backups/route.ts#POST"],
  run: (_input, context) => callConsoleHandler(backupsResponse, context, { path: backupsPath, body: { action: "create" } }),
});

const rollBackOma = defineTool({
  name: "roll_back_oma",
  title: "Roll OMA back",
  description: "Put OMA back to a backup: its data and its OMA version. Ask the owner first: campaigns, chats, settings, keys and the owner's password all go back to that time, "
    + "this connection may stop working, and running campaigns come back paused because they could publish again what they published since. "
    + "OMA saves today's data as a new backup first. Returns at once; follow it with read_backups.",
  access: "write",
  destructive: true,
  input: backupInput,
  covers: ["route:app/api/settings/backups/route.ts#POST"],
  run: (input, context) => callConsoleHandler(backupsResponse, context, { path: backupsPath, body: { action: "rollback", id: input.id } }),
});

const deleteBackup = defineTool({
  name: "delete_backup",
  title: "Delete an OMA backup",
  description: "Delete one backup from OMA's host for good. Ask the owner first.",
  access: "write",
  destructive: true,
  input: backupInput,
  covers: ["route:app/api/settings/backups/route.ts#POST"],
  run: (input, context) => callConsoleHandler(backupsResponse, context, { path: backupsPath, body: { action: "delete", id: input.id } }),
});

const readHosting = defineTool({
  name: "read_hosting",
  title: "Read hosting",
  description: "Read how this OMA installation is reached: hosting mode (local, direct, external, tunnel, managed-tunnel, public-http), "
    + "Console URL, whether it is applied, connector state, public-access confirmation, and any change in progress.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/hosting/route.ts#GET", "page:app/(console)/(workspace)/settings/hosting/page.tsx"],
  run: (_input, context) => callConsoleHandler(hostingResponse, context, { path: "/api/settings/hosting" }),
});

const changeHosting = defineTool({
  name: "change_hosting",
  title: "Change hosting",
  description: "Preview (plan), apply or resume a hosting change, or confirm public access, as Settings → Hosting does. Plan first and "
    + "show the owner the result; apply changes how OMA is reached from the internet. Tunnel connector and enrollment credentials are "
    + "accepted only from the private loopback Console or the host CLI, so they can't be sent here.",
  access: "write",
  destructive: true,
  openWorld: true,
  input: {
    action: z.enum(["plan", "apply", "resume", "confirm-public-access"]).describe("plan previews, apply makes the change, resume restarts a managed tunnel, confirm-public-access records that the public address works."),
    mode: z.enum(["local", "direct", "external", "tunnel", "managed-tunnel", "public-http"]).describe("Hosting mode (public-http only with confirm-public-access)."),
    console_url: z.string().max(512).optional().describe("Public Console URL; required for tunnel and confirm-public-access."),
    acme_email: z.string().max(254).optional().describe("Email for TLS certificates (direct mode)."),
    bind_address: z.string().max(45).optional().describe("Address to listen on."),
    http_port: z.number().int().min(1).max(65535).optional().describe("HTTP port."),
    trusted_proxy_ips: z.array(z.string().max(64)).max(32).optional().describe("Reverse proxy IPs to trust (external mode)."),
    provisioning_url: z.string().max(2048).optional().describe("Managed tunnel provisioning URL."),
    installation_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional().describe("Managed tunnel installation id."),
  },
  covers: ["route:app/api/settings/hosting/route.ts#POST"],
  run: (input, context) => {
    const body = input.action === "confirm-public-access"
      ? { action: input.action, mode: input.mode, consoleUrl: input.console_url }
      : Object.fromEntries(Object.entries({
        action: input.action, mode: input.mode, consoleUrl: input.console_url, acmeEmail: input.acme_email,
        bindAddress: input.bind_address, httpPort: input.http_port, trustedProxyIps: input.trusted_proxy_ips,
        provisioningUrl: input.provisioning_url, installationId: input.installation_id,
      }).filter(([, value]) => value !== undefined));
    return callConsoleHandler(hostingResponse, context, { path: "/api/settings/hosting", body });
  },
});

// ---------------------------------------------------------------- Default agent tools

const readDefaultAgentTools = defineTool({
  name: "read_default_agent_tools",
  title: "Read default agent tools",
  description: "List the local apps the default agent (the one you chat with) can use, whether each is connected, and the revision for set_default_agent_tool.",
  access: "read",
  input: {},
  covers: ["route:app/api/settings/default-tools/route.ts#GET"],
  run: (_input, context) => callConsoleHandler(defaultAgentToolsResponse, context, { path: "/api/settings/default-tools" }),
});

const setDefaultAgentTool = defineTool({
  name: "set_default_agent_tool",
  title: "Connect default agent tool",
  description: "Connect or disconnect one local app for the default agent. Pass the revision read_default_agent_tools returned.",
  access: "write",
  idempotent: true,
  input: {
    revision: z.string().regex(/^[a-f0-9]{64}$/).describe("revision from read_default_agent_tools."),
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(64).describe("App id from read_default_agent_tools apps[].id."),
    connect: z.boolean().describe("true to connect, false to disconnect."),
  },
  covers: ["route:app/api/settings/default-tools/route.ts#POST"],
  run: (input, context) => callConsoleHandler(defaultAgentToolsResponse, context, { path: "/api/settings/default-tools", body: input }),
});

// ---------------------------------------------------------------- External MCPs

const EXTERNAL_POST = "route:app/api/external-mcps/route.ts#POST";
const externalId = z.string().regex(/^workspace_[a-f0-9]{32}$/).describe("External MCP id from list_external_mcps endpoints[].id.");
const externalMcps = (context: ToolContext, body?: object) =>
  callConsoleHandler(externalMcpResponse, context, { path: "/api/external-mcps", body });

const listExternalMcps = defineTool({
  name: "list_external_mcps",
  title: "List external MCPs",
  description: "List the external MCP servers registered for OMA's agents: name, URL, status, tool count, auth kind and whether OAuth is "
    + "authorized. Header values are never returned, only whether some are saved.",
  access: "read",
  input: {},
  covers: ["route:app/api/external-mcps/route.ts#GET", "page:app/external-mcps/page.tsx"],
  run: (_input, context) => externalMcps(context),
});

const registerExternalMcp = defineTool({
  name: "register_external_mcp",
  title: "Register external MCP",
  app: "secret",
  description: "Register a public HTTPS MCP server (port 443) for OMA's agents, with no credentials, with OAuth (then call "
    + "start_external_mcp_oauth) or with header credentials such as an API key. Header values are never taken here: name the headers, and "
    + "the result has status needs_owner and a Console link where the owner enters the values, which registers the server.",
  access: "write",
  input: {
    name: z.string().min(1).max(120).describe("Display name."),
    url: z.string().min(1).max(2048).describe("Public HTTPS MCP endpoint URL."),
    auth: z.enum(["none", "oauth", "headers"]).optional().describe("none (default), oauth, or headers with header_names."),
    header_names: z.array(z.string().regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]{1,64}$/)).min(1).max(8).optional()
      .describe("With auth headers: the names of the headers the server needs, such as Authorization or X-Api-Key. Names only, never values."),
  },
  covers: [EXTERNAL_POST],
  run: async (input, context) => {
    const server = { action: "register", name: input.name, url: input.url };
    if (input.auth !== "headers") return externalMcps(context, { ...server, ...(input.auth === "oauth" && { auth: "oauth" }) });
    const names = [...new Set((input.header_names ?? []).map((name) => name.toLowerCase()))];
    if (!names.length) throw new McpToolError("Name the headers the server needs in header_names.", { status: 422 });
    const destination = destinationUrl(input.url);
    if (!destination.startsWith("https://")) throw new McpToolError("Use a public HTTPS address for the MCP server.", { status: 422 });
    return askOwner(context, {
      title: "Connect an MCP server", refresh: ["/external-mcps"],
      fields: names.map((name) => ({ name, label: `${name} header`, destination, maxLength: 1024,
        hint: name === "authorization" ? "The whole value, usually Bearer and then the key." : undefined })),
      save: (headers, later) => externalMcps(later, { ...server, headers }),
    });
  },
});

const testExternalMcp = defineTool({
  name: "test_external_mcp",
  title: "Test external MCP",
  description: "Connect to a registered external MCP server and list its tools, updating its status and tool count.",
  access: "write",
  idempotent: true,
  openWorld: true,
  input: { id: externalId },
  covers: [EXTERNAL_POST],
  run: (input, context) => externalMcps(context, { action: "test", id: input.id }),
});

const revokeExternalMcp = defineTool({
  name: "revoke_external_mcp",
  title: "Revoke external MCP",
  description: "Remove a registered external MCP server and its saved credentials; agents stop using it.",
  access: "write",
  destructive: true,
  input: { id: externalId },
  covers: [EXTERNAL_POST],
  run: (input, context) => externalMcps(context, { action: "revoke", id: input.id }),
});

const startExternalMcpOauth = defineTool({
  name: "start_external_mcp_oauth",
  title: "Start external MCP OAuth",
  description: "Start OAuth for an external MCP registered with auth oauth. Returns flow.flow_id and, once ready, flow.authorization_url: "
    + "the owner opens it in a browser where they are signed in to Console, approves, and the provider returns to Console. Poll with "
    + "check_external_mcp_oauth until approved.",
  access: "write",
  openWorld: true,
  input: { id: externalId },
  covers: [EXTERNAL_POST],
  run: (input, context) => {
    // The provider returns the browser to the Console's public address; without one it would return to an internal one.
    if (!URL.parse(process.env.OMA_APP_URL ?? "")) {
      throw new McpToolError("This Console has no public address (OMA_APP_URL) for the OAuth return. Start OAuth from External MCPs in Console.");
    }
    return externalMcps(context, { action: "authorize", id: input.id });
  },
});

const checkExternalMcpOauth = defineTool({
  name: "check_external_mcp_oauth",
  title: "Check external MCP OAuth",
  description: "Check an OAuth flow started with start_external_mcp_oauth: starting, authorization_required (with the URL), approved or error.",
  access: "read",
  input: { id: externalId, flow_id: z.string().regex(/^[A-Za-z0-9_-]{32}$/).describe("flow.flow_id from start_external_mcp_oauth.") },
  covers: [EXTERNAL_POST],
  run: (input, context) => externalMcps(context, { action: "oauth-status", id: input.id, flow_id: input.flow_id }),
});

// ---------------------------------------------------------------- Apps

const APPS_GET = "route:app/api/apps/[[...segments]]/route.ts#GET";
const APPS_POST = "route:app/api/apps/[[...segments]]/route.ts#POST";
const appIdInput = z.string().regex(/^[a-z][a-z0-9-]{1,30}$/).describe("Catalog app id from list_apps, such as wordpress.");
const deploymentInput = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).describe("Deployment id from list_apps apps[].deployment.deployment_id.");

function apps(context: ToolContext, segments: string[], body?: object) {
  return callConsoleHandler((request, getOwner) => appsResponse(request, segments, getOwner), context,
    { path: "/api/apps" + segments.map((segment) => "/" + encodeURIComponent(segment)).join(""), body });
}

const listApps = defineTool({
  name: "list_apps",
  title: "List apps",
  description: "List the self-hosted apps OMA can run on this host (WordPress, newsletters, analytics…): what each does, whether it is "
    + "installed and running, its URL, the install settings it takes, and which campaigns use it.",
  access: "read",
  input: {},
  covers: [APPS_GET, "page:app/apps/page.tsx"],
  run: async (_input, context) => {
    const [inventory, { records }] = await Promise.all([apps(context, []), loadAgentWorkspace()]);
    return { ...(inventory as object), usage: records ? appUsage(records.campaigns) : null };
  },
});

const readAppSettings = defineTool({
  name: "read_app_settings",
  title: "Read app settings",
  description: "Read an installed app's operator settings (passwords show only whether they are set) and its last configuration result.",
  access: "read",
  input: { app_id: appIdInput },
  covers: [APPS_GET],
  run: (input, context) => apps(context, [input.app_id, "config"]),
});

const saveAppSettings = defineTool({
  name: "save_app_settings",
  title: "Save app settings",
  app: "secret",
  description: "Change an installed app's settings, by field name from read_app_settings; null clears a value. Passwords are "
    + "never taken here: name them in `ask_owner_for`, and the result has status needs_owner and a Console link where the owner enters them, "
    + "which saves the other values too. The host applies and checks them (can take a few minutes); a refused change keeps the previous settings.",
  access: "write",
  idempotent: true,
  input: {
    app_id: appIdInput,
    deployment_id: deploymentInput,
    values: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,47}$/), z.string().max(512).nullable()).describe("Setting values by field name."),
    ask_owner_for: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,47}$/)).max(32).optional().describe("Password fields the owner should enter through a link, by field name."),
  },
  covers: [APPS_POST],
  run: async (input, context) => {
    const changed = Object.entries(input.values).filter(([, value]) => value !== null).map(([name]) => name);
    const asked = [...new Set(input.ask_owner_for ?? [])];
    const save = (later: ToolContext, values: object) => apps(later, [input.app_id, "config"], { deployment_id: input.deployment_id, values });
    if (!changed.length && !asked.length) return save(context, input.values);
    const config = await apps(context, [input.app_id, "config"]) as AppConfig;
    const passwords = new Map(config.fields.filter((field) => field.type === "password").map((field) => [field.name, field]));
    if (changed.some((name) => passwords.has(name))) throw secretInArguments("app passwords", "Name them in ask_owner_for and give the owner the link.");
    if (!asked.length) return save(context, input.values);
    if (asked.some((name) => !passwords.has(name))) throw new McpToolError("ask_owner_for takes only password fields from read_app_settings.", { status: 422 });
    if (config.deployment_id !== input.deployment_id) throw new McpToolError("The app was replaced. Read its settings again.", { status: 409 });
    // The app sends X_PASSWORD to X_HOST, so the owner sees that host as this save leaves it, not only the app's name.
    const usedAt = (name: string) => {
      const host = config.fields.find((field) => field.type !== "password" && field.name === name.replace(/PASSWORD$/, "HOST"));
      return host && ((host.name in input.values ? input.values[host.name] : host.value) || host.default);
    };
    return askOwner(context, {
      title: "Add app passwords", refresh: ["/apps"],
      fields: asked.map((name) => ({ name, label: passwords.get(name)?.label ?? name, hint: passwords.get(name)?.help,
        destination: [usedAt(name), `the ${input.app_id} app on this host`].filter(Boolean).join(", through "), maxLength: 512, verbatim: true })),
      save: async (secrets, later) => { await save(later, { ...input.values, ...secrets }); },
    });
  },
});

const readAppDomains = defineTool({
  name: "read_app_domains",
  title: "Read app domains",
  description: "Read an app's public routes and the custom domains on each, with public-access confirmation and the revision change_app_domain needs.",
  access: "read",
  input: { app_id: appIdInput },
  covers: [APPS_GET],
  run: (input, context) => apps(context, [input.app_id, "domains"]),
});

const changeAppDomain = defineTool({
  name: "change_app_domain",
  title: "Change app domain",
  description: "Add or remove a custom domain on an app's public route, or confirm a domain's public access works. Point DNS at this host before adding.",
  access: "write",
  destructive: true,
  openWorld: true,
  input: {
    app_id: appIdInput,
    action: z.enum(["add", "remove", "confirm-public-access"]).describe("What to do."),
    route: z.string().regex(/^[a-z][a-z0-9-]*$/).describe("Route name from read_app_domains routes[].name."),
    host: z.string().max(254).describe("DNS hostname without scheme, port or path."),
    revision: z.string().regex(/^[a-f0-9]{64}$/).optional().describe("public_access[].revision from read_app_domains; required to confirm."),
  },
  covers: [APPS_POST],
  run: (input, context) => apps(context, [input.app_id, "domains"], {
    action: input.action, route: input.route, host: input.host, ...(input.action === "confirm-public-access" && { revision: input.revision }),
  }),
});

const planAppChange = defineTool({
  name: "plan_app_change",
  title: "Plan app change",
  app: "secret",
  description: "Preview an app change: initialize the app host (init), install an app, start/stop/restart/remove a deployment, or turn "
    + "the Camofox browser on or off (camofox). Returns the steps and a plan_id valid for 5 minutes; show the steps to the owner, then "
    + "run it with confirm_app_change. Installing an app with secret settings answers needs_owner with a Console link where the owner enters "
    + "them; the plan is then `result` in check_secret_request. Removing an app used by a campaign is refused.",
  access: "write",
  input: {
    action: z.enum(["init", "install", "start", "stop", "restart", "remove", "camofox"]).describe("The change to plan."),
    app_id: appIdInput.optional().describe("App id; for install, start, stop, restart and remove."),
    deployment_id: deploymentInput.optional().describe("Deployment id; for start, stop, restart and remove."),
    settings: z.record(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/), z.string().max(4096)).optional()
      .describe("Non-secret install settings by name (list_apps apps[].settings). The owner enters secret ones through a link."),
    ask_owner_for: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/)).max(32).optional()
      .describe("For install: optional secret settings the owner should also enter. Required ones are always asked for."),
    enabled: z.boolean().optional().describe("For camofox: true to turn it on."),
  },
  covers: [APPS_POST],
  run: async (input, context) => {
    if (input.action === "install") {
      const inventory = await apps(context, []) as AppInventory;
      const app = inventory.apps.find((item) => item.app_id === input.app_id);
      const secrets = app?.settings.filter((item) => item.secret) ?? [];
      if (secrets.some(({ name }) => input.settings && name in input.settings)) {
        throw secretInArguments("secret install settings", "Leave them out of settings and give the owner the link.");
      }
      const asked = input.ask_owner_for ?? [];
      if (asked.some((name) => !secrets.some((item) => item.name === name))) {
        throw new McpToolError("ask_owner_for takes only secret settings from list_apps.", { status: 422 });
      }
      const needed = secrets.filter(({ name, required }) => required || asked.includes(name));
      if (app && needed.length) {
        return askOwner(context, {
          title: `Install ${app.name}`,
          fields: needed.map(({ name, description }) => ({ name, label: name, hint: description, destination: `the ${app.name} app on this host`,
            maxLength: 4096, verbatim: true })),
          // The plan's steps hide the values, and its id works only for this owner.
          save: (values, later) => apps(later, ["plan"], { action: "install", app_id: app.app_id, settings: { ...input.settings, ...values } }),
        });
      }
    }
    const body = input.action === "init" ? { action: "init" }
      : input.action === "camofox" ? { action: "camofox", enabled: input.enabled }
        : input.action === "install" ? { action: "install", app_id: input.app_id, ...(input.settings && { settings: input.settings }) }
          : { action: input.action, app_id: input.app_id, deployment_id: input.deployment_id };
    return apps(context, ["plan"], body);
  },
});

const confirmAppChange = defineTool({
  name: "confirm_app_change",
  title: "Run app change",
  description: "Run a change planned with plan_app_change. Returns an operation id; follow it with read_app_operation. Removing an app deletes it from the host.",
  access: "write",
  destructive: true,
  input: { plan_id: z.string().max(1024).describe("plan_id from plan_app_change.") },
  covers: [APPS_POST],
  run: (input, context) => apps(context, ["operations"], { plan_id: input.plan_id }),
});

const readAppOperation = defineTool({
  name: "read_app_operation",
  title: "Read app operation",
  description: "Read the status and progress of an app change started with confirm_app_change.",
  access: "read",
  input: { operation_id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/).describe("operation_id from confirm_app_change.") },
  covers: [APPS_GET],
  run: (input, context) => apps(context, ["operations", input.operation_id]),
});

const readCamofox = defineTool({
  name: "read_camofox",
  title: "Read Camofox",
  description: "Read whether the Camofox browser the agents use for sign-ins and forms is enabled, running and healthy.",
  access: "read",
  input: {},
  covers: [APPS_GET],
  run: (_input, context) => apps(context, ["camofox"]),
});

const readWordpressBrand = defineTool({
  name: "read_wordpress_brand",
  title: "Read WordPress brand preview",
  description: "Preview what applying the brand would set on the OMA-managed WordPress site: name, tagline, colours, fonts, logo, warnings and the deployment.",
  access: "read",
  input: {},
  covers: [APPS_GET],
  run: async (_input, context) => {
    const { logo, ...preview } = await apps(context, ["wordpress", "brand"]) as { logo?: string | null };
    // The logo is a PNG data URL of up to 3 MB; report it rather than send it.
    return { ...preview, logo: logo ? { mediaType: "image/png", bytes: Math.floor((logo.length - logo.indexOf(",") - 1) * 3 / 4) } : null };
  },
});

const applyWordpressBrand = defineTool({
  name: "apply_wordpress_brand",
  title: "Apply brand to WordPress",
  description: "Apply the brand (colours, fonts, logo, name) to the OMA-managed WordPress site by rebuilding its theme. Can take several minutes.",
  access: "write",
  idempotent: true,
  input: { deployment_id: deploymentInput.describe("WordPress deployment id from read_wordpress_brand deployment.deploymentId.") },
  covers: [APPS_POST],
  run: (input, context) => apps(context, ["wordpress", "brand"], { deploymentId: input.deployment_id }),
});

// ---------------------------------------------------------------- Account and v1 API resources

const V1 = "route:app/api/v1/[...segments]/route.ts#";

const readProfile = defineTool({
  name: "read_profile",
  title: "Read profile",
  description: "Read the installation owner's account: id and email.",
  access: "read",
  input: {},
  covers: [V1 + "GET"],
  run: async (_input, context) => {
    const user = findUser(context.user.id);
    if (!user) throw new McpToolError("The owner account was not found.");
    return userRead(user);
  },
});

const integrationIdInput = z.string().uuid().describe("MCP integration id from list_mcp_integrations.");
/** The kind of credential, never the credential: the owner enters that through a link. */
const integrationAuth = z.discriminatedUnion("type", [
  z.object({ type: z.literal("none") }),
  z.object({ type: z.literal("bearer") }),
  z.object({ type: z.literal("api_key"), header_name: z.string().min(1).max(128) }),
  z.object({ type: z.literal("basic"), username: z.string().min(1).max(512) }),
]);
const integrationFields = {
  url: z.string().min(1).max(2048),
  transport: z.enum(["streamable_http", "sse"]).optional().describe("MCP transport (default streamable_http)."),
  is_enabled: z.boolean().optional().describe("Whether the integration is in use (default true)."),
  auth: integrationAuth.optional()
    .describe("none (also clears saved credentials), bearer, api_key {header_name} or basic {username}. For the last three the owner enters the token, key or password through a Console link; never send it here."),
};

const integrationErrors: Record<string, string> = {
  MCP_INTEGRATION_ALREADY_EXISTS: "An MCP integration with this address already exists.",
  MCP_INTEGRATION_NOT_FOUND: "This MCP integration was removed.",
  INTEGRATION_AUTH_REQUIRES_HTTPS: "Use HTTPS for an MCP server with credentials.",
  INTEGRATION_CREDENTIAL_STORAGE_UNAVAILABLE: "This Console can’t store credentials: its encryption key isn’t set.",
};

/** Ask for an integration's credential, then `save` it with the rest. `destination` is the server it will be sent to. */
function askForIntegrationSecret(context: ToolContext, auth: Exclude<z.infer<typeof integrationAuth>, { type: "none" }>, destination: string,
                                 save: (auth: IntegrationAuth) => unknown) {
  const [label, complete] = auth.type === "bearer" ? ["Bearer token", (secret: string): IntegrationAuth => ({ ...auth, token: secret })] as const
    : auth.type === "api_key" ? [`API key (${auth.header_name})`, (secret: string): IntegrationAuth => ({ ...auth, key: secret })] as const
      : [`Password for ${auth.username}`, (secret: string): IntegrationAuth => ({ ...auth, password: secret })] as const;
  return askOwner(context, {
    title: "Connect an MCP server",
    fields: [{ name: "secret", label, destination, maxLength: 8192, verbatim: auth.type === "basic",
      hint: auth.type === "bearer" ? "Without the word Bearer." : undefined }],
    save: async ({ secret }) => {
      try {
        return save(complete(secret));
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        // Field problems name the rule that failed and never repeat the value.
        const issue = Array.isArray(error.detail) ? (error.detail[0] as { msg?: string } | undefined)?.msg?.replace(/^Value error, /, "") : undefined;
        throw new McpToolError(integrationErrors[error.message] ?? (issue ? issue + "." : "Check the credential and try again."));
      }
    },
  });
}

/** Stands in for the credential while everything around it is checked. */
const placeholder = (auth: z.infer<typeof integrationAuth>): IntegrationAuth => auth.type === "bearer" ? { ...auth, token: "x" }
  : auth.type === "api_key" ? { ...auth, key: "x" } : auth.type === "basic" ? { ...auth, password: "x" } : auth;

/** The API body without the fields the caller left out, as a JSON client sends it. */
const defined = (value: object) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));

const listMcpIntegrations = defineTool({
  name: "list_mcp_integrations",
  title: "List MCP integrations",
  description: "List the MCP integrations saved on the owner's account (the /api/v1 mcp-integrations resource): name, URL, transport, "
    + "enabled, auth type and whether credentials are saved. Credentials are never returned.",
  access: "read",
  input: {
    limit: z.number().int().min(1).max(200).optional().describe("Page size (default 50)."),
    offset: z.number().int().min(0).optional().describe("Items to skip (default 0)."),
  },
  covers: [V1 + "GET"],
  run: async (input, context) => listIntegrations(context.user.id, { limit: input.limit ?? 50, offset: input.offset ?? 0 }),
});

const readMcpIntegration = defineTool({
  name: "read_mcp_integration",
  title: "Read MCP integration",
  description: "Read one MCP integration saved on the owner's account. Credentials are never returned.",
  access: "read",
  input: { integration_id: integrationIdInput },
  covers: [V1 + "GET"],
  run: async (input, context) => getIntegration(context.user.id, input.integration_id),
});

const addMcpIntegration = defineTool({
  name: "add_mcp_integration",
  title: "Add MCP integration",
  app: "secret",
  description: "Save an MCP integration on the owner's account (the /api/v1 mcp-integrations resource). When `auth` needs a "
    + "credential, nothing is saved yet: the result has status needs_owner and a Console link where the owner enters it. Credentials are encrypted "
    + "and never returned.",
  access: "write",
  input: {
    name: z.string().min(1).max(100).describe("Display name."),
    url: integrationFields.url.describe("MCP server URL (HTTPS when authenticated)."),
    transport: integrationFields.transport,
    is_enabled: integrationFields.is_enabled,
    auth: integrationFields.auth,
  },
  covers: [V1 + "POST"],
  run: async (input, context) => {
    const { auth } = input;
    if (!auth || auth.type === "none") return createIntegration(context.user.id, parseMcpIntegrationCreate(defined(input)));
    const { url } = parseMcpIntegrationCreate(defined({ ...input, auth: placeholder(auth) }));
    return askForIntegrationSecret(context, auth, url,
      (complete) => createIntegration(context.user.id, parseMcpIntegrationCreate(defined({ ...input, auth: complete }))));
  },
});

const updateMcpIntegration = defineTool({
  name: "update_mcp_integration",
  title: "Update MCP integration",
  app: "secret",
  description: "Change an MCP integration's name, URL, transport, enabled state or credentials (auth none clears them). Omitted "
    + "fields keep their saved values. When `auth` needs a credential, nothing is saved yet: the result has status needs_owner and a Console link "
    + "where the owner enters it.",
  access: "write",
  idempotent: true,
  input: {
    integration_id: integrationIdInput,
    name: z.string().min(1).max(100).optional().describe("Display name."),
    url: integrationFields.url.optional().describe("New MCP server URL (HTTPS when authenticated)."),
    transport: integrationFields.transport,
    is_enabled: integrationFields.is_enabled,
    auth: integrationFields.auth,
  },
  covers: [V1 + "PATCH"],
  run: async (input, context) => {
    const { integration_id: id, ...update } = input;
    const { auth } = update;
    if (!auth || auth.type === "none") return updateIntegration(context.user.id, id, parseMcpIntegrationUpdate(defined(update)));
    const url = parseMcpIntegrationUpdate(defined({ ...update, auth: placeholder(auth) })).url ?? getIntegration(context.user.id, id).url;
    return askForIntegrationSecret(context, auth, url,
      (complete) => updateIntegration(context.user.id, id, parseMcpIntegrationUpdate(defined({ ...update, url, auth: complete }))));
  },
});

const removeMcpIntegration = defineTool({
  name: "remove_mcp_integration",
  title: "Remove MCP integration",
  description: "Delete an MCP integration and its saved credentials from the owner's account.",
  access: "write",
  destructive: true,
  input: { integration_id: integrationIdInput },
  covers: [V1 + "DELETE"],
  run: async (input, context) => {
    deleteIntegration(context.user.id, input.integration_id);
    return { removed: true };
  },
});

// ---------------------------------------------------------------- Health

const readHealth = defineTool({
  name: "read_health",
  title: "Read health",
  description: "Check that Console is up and its database is ready (the /health and /health/ready checks), and whether OMA's agent workspace answers.",
  access: "read",
  input: {},
  covers: ["route:app/health/route.ts#GET", "route:app/health/ready/route.ts#GET"],
  run: async () => {
    let database = "ok";
    try {
      loadSettings();
      getDb().prepare("SELECT 1").get();
    } catch {
      database = "unavailable";
    }
    const { records, error } = await loadAgentWorkspace();
    return {
      status: database === "ok" ? "ok" : "unavailable",
      database,
      agentWorkspace: records ? "ok" : error ? "unavailable" : "not configured",
      ...(error && { agentWorkspaceError: error }),
    };
  },
});

export const area: ToolArea = {
  tools: [
    readTimeZone, setTimeZone,
    readAgentModel, readModelCatalog, saveAgentModel, requestAgentKeys, checkSecretRequest, openSecretForm,
    startProviderSignIn, checkProviderSignIn, cancelProviderSignIn, disconnectProvider,
    readChannels, setChannelEnabled, saveChannelConnection, setChatRoute, startWhatsappLink, readWhatsappLink, finishWhatsappLink,
    readConsoleUrl, setConsoleUrl, readHosting, changeHosting, readProductAnalytics, setProductAnalytics,
    readUpdates, updateOma,
    readBackups, createBackup, rollBackOma, deleteBackup,
    readDefaultAgentTools, setDefaultAgentTool,
    listExternalMcps, registerExternalMcp, testExternalMcp, revokeExternalMcp, startExternalMcpOauth, checkExternalMcpOauth,
    listApps, readAppSettings, saveAppSettings, readAppDomains, changeAppDomain, planAppChange, confirmAppChange, readAppOperation,
    readCamofox, readWordpressBrand, applyWordpressBrand,
    readProfile, listMcpIntegrations, readMcpIntegration, addMcpIntegration, updateMcpIntegration, removeMcpIntegration,
    readHealth,
  ],
  excluded: {
    "route:app/api/secrets/[id]/route.ts#GET": "Lets the secret form in the chat check it can reach Console; it returns nothing about a request.",
    "route:app/api/secrets/[id]/route.ts#OPTIONS": "The browser's cross-origin preflight for the secret form.",
    "action:app/actions/secrets.ts#saveSecretRequestAction": "The owner enters secrets here in Console so they never pass through MCP; the tool that needs one makes the link and check_secret_request follows it.",
    "route:app/api/agent/claude-sign-in/route.ts#POST": "The owner signs in on Claude's page from Console, and the result is a model key; MCP clients ask for one with a secret form.",
    "route:app/api/settings/mcp-keys/route.ts#GET": "MCP API keys are managed only by the signed-in owner in Console, never by a key holder.",
    "route:app/api/settings/mcp-keys/route.ts#POST": "A key must not be able to mint further keys; create keys in Console.",
    "route:app/api/settings/mcp-keys/route.ts#DELETE": "Keys are revoked by the owner in Console so a leaked key cannot lock the owner out.",
    "route:app/api/settings/mcp-keys/route.ts#PUT": "Turning the MCP server on or off is for the owner in Console or the host CLI, never for a key holder.",
    "page:app/(console)/(workspace)/settings/mcp/page.tsx": "The MCP server and its connected apps are managed only by the owner in Console.",
    "page:app/(console)/(workspace)/api-keys/page.tsx": "MCP keys are managed only by the owner in Console.",
    "route:app/ingest/e/route.ts#POST": "Carries the browser's own product analytics events; there is nothing for a client to do with it.",
    "action:app/actions/survey.ts#answerSurvey": "Home's question about how OMA works for the owner; only the person can answer it, not a client on their behalf.",
    "route:app/mcp/route.ts#GET": "The MCP endpoint itself.",
    "route:app/mcp/route.ts#POST": "The MCP endpoint itself.",
    "route:app/mcp/route.ts#DELETE": "The MCP endpoint itself.",
    "route:app/.well-known/**": "OAuth discovery for MCP clients, read before they can call any tool.",
    "route:app/oauth/**": "OAuth registration, tokens and revocation for MCP clients, called before or instead of a tool.",
    "page:app/oauth/authorize/page.tsx": "The owner allows or refuses an app here in a browser; a connected client must not approve another one.",
    "action:app/actions/oauth.ts#answerConnectionAction": "The owner allows or refuses an app in Console; a connected client must not approve another one.",
    "page:app/(console)/(workspace)/settings/console/page.tsx": "Redirect-only page to /settings/hosting; read_console_url and read_hosting cover it.",
    "route:app/api/external-mcps/oauth/callback/route.ts#GET": "Browser OAuth redirect target that needs the owner's Console session cookie; start_external_mcp_oauth returns the authorize URL and check_external_mcp_oauth follows it.",
    "route:app/api/v1/[...segments]/route.ts#HEAD": "HEAD of the bearer /api/v1 API mirrors GET without a body; read_profile and the mcp-integration tools cover its reads. Its auth register/login/logout endpoints are session transport, not features.",
    "route:app/api/v1/[...segments]/route.ts#PUT": "The /api/v1 API has no PUT resource (it answers 404); the mcp-integration tools cover its writes.",
    "route:app/api/v1/[...segments]/route.ts#OPTIONS": "HTTP preflight of the bearer /api/v1 API, not a feature; read_profile and the mcp-integration tools cover the API.",
    "route:app/docs/[[...asset]]/route.ts#GET": "Serves the API reference documentation's static files.",
    "route:app/openapi.json/route.ts#GET": "Static OpenAPI description of the /api/v1 API, which the MCP tools cover.",
    "route:app/openapi.yaml/route.ts#GET": "Static OpenAPI description of the /api/v1 API, which the MCP tools cover.",
    "route:app/static/[...path]/route.ts#GET": "Static asset serving for the Console's pages.",
    "route:app/static/[...path]/route.ts#HEAD": "Static asset serving for the Console's pages.",
  },
};
