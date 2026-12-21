/** Settings → AI clients: the MCP endpoint, copy-ready client setup, and the owner's MCP API keys. */

"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy } from "lucide-react";

import { Cushion } from "@/components/design-system";
import { SectionSkeleton } from "@/components/skeleton-parts";

type Scope = "oma:read" | "oma:write";
type McpKey = { id: string; name: string; scopes: Scope[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };

/** Matches MCP_KEY_EXPIRY_DAYS on the server; "never" sends null. */
const expiryChoices = [
  { value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" },
  { value: "365", label: "1 year" }, { value: "never", label: "No expiry" },
] as const;
/** `loadedAt` dates the list, so "Expired" is decided once per load rather than on every render. */
type Load = { status: "loading" } | { status: "ready"; enabled: boolean; endpoint: string; keys: McpKey[]; loadedAt: number } | { status: "failed"; error: string };

const loadFailure = "Could not load your AI client keys. Try again in a moment.";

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

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ds-field">
      <span className="ds-label">{label}</span>
      <div className="ds-savebar">
        <pre className="ds-input" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", flex: 1, margin: 0, height: "auto", minHeight: 0, overflow: "auto" }}>{text}</pre>
        <Cushion type="button" tone="white" size="control" aria-label={`Copy ${label}`} onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
        }}>
          {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? "Copied" : "Copy"}
        </Cushion>
      </div>
    </div>
  );
}

export function McpKeySettings() {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [name, setName] = useState("");
  const [write, setWrite] = useState(true);
  const [expiresIn, setExpiresIn] = useState<(typeof expiryChoices)[number]["value"]>("90");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [created, setCreated] = useState<{ key: string; name: string }>();

  useEffect(() => {
    if (load.status !== "loading") return;
    let live = true;
    void request<{ enabled: boolean; endpoint: string; keys: McpKey[] }>().then(
      (data) => { if (live) setLoad({ status: "ready", ...data, loadedAt: Date.now() }); },
      (failure: unknown) => { if (live) setLoad({ status: "failed", error: failure instanceof Error ? failure.message : loadFailure }); },
    );
    return () => { live = false; };
  }, [load.status]);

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

  async function toggle() {
    if (busy || load.status !== "ready") return;
    const enabled = !load.enabled;
    if (!enabled && !window.confirm("Turn off the MCP server? Every connected AI client is refused until you turn it on again. Keys are kept.")) return;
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

  if (load.status === "loading") return <SectionSkeleton label="Loading AI client keys…" count={3} />;
  if (load.status === "failed") {
    return <div className="ds-savebar">
      <p className="ds-problem" role="alert">{load.error}</p>
      <Cushion type="button" tone="navy" size="control" onClick={() => setLoad({ status: "loading" })}>Try again</Cushion>
    </div>;
  }

  const key = created?.key ?? "<YOUR_KEY>";
  const loopback = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(load.endpoint);
  return <>
    <section className="ds-panel ds-section" aria-labelledby="mcp-server-heading">
      <h3 id="mcp-server-heading">MCP server</h3>
      <div className="ds-savebar">
        <p style={{ flex: 1, margin: 0 }} role="status">
          {load.enabled
            ? <><strong>On.</strong> AI clients with a key can use OMA.</>
            : <><strong>Off.</strong> Every AI client is refused, even with a valid key. Turn it on to connect one.</>}
        </p>
        <Cushion type="button" tone={load.enabled ? "white" : "navy"} size="control" disabled={busy} aria-pressed={load.enabled}
          onClick={() => void toggle()}>
          {load.enabled ? "Turn off" : "Turn on"}
        </Cushion>
      </div>
      <p><small>You can also run <code>oma mcp enable</code> or <code>oma mcp disable</code> on the OMA host.</small></p>
    </section>

    {load.enabled && <section className="ds-panel ds-section" aria-labelledby="mcp-endpoint-heading">
      <h3 id="mcp-endpoint-heading">Connect an AI client</h3>
      <p className="ds-lead">
        Claude Code, Claude Desktop, Cursor, Hermes and other MCP clients can use everything this Console does:
        campaigns, chat with OMA, approvals, tasks, brand and settings. Connect them to this address with a key from below.
      </p>
      <CopyBlock label="MCP server URL" text={load.endpoint} />
      {loopback && <p className="ds-warn" role="note">
        This address only works on this computer. Clients that connect from the internet need the Console’s public HTTPS address: set it under Hosting.
      </p>}
      <CopyBlock label="Claude Code" text={`claude mcp add --transport http oma ${load.endpoint} --header "Authorization: Bearer ${key}"`} />
      <CopyBlock label="Cursor and other clients that take a URL" text={JSON.stringify({ mcpServers: { oma: { url: load.endpoint, headers: { Authorization: `Bearer ${key}` } } } }, null, 2)} />
      <CopyBlock label="Claude Desktop (through the mcp-remote bridge)" text={JSON.stringify({ mcpServers: { oma: {
        command: "npx", args: ["-y", "mcp-remote", load.endpoint, "--header", "Authorization:${OMA_MCP_AUTH}"],
        env: { OMA_MCP_AUTH: `Bearer ${key}` },
      } } }, null, 2)} />
    </section>}

    <section className="ds-panel ds-section" aria-labelledby="mcp-keys-heading">
      <h3 id="mcp-keys-heading">API keys</h3>
      <p className="ds-lead">
        A key acts as you. Give each client its own key, and revoke a key you no longer use or that may have leaked.
        To rotate a key, create a new one, switch the client to it, then revoke the old one.
      </p>
      {created && <div className="ds-group" role="status">
        <p className="ds-saved"><Check size={15} strokeWidth={3} aria-hidden="true" />Key “{created.name}” created. Copy it now: it is not shown again.</p>
        <CopyBlock label="New key" text={created.key} />
        <Cushion type="button" tone="white" size="control" onClick={() => setCreated(undefined)}>Done</Cushion>
      </div>}
      <form className="ds-group" onSubmit={create}>
        <div className="ds-field">
          <label htmlFor="mcp-key-name">Client name</label>
          <input className="ds-input" id="mcp-key-name" value={name} maxLength={80} placeholder="For example: Claude Code on my laptop"
            disabled={busy} onChange={(event) => setName(event.target.value)} />
        </div>
        <div className="ds-field">
          <label htmlFor="mcp-key-expiry">Expires</label>
          <select className="ds-input" id="mcp-key-expiry" value={expiresIn} disabled={busy}
            onChange={(event) => setExpiresIn(event.target.value as typeof expiresIn)}>
            {expiryChoices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </select>
        </div>
        <label className="ds-check">
          <input type="checkbox" checked={!write} disabled={busy} onChange={(event) => setWrite(!event.target.checked)} />
          Read only: the client can look but not change, approve or send anything
        </label>
        <div className="ds-savebar">
          {error && <p className="ds-problem" role="alert">{error}</p>}
          <Cushion type="submit" tone="navy" size="control" disabled={busy || !name.trim()}>{busy ? "Working…" : "Create key"}</Cushion>
        </div>
      </form>
      {load.keys.length === 0 ? <p>No keys yet.</p> : <ul className="ds-list" aria-label="API keys">
        {load.keys.map((item) => <li key={item.id} className="ds-savebar">
          <span style={{ flex: 1 }}>
            <strong>{item.name}</strong>{" · "}{item.scopes.includes("oma:write") ? "Full access" : "Read only"}
            <br /><small>Created {when(item.createdAt)} · Last used {when(item.lastUsedAt)} · {expiry(item, load.loadedAt)}</small>
          </span>
          <Cushion type="button" tone="white" size="control" disabled={busy} onClick={() => void revoke(item)}>Revoke</Cushion>
        </li>)}
      </ul>}
    </section>
  </>;
}
