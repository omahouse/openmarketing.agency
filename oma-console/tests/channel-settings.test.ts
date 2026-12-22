/** Verifies connection settings across console and agent builds and checks the settings view. */

import assert from "node:assert/strict";
import Module, { createRequire } from "node:module";
import { test, type TestContext } from "node:test";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ChannelSetupGuide } from "../components/channel-setup-guide";
import { channelSettings, channelUpdate, whatsappLinkRequest, whatsappLinkStatus } from "../lib/channel-settings";

const unconfigured = {
  configured: false,
  disabled: false,
  state: null,
  allowedUsers: "",
  savedFields: [],
};

const beforeSlack = {
  connections: {
    telegram: { ...unconfigured, configured: true, state: "connected", savedFields: ["botToken"] },
    whatsapp_cloud: unconfigured,
    whatsapp: unconfigured,
  },
  phoneNumberId: "",
  routes: [{ platform: "telegram", chatId: "123456789", profile: "default" }],
  chats: { telegram: [{ id: "123456789", name: "Ops" }], whatsapp_cloud: [], whatsapp: [] },
  profiles: ["default"],
  gatewayRunning: true,
  servedProfiles: ["default"],
};

test("an agent without Slack support still supplies existing connections and routes", () => {
  const settings = channelSettings.parse(beforeSlack);
  assert.deepEqual(settings.connections, beforeSlack.connections);
  assert.deepEqual(settings.routes, beforeSlack.routes);
  assert.deepEqual(settings.chats, { ...beforeSlack.chats, slack: [] });
  assert.equal(settings.connections.discord, undefined);
  assert.equal(settings.connections.signal, undefined);
  assert.equal(settings.connections.google_chat, undefined);
});

test("a Slack-enabled agent supplies its connection and known chats", () => {
  const slackChats = [{ id: "C012ABC3456", name: "operations" }];
  const settings = channelSettings.parse({
    ...beforeSlack,
    connections: { ...beforeSlack.connections, slack: unconfigured },
    chats: { ...beforeSlack.chats, slack: slackChats },
  });
  assert.deepEqual(settings.connections.slack, unconfigured);
  assert.deepEqual(settings.chats.slack, slackChats);
});

test("missing required connections and invalid Slack data still fail validation", () => {
  for (const connections of [
    { ...beforeSlack.connections, telegram: undefined },
    { ...beforeSlack.connections, slack: { ...unconfigured, state: "unknown" } },
  ]) {
    assert.equal(channelSettings.safeParse({ ...beforeSlack, connections }).success, false);
  }
});

function renderGuide(platform: ComponentProps<typeof ChannelSetupGuide>["platform"]): string {
  return renderToStaticMarkup(createElement(ChannelSetupGuide, { platform }));
}

function guideText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

test("every personal channel uses the shared two-stage guide and explains its connection", () => {
  const connectionSteps = {
    telegram: ["BotFather", "/newbot", "Allowed Telegram user IDs", "Connect Telegram", "Start"],
    whatsapp: ["Connect WhatsApp", "Relink WhatsApp", "Linked devices", "scan", "Save connection", "Show a new code", "Message yourself"],
    discord: ["Privileged Gateway Intents", "Guild Install", "applications.commands", "Copy User ID", "Connect Discord"],
    slack: ["Create and Install", "Allowed Slack member IDs", "Connect Slack"],
  } satisfies Record<ComponentProps<typeof ChannelSetupGuide>["platform"], string[]>;

  for (const [platform, steps] of Object.entries(connectionSteps)) {
    const html = renderGuide(platform as keyof typeof connectionSteps);
    assert.match(html, /class="[^"]*\bchannel-guide-panel\b/, platform);
    assert.match(html, /class="[^"]*\bchannel-guide-stages\b/, platform);
    const stageLabels = [...html.matchAll(/<section\b[^>]*\baria-labelledby="([^"]+)"[^>]*>/g)]
      .map((match) => match[1]);
    assert.equal(stageLabels.length, 2, platform);
    assert.notEqual(stageLabels[0], stageLabels[1], platform);
    for (const label of stageLabels) assert.ok(html.includes(`id="${label}"`), `Missing ${platform} guide heading`);

    const text = guideText(html).toLowerCase();
    assert.doesNotMatch(text, /hermes/, platform);
    for (const step of steps) assert.ok(text.includes(step.toLowerCase()), `Missing ${platform} setup step: ${step}`);
  }
});

test("Telegram setup gives users the commands and automatic alert steps in the UI", () => {
  const html = renderGuide("telegram");
  const text = guideText(html);
  assert.match(text, /\/approval\b/);
  assert.match(text, /\/blockers\b/);
  assert.match(text, /\bget alerts\b.*\bAllowed Telegram user IDs\b.*\bStart\b/i);
  assert.doesNotMatch(html, /Save credentials|config\.yaml|chat_id|user_id|oma_notifications/);
});

test("personal channel guides explain how to respond to automatic alerts", () => {
  const telegram = guideText(renderGuide("telegram"));
  assert.match(telegram, /\bComment\b.*\breply\b/i);
  assert.match(telegram, /\bUnblock\b.*\bresume\b/i);

  for (const platform of ["discord", "slack"] as const) {
    const text = guideText(renderGuide(platform));
    assert.match(text, /\bComment\b.*\bform\b/i);
    assert.match(text, /\bUnblock\b.*\bresume\b/i);
  }

  const whatsapp = guideText(renderGuide("whatsapp"));
  for (const action of [/\breply\b/i, /\bapprove\b/i, /\bdeny\b/i, /\bcomment\b/i, /\banswer\b/i, /\bunblock\b/i]) {
    assert.match(whatsapp, action, "The WhatsApp guide is missing an alert action");
  }
});

test("Slack setup shows the app wizard and the three OMA fields before optional help", () => {
  const html = renderGuide("slack");
  const [steps, help] = html.split(/<details\b[^>]*class="[^"]*\bchannel-guide-help\b[^"]*"[^>]*>/);
  assert.ok(help, "Missing optional alerts and troubleshooting");
  assert.doesNotMatch(steps, /Socket Mode|Messages Tab|Interactivity/);

  const text = guideText(steps);
  for (const step of [
    "Pick features", "Add Bot Scopes", "User scopes", "Bot events", "Workspace events",
    "chat:write", "im:history", "im:read", "im:write", "users:read", "message.im", "Review your app", "Create and Install",
    "Copy member ID", "App-Level Token", "xapp-", "Bot User OAuth Token", "xoxb-", "Allowed Slack member IDs",
    "Connect Slack", "Connected", "Hello", "!approval", "!blockers",
  ]) {
    assert.ok(text.includes(step), `Missing Slack guide step: ${step}`);
  }
  assert.match(guideText(help), /Missing a token\?.*connections:write/);
  assert.doesNotMatch(html, /manifest|\.oma\/agent-runtime|hermes slack/);
});

/** Loads the Channels page without its stylesheet, which the Node test runner can't import. */
function channelsView(t: TestContext) {
  const require = createRequire(import.meta.url);
  const style = require.resolve("../components/channels-settings.css");
  const previous = require.cache[style];
  const stub = new Module(style);
  stub.exports = {};
  stub.loaded = true;
  require.cache[style] = stub;
  t.after(() => {
    if (previous) require.cache[style] = previous;
    else delete require.cache[style];
  });
  return require("../components/channels-settings") as typeof import("../components/channels-settings");
}

const allChannels = channelSettings.parse({
  ...beforeSlack,
  connections: {
    ...beforeSlack.connections,
    slack: { ...unconfigured, configured: true, state: "connected", savedFields: ["botToken", "appToken"] },
    discord: { ...unconfigured, configured: true, state: "connected", savedFields: ["botToken"] },
    signal: { ...unconfigured, configured: true, disabled: true, savedFields: ["httpUrl", "account"] },
    google_chat: unconfigured,
  },
});

test("Channels draws the four chat apps round OMA with their status and how many are connected", (t) => {
  const { ChannelsSettings } = channelsView(t);
  const html = renderToStaticMarkup(createElement(ChannelsSettings, { initial: allChannels }));
  assert.match(html, /<h1>.*Channels<\/h1>/);
  assert.match(html, /Connect a channel/);
  assert.match(html, /Each channel only answers the people you allow\./);
  assert.match(html, /Refresh status/);
  for (const [name, status] of [["WhatsApp", "Not connected"], ["Telegram", "Connected"], ["Discord", "Connected"], ["Slack", "Connected"]]) {
    assert.match(html, new RegExp(`aria-label="${name}: ${status}"`));
  }
  assert.equal([...html.matchAll(/class="chn-slot" data-channel="[a-z]+" data-on="true"/g)].length, 3);
  assert.match(html, /3 of 4 connected/);
  assert.match(html, />Connect WhatsApp</);
  assert.equal([...html.matchAll(/>Manage</g)].length, 3);
  assert.match(html, /Hover a channel to see its status\. Click one to connect it\./);
  // Signal and the other routes the agent supports stay off this page.
  assert.doesNotMatch(html, /Signal|signal-cli|Chat routing|Google Chat|WhatsApp Business/);

  const offline = renderToStaticMarkup(createElement(ChannelsSettings, { initial: { ...allChannels, gatewayRunning: false } }));
  assert.match(offline, /The gateway is offline/);
  const broken = renderToStaticMarkup(createElement(ChannelsSettings, { initialError: "Could not reach the agent workspace." }));
  assert.match(broken, /role="alert"[^>]*>Could not reach the agent workspace\./);
});

test("a channel's dialog shows its fields, Connect or Save, and Disconnect or Reconnect", (t) => {
  const { ChannelPanel } = channelsView(t);
  const panel = (platform: "whatsapp" | "telegram" | "discord" | "slack", settings: typeof allChannels) =>
    renderToStaticMarkup(createElement(ChannelPanel, {
      platform, settings, busy: false, save: async () => true, onCancel: () => undefined, onLinked: () => undefined,
    }));

  const telegram = panel("telegram", allChannels);
  assert.match(telegram, /@BotFather/);
  assert.match(telegram, /Allowed Telegram user IDs/);
  assert.match(telegram, /Saved\. Enter a new value to replace it\./);
  assert.match(telegram, /Disconnect Telegram/);
  assert.match(telegram, /<button type="submit"[^>]*>Save credentials<\/button>/);
  assert.match(telegram, /Full setup guide/);
  assert.match(telegram, /class="[^"]*\bchannel-guide-panel\b/);

  const discord = panel("discord", allChannels);
  assert.match(discord, /Find it in the member list/);
  assert.match(discord, /Guild Install/);
  assert.match(discord, /Disconnect Discord/);

  const slack = panel("slack", allChannels);
  assert.match(slack, /App-Level Token/);
  assert.match(slack, /Bot User OAuth Token/);
  assert.match(slack, /Allowed Slack member IDs/);
  assert.match(slack, /Disconnect Slack/);

  const newSlack = panel("slack", { ...allChannels, connections: { ...allChannels.connections, slack: unconfigured } });
  assert.match(newSlack, /<button type="submit"[^>]*>Connect Slack<\/button>/);
  assert.doesNotMatch(newSlack, /Disconnect Slack/);
  assert.match(newSlack, /xapp-…/);

  assert.ok(allChannels.connections.slack);
  const offSlack = panel("slack", {
    ...allChannels,
    connections: { ...allChannels.connections, slack: { ...allChannels.connections.slack, state: null, disabled: true } },
  });
  assert.match(offSlack, /Reconnect Slack/);
  assert.doesNotMatch(offSlack, /type="submit"/);

  const oldAgent = panel("slack", channelSettings.parse(beforeSlack));
  assert.match(oldAgent, /Update OMA Agent to connect Slack/);
  assert.doesNotMatch(oldAgent, /<button type="submit"[^>]*>Connect Slack<\/button>/);

  const failedDiscord = channelSettings.parse({
    ...allChannels,
    connections: { ...allChannels.connections, discord: { ...unconfigured, state: "fatal", issue: "discord_intents_required" } },
  });
  assert.match(panel("discord", failedDiscord), /Discord blocked the connection.*Then disconnect and reconnect Discord here/);
  const { ChannelsSettings } = channelsView(t);
  assert.match(renderToStaticMarkup(createElement(ChannelsSettings, { initial: failedDiscord })), /aria-label="Discord: Enable bot intents"/);

  const whatsapp = panel("whatsapp", allChannels);
  assert.match(whatsapp, /class="chn-qr"/);
  assert.match(whatsapp, /Show a new code/);
  assert.match(whatsapp, />Save connection</);
  assert.match(whatsapp, /Message yourself/);
  assert.doesNotMatch(whatsapp, /Disconnect WhatsApp/);

  const linked = panel("whatsapp", {
    ...allChannels,
    connections: { ...allChannels.connections, whatsapp: { ...unconfigured, configured: true, state: "connected" } },
  });
  assert.match(linked, /Your agent answers you in <strong>Message yourself<\/strong>/);
  assert.match(linked, /Disconnect WhatsApp/);
  assert.doesNotMatch(linked, /class="chn-qr"|Save connection<\/button>/);
});

test("a saved channel's note says what the gateway did at once, not to wait 30 seconds", (t) => {
  const { savedToast } = channelsView(t);
  const slack = (state: string | null, extra: object = {}) => channelSettings.parse({
    ...allChannels,
    connections: { ...allChannels.connections, slack: { ...unconfigured, configured: true, state, ...extra } },
  });
  const connect = { kind: "connection", platform: "slack", values: { allowedUsers: "U01" } } as const;
  const text = (toast: { title: string; detail: unknown }) =>
    `${toast.title}: ${renderToStaticMarkup(createElement("p", null, toast.detail as never))}`;

  assert.match(text(savedToast(connect, slack("connected"))), /^Slack connected: .*Hello/);
  assert.match(text(savedToast(connect, slack("connecting"))), /^Slack saved: .*Connecting now\./);
  assert.match(text(savedToast({ kind: "enabled", platform: "slack", enabled: true }, slack("connected"))), /^Slack reconnected/);
  assert.match(text(savedToast({ kind: "enabled", platform: "slack", enabled: false }, slack(null, { disabled: true }))),
    /^Slack disconnected: .*stopped\./);
  assert.match(text(savedToast(connect, { ...slack(null), gatewayRunning: false })), /^Slack saved: .*when the gateway starts/);
  for (const state of ["connected", "connecting", null]) {
    assert.doesNotMatch(text(savedToast(connect, slack(state))), /30 seconds/);
  }
});

test("connection toggle accepts an explicit boolean and a supported channel", () => {
  const update = { kind: "enabled", platform: "whatsapp", enabled: false };
  assert.equal(channelUpdate.safeParse(update).success, true);
  assert.equal(channelUpdate.safeParse({ ...update, enabled: true }).success, true);
  assert.equal(channelUpdate.safeParse({ ...update, enabled: "false" }).success, false);
  assert.equal(channelUpdate.safeParse({ ...update, platform: "whatsapp_cloud" }).success, false);
  assert.equal(channelUpdate.safeParse({ ...update, values: {} }).success, false);
});

test("WhatsApp setup accepts only personal pairing actions and square QR matrices", () => {
  const pairingId = "x".repeat(22);
  assert.equal(whatsappLinkRequest.safeParse({ action: "start", reset: false }).success, true);
  assert.equal(whatsappLinkRequest.safeParse({ action: "apply", pairingId }).success, true);
  assert.equal(whatsappLinkRequest.safeParse({ action: "start", reset: false, mode: "bot" }).success, false);
  assert.equal(whatsappLinkRequest.safeParse({ action: "status", pairingId: "../start" }).success, false);
  const status = { pairingId, state: "waiting", error: null };
  const qr = Array.from({ length: 29 }, () => "0".repeat(29));
  assert.equal(whatsappLinkStatus.safeParse({ ...status, qr }).success, true);
  assert.equal(whatsappLinkStatus.safeParse({ ...status, qr: [...qr, "1".repeat(29)] }).success, false);
});
