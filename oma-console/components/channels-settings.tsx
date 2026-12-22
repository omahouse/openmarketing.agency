/**
 * Channels: the chat apps the owner talks to their agents through, drawn as a map around OMA's face. Each app's tile
 * shows whether it's connected; hovering it tells more, and choosing it opens a dialog that connects or manages it.
 */

"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";

import { DialogFoot, DialogGuide, DialogSteps, FieldLabel } from "@/components/channel-dialog-parts";
import { messagingMarks, objects, type MessagingApp } from "@/components/design-system";
import { OmaIcon } from "@/components/oma-icons";
import { WhatsAppPanel } from "@/components/whatsapp-link";
import type { ChannelSettings, ChannelUpdate } from "@/lib/channel-settings";

import "./channels-settings.css";

type CredentialChannel = Exclude<MessagingApp, "whatsapp">;
type ManagedChannelUpdate = ChannelUpdate & { platform: MessagingApp };
type Connection = NonNullable<ChannelSettings["connections"][MessagingApp]>;
/** A note at the bottom of the page after a change: what happened and how to check it. */
export type ChannelToast = { title: string; detail: ReactNode };

/** The map's order: WhatsApp and Telegram on the top row, Discord and Slack below. */
const apps: MessagingApp[] = ["whatsapp", "telegram", "discord", "slack"];

const channelNames = {
  telegram: "Telegram",
  whatsapp: "WhatsApp",
  discord: "Discord",
  slack: "Slack",
} satisfies Record<MessagingApp, string>;

/** What each app is for, before it's connected. */
const channelLines = {
  whatsapp: <>Link your personal WhatsApp, then talk to your agent in <strong>Message yourself</strong>.</>,
  telegram: "Talk to your agent through your own Telegram bot.",
  discord: "Add the OMA bot to a server and talk to it in a private channel.",
  slack: "Install the OMA app in your workspace and message it directly.",
} satisfies Record<MessagingApp, ReactNode>;

/** Where the agent answers once the app is connected. */
const connectedLines = {
  whatsapp: "Your agent answers you in Message yourself.",
  telegram: "Your agent answers you in your Telegram bot.",
  discord: "Your agent answers you in a direct message from your bot.",
  slack: "Your agent answers you in Slack direct messages.",
} satisfies Record<MessagingApp, string>;

/** How to try the channel once it's connected. */
const testLines = {
  whatsapp: <>Send <strong>Hello</strong> to <strong>Message yourself</strong> to test it.</>,
  telegram: <>Send <strong>Hello</strong> to your bot to test it.</>,
  discord: <>Send <strong>Hello</strong> to your bot in a direct message to test it.</>,
  slack: <>Send <strong>Hello</strong> to the app in Slack to test it.</>,
} satisfies Record<MessagingApp, ReactNode>;

const connectionDetails = {
  telegram: { allowedLabel: "Allowed Telegram user IDs", placeholder: "123456789, 987654321", button: "Connect Telegram" },
  discord: { allowedLabel: "Allowed Discord user IDs", placeholder: "284102345871466496", button: "Connect Discord" },
  slack: { allowedLabel: "Allowed Slack member IDs", placeholder: "U01ABC2DEF3", button: "Connect Slack" },
} satisfies Record<CredentialChannel, { allowedLabel: string; placeholder: string; button: string }>;

/** Each app's tile on the map, in the design's grid (one place every 78px; OMA's face is in the middle). */
const places = {
  whatsapp: [219.5, 158], telegram: [531.5, 158], discord: [219.5, 314], slack: [531.5, 314],
} satisfies Record<MessagingApp, [number, number]>;
/** The empty tiles round them: left, top, and how strongly each shows (fading out from the middle). External MCP uses the same grid. */
export const emptyTiles: [number, number, number][] = [
  [219.5, 80, 0.27], [297.5, 80, 0.36], [375.5, 80, 0.4], [453.5, 80, 0.36], [531.5, 80, 0.27],
  [141.5, 158, 0.32], [297.5, 158, 0.66], [375.5, 158, 0.72], [453.5, 158, 0.66], [609.5, 158, 0.32],
  [63.5, 236, 0.18], [141.5, 236, 0.4], [219.5, 236, 0.62], [297.5, 236, 0.83], [453.5, 236, 0.83], [531.5, 236, 0.62],
  [609.5, 236, 0.4], [687.5, 236, 0.18],
  [141.5, 314, 0.32], [297.5, 314, 0.66], [375.5, 314, 0.72], [453.5, 314, 0.66], [609.5, 314, 0.32],
  [219.5, 392, 0.27], [297.5, 392, 0.36], [375.5, 392, 0.4], [453.5, 392, 0.36], [531.5, 392, 0.27],
];
/** The middle of OMA's face, where every link starts. */
export const mapMiddle = [407.5, 268];
const middle = mapMiddle;

export function channelStatus(settings: ChannelSettings, platform: MessagingApp) {
  const connection = settings.connections[platform];
  if (!connection) return "Agent update required";
  const { configured, disabled, state } = connection;
  if (disabled) return state === "connected" || state === "connecting" || state === "retrying"
    ? "Disconnecting" : "Disconnected";
  if (state === "connected") return "Connected";
  if (state === "fatal") {
    if (connection.issue === "discord_intents_required") return "Enable bot intents";
    if (connection.issue === "discord_auth_error") return "Token rejected";
    return "Connection error";
  }
  if (state === "connecting" || state === "retrying") return "Connecting";
  if (configured) return settings.gatewayRunning ? (platform === "whatsapp" ? "Link saved" : "Credentials saved") : "Gateway offline";
  return "Not connected";
}

/** A status's tone: green when connected, amber when something needs fixing, grey otherwise. */
function statusTone(status: string) {
  if (status === "Connected") return "good";
  return ["Enable bot intents", "Token rejected", "Connection error", "Gateway offline", "Agent update required"].includes(status) ? "warn" : "plain";
}

/** What the tile's card says under the app's name, for every status it can be in. */
function statusLine(platform: MessagingApp, status: string): ReactNode {
  switch (status) {
    case "Connected": return connectedLines[platform];
    case "Not connected": return channelLines[platform];
    case "Connecting": return "Connecting now.";
    case "Credentials saved": case "Link saved": return "Saved. Connecting now.";
    case "Gateway offline": return "Saved. It connects when the gateway starts.";
    case "Disconnected": case "Disconnecting": return "Turned off. Reconnect it to get messages and alerts here again.";
    case "Enable bot intents": return "Discord blocked the bot. Turn on its two intents, then reconnect.";
    case "Token rejected": return "Discord rejected the bot token. Paste a new one.";
    case "Agent update required": return `Update OMA Agent to connect ${channelNames[platform]}.`;
    default: return "The gateway couldn't start it. Check its details.";
  }
}

/** Whether the app's dialog connects it for the first time, or manages a saved one. */
function isNew(connection: Connection | undefined) {
  return !connection || !(connection.configured || connection.disabled || connection.state);
}

/** Statuses the gateway is still moving out of; the page looks again until the channel settles. */
const settling = new Set(["Connecting", "Credentials saved", "Link saved", "Disconnecting"]);
const settleEvery = 2_000;
const settleChecks = 15;

/**
 * The note after a save, from the status the agent answered with: the gateway applies a change at once and waits a
 * few seconds for the channel to connect, so the save already says connected, still connecting, or what went wrong.
 */
export function savedToast(update: ManagedChannelUpdate, next: ChannelSettings): ChannelToast {
  const name = channelNames[update.platform];
  const status = channelStatus(next, update.platform);
  if (status === "Gateway offline") return { title: `${name} saved`, detail: "It connects when the gateway starts." };
  if (update.kind === "enabled" && !update.enabled) {
    return { title: `${name} disconnected`, detail: status === "Disconnecting"
      ? "Messages and alerts stop once the reply in progress finishes." : "Messages and alerts stopped." };
  }
  const title = status === "Connected" ? `${name} ${update.kind === "enabled" ? "reconnected" : "connected"}` : `${name} saved`;
  if (status === "Connected") return { title, detail: testLines[update.platform] };
  if (settling.has(status)) return { title, detail: <>Connecting now. {testLines[update.platform]}</> };
  return { title, detail: statusLine(update.platform, status) };
}

function Mark({ platform, on, size }: { platform: MessagingApp; on: boolean; size?: number }) {
  const mark = messagingMarks[platform][on ? "on" : "off"];
  // eslint-disable-next-line @next/next/no-img-element -- a small SVG from the design system
  return <img className="chn-mark" data-on={on} src={mark.src ?? ""} alt="" width={size} height={size} />;
}

function StatusPill({ status }: { status: string }) {
  return <span className="chn-pill" data-tone={statusTone(status)}><i aria-hidden="true" />{status}</span>;
}

/** The small round badge on a tile's corner: a tick once connected, a plus while it can still be added. */
function Badge({ on }: { on: boolean }) {
  return (
    <svg className="chn-badge" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="16" height="16" rx="8" fill={on ? "#3F9A5C" : "#C9CDD1"} stroke="#fff" strokeWidth="2" />
      {on
        ? <path d="M5 9.25L7.8 11.75L13 6.25" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        : <path d="M9 5.5V12.5M5.5 9H12.5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />}
    </svg>
  );
}

function ChannelTile({ platform, settings, onOpen }: { platform: MessagingApp; settings: ChannelSettings; onOpen: (platform: MessagingApp) => void }) {
  const status = channelStatus(settings, platform);
  const on = status === "Connected";
  const card = useId();
  const [left, top] = places[platform];
  return (
    <div className="chn-slot" data-channel={platform} data-on={on} style={{ left, top }}>
      <button type="button" className="chn-tile" aria-label={`${channelNames[platform]}: ${status}`} aria-describedby={card}
        onClick={() => onOpen(platform)}>
        <span className="chn-face"><Mark platform={platform} on={false} /><Mark platform={platform} on /><Badge on={on} /></span>
      </button>
      <div className="chn-card-pop" id={card}>
        <div className="chn-pop-top"><strong>{channelNames[platform]}</strong><StatusPill status={status} /></div>
        <p>{statusLine(platform, status)}</p>
        {isNew(settings.connections[platform])
          ? <button type="button" className="chn-xs" data-kind="primary" tabIndex={-1} onClick={() => onOpen(platform)}>Connect {channelNames[platform]}</button>
          : <button type="button" className="chn-xs" tabIndex={-1} onClick={() => onOpen(platform)}>Manage</button>}
      </div>
    </div>
  );
}

/** The map: OMA's face in the middle, the four apps round it, each joined to it by a line (solid once connected). */
function ChannelMap({ settings, onOpen }: { settings: ChannelSettings; onOpen: (platform: MessagingApp) => void }) {
  return (
    <div className="chn-map-frame">
      <div className="chn-map">
        <span className="chn-glow" aria-hidden="true" />
        {emptyTiles.map(([left, top, opacity]) => (
          <span key={`${left}-${top}`} className="chn-empty" aria-hidden="true" style={{ left, top, opacity }} />
        ))}
        <svg className="chn-links" width="815" height="430" viewBox="0 0 815 430" fill="none" aria-hidden="true">
          {apps.map((platform) => {
            const on = channelStatus(settings, platform) === "Connected";
            const [left, top] = places[platform];
            return <line key={platform} x1={middle[0]} y1={middle[1]} x2={left + 32} y2={top + 32} data-on={on} />;
          })}
        </svg>
        <span className="chn-oma" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small picture from the design system */}
          <img src={objects.omaLogo.src ?? ""} alt="" width={80} height={80} />
        </span>
        {apps.map((platform) => <ChannelTile key={platform} platform={platform} settings={settings} onOpen={onOpen} />)}
      </div>
    </div>
  );
}

function ConnectMenu({ settings, onOpen }: { settings?: ChannelSettings; onOpen: (platform: MessagingApp) => void }) {
  const [open, setOpen] = useState(false);
  const list = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="chn-connect" ref={box}>
      <button type="button" className="chn-connect-button" aria-haspopup="menu" aria-expanded={open} aria-controls={list}
        disabled={!settings} onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M8 13.2V2.8M2.8 8H13.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Connect a channel
      </button>
      {open && settings && (
        <div className="chn-menu" id={list} role="menu">
          {apps.map((platform) => {
            const status = channelStatus(settings, platform);
            return (
              <button key={platform} type="button" role="menuitem" onClick={() => { setOpen(false); onOpen(platform); }}>
                <Mark platform={platform} on size={18} />
                <span>{channelNames[platform]}</span>
                <small data-tone={statusTone(status)}>{status}</small>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ConnectionToggle({ platform, connection, busy, save }: {
  platform: MessagingApp;
  connection?: Connection;
  busy: boolean;
  save: (update: ManagedChannelUpdate) => Promise<boolean>;
}) {
  if (!connection || isNew(connection)) return null;
  const label = `${connection.disabled ? "Reconnect" : "Disconnect"} ${channelNames[platform]}`;
  const toggle = () => void save({ kind: "enabled", platform, enabled: connection.disabled });
  return connection.disabled
    ? <button type="button" className="chn-primary" disabled={busy} onClick={toggle}>{label}</button>
    : <button type="button" className="chn-tertiary" data-tone="danger" disabled={busy} onClick={toggle}>{label}</button>;
}

function SecretField({ platform, field, label, saved, maxLength, placeholder }: {
  platform: CredentialChannel;
  field: string;
  label: string;
  saved: boolean;
  maxLength: number;
  placeholder?: string;
}) {
  const id = `channel-${platform}-${field}`;
  return (
    <div className="chn-field">
      <FieldLabel htmlFor={id} required={!saved}>{label}</FieldLabel>
      <input className="chn-input" id={id} name={field} type="password" autoComplete="new-password" spellCheck={false}
        maxLength={maxLength} placeholder={saved ? "••••••••••••" : placeholder} required={!saved} />
      {saved && <small>Saved. Enter a new value to replace it.</small>}
    </div>
  );
}

/** The short steps a credential channel's dialog shows above its fields; the full guide has the rest. */
function credentialSteps(platform: CredentialChannel) {
  if (platform === "telegram") {
    return <>
      <li>Send /newbot to <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> and copy the bot token.</li>
      <li>Message <a href="https://t.me/userinfobot" target="_blank" rel="noreferrer">@userinfobot</a> and copy your numeric user ID.</li>
    </>;
  }
  if (platform === "discord") {
    return <>
      <li>Create an app in the <a href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">Discord Developer Portal</a> and copy the bot token.</li>
      <li>Turn on <strong>Server Members</strong> and <strong>Message Content</strong> intents, then invite the bot to your server.</li>
      <li>Turn on <strong>Developer Mode</strong> and copy your user ID.</li>
    </>;
  }
  return <>
    <li>Create an app in <a href="https://api.slack.com/apps" target="_blank" rel="noreferrer">Slack App Management</a> with the bot scopes and <strong>message.im</strong> event.</li>
    <li>Install it, then copy both tokens and your member ID.</li>
  </>;
}

/** Telegram, Discord and Slack: short steps, the token and allowed-people fields, and Connect or Save. */
function CredentialPanel({ platform, connection, busy, save, onCancel }: {
  platform: CredentialChannel;
  connection?: Connection;
  busy: boolean;
  save: (update: ManagedChannelUpdate) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [guide, setGuide] = useState(false);
  const { allowedLabel, placeholder, button } = connectionDetails[platform];
  const saved = (key: string) => connection?.savedFields.includes(key) ?? false;
  const editable = connection && !connection.disabled;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    const allowedUsers = read("allowedUsers");
    await save(platform === "slack"
      ? { kind: "connection", platform, values: { allowedUsers, botToken: read("botToken"), appToken: read("appToken") } }
      : { kind: "connection", platform, values: { allowedUsers, botToken: read("botToken") } });
  }

  return (
    <form onSubmit={submit} className="chn-form">
      <div className="chn-body" data-gap="fields" hidden={guide}>
        <DialogSteps className="chn-steps-short">{credentialSteps(platform)}</DialogSteps>
        {platform === "discord" && connection?.state === "connected" && !connection.disabled && (
          <p className="chn-text">In Discord, open the server where you installed the bot. Find it in the member list, open its profile, and select <strong>Message</strong> to start a direct chat.</p>
        )}
        {!connection?.disabled && connection?.state === "fatal" && <p className="chn-problem" role="status">
          {connection.issue === "discord_intents_required"
            ? <>Discord blocked the connection. In the Developer Portal, open <strong>Bot → Privileged Gateway Intents</strong>. Turn on <strong>Server Members Intent</strong> and <strong>Message Content Intent</strong>, and select <strong>Save Changes</strong>. Then disconnect and reconnect Discord here.</>
            : connection.issue === "discord_auth_error"
              ? <>Discord rejected the bot token. In the Developer Portal, open <strong>Bot → Reset Token</strong>, then paste and save the new token here.</>
              : "The gateway could not start this channel. Check the credentials and agent logs."}
        </p>}
        {!connection && <p className="chn-problem">Update OMA Agent to connect {channelNames[platform]}.</p>}
        {connection?.disabled && <p className="chn-text" role="status">Reconnect this channel to resume messages and alerts.</p>}
        {editable && <fieldset disabled={busy} className="chn-fields">
          {platform === "telegram" && (
            <SecretField platform={platform} field="botToken" label="Bot token" saved={saved("botToken")} maxLength={160} />
          )}
          {platform === "discord" && (
            <SecretField platform={platform} field="botToken" label="Discord bot token" saved={saved("botToken")} maxLength={512} />
          )}
          {platform === "slack" && (
            <>
              <SecretField platform={platform} field="appToken" label="App-Level Token" saved={saved("appToken")} maxLength={4096} placeholder="xapp-…" />
              <SecretField platform={platform} field="botToken" label="Bot User OAuth Token" saved={saved("botToken")} maxLength={4096} placeholder="xoxb-…" />
            </>
          )}
          <div className="chn-field">
            <FieldLabel htmlFor={`${platform}-allowed-users`} required>{allowedLabel}</FieldLabel>
            <input className="chn-input" id={`${platform}-allowed-users`} name="allowedUsers" defaultValue={connection.allowedUsers}
              maxLength={4096} placeholder={placeholder} required />
            <small>Separate with commas. Messages from anyone else are ignored.</small>
          </div>
        </fieldset>}
      </div>
      <DialogGuide platform={platform} open={guide} />
      <DialogFoot guide={guide} onGuide={() => setGuide(!guide)}>
        <ConnectionToggle platform={platform} connection={connection} busy={busy} save={save} />
        <button type="button" className="chn-tertiary" onClick={onCancel}>Cancel</button>
        {editable && !guide && <button type="submit" className="chn-primary" disabled={busy}>
          {connection.configured ? "Save credentials" : button}
        </button>}
      </DialogFoot>
    </form>
  );
}

/** A channel's dialog body (steps, fields, actions), outside the dialog frame so it can be shown on its own. */
export function ChannelPanel({ platform, settings, busy, save, onCancel, onLinked }: {
  platform: MessagingApp;
  settings: ChannelSettings;
  busy: boolean;
  save: (update: ManagedChannelUpdate) => Promise<boolean>;
  onCancel: () => void;
  /** WhatsApp saved a newly scanned link. */
  onLinked: () => void;
}) {
  const connection = settings.connections[platform];
  if (platform === "whatsapp") {
    return <WhatsAppPanel connection={settings.connections.whatsapp} busy={busy} onCancel={onCancel} onSaved={onLinked}
      toggle={<ConnectionToggle platform="whatsapp" connection={connection} busy={busy} save={save} />} />;
  }
  return <CredentialPanel platform={platform} connection={connection} busy={busy} save={save} onCancel={onCancel} />;
}

function ChannelDialog({ platform, settings, busy, centre, error, save, onClose, onLinked }: {
  platform: MessagingApp;
  settings: ChannelSettings;
  busy: boolean;
  centre?: number;
  error: string;
  save: (update: ManagedChannelUpdate) => Promise<boolean>;
  onClose: () => void;
  onLinked: () => void;
}) {
  const connection = settings.connections[platform];
  const fresh = isNew(connection);
  const on = channelStatus(settings, platform) === "Connected";
  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="chn-scrim" />
        <Dialog.Content className="chn-dialog" data-channel={platform}
          style={centre === undefined ? undefined : { "--chn-centre": `${centre}px` } as CSSProperties}>
          <div className="chn-dialog-head">
            <span className="chn-dialog-icon"><Mark platform={platform} on /></span>
            <div>
              <Dialog.Title asChild><h2>{fresh ? "Connect" : "Manage"} {channelNames[platform]}</h2></Dialog.Title>
              <Dialog.Description asChild><p>{on ? connectedLines[platform] : channelLines[platform]}</p></Dialog.Description>
            </div>
            <Dialog.Close className="chn-close" aria-label="Close" disabled={busy}><span aria-hidden="true">✕</span></Dialog.Close>
          </div>
          {error && <p className="chn-problem" role="alert">{error}</p>}
          <ChannelPanel platform={platform} settings={settings} busy={busy} save={save} onCancel={onClose} onLinked={onLinked} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Toast({ toast, centre, onDone }: { toast: ChannelToast; centre?: number; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 7000);
    return () => clearTimeout(timer);
  }, [toast, onDone]);
  return (
    <div className="chn-toast" role="status" style={centre === undefined ? undefined : { "--chn-centre": `${centre}px` } as CSSProperties}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <circle cx="10" cy="10" r="10" fill="#3F9A5C" />
        <path d="M6 10.4L8.7 12.8L14 7.4" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div><strong>{toast.title}</strong><p>{toast.detail}</p></div>
    </div>
  );
}

export function ChannelsSettings({ initial, initialError }: { initial?: ChannelSettings; initialError?: string }) {
  const [settings, setSettings] = useState(initial);
  const [error, setError] = useState(initialError ?? "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<MessagingApp>();
  const [toast, setToast] = useState<ChannelToast>();
  const [centre, setCentre] = useState<number>();
  const page = useRef<HTMLDivElement>(null);
  const later = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dismiss = useCallback(() => setToast(undefined), []);
  useEffect(() => () => clearTimeout(later.current), []);

  const load = useCallback(async (update?: ManagedChannelUpdate, quiet = false) => {
    setBusy(true);
    setError("");
    if (!quiet) setNotice("");
    try {
      const response = await fetch("/api/workspace/channels", update ? {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
      } : { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) {
        setError(typeof payload?.error === "string" ? payload.error : "Could not reach the agent workspace.");
        return false;
      }
      const next = payload as ChannelSettings;
      setSettings(next);
      if (!update && !quiet) setNotice("Channel status refreshed.");
      return next;
    } catch {
      setError("Could not reach the agent workspace. Try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  /** While a channel is still connecting or stopping, looks again every few seconds until it settles. */
  const recheck = useCallback((platform: MessagingApp) => {
    clearTimeout(later.current);
    let tries = settleChecks;
    const look = () => {
      later.current = setTimeout(async () => {
        const next = await load(undefined, true);
        if (next && settling.has(channelStatus(next, platform)) && --tries > 0) look();
      }, settleEvery);
    };
    look();
  }, [load]);

  function choose(platform: MessagingApp) {
    const box = page.current?.getBoundingClientRect();
    setCentre(box ? box.left + box.width / 2 : undefined);
    setError("");
    setOpen(platform);
  }

  async function save(update: ManagedChannelUpdate) {
    const next = await load(update);
    if (!next) return false;
    setOpen(undefined);
    setToast(savedToast(update, next));
    recheck(update.platform);
    return true;
  }

  function linked() {
    setOpen(undefined);
    setToast({ title: "WhatsApp connected", detail: testLines.whatsapp });
    void load(undefined, true);
    recheck("whatsapp");
  }

  const connected = settings ? apps.filter((platform) => channelStatus(settings, platform) === "Connected").length : 0;
  return (
    <div className="chn-page" ref={page}>
      <header className="chn-head">
        <div>
          <h1><OmaIcon name="railMention" />Channels</h1>
          <p>Message your agents from the apps you already use, and get their alerts there too.</p>
        </div>
        <ConnectMenu settings={settings} onOpen={choose} />
      </header>
      <section className="chn-card" aria-label="Your channels">
        <div className="chn-card-top">
          <p>Each channel only answers the people you allow.</p>
          <button type="button" className="chn-secondary" disabled={busy} onClick={() => void load()}>
            <span aria-hidden="true">↻</span> Refresh status
          </button>
        </div>
        {!open && error && <p className="chn-problem" role="alert">{error}</p>}
        {(notice || (busy && !open)) && <p className="chn-note" role="status">{busy ? "Updating Channels…" : notice}</p>}
        {settings && !settings.gatewayRunning && <p className="chn-note" data-tone="warn">The gateway is offline. Saved changes apply when it starts.</p>}
        {settings && <ChannelMap settings={settings} onOpen={choose} />}
        {settings && (
          <div className="chn-legend">
            <strong>{connected} of {apps.length} connected</strong>
            <span><i data-on="true" aria-hidden="true" />Connected</span>
            <span><i aria-hidden="true" />Not connected</span>
            <small>Hover a channel to see its status. Click one to connect it.</small>
          </div>
        )}
      </section>
      {open && settings && (
        <ChannelDialog platform={open} settings={settings} busy={busy} centre={centre} error={error} save={save}
          onClose={() => setOpen(undefined)} onLinked={linked} />
      )}
      {toast && <Toast toast={toast} centre={centre} onDone={dismiss} />}
    </div>
  );
}
