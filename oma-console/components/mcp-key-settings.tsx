/**
 * Settings → AI clients (the MCP endpoint, copy-ready client setup and the apps connected with OAuth) and the API keys
 * page (the owner's MCP API keys). Both read the same settings.
 */

"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, FileJson, Globe, KeyRound, Plug, SquareTerminal, TriangleAlert } from "lucide-react";

import { SectionSkeleton } from "@/components/skeleton-parts";

type Scope = "oma:read" | "oma:write";
type McpKey = { id: string; name: string; scopes: Scope[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };
type Connection = { id: string; clientName: string; scopes: Scope[]; createdAt: string; lastUsedAt: string | null };
/** `oauth` is false when the Console's address can't carry a sign-in: plain http from another computer. */
type Settings = { enabled: boolean; endpoint: string; keys: McpKey[]; oauth: boolean; connections: Connection[] };

/** Matches MCP_KEY_EXPIRY_DAYS on the server; "never" sends null. */
const expiryChoices = [
  { value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" },
  { value: "365", label: "1 year" }, { value: "never", label: "No expiry" },
] as const;
/** `loadedAt` dates the list, so "Expired" is decided once per load rather than on every render. */
type Load = { status: "loading" } | ({ status: "ready"; loadedAt: number } & Settings) | { status: "failed"; error: string };

const loadFailure = "Could not load your AI clients and API keys. Try again in a moment.";

async function request<T>(init?: RequestInit, query = ""): Promise<T> {
  const response = await fetch("/api/settings/mcp-keys" + query, { cache: "no-store", ...init }).catch(() => null);
  const data: unknown = await response?.json().catch(() => null);
  if (response?.ok && data) return data as T;
  const message = (data as { error?: unknown } | null)?.error;
  throw new Error(typeof message === "string" && message ? message : loadFailure);
}

function when(value: string | null) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "Never";
}

function day(value: string) {
  return new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });
}

function expiry(key: McpKey, now: number) {
  if (!key.expiresAt) return "Never expires";
  return Date.parse(key.expiresAt) <= now ? `Expired ${day(key.expiresAt)}` : `Expires ${day(key.expiresAt)}`;
}

/** Copies `text` and shows a tick for a moment. */
function useCopy(text: string) {
  const [copied, setCopied] = useState(false);
  return [copied, () => {
    void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  }] as const;
}

function CopyButton({ label, text, quiet }: { label: string; text: string; quiet?: boolean }) {
  const [copied, copy] = useCopy(text);
  return (
    <button type="button" className="mcp-copy" data-quiet={quiet || undefined} aria-label={`Copy ${label}`} onClick={copy}>
      {copied ? <Check size={14} strokeWidth={2.5} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span>{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/** A one-line value in a pressed-in well, with its copy button inside. */
function CopyField({ label, text }: { label: string; text: string }) {
  return (
    <div className="mcp-field">
      <span className="mcp-label">{label}</span>
      <div className="mcp-value"><code>{text}</code><CopyButton label={label} text={text} quiet /></div>
    </div>
  );
}

type Client = "web" | "claude-code" | "cursor" | "claude-desktop";
const clients: { id: Client; label: string; where: string; icon: typeof SquareTerminal; help: string }[] = [
  { id: "web", label: "Claude, ChatGPT", where: "Connector URL", icon: Globe,
    help: "Add a custom connector with this URL in Claude or ChatGPT, then sign in to OMA and allow it. No key needed." },
  { id: "claude-code", label: "Claude Code", where: "Terminal", icon: SquareTerminal, help: "Run this once in a terminal." },
  { id: "cursor", label: "Cursor and others", where: "mcp.json", icon: FileJson,
    help: "Add this to the client’s MCP config, e.g. ~/.cursor/mcp.json. Works for any client that takes a URL." },
  { id: "claude-desktop", label: "Claude Desktop", where: "claude_desktop_config.json", icon: FileJson,
    help: "Add this to claude_desktop_config.json (Settings → Developer → Edit Config). It connects through the mcp-remote bridge, so Node.js must be installed." },
];

function clientSetup(client: Client, endpoint: string, key: string) {
  if (client === "web") return endpoint;
  if (client === "claude-code") return `claude mcp add --transport http oma ${endpoint} \\\n  --header "Authorization: Bearer ${key}"`;
  if (client === "cursor") return JSON.stringify({ mcpServers: { oma: { url: endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2);
  return JSON.stringify({ mcpServers: { oma: {
    command: "npx", args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${OMA_MCP_AUTH}"],
    env: { OMA_MCP_AUTH: `Bearer ${key}` },
  } } }, null, 2);
}

function ClientSetup({ endpoint, apiKey, filled }: { endpoint: string; apiKey: string; filled: boolean }) {
  const [client, setClient] = useState<Client>("claude-code");
  const current = clients.find((item) => item.id === client)!;
  const text = clientSetup(client, endpoint, apiKey);
  const Icon = current.icon;
  return (
    <div className="mcp-field">
      <span className="mcp-label" id="mcp-client-label">Set up a client</span>
      <div className="mcp-clients" role="tablist" aria-labelledby="mcp-client-label">
        {clients.map((item) => <button key={item.id} type="button" role="tab" className="mcp-client" id={`mcp-tab-${item.id}`}
          aria-selected={item.id === client} aria-controls="mcp-client-panel" onClick={() => setClient(item.id)}>{item.label}</button>)}
      </div>
      <div className="mcp-code" role="tabpanel" id="mcp-client-panel" aria-labelledby={`mcp-tab-${client}`}>
        <div className="mcp-code-bar">
          <span><Icon size={14} aria-hidden="true" />{current.where}</span>
          <CopyButton label={`${current.label} setup`} text={text} />
        </div>
        <pre>{text}</pre>
      </div>
      <p className="mcp-hint">
        {current.help}{" "}
        {client === "web" ? null : filled ? "Your new key is filled in." : <>Replace <code>&lt;YOUR_KEY&gt;</code> with a key from <Link href="/api-keys">API keys</Link>.</>}
      </p>
    </div>
  );
}

/** The MCP server's settings, loaded once; setting the state back to "loading" loads them again. */
function useMcpSettings() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  useEffect(() => {
    if (load.status !== "loading") return;
    let live = true;
    void request<Settings>().then(
      (data) => { if (live) setLoad({ status: "ready", ...data, loadedAt: Date.now() }); },
      (failure: unknown) => { if (live) setLoad({ status: "failed", error: failure instanceof Error ? failure.message : loadFailure }); },
    );
    return () => { live = false; };
  }, [load.status]);
  return [load, setLoad] as const;
}

function LoadFailed({ error, retry }: { error: string; retry: () => void }) {
  return <div className="mcp-card mcp-failed">
    <p className="hst-problem" role="alert">{error}</p>
    <button type="button" className="hst-primary" onClick={retry}>Try again</button>
  </div>;
}

/** Settings → AI clients. */
export function AiClientSettings() {
  const [load, setLoad] = useMcpSettings();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [disconnectError, setDisconnectError] = useState<string>();

  async function toggle() {
    if (busy || load.status !== "ready") return;
    const enabled = !load.enabled;
    if (!enabled && !window.confirm("Turn off the MCP server? Every connected AI client is refused until you turn it on again. Keys and connected apps are kept.")) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await request<{ enabled: boolean }>({
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
      });
      setLoad({ ...load, enabled: result.enabled });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not change the MCP server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect(connection: Connection) {
    if (busy || load.status !== "ready" || !window.confirm(`Disconnect “${connection.clientName}”? It stops working at once.`)) return;
    setBusy(true);
    setDisconnectError(undefined);
    try {
      await request({ method: "DELETE" }, `?connection=${encodeURIComponent(connection.id)}`);
      setLoad({ ...load, connections: load.connections.filter((item) => item.id !== connection.id) });
    } catch (failure) {
      setDisconnectError(failure instanceof Error ? failure.message : "Could not disconnect the app. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (load.status === "loading") return <SectionSkeleton label="Loading AI clients…" count={3} />;
  if (load.status === "failed") return <LoadFailed error={load.error} retry={() => setLoad({ status: "loading" })} />;

  const loopback = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(load.endpoint);
  return <div className="mcp-page">
    <section className="mcp-card" aria-labelledby="mcp-server-heading">
      <div className="mcp-card-top">
        <span className="mcp-tile" data-on={load.enabled || undefined}><Plug size={18} aria-hidden="true" /></span>
        <div>
          <h3 id="mcp-server-heading">MCP server
            <span className="mcp-tag" data-tone={load.enabled ? "good" : undefined}>{load.enabled ? "On" : "Off"}</span>
          </h3>
          <p role="status">
            {load.enabled
              ? "AI clients you connect can use OMA."
              : "Every AI client is refused, even one you connected before. Turn it on to use them."}
          </p>
        </div>
        <button type="button" role="switch" className="mcp-switch" aria-checked={load.enabled} aria-label="MCP server"
          disabled={busy} onClick={() => void toggle()} />
      </div>
      {error && <p className="hst-problem" role="alert">{error}</p>}
      <p className="mcp-foot">On the OMA host: <code>oma mcp enable</code> · <code>oma mcp disable</code></p>
    </section>

    {load.enabled && <section className="mcp-card" aria-labelledby="mcp-endpoint-heading">
      <div className="mcp-head">
        <h3 id="mcp-endpoint-heading">Connect an AI client</h3>
        <p>
          Claude Code, Claude Desktop, Cursor, Hermes and other MCP clients can do everything this Console does:
          campaigns, chat with OMA, approvals, tasks, brand and settings.
        </p>
      </div>
      <CopyField label="MCP server URL" text={load.endpoint} />
      {loopback && <p className="mcp-warn" role="note">
        <TriangleAlert size={15} aria-hidden="true" />
        This address only works on this computer. Clients that connect from the internet need the Console’s public HTTPS address: set it under Hosting.
      </p>}
      {!load.oauth && <p className="mcp-warn" role="note">
        <TriangleAlert size={15} aria-hidden="true" />
        <span>
          Apps can’t sign in over plain HTTP, so they need an <Link href="/api-keys">API key</Link>. Set up an HTTPS address under
          Hosting to connect Claude and ChatGPT.
        </span>
      </p>}
      <ClientSetup endpoint={load.endpoint} apiKey="<YOUR_KEY>" filled={false} />
    </section>}

    {(load.connections.length > 0 || load.enabled && load.oauth) && <section className="mcp-card" aria-labelledby="mcp-connections-heading">
      <div className="mcp-head">
        <h3 id="mcp-connections-heading">Connected apps</h3>
        <p>Apps you signed in to OMA from, such as Claude or ChatGPT. Each one acts as you until you disconnect it.</p>
      </div>
      {disconnectError && <p className="hst-problem" role="alert">{disconnectError}</p>}
      {load.connections.length === 0
        ? <p className="mcp-empty"><Plug size={16} aria-hidden="true" />No apps yet. Add the MCP server URL in one to connect it.</p>
        : <ul className="mcp-keys" aria-label="Connected apps">
          {load.connections.map((item) => <li key={item.id} className="mcp-key">
            <span className="mcp-key-icon"><Plug size={15} aria-hidden="true" /></span>
            <div>
              <p>
                <strong>{item.clientName}</strong>
                <span className="mcp-tag">{item.scopes.includes("oma:write") ? "Full access" : "Read only"}</span>
              </p>
              <small>Connected {when(item.createdAt)} · Last used {when(item.lastUsedAt)}</small>
            </div>
            <button type="button" className="mcp-revoke" disabled={busy} onClick={() => void disconnect(item)}>Disconnect</button>
          </li>)}
        </ul>}
    </section>}
  </div>;
}

/** The API keys page: create a key, see it once, and revoke the ones no longer used. */
export function ApiKeys() {
  const [load, setLoad] = useMcpSettings();
  const [name, setName] = useState("");
  const [write, setWrite] = useState(true);
  const [expiresIn, setExpiresIn] = useState<(typeof expiryChoices)[number]["value"]>("90");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<{ key: string; name: string }>();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || load.status !== "ready") return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await request<{ key: string; record: McpKey }>({
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, scopes: write ? ["oma:read", "oma:write"] : ["oma:read"],
          expiresInDays: expiresIn === "never" ? null : Number(expiresIn),
        }),
      });
      setCreated({ key: result.key, name: result.record.name });
      setName("");
      setLoad({ ...load, keys: [result.record, ...load.keys] });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not create the key. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(key: McpKey) {
    if (busy || load.status !== "ready" || !window.confirm(`Revoke “${key.name}”? Clients using it stop working at once.`)) return;
    setBusy(true);
    setError(undefined);
    try {
      await request({ method: "DELETE" }, `?id=${encodeURIComponent(key.id)}`);
      setLoad({ ...load, keys: load.keys.filter((item) => item.id !== key.id) });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not revoke the key. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (load.status === "loading") return <SectionSkeleton label="Loading API keys…" count={3} />;
  if (load.status === "failed") return <LoadFailed error={load.error} retry={() => setLoad({ status: "loading" })} />;

  return <div className="mcp-page">
    {!load.enabled && <p className="mcp-warn" role="note">
      <TriangleAlert size={15} aria-hidden="true" />
      <span>The MCP server is off, so every key is refused. Turn it on in <Link href="/settings/mcp">Settings → AI clients</Link>.</span>
    </p>}
    <section className="mcp-card" aria-label="Your API keys">
      {created && <div className="mcp-new" role="status">
        <p><Check size={15} strokeWidth={3} aria-hidden="true" />Key “{created.name}” created. Copy it now: it is not shown again.</p>
        <div className="mcp-value"><code>{created.key}</code><CopyButton label="New key" text={created.key} quiet /></div>
        <button type="button" className="hst-soft hst-outline" onClick={() => setCreated(undefined)}>Done</button>
      </div>}
      <form className="mcp-create" onSubmit={create}>
        <div className="mcp-field mcp-grow">
          <label className="mcp-label" htmlFor="mcp-key-name">Client name</label>
          <input className="mcp-input" id="mcp-key-name" value={name} maxLength={80} placeholder="For example: Claude Code on my laptop"
            disabled={busy} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="mcp-field">
          <label className="mcp-label" htmlFor="mcp-key-expiry">Expires</label>
          <select className="mcp-input" id="mcp-key-expiry" value={expiresIn} disabled={busy}
            onChange={(event) => setExpiresIn(event.target.value as typeof expiresIn)}>
            {expiryChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
        </div>
        <button type="submit" className="hst-primary mcp-submit" disabled={busy || !name.trim()}>{busy ? "Working…" : "Create key"}</button>
        <label className="mcp-check">
          <input type="checkbox" checked={!write} disabled={busy} onChange={(event) => setWrite(!event.target.checked)} />
          Read only: the client can look but not change, approve or send anything
        </label>
        {error && <p className="hst-problem" role="alert">{error}</p>}
      </form>
      {load.keys.length === 0
        ? <p className="mcp-empty"><KeyRound size={16} aria-hidden="true" />No keys yet. Create one above for each client you connect.</p>
        : <ul className="mcp-keys" aria-label="API keys">
          {load.keys.map((item) => {
            const expired = Boolean(item.expiresAt && Date.parse(item.expiresAt) <= load.loadedAt);
            return <li key={item.id} className="mcp-key" data-expired={expired || undefined}>
              <span className="mcp-key-icon"><KeyRound size={15} aria-hidden="true" /></span>
              <div>
                <p>
                  <strong>{item.name}</strong>
                  <span className="mcp-tag">{item.scopes.includes("oma:write") ? "Full access" : "Read only"}</span>
                  {expired && <span className="mcp-tag" data-tone="warn">Expired</span>}
                </p>
                <small>Created {when(item.createdAt)} · Last used {when(item.lastUsedAt)} · {expiry(item, load.loadedAt)}</small>
              </div>
              <button type="button" className="mcp-revoke" disabled={busy} onClick={() => void revoke(item)}>Revoke</button>
            </li>;
          })}
        </ul>}
    </section>
    {created && load.enabled && <section className="mcp-card" aria-label="Set up a client with the new key">
      <ClientSetup endpoint={load.endpoint} apiKey={created.key} filled />
    </section>}
  </div>;
}
