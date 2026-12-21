/**
 * The Console's side of MCP Apps (SEP-1865, `io.modelcontextprotocol/ui`, 2026-01-26): the view's Content Security
 * Policy, the host context it starts with, and the JSON-RPC bridge that answers it over `postMessage`. Nothing here
 * touches the DOM, so `components/mcp-app-frame.tsx` supplies the iframe, the network and the owner's confirmations.
 */

export const mcpAppsProtocolVersion = "2026-01-26";
export const mcpAppHostInfo = { name: "oma-console", version: "1.0.0" } as const;
/** A tool call ID as oma-agent names it, and as the Console's app routes accept it. */
export const mcpAppId = /^[\w.-]{1,128}$/;
/** The largest model context one view may keep for the next message, serialized. */
export const maxModelContextBytes = 16 * 1024;

export type McpUiCsp = { connectDomains?: string[]; resourceDomains?: string[]; frameDomains?: string[]; baseUriDomains?: string[] };
export type McpUiDisplayMode = "inline" | "fullscreen" | "pip";

/** One kept view (the agent's app record, v1), as the Console's app route hands it to the browser. */
export type McpAppRecord = {
  toolCallId: string;
  server: string;
  tool: string;
  resourceUri: string;
  html: string;
  csp: McpUiCsp | null;
  permissions: Record<string, unknown> | null;
  prefersBorder: boolean | null;
  toolInput: Record<string, unknown>;
  toolResult: Record<string, unknown>;
};

export type ContainerDimensions = { width?: number; maxWidth?: number; height?: number; maxHeight?: number };

export type McpUiHostContext = {
  toolInfo?: { id?: string | number; tool: { name: string; inputSchema: Record<string, unknown> } };
  theme?: "light" | "dark";
  styles?: { variables?: Record<string, string> };
  displayMode?: McpUiDisplayMode;
  availableDisplayModes?: McpUiDisplayMode[];
  containerDimensions?: ContainerDimensions;
  locale?: string;
  timeZone?: string;
  userAgent?: string;
  platform?: "web" | "desktop" | "mobile";
  deviceCapabilities?: { touch?: boolean; hover?: boolean };
};

/** What a view's `ui/update-model-context` asked to add to the next message. */
export type McpAppModelContext = { content?: unknown[]; structuredContent?: Record<string, unknown> };

export type JsonRpcId = string | number;
export type JsonRpcMessage =
  | { jsonrpc: "2.0"; id: JsonRpcId; method: string; params?: unknown }
  | { jsonrpc: "2.0"; method: string; params?: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

/** What the owner is asked before a view changes something or leaves the Console. */
export type McpAppConfirmation = { kind: "tool"; name: string; title?: string } | { kind: "link"; url: string };

// ---------------------------------------------------------------------------------------------------------------
// Content Security Policy

const sourcePattern = /^(?:https?|wss?):\/\/(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/i;

/**
 * The declared origins a policy may name. Anything else (keywords, schemes alone, paths, bare `*`, separators that
 * would start another directive) is dropped, which can only make the policy stricter than declared.
 */
export function cspSources(list: unknown, exclude: readonly string[] = []): string[] {
  if (!Array.isArray(list)) return [];
  const blocked = new Set(exclude.map((origin) => origin.toLowerCase()));
  const sources = new Set<string>();
  for (const item of list.slice(0, 64)) {
    if (typeof item !== "string") continue;
    const source = item.trim().replace(/\/$/, "").toLowerCase();
    if (sourcePattern.test(source) && !blocked.has(source)) sources.add(source);
  }
  return [...sources].slice(0, 32);
}

/**
 * The view's policy. With no declared `csp` it is the spec's restrictive default; with one, the spec's construction
 * from the declared domains, minus `'self'` for connections (the view's origin is opaque) and with no form posts.
 * `exclude` drops origins the Console will not let a view reach, such as its own.
 */
export function buildCsp(csp: McpUiCsp | null | undefined, exclude: readonly string[] = []) {
  const hardening = ["frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'none'"];
  if (!csp) {
    return [
      "default-src 'none'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:", "media-src 'self' data:", "connect-src 'none'", ...hardening,
    ].join("; ");
  }
  const join = (list: string[]) => list.length ? " " + list.join(" ") : "";
  const resources = join(cspSources(csp.resourceDomains, exclude));
  const connect = cspSources(csp.connectDomains, exclude);
  const frames = cspSources(csp.frameDomains, exclude);
  const bases = cspSources(csp.baseUriDomains, exclude);
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline'${resources}`,
    `style-src 'self' 'unsafe-inline'${resources}`,
    `img-src 'self' data:${resources}`,
    `font-src 'self'${resources}`,
    `media-src 'self' data:${resources}`,
    `connect-src ${connect.length ? connect.join(" ") : "'none'"}`,
    `frame-src ${frames.length ? frames.join(" ") : "'none'"}`,
    "object-src 'none'",
    `base-uri ${bases.length ? bases.join(" ") : "'self'"}`,
    "form-action 'none'",
  ].join("; ");
}

/** The domains the host approved, as `hostCapabilities.sandbox.csp` reports them. */
export function approvedCsp(csp: McpUiCsp | null | undefined, exclude: readonly string[] = []): McpUiCsp {
  return {
    connectDomains: cspSources(csp?.connectDomains, exclude),
    resourceDomains: cspSources(csp?.resourceDomains, exclude),
    frameDomains: cspSources(csp?.frameDomains, exclude),
    baseUriDomains: cspSources(csp?.baseUriDomains, exclude),
  };
}

function attribute(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("\"", "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * The view's document with its policy as the first thing the parser meets after the doctype, ahead of anything the
 * view itself runs. A policy the view adds later can only narrow it further.
 */
export function withCsp(html: string, policy: string) {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${attribute(policy)}">`;
  const doctype = /^\uFEFF?\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? doctype[0] + meta + html.slice(doctype[0].length) : meta + html;
}

// ---------------------------------------------------------------------------------------------------------------
// Theming

/** Each standard variable, the Console token it follows and the value used when that token is not defined. */
const styleTokens: ReadonlyArray<readonly [variable: string, token: string | null, fallback: string]> = [
  ["--color-background-primary", "--ds-paper", "#fff"],
  ["--color-background-secondary", "--ds-panel", "#faf8f5"],
  ["--color-background-tertiary", "--ds-well", "#f4f2ee"],
  ["--color-background-inverse", "--ds-ink", "#0a2530"],
  ["--color-background-ghost", null, "transparent"],
  ["--color-background-info", "--active", "#e5f2f8"],
  ["--color-background-danger", "--negative-soft", "#fbefef"],
  ["--color-background-success", "--ds-good-wash", "#e3f5e9"],
  ["--color-background-warning", "--warning-soft", "#fdf3df"],
  ["--color-background-disabled", "--ds-well", "#f4f2ee"],
  ["--color-text-primary", "--ds-ink", "#0a2530"],
  ["--color-text-secondary", "--ds-body", "#3e4d53"],
  ["--color-text-tertiary", "--ds-muted", "#56656b"],
  ["--color-text-inverse", "--ds-paper", "#fff"],
  ["--color-text-info", "--ds-link", "#0a6e7e"],
  ["--color-text-danger", "--negative", "#a12c3b"],
  ["--color-text-success", "--ds-good", "#1f6b45"],
  ["--color-text-warning", "--warning", "#8a5a00"],
  ["--color-text-disabled", "--ds-faint", "#8a969b"],
  ["--color-text-ghost", "--ds-faint", "#8a969b"],
  ["--color-border-primary", "--ds-edge", "#d9d4cc"],
  ["--color-border-secondary", "--ds-card-edge", "#edeeef"],
  ["--color-border-tertiary", "--ds-rule", "#f0ede7"],
  ["--color-border-inverse", "--ds-paper", "#fff"],
  ["--color-border-ghost", null, "transparent"],
  ["--color-border-info", "--ds-link", "#0a6e7e"],
  ["--color-border-danger", "--negative-border", "#eac9cd"],
  ["--color-border-success", "--ds-good", "#1f6b45"],
  ["--color-border-warning", "--warning", "#8a5a00"],
  ["--color-border-disabled", "--ds-rule", "#f0ede7"],
  ["--color-ring-primary", "--ds-focus", "#3366f0"],
  ["--color-ring-secondary", "--ds-edge", "#d9d4cc"],
  ["--color-ring-inverse", "--ds-paper", "#fff"],
  ["--color-ring-info", "--ds-link", "#0a6e7e"],
  ["--color-ring-danger", "--negative", "#a12c3b"],
  ["--color-ring-success", "--ds-good", "#1f6b45"],
  ["--color-ring-warning", "--warning", "#8a5a00"],
  ["--font-sans", "--font", "Figtree, system-ui, sans-serif"],
  ["--font-mono", null, "ui-monospace, SFMono-Regular, Menlo, monospace"],
  ["--font-weight-normal", null, "400"],
  ["--font-weight-medium", null, "500"],
  ["--font-weight-semibold", null, "600"],
  ["--font-weight-bold", null, "700"],
  ["--font-text-xs-size", null, "12px"],
  ["--font-text-sm-size", null, "13px"],
  ["--font-text-md-size", null, "15px"],
  ["--font-text-lg-size", null, "17px"],
  ["--font-heading-xs-size", null, "14px"],
  ["--font-heading-sm-size", null, "16px"],
  ["--font-heading-md-size", null, "18px"],
  ["--font-heading-lg-size", null, "21px"],
  ["--font-heading-xl-size", null, "24px"],
  ["--font-heading-2xl-size", null, "28px"],
  ["--font-heading-3xl-size", null, "34px"],
  ["--font-text-xs-line-height", null, "1.4"],
  ["--font-text-sm-line-height", null, "1.45"],
  ["--font-text-md-line-height", null, "1.5"],
  ["--font-text-lg-line-height", null, "1.5"],
  ["--font-heading-xs-line-height", null, "1.3"],
  ["--font-heading-sm-line-height", null, "1.25"],
  ["--font-heading-md-line-height", null, "1.2"],
  ["--font-heading-lg-line-height", null, "1.15"],
  ["--font-heading-xl-line-height", null, "1.1"],
  ["--font-heading-2xl-line-height", null, "1.1"],
  ["--font-heading-3xl-line-height", null, "1.05"],
  ["--border-radius-xs", null, "4px"],
  ["--border-radius-sm", null, "6px"],
  ["--border-radius-md", null, "10px"],
  ["--border-radius-lg", null, "14px"],
  ["--border-radius-xl", null, "18px"],
  ["--border-radius-full", null, "9999px"],
  ["--border-width-regular", null, "1px"],
  ["--shadow-hairline", null, "0 0 0 1px #0a253014"],
  ["--shadow-sm", null, "0 1px 2px #0000000a, 0 4px 14px #00000006"],
  ["--shadow-md", null, "0 2px 6px #0000000d, 0 10px 28px #0000000d"],
  ["--shadow-lg", null, "0 8px 24px #00000014, 0 24px 60px #00000014"],
];

/**
 * The spec's standard theme variables, from the Console's tokens. `read` returns a token's computed value; one that
 * still refers to another variable is not usable inside the view, so its fallback is sent instead.
 */
export function hostStyleVariables(read: (token: string) => string = () => ""): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [variable, token, fallback] of styleTokens) {
    const value = token ? read(token).trim() : "";
    variables[variable] = value && !value.includes("var(") && value.length <= 200 ? value : fallback;
  }
  return variables;
}

// ---------------------------------------------------------------------------------------------------------------
// Messages

const rpcError = { parse: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internal: -32603, denied: -32000 };

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value: unknown): value is JsonRpcId {
  return (typeof value === "string" && value.length <= 256) || (typeof value === "number" && Number.isFinite(value));
}

/** The words of a `ui/message`: one text block, or the text blocks of a list of them. */
export function messageText(params: unknown): string | undefined {
  if (!isObject(params) || params.role !== "user") return;
  const blocks = Array.isArray(params.content) ? params.content : [params.content];
  const texts = blocks.map((block) => isObject(block) && block.type === "text" && typeof block.text === "string" ? block.text : undefined);
  if (!texts.length || texts.some((text) => text === undefined)) return;
  const text = texts.join("\n\n").trim();
  return text || undefined;
}

/** A link a view may ask the owner to open: http or https only, without credentials. */
export function openableLink(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096) return;
  const url = URL.parse(value);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
  return url.href;
}

/** The model context a view kept, or null when it cleared it; undefined when it isn't valid. */
export function modelContext(params: unknown): McpAppModelContext | null | undefined {
  if (!isObject(params)) return;
  const { content, structuredContent } = params;
  if (content !== undefined && !Array.isArray(content)) return;
  if (structuredContent !== undefined && !isObject(structuredContent)) return;
  if (!content?.length && (!structuredContent || !Object.keys(structuredContent).length)) return null;
  const context = { ...(content?.length ? { content } : {}), ...(structuredContent ? { structuredContent } : {}) };
  return new TextEncoder().encode(JSON.stringify(context)).byteLength <= maxModelContextBytes ? context : undefined;
}

class RpcFailure extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
  }
}

/** A short, plain reason from an app route's JSON refusal. */
function refusal(body: unknown, otherwise: string) {
  const text = isObject(body) && typeof body.error === "string" ? body.error : undefined;
  return text && text.length <= 300 && !/[\r\n]/.test(text) ? text : otherwise;
}

export type McpAppBridgeOptions = {
  record: Pick<McpAppRecord, "toolCallId" | "server" | "tool" | "csp" | "toolInput" | "toolResult">;
  /** Deliver a message to the view's window. */
  post(message: JsonRpcMessage): void;
  /** Proxy a call to the record's server through the Console's app routes. */
  request(kind: "tools/call" | "resources/read", body: Record<string, unknown>): Promise<{ status: number; body: unknown }>;
  /** Ask the owner; resolves true when they agree. */
  confirm(prompt: McpAppConfirmation): Promise<boolean>;
  openLink(url: string): void;
  /** Send a user message through the chat; false when the chat can't take one now. */
  sendMessage(text: string): Promise<boolean> | boolean;
  updateModelContext(context: McpAppModelContext | null): void;
  /** Show the view in a new mode the host supports. */
  setDisplayMode(mode: "inline" | "fullscreen"): void;
  resize(size: { width?: number; height?: number }): void;
  /** The host context as it is now. */
  context(): McpUiHostContext;
  log?(entry: { level: string; logger?: string; data: unknown }): void;
  /** Origins never put in the view's policy, such as the Console's own. */
  exclude?: readonly string[];
};

const hostDisplayModes: McpUiDisplayMode[] = ["inline", "fullscreen"];

/**
 * One view's JSON-RPC session. `handle` takes each message the view posts (the caller has already checked it came
 * from this view's window); requests get exactly one response.
 */
export class McpAppBridge {
  private initialized = false;
  private delivered = false;
  private appModes?: McpUiDisplayMode[];
  private nextId = 1;
  private readonly waiting = new Map<JsonRpcId, (message: JsonRpcMessage) => void>();
  private closed = false;

  constructor(private readonly options: McpAppBridgeOptions) {}

  get ready() {
    return this.initialized;
  }

  /** The `ui/initialize` result. */
  initializeResult() {
    const { record, exclude } = this.options;
    return {
      protocolVersion: mcpAppsProtocolVersion,
      hostInfo: mcpAppHostInfo,
      hostCapabilities: {
        openLinks: {},
        serverTools: {},
        serverResources: {},
        logging: {},
        sandbox: { permissions: {}, csp: approvedCsp(record.csp, exclude) },
      },
      hostContext: {
        ...this.options.context(),
        toolInfo: { id: record.toolCallId, tool: { name: record.tool, inputSchema: { type: "object" } } },
        availableDisplayModes: hostDisplayModes,
      } satisfies McpUiHostContext,
    };
  }

  async handle(data: unknown): Promise<void> {
    if (this.closed || !isObject(data) || data.jsonrpc !== "2.0") return;
    const { id, method } = data;
    if (method === undefined) {
      // A response to one of the host's own requests.
      if (isId(id) && ("result" in data || "error" in data)) {
        const resolve = this.waiting.get(id);
        this.waiting.delete(id);
        resolve?.(data as JsonRpcMessage);
      }
      return;
    }
    if (typeof method !== "string" || method.length > 128) {
      if (isId(id)) this.fail(id, rpcError.invalidRequest, "Invalid request");
      return;
    }
    if (id === undefined) {
      this.notify(method, data.params);
      return;
    }
    if (!isId(id)) return;
    try {
      this.options.post({ jsonrpc: "2.0", id, result: await this.answer(method, data.params) });
    } catch (error) {
      if (error instanceof RpcFailure) this.fail(id, error.code, error.message);
      else this.fail(id, rpcError.internal, "The host couldn’t complete this request.");
    }
  }

  /** Tell an initialized view about a change in its host context. */
  setHostContext(change: Partial<McpUiHostContext>) {
    if (this.initialized && !this.closed) this.options.post({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: change });
  }

  /**
   * Send `ui/resource-teardown` and wait for the answer, at most `timeout` ms. With `timeout` 0 the request is only
   * sent, for a view that is being removed now.
   */
  teardown(reason: string, timeout = 500): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (!this.initialized) {
      this.closed = true;
      return Promise.resolve();
    }
    const id = "oma-teardown-" + this.nextId++;
    const done = new Promise<void>((resolve) => {
      const timer = timeout > 0 ? setTimeout(() => { this.waiting.delete(id); resolve(); }, timeout) : undefined;
      this.waiting.set(id, () => { clearTimeout(timer); resolve(); });
      if (timeout <= 0) resolve();
    });
    this.options.post({ jsonrpc: "2.0", id, method: "ui/resource-teardown", params: { reason } });
    return done.finally(() => { this.closed = true; this.waiting.clear(); });
  }

  private fail(id: JsonRpcId, code: number, message: string) {
    this.options.post({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private notify(method: string, params: unknown) {
    if (method === "ui/notifications/initialized") {
      this.initialized = true;
      if (this.delivered) return;
      this.delivered = true;
      const { toolInput, toolResult } = this.options.record;
      this.options.post({ jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: toolInput ?? {} } });
      this.options.post({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: toolResult ?? { content: [] } });
      return;
    }
    if (method === "ui/notifications/size-changed" && isObject(params)) {
      const size = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.ceil(value) : undefined;
      const width = size(params.width);
      const height = size(params.height);
      if (width !== undefined || height !== undefined) {
        this.options.resize({ ...(width !== undefined ? { width } : {}), ...(height !== undefined ? { height } : {}) });
      }
      return;
    }
    if (method === "notifications/message" && isObject(params)) {
      this.options.log?.({
        level: typeof params.level === "string" ? params.level.slice(0, 16) : "info",
        ...(typeof params.logger === "string" ? { logger: params.logger.slice(0, 128) } : {}),
        data: params.data,
      });
    }
    // Other notifications, including the reserved sandbox ones, carry nothing this host acts on.
  }

  private async answer(method: string, params: unknown): Promise<unknown> {
    switch (method) {
      case "ui/initialize": {
        const modes = isObject(params) && isObject(params.appCapabilities) ? params.appCapabilities.availableDisplayModes : undefined;
        if (Array.isArray(modes)) this.appModes = modes.filter((mode): mode is McpUiDisplayMode => ["inline", "fullscreen", "pip"].includes(mode));
        return this.initializeResult();
      }
      case "ping":
        return {};
      case "tools/call":
        return this.callTool(params);
      case "resources/read": {
        if (!isObject(params) || typeof params.uri !== "string" || !params.uri || params.uri.length > 2048) {
          throw new RpcFailure(rpcError.invalidParams, "Invalid resource URI");
        }
        const { status, body } = await this.options.request("resources/read", { uri: params.uri });
        if (status === 200 && isObject(body)) return body;
        if (status === 403 || status === 404) throw new RpcFailure(rpcError.denied, refusal(body, "This resource isn’t available to the app."));
        throw new RpcFailure(rpcError.internal, refusal(body, "Couldn’t read the resource."));
      }
      case "ui/open-link": {
        const url = openableLink(isObject(params) ? params.url : undefined);
        if (!url) throw new RpcFailure(rpcError.denied, "Invalid URL");
        if (!await this.options.confirm({ kind: "link", url })) throw new RpcFailure(rpcError.denied, "Link opening denied by user");
        this.options.openLink(url);
        return {};
      }
      case "ui/message": {
        const text = messageText(params);
        if (!text) throw new RpcFailure(rpcError.invalidParams, "Invalid message format");
        if (!await this.options.sendMessage(text)) throw new RpcFailure(rpcError.denied, "Message sending denied");
        return {};
      }
      case "ui/update-model-context": {
        const context = modelContext(params);
        if (context === undefined) throw new RpcFailure(rpcError.invalidParams, "Invalid content format");
        this.options.updateModelContext(context);
        return {};
      }
      case "ui/request-display-mode": {
        const requested = isObject(params) ? params.mode : undefined;
        const current = this.options.context().displayMode ?? "inline";
        const allowed = (requested === "inline" || requested === "fullscreen")
          && (!this.appModes || this.appModes.includes(requested));
        if (!allowed || requested === current) return { mode: current };
        this.options.setDisplayMode(requested);
        return { mode: requested };
      }
      default:
        throw new RpcFailure(rpcError.methodNotFound, "Method not found");
    }
  }

  private async callTool(params: unknown) {
    if (!isObject(params) || typeof params.name !== "string" || !params.name || params.name.length > 128 || /[\u0000-\u001f]/.test(params.name)) {
      throw new RpcFailure(rpcError.invalidParams, "Invalid tool name");
    }
    if (params.arguments !== undefined && !isObject(params.arguments)) throw new RpcFailure(rpcError.invalidParams, "Invalid tool arguments");
    const call = { name: params.name, arguments: params.arguments ?? {} };
    let { status, body } = await this.options.request("tools/call", call);
    if (status === 409 && isObject(body) && body.error === "confirmation_required") {
      const title = typeof body.title === "string" && body.title.length <= 200 ? body.title : undefined;
      if (!await this.options.confirm({ kind: "tool", name: call.name, ...(title ? { title } : {}) })) {
        throw new RpcFailure(rpcError.denied, "Tool call denied by user");
      }
      ({ status, body } = await this.options.request("tools/call", { ...call, confirmed: true }));
    }
    if (status === 200 && isObject(body)) return body;
    if (status === 403) throw new RpcFailure(rpcError.denied, "This tool can’t be called from the app.");
    if (status === 404) throw new RpcFailure(rpcError.invalidParams, refusal(body, "Unknown tool"));
    throw new RpcFailure(rpcError.internal, refusal(body, "The tool call failed."));
  }
}

/** The host context for a view shown inline or full screen. */
export function hostContext(input: {
  displayMode: "inline" | "fullscreen";
  width: number;
  height?: number;
  maxHeight: number;
  locale?: string;
  timeZone?: string;
  styles?: Record<string, string>;
  touch?: boolean;
  hover?: boolean;
}): McpUiHostContext {
  const width = Math.max(0, Math.round(input.width));
  return {
    theme: "light",
    ...(input.styles ? { styles: { variables: input.styles } } : {}),
    displayMode: input.displayMode,
    availableDisplayModes: hostDisplayModes,
    containerDimensions: input.displayMode === "fullscreen" && input.height !== undefined
      ? { width, height: Math.max(0, Math.round(input.height)) }
      : { width, maxHeight: input.maxHeight },
    ...(input.locale ? { locale: input.locale } : {}),
    ...(input.timeZone ? { timeZone: input.timeZone } : {}),
    userAgent: mcpAppHostInfo.name,
    platform: "web",
    ...(input.touch !== undefined || input.hover !== undefined ? { deviceCapabilities: { touch: input.touch, hover: input.hover } } : {}),
  };
}
