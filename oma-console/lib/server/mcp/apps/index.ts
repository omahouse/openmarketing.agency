/**
 * OMA's MCP Apps widgets (SEP-1865, stable 2026-01-26): self-contained HTML views that MCP Apps hosts (Claude,
 * ChatGPT, OMA Console chat) render for a tool's result. Each widget is served as the `ui://oma/<widget>` resource;
 * a tool names its widget with `app` and the server links them through the tool's `_meta.ui.resourceUri`.
 *
 * Widgets carry no external code: the shared runtime and each widget's script and styles are inlined, so the
 * host's restrictive default CSP fits. The only declared origin is the Console's own address, for asset pictures.
 */

import { BASE_CSS, RUNTIME_JS } from "./runtime";
import { analyticsWidget } from "./widgets/analytics";
import { assetsWidget } from "./widgets/assets";
import { calendarWidget } from "./widgets/calendar";
import { campaignsWidget } from "./widgets/campaigns";
import { publicationWidget } from "./widgets/publication";
import { tasksWidget } from "./widgets/tasks";
import { toolConnectionsWidget } from "./widgets/tool-connections";
import type { WidgetSource } from "./widgets/types";

/** The MCP Apps extension id, in client and server `capabilities.extensions`. */
export const UI_EXTENSION = "io.modelcontextprotocol/ui";
/** The only UI resource type MCP Apps defines. */
export const UI_MIME_TYPE = "text/html;profile=mcp-app";

const widgets = {
  publication: publicationWidget,
  campaigns: campaignsWidget,
  analytics: analyticsWidget,
  calendar: calendarWidget,
  tasks: tasksWidget,
  assets: assetsWidget,
  "tool-connections": toolConnectionsWidget,
} satisfies Record<string, WidgetSource>;

export type WidgetName = keyof typeof widgets;
export const widgetNames = Object.keys(widgets) as WidgetName[];

/** Widgets whose pictures load from the Console's own address. */
const loadsConsolePictures = new Set<WidgetName>(["assets"]);

export function widgetUri(name: WidgetName) {
  return `ui://oma/${name}`;
}

export function widgetSource(name: WidgetName): WidgetSource {
  return widgets[name];
}

/** What the widget's page knows about the request that served it. */
export type WidgetConfig = {
  /** The key may call write tools; without it the widget hides its write buttons. */
  canWrite: boolean;
  /** The Console's public origin (OMA_APP_URL), for signed `/preview-files/…` links. */
  consoleOrigin?: string;
  version?: string;
};

/** The Console's origin from OMA_APP_URL, when it is an http(s) URL. */
export function consoleOrigin(env: Record<string, string | undefined> = process.env): string | undefined {
  const url = URL.parse(env.OMA_APP_URL?.trim() ?? "");
  return url && (url.protocol === "https:" || url.protocol === "http:") ? url.origin : undefined;
}

/** The resource's `_meta.ui`: a visible border, and the Console origin as the one resource domain where pictures load. */
export function widgetResourceMeta(name: WidgetName, config: Pick<WidgetConfig, "consoleOrigin">) {
  const pictures = loadsConsolePictures.has(name) && config.consoleOrigin;
  return {
    ui: {
      prefersBorder: true,
      ...(pictures && { csp: { connectDomains: [], resourceDomains: [config.consoleOrigin], frameDomains: [], baseUriDomains: [] } }),
    },
  };
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** JSON that can sit inside a `<script>` element without closing it. */
function scriptJson(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** The widget's whole HTML5 document. */
export function widgetHtml(name: WidgetName, config: WidgetConfig): string {
  const widget = widgets[name];
  const settings = { canWrite: config.canWrite, ...(config.consoleOrigin && { consoleOrigin: config.consoleOrigin }),
    ...(config.version && { version: config.version }) };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(widget.title)}</title>
<style>${BASE_CSS}${widget.css ?? ""}</style>
</head>
<body>
<div id="app"></div>
<script type="application/json" id="oma-config">${scriptJson(settings)}</script>
<script>${RUNTIME_JS}</script>
<script>${widget.script}</script>
</body>
</html>
`;
}
