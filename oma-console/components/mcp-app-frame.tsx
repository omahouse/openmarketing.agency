/**
 * An MCP App view under a tool step in chat: the HTML oma-agent kept for the call, in a sandboxed `srcdoc` iframe with
 * its own Content Security Policy and an opaque origin. `McpAppBridge` (`lib/mcp-app-host.ts`) answers the view;
 * this part adds the network, the owner's confirmations, sizing and full screen.
 */

"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppWindow, Maximize2, Minimize2 } from "lucide-react";

import { Cushion, HarborDialog } from "@/components/design-system";
import type { AppContextEntry } from "@/lib/mcp-app-context";
import {
  buildCsp, hostContext, hostStyleVariables, McpAppBridge, withCsp, type McpAppConfirmation, type McpAppRecord,
} from "@/lib/mcp-app-host";
import "./mcp-app-frame.css";

const maxInlineHeight = 640;
const minHeight = 48;
const startHeight = 160;

type Load = { status: "loading" } | { status: "ready"; record: McpAppRecord } | { status: "error"; message: string };
type Asking = { prompt: McpAppConfirmation; answer: (ok: boolean) => void };

/** A tool's name in plain words: `get_weather` reads "Get weather". */
export function appLabel(tool: string) {
  const words = tool.replace(/^mcp_/, "").replace(/[_-]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Connected app";
}

async function postJson(path: string, body: Record<string, unknown>) {
  try {
    const response = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store",
    });
    return { status: response.status, body: await response.json().catch(() => null) as unknown };
  } catch {
    return { status: 503, body: { error: "The Console couldn’t be reached." } };
  }
}

export function McpAppFrame({ toolCallId, name, onMessage, onModelContext }: {
  toolCallId: string;
  /** The step's tool name, shown until the view loads. */
  name: string;
  /** Send the view's `ui/message` as the owner's next chat message; false when the chat can't take it now. */
  onMessage: (text: string) => boolean | Promise<boolean>;
  /** Keep (or, with null, drop) the context this view wants sent with the next message. */
  onModelContext: (toolCallId: string, entry: AppContextEntry | null) => void;
}) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [mode, setMode] = useState<"inline" | "fullscreen">("inline");
  const [height, setHeight] = useState(startHeight);
  const [asking, setAsking] = useState<Asking>();
  const frame = useRef<HTMLIFrameElement>(null);
  const bridge = useRef<McpAppBridge | undefined>(undefined);
  const modeNow = useRef<"inline" | "fullscreen">("inline");
  const latest = useRef({ onMessage, onModelContext });
  useEffect(() => { latest.current = { onMessage, onModelContext }; });
  const record = load.status === "ready" ? load.record : undefined;

  useEffect(() => {
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/chat/mcp-apps/" + encodeURIComponent(toolCallId), { signal: request.signal, cache: "no-store" });
        const body = await response.json().catch(() => null) as (McpAppRecord & { error?: string }) | null;
        if (response.ok && typeof body?.html === "string") setLoad({ status: "ready", record: body });
        else setLoad({ status: "error", message: typeof body?.error === "string" ? body.error : "Couldn’t open this app." });
      } catch {
        if (!request.signal.aborted) setLoad({ status: "error", message: "Couldn’t open this app. Check your connection." });
      }
    })();
    return () => request.abort();
  }, [toolCallId]);

  // The policy leaves out the Console's own origin, so a view can't send requests to it.
  const srcDoc = useMemo(() => record && withCsp(record.html, buildCsp(record.csp, [window.location.origin])), [record]);

  // Listen before the iframe's document runs: a layout effect runs before the browser parses `srcdoc`.
  useLayoutEffect(() => {
    const iframe = frame.current;
    if (!record || !iframe) return;
    let queue = Promise.resolve();
    let pending: Asking | undefined;
    const context = () => {
      const root = getComputedStyle(document.documentElement);
      const fullscreen = modeNow.current === "fullscreen";
      return hostContext({
        displayMode: modeNow.current,
        width: iframe.clientWidth,
        ...(fullscreen ? { height: iframe.clientHeight } : {}),
        maxHeight: maxInlineHeight,
        locale: navigator.language,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        styles: hostStyleVariables((token) => root.getPropertyValue(token)),
        touch: window.matchMedia("(pointer: coarse)").matches,
        hover: window.matchMedia("(hover: hover)").matches,
      });
    };
    // One question at a time; each waits for the owner's answer to the one before.
    const confirm = (prompt: McpAppConfirmation) => {
      const answer = queue.then(() => new Promise<boolean>((resolve) => {
        pending = { prompt, answer: (ok) => { pending = undefined; setAsking(undefined); resolve(ok); } };
        setAsking(pending);
      }));
      queue = answer.then(() => undefined);
      return answer;
    };
    const path = "/api/chat/mcp-apps/" + encodeURIComponent(record.toolCallId) + "/";
    const session = new McpAppBridge({
      record,
      exclude: [window.location.origin],
      // The view's origin is opaque, so no target origin can name it; only this frame's window receives the message.
      post: (message) => iframe.contentWindow?.postMessage(message, "*"),
      request: (kind, body) => postJson(path + kind, body),
      confirm,
      openLink: (url) => { window.open(url, "_blank", "noopener,noreferrer"); },
      sendMessage: (text) => latest.current.onMessage(text),
      updateModelContext: (update) => latest.current.onModelContext(record.toolCallId,
        update && { server: record.server, tool: record.tool, context: update }),
      setDisplayMode: (next) => { modeNow.current = next; setMode(next); },
      resize: ({ height: next }) => {
        if (next !== undefined) setHeight(Math.min(Math.max(next, minHeight), maxInlineHeight));
      },
      context,
      log: ({ level, logger, data }) => console.info(`[MCP app ${record.server}/${record.tool}] ${level}${logger ? ` ${logger}` : ""}`, data),
    });
    const listen = (event: MessageEvent) => {
      if (event.source && event.source === iframe.contentWindow) void session.handle(event.data);
    };
    window.addEventListener("message", listen);
    bridge.current = session;
    // Width changes reach the view as a host context change.
    let width = iframe.clientWidth;
    const watch = new ResizeObserver(() => {
      if (iframe.clientWidth === width && modeNow.current === "inline") return;
      width = iframe.clientWidth;
      session.setHostContext({ containerDimensions: context().containerDimensions });
    });
    watch.observe(iframe);
    return () => {
      watch.disconnect();
      // The frame goes with this component, so the view gets its notice without the host waiting for an answer.
      void session.teardown("The chat closed this view.", 0);
      window.removeEventListener("message", listen);
      bridge.current = undefined;
      pending?.answer(false);
    };
  }, [record]);

  // A new mode reaches the view, with the room it has now.
  const shown = useRef(mode);
  useEffect(() => {
    if (shown.current === mode) return;
    shown.current = mode;
    const iframe = frame.current;
    if (!iframe) return;
    bridge.current?.setHostContext({
      displayMode: mode,
      containerDimensions: mode === "fullscreen" ? { width: iframe.clientWidth, height: iframe.clientHeight }
        : { width: iframe.clientWidth, maxHeight: maxInlineHeight },
    });
    if (mode !== "fullscreen") return;
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape") { modeNow.current = "inline"; setMode("inline"); }
    };
    document.addEventListener("keydown", leave);
    return () => document.removeEventListener("keydown", leave);
  }, [mode]);

  const toggle = () => {
    const next = mode === "fullscreen" ? "inline" : "fullscreen";
    modeNow.current = next;
    setMode(next);
  };
  const label = appLabel(record?.tool ?? name);
  return <section className="mcp-app" data-mode={mode} data-border={record?.prefersBorder === false ? "none" : undefined}
    aria-label={`${label} app`}>
    <header className="mcp-app-bar">
      <AppWindow size={14} aria-hidden="true" />
      <span className="mcp-app-name">{label}</span>
      {record && <span className="mcp-app-from">from {record.server}</span>}
      {record && <button type="button" className="ds-icon-btn mcp-app-mode" onClick={toggle}
        aria-label={mode === "fullscreen" ? "Exit full screen" : "Show full screen"} title={mode === "fullscreen" ? "Exit full screen" : "Full screen"}>
        {mode === "fullscreen" ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
      </button>}
    </header>
    {load.status === "loading" && <p className="mcp-app-state" role="status">Opening the app…</p>}
    {load.status === "error" && <p className="mcp-app-state" role="alert">{load.message}</p>}
    {record && <iframe ref={frame} className="mcp-app-view" title={`${label}, from ${record.server}`} srcDoc={srcDoc}
      sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer"
      style={mode === "inline" ? { height } : undefined} />}
    {asking && <HarborDialog onClose={() => asking.answer(false)}
      title={asking.prompt.kind === "tool" ? "Let this app make a change?" : "Open this link?"}
      description={asking.prompt.kind === "tool"
        ? <>The {record?.server ?? "connected"} app wants to run <strong>{asking.prompt.title ?? asking.prompt.name}</strong>. This can change things in that app.</>
        : <>The {record?.server ?? "connected"} app wants to open a page in a new tab.</>}>
      {asking.prompt.kind === "link" && <p className="mcp-app-link">{asking.prompt.url}</p>}
      <div className="ds-dialog-foot">
        <Cushion type="button" size="control" onClick={() => asking.answer(false)}>Cancel</Cushion>
        <Cushion type="button" size="control" tone="navy" onClick={() => asking.answer(true)}>
          {asking.prompt.kind === "tool" ? "Allow" : "Open link"}</Cushion>
      </div>
    </HarborDialog>}
  </section>;
}
