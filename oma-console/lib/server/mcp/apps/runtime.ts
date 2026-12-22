/**
 * The app-side half of MCP Apps (SEP-1865, 2026-01-26) that every OMA widget shares, as plain browser JavaScript
 * inlined into each widget's HTML. It talks JSON-RPC 2.0 over `postMessage` with the host: the `ui/initialize`
 * handshake, the tool input and result notifications, `tools/call` back to OMA's own MCP server, `ui/open-link`,
 * `ui/message`, host theme variables, and `ui/notifications/size-changed` from a ResizeObserver.
 *
 * Widgets never set `innerHTML`: `OMA.h` builds elements and writes every string as text, so nothing a tool returns
 * can become markup. The scripts are kept free of backticks and `${` so they sit safely in these template strings.
 */

/** The MCP Apps protocol version this runtime speaks. */
export const MCP_APPS_PROTOCOL_VERSION = "2026-01-26";

/** Base styles. Host variables (spec "Theming") win; each one used has a light/dark fallback here. */
export const BASE_CSS = `
:root {
  color-scheme: light dark;
  --color-background-primary: light-dark(#ffffff, #171717);
  --color-background-secondary: light-dark(#f5f5f4, #232323);
  --color-background-tertiary: light-dark(#ececea, #2e2e2e);
  --color-background-info: light-dark(#e8f0fe, #172540);
  --color-background-danger: light-dark(#fdecec, #3a1717);
  --color-background-success: light-dark(#e7f6ec, #12301d);
  --color-background-warning: light-dark(#fdf4e3, #3a2a10);
  --color-text-primary: light-dark(#171717, #fafafa);
  --color-text-secondary: light-dark(#52525b, #b4b4bb);
  --color-text-tertiary: light-dark(#71717a, #8b8b93);
  --color-text-inverse: light-dark(#ffffff, #171717);
  --color-text-info: light-dark(#1d4ed8, #8ab4ff);
  --color-text-danger: light-dark(#b91c1c, #ff9b9b);
  --color-text-success: light-dark(#15803d, #7fdc9f);
  --color-text-warning: light-dark(#a16207, #f3c66b);
  --color-border-primary: light-dark(#d4d4d8, #3f3f46);
  --color-border-secondary: light-dark(#e4e4e7, #2f2f35);
  --color-background-inverse: light-dark(#171717, #fafafa);
  --color-ring-primary: light-dark(#2563eb, #8ab4ff);
  --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --font-weight-normal: 400;
  --font-weight-medium: 500;
  --font-weight-semibold: 600;
  --font-text-xs-size: 12px;
  --font-text-sm-size: 13px;
  --font-text-md-size: 14px;
  --font-heading-sm-size: 15px;
  --font-heading-md-size: 17px;
  --border-radius-sm: 6px;
  --border-radius-md: 8px;
  --border-radius-lg: 12px;
  --border-radius-full: 999px;
  --border-width-regular: 1px;
}
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: transparent; }
body {
  font-family: var(--font-sans); font-size: var(--font-text-md-size); line-height: 1.45;
  color: var(--color-text-primary); padding: 12px;
}
#app { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
h1, h2, h3 { margin: 0; font-weight: var(--font-weight-semibold); }
h1 { font-size: var(--font-heading-md-size); }
h2, h3 { font-size: var(--font-heading-sm-size); }
p { margin: 0; }
.muted { color: var(--color-text-secondary); }
.small { font-size: var(--font-text-xs-size); }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.spread { justify-content: space-between; }
.stack { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); }
.card {
  background: var(--color-background-primary); border: var(--border-width-regular) solid var(--color-border-secondary);
  border-radius: var(--border-radius-lg); padding: 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0;
}
.card.clickable { cursor: pointer; }
.card.clickable:hover { border-color: var(--color-border-primary); }
.section-title { font-size: var(--font-text-xs-size); text-transform: uppercase; letter-spacing: .04em; color: var(--color-text-tertiary); font-weight: var(--font-weight-semibold); }
.text { white-space: pre-wrap; overflow-wrap: anywhere; }
.quote { border-left: 3px solid var(--color-border-primary); padding-left: 10px; color: var(--color-text-secondary); white-space: pre-wrap; overflow-wrap: anywhere; }
.badge {
  display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: var(--border-radius-full);
  font-size: var(--font-text-xs-size); font-weight: var(--font-weight-medium);
  background: var(--color-background-secondary); color: var(--color-text-secondary); white-space: nowrap;
}
.tone-info { background: var(--color-background-info); color: var(--color-text-info); }
.tone-danger { background: var(--color-background-danger); color: var(--color-text-danger); }
.tone-success { background: var(--color-background-success); color: var(--color-text-success); }
.tone-warning { background: var(--color-background-warning); color: var(--color-text-warning); }
.notice { padding: 8px 10px; border-radius: var(--border-radius-md); font-size: var(--font-text-sm-size); }
button, .button {
  font: inherit; font-size: var(--font-text-sm-size); font-weight: var(--font-weight-medium);
  border-radius: var(--border-radius-md); border: var(--border-width-regular) solid var(--color-border-primary);
  background: var(--color-background-primary); color: var(--color-text-primary); padding: 5px 12px; cursor: pointer;
}
button:hover:not(:disabled) { background: var(--color-background-secondary); }
button:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible { outline: 2px solid var(--color-ring-primary); outline-offset: 1px; }
button.primary { background: var(--color-background-inverse); color: var(--color-text-inverse); border-color: transparent; }
button.primary:hover:not(:disabled) { opacity: .88; background: var(--color-background-inverse); }
button.danger { color: var(--color-text-danger); }
button.link { border: 0; background: none; padding: 0; color: var(--color-text-info); }
button:disabled { opacity: .5; cursor: default; }
/* A button at work: a spinner takes its leading icon's place, or sits in its [data-spin] part (a card, a row). */
@keyframes oma-spin { to { transform: rotate(360deg); } }
button[aria-busy="true"] { cursor: progress !important; }
button[aria-busy="true"]:not(:has([data-spin]))::before, button[aria-busy="true"] [data-spin]::before {
  content: ""; display: inline-block; flex: none; box-sizing: border-box; width: 12px; height: 12px; margin-right: 4px; vertical-align: -1px;
  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: oma-spin .8s linear infinite;
}
button[aria-busy="true"][aria-label]:not(:has([data-spin]))::before { margin-right: 0; }
button[aria-busy="true"]:not(:has([data-spin])) > svg:first-child { display: none; }
@media (prefers-reduced-motion: reduce) { button[aria-busy="true"]::before, button[aria-busy="true"] [data-spin]::before { animation-duration: 3s !important; } }
input, textarea, select {
  font: inherit; font-size: var(--font-text-sm-size); color: var(--color-text-primary); background: var(--color-background-primary);
  border: var(--border-width-regular) solid var(--color-border-primary); border-radius: var(--border-radius-md); padding: 5px 8px; max-width: 100%;
}
textarea { width: 100%; min-height: 90px; resize: vertical; }
label.check { display: inline-flex; gap: 5px; align-items: center; font-size: var(--font-text-sm-size); }
.status { font-size: var(--font-text-sm-size); }
.status.error { color: var(--color-text-danger); }
.status.ok { color: var(--color-text-success); }
.oma-read-only .oma-write { display: none !important; }
.chart { width: 100%; height: auto; display: block; }
.chart text { fill: var(--color-text-tertiary); font-size: 10px; font-family: var(--font-sans); }
.chart .bar { fill: var(--color-ring-primary); }
.chart .line { stroke: var(--color-ring-primary); fill: none; stroke-width: 2; }
.chart .dot { fill: var(--color-ring-primary); }
.chart .axis { stroke: var(--color-border-secondary); }
table { border-collapse: collapse; width: 100%; font-size: var(--font-text-sm-size); }
td, th { text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--color-border-secondary); vertical-align: top; }
.thumb { width: 100%; aspect-ratio: 16 / 10; object-fit: cover; border-radius: var(--border-radius-md); background: var(--color-background-secondary); display: flex; align-items: center; justify-content: center; color: var(--color-text-tertiary); font-size: var(--font-text-xs-size); overflow: hidden; }
`;

/** The shared runtime: defines `window.OMA`. */
export const RUNTIME_JS = `
(function () {
  "use strict";
  var PROTOCOL = "${MCP_APPS_PROTOCOL_VERSION}";
  var config = {};
  try { config = JSON.parse((document.getElementById("oma-config") || {}).textContent || "{}") || {}; } catch (e) { config = {}; }
  var root = document.documentElement;
  var nextId = 1;
  var pending = {};
  var view = { input: null, result: null, data: null, error: null, cancelled: null, context: {} };
  var renderer = null;
  var readOnly = config.canWrite === false;
  if (readOnly) root.classList.add("oma-read-only");

  function post(message) {
    if (window.parent && window.parent !== window) window.parent.postMessage(message, "*");
  }
  function request(method, params) {
    var id = nextId++;
    return new Promise(function (resolve, reject) {
      pending[id] = { resolve: resolve, reject: reject };
      post({ jsonrpc: "2.0", id: id, method: method, params: params || {} });
    });
  }
  function notify(method, params) { post({ jsonrpc: "2.0", method: method, params: params || {} }); }
  function respond(id, result) { post({ jsonrpc: "2.0", id: id, result: result || {} }); }
  function respondError(id, code, message) { post({ jsonrpc: "2.0", id: id, error: { code: code, message: message } }); }

  // ---- Elements: every string is text, never markup. A button takes "busy", the key of the work it starts (see hold),
  // or "opens", a link to open.
  function h(tag, props, children) {
    var node = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (key) {
      var value = props[key];
      if (value === undefined || value === null || value === false) return;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = String(value);
      else if (key.slice(0, 2) === "on" && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === "busy") node.setAttribute("data-busy", value);
      else if (key === "opens") {
        node.setAttribute("data-busy", props.busy || value);
        node.addEventListener("click", function () { openLink(value, props.busy); });
      }
      else if (key === "value") node.value = value;
      else if (key === "checked" || key === "disabled" || key === "selected") node[key] = Boolean(value);
      else node.setAttribute(key, String(value));
    });
    append(node, children);
    return node;
  }
  function append(node, children) {
    if (children === undefined || children === null || children === false) return node;
    if (!Array.isArray(children)) children = [children];
    children.forEach(function (child) {
      if (child === undefined || child === null || child === false || child === "") return;
      if (Array.isArray(child)) append(node, child);
      else if (typeof child === "object" && child.nodeType) node.appendChild(child);
      else node.appendChild(document.createTextNode(String(child)));
    });
    return node;
  }
  var SVG = "http://www.w3.org/2000/svg";
  function s(tag, attrs, children) {
    var node = document.createElementNS(SVG, tag);
    Object.keys(attrs || {}).forEach(function (key) { if (attrs[key] !== undefined && attrs[key] !== null) node.setAttribute(key, String(attrs[key])); });
    (children || []).forEach(function add(child) {
      if (child === null || child === undefined) return;
      if (Array.isArray(child)) child.forEach(add);
      else node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  // ---- Values
  function isObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
  function str(value) { return typeof value === "string" ? value : value === undefined || value === null ? "" : String(value); }
  function list(value) { return Array.isArray(value) ? value : []; }
  function num(value) { return typeof value === "number" && isFinite(value) ? value : null; }
  function toDate(value) {
    if (value === null || value === undefined || value === "") return null;
    var date = typeof value === "number" ? new Date(value < 100000000000 ? value * 1000 : value) : new Date(String(value));
    return isNaN(date.getTime()) ? null : date;
  }
  function locale() { return view.context.locale || undefined; }
  function timeZone() { return view.context.timeZone || undefined; }
  function fmt(value, options) {
    var date = toDate(value);
    if (!date) return "";
    try { return new Intl.DateTimeFormat(locale(), Object.assign({ timeZone: timeZone() }, options)).format(date); }
    catch (e) { return date.toLocaleString(); }
  }
  function dateTime(value) { return fmt(value, { dateStyle: "medium", timeStyle: "short" }); }
  function dateOnly(value) { return fmt(value, { weekday: "short", month: "short", day: "numeric" }); }
  function timeOnly(value) { return fmt(value, { hour: "numeric", minute: "2-digit" }); }
  function number(value) {
    if (num(value) === null) return "–";
    try { return new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(value); } catch (e) { return String(value); }
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  /** A datetime-local value (the viewer's clock) for an ISO time. */
  function localInput(value) {
    var date = toDate(value) || new Date(Date.now() + 3600000);
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }
  /** ISO-8601 with the viewer's offset, for a datetime-local value. */
  function isoWithOffset(local) {
    var date = new Date(local);
    if (isNaN(date.getTime())) return "";
    var offset = -date.getTimezoneOffset();
    var sign = offset >= 0 ? "+" : "-";
    offset = Math.abs(offset);
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + "T" + pad(date.getHours()) + ":"
      + pad(date.getMinutes()) + ":00" + sign + pad(Math.floor(offset / 60)) + ":" + pad(offset % 60);
  }
  function words(value) {
    var text = str(value).replace(/[_-]+/g, " ").trim();
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
  }
  var STATUS = {
    draft: ["Draft", ""], pending_approval: ["Waiting for approval", "tone-warning"], approved: ["Approved", "tone-info"],
    publishing: ["Publishing", "tone-info"], published: ["Published", "tone-success"], failed: ["Failed", "tone-danger"],
    skipped: ["Skipped", ""], blocked: ["Blocked", "tone-danger"], running: ["Running", "tone-info"], done: ["Done", "tone-success"],
    todo: ["To do", ""], ready: ["Ready", ""], triage: ["Triage", ""], archived: ["Archived", ""]
  };
  var PLATFORMS = { linkedin: "LinkedIn", x: "X", twitter: "X", youtube: "YouTube", tiktok: "TikTok", github: "GitHub",
    wordpress: "WordPress", producthunt: "Product Hunt", hackernews: "Hacker News", listmonk: "Email", email: "Email" };
  function platform(name) { var key = str(name).toLowerCase(); return PLATFORMS[key] || words(name); }
  function badge(text, tone) { return h("span", { class: "badge" + (tone ? " " + tone : ""), text: text }); }
  function statusBadge(status, label) {
    var known = STATUS[str(status)];
    return badge(label || (known ? known[0] : words(status)), known ? known[1] : "");
  }

  // ---- Tool results
  function resultText(result) {
    return list(result && result.content).filter(function (item) { return item && item.type === "text"; })
      .map(function (item) { return str(item.text); }).join("\\n").trim();
  }
  function resultData(result) {
    if (!result) return null;
    if (isObject(result.structuredContent)) return result.structuredContent;
    var text = resultText(result);
    if (!text) return null;
    try { return JSON.parse(text); } catch (e) { return { text: text }; }
  }
  // A tool this key may not call: the server never registered it (read-only key), or the host refuses app calls.
  var SCOPE_ERROR = /tool [a-z0-9_]+ not found|not_app_callable|oma:write|insufficient[_ ]scope|forbidden/i;
  function markReadOnly() {
    if (readOnly) return;
    readOnly = true;
    root.classList.add("oma-read-only");
    render();
  }
  function callTool(name, args) {
    return request("tools/call", { name: name, arguments: args || {} }).then(function (result) {
      if (result && result.isError) {
        var error = new Error(resultText(result) || "The tool failed.");
        error.result = result;
        throw error;
      }
      return { result: result, data: resultData(result) };
    }).catch(function (error) {
      var message = error && error.message ? error.message : String(error);
      if (SCOPE_ERROR.test(message)) {
        markReadOnly();
        var denied = new Error("This key can only read. Use a full-access key to make changes.");
        denied.readOnly = true;
        throw denied;
      }
      throw error instanceof Error ? error : new Error(message);
    });
  }
  // Some hosts never answer these two, so nothing waits on them for longer than this.
  var HOST_ANSWER = 10000;
  function answered(work) { return Promise.race([work, new Promise(function (resolve) { setTimeout(resolve, HOST_ANSWER); })]); }
  /** Open a link. The buttons with this busy key, or that open this link, are busy until the host answers. */
  function openLink(url, key) { return hold(key || url, answered(request("ui/open-link", { url: url }))); }
  /** Say something in the chat. The button with this busy key, if any, is busy until the host answers. */
  function sendMessage(text, key) {
    var work = answered(request("ui/message", { role: "user", content: { type: "text", text: text } }));
    return key ? hold(key, work) : work;
  }
  function updateModelContext(text, structured) {
    var params = { content: [{ type: "text", text: text }] };
    if (isObject(structured)) params.structuredContent = structured;
    return request("ui/update-model-context", params);
  }

  // ---- Buttons at work. They are held by key, not by node: a render replaces the button that was pressed.
  var holds = {};
  function groupOf(key) { return key.split("#")[0]; }
  function syncButtons() {
    var keys = Object.keys(holds), groups = keys.map(groupOf);
    Array.prototype.forEach.call(document.querySelectorAll("button[data-busy]"), function (button) {
      var key = button.getAttribute("data-busy"), locked = groups.indexOf(groupOf(key)) >= 0;
      if (keys.indexOf(key) >= 0) button.setAttribute("aria-busy", "true");
      else button.removeAttribute("aria-busy");
      if (locked && !button.omaHeld) {
        button.omaHeld = { disabled: button.disabled, focused: document.activeElement === button };
        button.disabled = true;
      } else if (!locked && button.omaHeld) {
        var held = button.omaHeld;
        button.omaHeld = null;
        button.disabled = held.disabled;
        if (held.focused && !button.disabled && document.activeElement === document.body) button.focus({ preventScroll: true });
      }
    });
  }
  /**
   * Keep the buttons with this busy key disabled and spinning until the work settles, across renders. In a key like
   * "task/7#retry" the part before "#" is a group: its other buttons are disabled meanwhile, without a spinner.
   */
  function hold(key, work) {
    holds[key] = (holds[key] || 0) + 1;
    syncButtons();
    function release() { if (!--holds[key]) delete holds[key]; syncButtons(); }
    return work.then(function (value) { release(); return value; }, function (error) { release(); throw error; });
  }
  function held(key) { return Boolean(holds[key]); }
  /** Set a busy button's own disabled state; while it is held, that applies once it is let go. */
  function disable(button, disabled) {
    if (button.omaHeld) button.omaHeld.disabled = Boolean(disabled);
    else button.disabled = Boolean(disabled);
  }

  /**
   * Run a call from a button: disable it, show progress and the answer in a status line. Resolves with the call's value
   * or null on failure.
   */
  function run(button, statusNode, work, done) {
    if (button) button.disabled = true;
    if (statusNode) { statusNode.className = "status muted"; statusNode.textContent = "Working…"; }
    return Promise.resolve().then(work).then(function (value) {
      if (button) button.disabled = false;
      var message = value && value.data && typeof value.data.message === "string" ? value.data.message : (done || "Done.");
      if (statusNode) { statusNode.className = "status ok"; statusNode.textContent = message; }
      return value;
    }, function (error) {
      if (button) button.disabled = false;
      if (statusNode) { statusNode.className = "status error"; statusNode.textContent = error && error.message ? error.message : "Something went wrong."; }
      return null;
    });
  }

  // ---- Charts (inline SVG, no libraries)
  /** Horizontal bars, one per label. */
  function barChart(labels, values, options) {
    options = options || {};
    var data = list(values).map(function (value, i) { return { label: str(list(labels)[i]), value: num(value) || 0 }; });
    if (!data.length) return null;
    var width = 320, row = 22, label = 110;
    var max = Math.max.apply(null, data.map(function (d) { return d.value; }).concat([1]));
    var height = data.length * row;
    return s("svg", { class: "chart", viewBox: "0 0 " + width + " " + height, role: "img", "aria-label": options.title || "Bar chart" },
      data.map(function (d, i) {
        var w = Math.max(1, Math.round((width - label - 40) * d.value / max));
        var y = i * row;
        var name = d.label.length > 18 ? d.label.slice(0, 17) + "…" : d.label;
        return s("g", {}, [
          s("text", { x: 0, y: y + 15 }, [name]),
          s("rect", { class: "bar", x: label, y: y + 4, width: w, height: row - 8, rx: 3 }, [s("title", {}, [d.label + ": " + number(d.value)])]),
          s("text", { x: label + w + 4, y: y + 15 }, [number(d.value)])
        ]);
      }));
  }
  function lineChart(labels, values, options) {
    options = options || {};
    var points = list(values).map(function (value, i) { return { label: str(list(labels)[i]), value: num(value) }; })
      .filter(function (p) { return p.value !== null; });
    if (!points.length) return null;
    var width = 320, height = 110, left = 34, bottom = 18, top = 8;
    var vals = points.map(function (p) { return p.value; });
    var min = Math.min.apply(null, vals.concat([0])), max = Math.max.apply(null, vals);
    if (max === min) max = min + 1;
    var x = function (i) { return points.length === 1 ? (left + width) / 2 : left + (width - left - 6) * i / (points.length - 1); };
    var y = function (v) { return top + (height - top - bottom) * (1 - (v - min) / (max - min)); };
    var path = points.map(function (p, i) { return (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p.value).toFixed(1); }).join(" ");
    return s("svg", { class: "chart", viewBox: "0 0 " + width + " " + height, role: "img", "aria-label": options.title || "Line chart" }, [
      s("line", { class: "axis", x1: left, y1: height - bottom, x2: width, y2: height - bottom }),
      s("text", { x: 0, y: top + 8 }, [number(max)]),
      s("text", { x: 0, y: height - bottom }, [number(min)]),
      s("path", { class: "line", d: path }),
      points.map(function (p, i) { return s("circle", { class: "dot", cx: x(i), cy: y(p.value), r: 2.5 }, [s("title", {}, [p.label + ": " + number(p.value)])]); }),
      s("text", { x: left, y: height - 4 }, [points[0].label.slice(0, 24)]),
      points.length > 1 ? s("text", { x: width, y: height - 4, "text-anchor": "end" }, [points[points.length - 1].label.slice(0, 24)]) : null
    ]);
  }

  // ---- Host context and theme
  function applyContext(context) {
    if (!isObject(context)) return;
    Object.keys(context).forEach(function (key) { view.context[key] = context[key]; });
    if (context.theme === "light" || context.theme === "dark") root.setAttribute("data-theme", context.theme);
    var styles = isObject(context.styles) ? context.styles : null;
    var variables = styles && isObject(styles.variables) ? styles.variables : {};
    Object.keys(variables).forEach(function (name) {
      if (name.slice(0, 2) === "--" && typeof variables[name] === "string") root.style.setProperty(name, variables[name]);
    });
    if (styles && isObject(styles.css) && typeof styles.css.fonts === "string" && !document.getElementById("oma-host-fonts")) {
      document.head.appendChild(h("style", { id: "oma-host-fonts", text: styles.css.fonts }));
    }
    var box = context.containerDimensions;
    if (isObject(box)) {
      if (typeof box.height === "number") root.style.height = "100vh";
      else if (typeof box.maxHeight === "number") root.style.maxHeight = box.maxHeight + "px";
      if (typeof box.width === "number") root.style.width = "100vw";
      else if (typeof box.maxWidth === "number") root.style.maxWidth = box.maxWidth + "px";
    }
  }

  // ---- Size reports
  var lastSize = "";
  var sizeQueued = false;
  function reportSize() {
    sizeQueued = false;
    var body = document.body;
    if (!body) return;
    var width = Math.ceil(root.scrollWidth);
    var height = Math.ceil(body.getBoundingClientRect().height + parseFloat(getComputedStyle(body).marginTop || "0") + parseFloat(getComputedStyle(body).marginBottom || "0"));
    var key = width + "x" + height;
    if (key === lastSize) return;
    lastSize = key;
    notify("ui/notifications/size-changed", { width: width, height: height });
  }
  function queueSize() {
    if (sizeQueued) return;
    sizeQueued = true;
    // A timer, not requestAnimationFrame: hosts may keep a hidden iframe from painting, and it must still report.
    setTimeout(reportSize, 0);
  }

  // ---- Rendering
  function container() {
    var app = document.getElementById("app");
    if (!app) { app = h("div", { id: "app" }); document.body.appendChild(app); }
    return app;
  }
  function render() {
    var app = container();
    var content;
    try {
      if (view.cancelled) content = h("p", { class: "muted", text: "The tool call was cancelled." + (view.cancelled === true ? "" : " " + view.cancelled) });
      else if (view.result && view.result.isError) content = h("div", { class: "notice tone-danger", text: resultText(view.result) || "The tool failed." });
      else if (!view.result) content = h("p", { class: "muted", text: "Loading…" });
      else content = renderer ? renderer(view) : null;
    } catch (error) {
      content = h("div", { class: "notice tone-danger", text: "This view couldn’t show the result. The text answer has everything." });
      if (window.console) console.error(error);
    }
    while (app.firstChild) app.removeChild(app.firstChild);
    append(app, content);
    syncButtons();
    queueSize();
  }
  /** Show a fresh tool answer in place of the original one (after a refresh or a follow-up read). */
  function show(result) {
    view.result = result;
    view.data = resultData(result);
    view.error = null;
    render();
  }

  // ---- Messages from the host
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var message = event.data;
    if (!isObject(message) || message.jsonrpc !== "2.0") return;
    if (message.id !== undefined && message.id !== null && !message.method) {
      var waiting = pending[message.id];
      if (!waiting) return;
      delete pending[message.id];
      if (message.error) waiting.reject(new Error(str(message.error.message) || "The host refused the request."));
      else waiting.resolve(message.result);
      return;
    }
    var params = isObject(message.params) ? message.params : {};
    switch (message.method) {
      case "ui/notifications/tool-input":
        view.input = isObject(params.arguments) ? params.arguments : {};
        render();
        break;
      case "ui/notifications/tool-input-partial":
        break;
      case "ui/notifications/tool-result":
        show(params);
        break;
      case "ui/notifications/tool-cancelled":
        view.cancelled = str(params.reason) || true;
        render();
        break;
      case "ui/notifications/host-context-changed":
        applyContext(params);
        render();
        break;
      case "ui/resource-teardown":
      case "ping":
        if (message.id !== undefined) respond(message.id, {});
        break;
      default:
        if (message.id !== undefined && message.method) respondError(message.id, -32601, "Method not found: " + message.method);
    }
  });

  function start(name, draw) {
    renderer = draw;
    // Uncaught errors go to the host's log (MCP notifications/message), where a host keeps app logs.
    window.addEventListener("error", function (event) {
      notify("notifications/message", { level: "error", logger: "oma-" + name, data: str(event.message) || "Script error" });
    });
    window.addEventListener("unhandledrejection", function (event) {
      var reason = event.reason;
      notify("notifications/message", { level: "error", logger: "oma-" + name, data: reason && reason.message ? reason.message : str(reason) });
    });
    render();
    if (window.ResizeObserver) new ResizeObserver(queueSize).observe(document.body);
    window.addEventListener("load", queueSize);
    request("ui/initialize", {
      protocolVersion: PROTOCOL,
      appInfo: { name: "oma-" + name, version: str(config.version) || "1" },
      appCapabilities: { availableDisplayModes: ["inline"] }
    }).then(function (result) {
      applyContext(isObject(result) ? result.hostContext : null);
      notify("ui/notifications/initialized", {});
      render();
    }, function () {
      notify("ui/notifications/initialized", {});
    });
  }

  window.OMA = {
    config: config, view: view, h: h, append: append, svg: s, start: start, render: render, show: show,
    callTool: callTool, openLink: openLink, sendMessage: sendMessage, updateModelContext: updateModelContext, run: run,
    hold: hold, held: held, disable: disable,
    canWrite: function () { return !readOnly; },
    isObject: isObject, str: str, list: list, num: num, toDate: toDate, dateTime: dateTime, dateOnly: dateOnly, timeOnly: timeOnly,
    number: number, platform: platform, localInput: localInput, isoWithOffset: isoWithOffset, words: words, badge: badge, statusBadge: statusBadge,
    resultText: resultText, resultData: resultData, barChart: barChart, lineChart: lineChart,
    consoleLink: function (path) {
      var origin = str(config.consoleOrigin);
      return origin && typeof path === "string" && path.charAt(0) === "/" && path.charAt(1) !== "/" ? origin + path : "";
    }
  };
})();
`;
