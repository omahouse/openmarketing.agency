/**
 * Campaign analytics and progress: `read_campaign_analytics` (the saved dashboard, or its data for a date range,
 * from saved observations or the older progress summary) and `read_campaign_progress` (tasks, jobs, budget and recent
 * publications, or one task's activity). Drawn as the Console draws them: the Results tab's "What it changed"
 * (components/workspace-analytics.tsx and .css, the OpenUI dashboard's cards and KPI strip) and the Tasks view
 * (components/campaign-progress.tsx, campaign-pages.css). Charts are inline SVG drawn from the result itself.
 */

import type { WidgetSource } from "./types";

export const analyticsWidget: WidgetSource = {
  title: "OMA campaign analytics",
  description: "A campaign's measurements, task progress and recent publications as simple charts.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list, svg = O.svg;
  var args = null, tool = null, status = null, menuOpen = false, loadedAt = Date.now();
  var filter = "all", expanded = null, activity = {}, shown = 20;
  /** A Console-hosted design-system picture, or nothing when OMA doesn't know its own address. */
  function picture(path, className) {
    var src = O.consoleLink(path);
    return src ? h("img", { class: className, src: src, alt: "", "aria-hidden": "true", onError: function (event) { event.target.remove(); } }) : null;
  }
  var RANGES = [["7d", "Last 7 days"], ["28d", "Last 28 days"], ["90d", "Last 90 days"], ["all", "Since start"]];
  var BARS = ["#7fb2ec", "#6dd5b5", "#f5ba69", "#f08578", "#b8d5f5"];

  // ---- Icons (lucide-react path data)
  function icon(paths, size, stroke) {
    return svg("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": stroke || 2,
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "oa-icon" },
      paths.map(function (d) { return svg("path", { d: d }); }));
  }
  var REFRESH = ["M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"];
  var CHEVRON = ["m6 9 6 6 6-6"];
  var CHECK = ["M20 6 9 17l-5-5"];

  // ---- Time, as the Console words it
  function toDate(value) { return O.toDate(value); }
  /** useAgo(at, "long") of components/native/parts.tsx. */
  function agoLong(value) {
    var date = toDate(value);
    if (!date) return "";
    var minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return "just now";
    if (minutes < 60) return minutes + (minutes === 1 ? " minute" : " minutes") + " ago";
    var hours = Math.round(minutes / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour" : " hours") + " ago";
    var days = Math.round(hours / 24);
    if (days < 30) return days + (days === 1 ? " day" : " days") + " ago";
    return O.dateTime(date);
  }
  /** relativeTime of lib/relative-time.ts: "5 min ago", "in 3 h". */
  function relative(value) {
    var date = toDate(value);
    if (!date) return "";
    var units = [[60, "s"], [60, "min"], [24, "h"], [7, "day"], [Infinity, "week"]];
    var n = Math.round((date.getTime() - Date.now()) / 1000);
    var future = n > 0;
    n = Math.abs(n);
    if (n < 45) return future ? "in a moment" : "just now";
    var unit = "s";
    for (var i = 0; i < units.length; i++) { unit = units[i][1]; if (n < units[i][0]) break; n = Math.round(n / units[i][0]); }
    var text = n + " " + unit + (n !== 1 && (unit === "day" || unit === "week") ? "s" : "");
    return future ? "in " + text : text + " ago";
  }
  function timeNode(value, text) {
    var date = toDate(value);
    return date ? h("time", { datetime: date.toISOString(), title: O.dateTime(date), text: text }) : null;
  }

  // ---- Loading
  function currentTool(data) {
    if (tool) return tool;
    var info = O.view.context.toolInfo;
    var name = info && info.tool && info.tool.name;
    if (name === "read_campaign_progress" || name === "read_campaign_analytics") return name;
    return O.isObject(data) && (data.board || data.events) ? "read_campaign_progress" : "read_campaign_analytics";
  }
  function currentArgs() { return args || Object.assign({}, O.view.input || {}); }
  function load(name, next, button) {
    status = { text: name === "read_campaign_progress" ? "Loading…" : "Loading numbers…", tone: "busy" };
    menuOpen = false;
    if (button) button.disabled = true;
    O.render();
    O.callTool(name, next).then(function (answer) {
      tool = name; args = next; status = null; loadedAt = Date.now(); activity = {};
      O.show(answer.result);
    }, function (error) {
      status = { text: error.message, tone: "error" };
      O.render();
    });
  }
  function problem() { return status && status.tone === "error" ? h("p", { class: "oa-problem", role: "alert", text: status.text }) : null; }
  function busy() { return Boolean(status && status.tone === "busy"); }

  // ---- Numbers and charts, as the OpenUI dashboard draws them
  function compact(value) {
    try { return new Intl.NumberFormat(O.view.context.locale || undefined, { notation: "compact", maximumFractionDigits: 1 }).format(value); }
    catch (e) { return String(value); }
  }
  /** computeDelta of the dashboard library: a percent change, or the difference across a sign change. */
  function delta(latest, previous) {
    if (latest === null || previous === null || previous === 0) return null;
    if (previous < 0 || (latest !== 0 && (latest > 0) !== (previous > 0))) {
      var diff = latest - previous;
      return { text: (diff > 0 ? "+" : "") + O.number(diff), tone: diff === 0 ? "flat" : diff > 0 ? "good" : "bad" };
    }
    var change = (latest - previous) / Math.abs(previous) * 100;
    var digits = Math.abs(change) >= 100 ? 0 : Math.abs(change) < 0.1 ? 2 : 1;
    var text;
    try { text = new Intl.NumberFormat(O.view.context.locale || undefined, { maximumFractionDigits: digits }).format(change); } catch (e) { text = change.toFixed(digits); }
    return { text: (change > 0 ? "+" : "") + text + "%", tone: Math.abs(change) < 0.005 ? "flat" : change > 0 ? "good" : "bad" };
  }
  /** Round axis steps: 1, 2, 2.5 or 5 times a power of ten. */
  function ticks(min, max, count) {
    if (max === min) max = min + 1;
    var raw = (max - min) / count, power = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var step = [1, 2, 2.5, 5, 10].map(function (m) { return m * power; }).filter(function (s) { return s >= raw; })[0];
    var out = [];
    for (var v = Math.floor(min / step) * step; v <= max + step * 0.001; v += step) out.push(Math.round(v * 1e6) / 1e6);
    if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
    return out;
  }
  /** A smooth line through the points, as recharts draws a "monotone" curve. */
  function curve(points) {
    if (points.length < 3) return points.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    var d = "M" + points[0][0].toFixed(1) + " " + points[0][1].toFixed(1);
    for (var i = 0; i < points.length - 1; i++) {
      var p0 = points[i - 1] || points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] || p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      c1y = Math.max(Math.min(c1y, Math.max(p1[1], p2[1])), Math.min(p1[1], p2[1]));
      c2y = Math.max(Math.min(c2y, Math.max(p1[1], p2[1])), Math.min(p1[1], p2[1]));
      d += " C" + c1x.toFixed(1) + " " + c1y.toFixed(1) + " " + c2x.toFixed(1) + " " + c2y.toFixed(1) + " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
    }
    return d;
  }
  /** The chart's drawing width: a narrow page gets a narrower drawing, so its labels stay at their size. */
  function chartWidth() { return Math.max(260, Math.min(600, document.documentElement.clientWidth - 66)); }
  function lineChart(labels, values, title) {
    var points = list(values).map(function (v, i) { return { label: str(list(labels)[i]), value: O.num(v) }; }).filter(function (p) { return p.value !== null; });
    if (points.length < 2) return null;
    var W = chartWidth(), H = 220, left = 46, right = 12, top = 10, bottom = 28;
    var vals = points.map(function (p) { return p.value; });
    var axis = ticks(Math.min.apply(null, vals.concat([0])), Math.max.apply(null, vals), 4);
    var lo = axis[0], hi = axis[axis.length - 1];
    var x = function (i) { return left + (W - left - right) * i / (points.length - 1); };
    var y = function (v) { return top + (H - top - bottom) * (1 - (v - lo) / (hi - lo)); };
    // As many date labels as fit; the last one is always there, so the one just before it gives way.
    var wide = points.some(function (p) { return p.label.length > 8; }) ? 135 : 90;
    var every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor((W - left - right) / wide)))), last = points.length - 1;
    var xy = points.map(function (p, i) { return [x(i), y(p.value)]; });
    return svg("svg", { class: "oa-chart", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": title }, [
      axis.map(function (t) { return svg("line", { class: "oa-grid", x1: left, x2: W - right, y1: y(t), y2: y(t) }); }),
      axis.map(function (t) { return svg("text", { class: "oa-tick", x: left - 10, y: y(t) + 4, "text-anchor": "end" }, [compact(t)]); }),
      points.map(function (p, i) {
        if (i !== last && (i % every || last - i < every)) return null;
        return svg("text", { class: "oa-tick", x: x(i), y: H - 8, "text-anchor": i === 0 ? "start" : i === last ? "end" : "middle" }, [p.label.slice(0, 14)]);
      }),
      svg("path", { class: "oa-line", d: curve(xy) }),
      points.map(function (p, i) { return svg("circle", { class: "oa-hit", cx: xy[i][0], cy: xy[i][1], r: 8 }, [svg("title", {}, [p.label + ": " + O.number(p.value)])]); })
    ]);
  }
  /** Ranked horizontal bars, each in its own colour, as the design draws a comparison. */
  function barChart(labels, values, title) {
    var data = list(values).map(function (v, i) { return { label: str(list(labels)[i]), value: O.num(v) || 0 }; });
    if (!data.length) return null;
    var W = chartWidth(), row = 34, left = 128, right = 40, top = 4, bottom = 24;
    var H = top + data.length * row + bottom;
    var axis = ticks(0, Math.max.apply(null, data.map(function (d) { return d.value; }).concat([1])), W < 420 ? 2 : 4);
    var hi = axis[axis.length - 1];
    var x = function (v) { return left + (W - left - right) * v / hi; };
    return svg("svg", { class: "oa-chart", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": title }, [
      axis.map(function (t) { return svg("line", { class: "oa-grid", x1: x(t), x2: x(t), y1: top, y2: H - bottom }); }),
      axis.map(function (t) { return svg("text", { class: "oa-tick", x: x(t), y: H - 6, "text-anchor": "middle" }, [compact(t)]); }),
      data.map(function (d, i) {
        var y0 = top + i * row, w = Math.max(2, x(d.value) - left);
        var name = d.label.length > 18 ? d.label.slice(0, 17) + "…" : d.label;
        return svg("g", {}, [
          svg("text", { class: "oa-tick", x: left - 10, y: y0 + row / 2 + 4, "text-anchor": "end" }, [name]),
          svg("rect", { x: left, y: y0 + 6, width: w, height: row - 12, rx: 4, fill: BARS[i % BARS.length] }, [svg("title", {}, [d.label + ": " + O.number(d.value)])]),
          svg("text", { class: "oa-value", x: left + w + 6, y: y0 + row / 2 + 4 }, [O.number(d.value)])
        ]);
      })
    ]);
  }
  function card(title, subtitle, body) {
    return h("section", { class: "oa-card" }, [
      h("div", { class: "oa-card-head" }, [h("h3", { class: "oa-card-title", text: title }), subtitle ? h("p", { class: "oa-card-subtitle", text: subtitle }) : null]),
      body || h("div", { class: "oa-empty" }, [h("strong", { text: "Nothing yet" }), h("span", { text: "No data in this period." })])
    ]);
  }

  // ---- Results: header, tracking row with the Period picker
  function periodPicker(id) {
    var current = currentArgs().dateRange;
    var chosen = RANGES.filter(function (r) { return r[0] === current; })[0];
    var field = h("button", { type: "button", class: "oa-period-field", "aria-haspopup": "listbox", "aria-expanded": menuOpen ? "true" : "false", disabled: busy(),
      onClick: function () { menuOpen = !menuOpen; O.render(); } }, [
      h("span", { text: chosen ? chosen[1] : "Choose…" }), h("span", { class: "oa-period-caret" }, icon(CHEVRON, 16, 1.8))]);
    var menu = menuOpen ? h("div", { class: "oa-menu", role: "listbox", "aria-label": "Period" }, RANGES.map(function (range) {
      var selected = range[0] === current;
      var item = h("button", { type: "button", role: "option", class: "oa-menu-item", "aria-selected": selected ? "true" : "false",
        onClick: function () { load("read_campaign_analytics", { id: id, dateRange: range[0] }, item); } },
        [h("span", { text: range[1] }), selected ? h("span", { class: "oa-menu-check" }, icon(CHECK, 16)) : null]);
      return item;
    })) : null;
    return h("div", { class: "oa-period" }, [h("span", { class: "oa-period-label", text: "Period" }), field, menu]);
  }
  function resultsHeader(data, name) {
    var id = str(currentArgs().id);
    var collected = O.isObject(data) ? data.lastCollectedAt || data.updatedAt : null;
    var tone = busy() ? "busy" : status && status.tone === "error" ? "warning" : collected ? "ok" : "idle";
    var refresh = id ? h("button", { type: "button", class: "oa-refresh", disabled: busy(), onClick: function () { load(name, currentArgs(), refresh); } },
      [busy() ? h("span", { class: "oa-spin" }, icon(REFRESH, 13, 2.4)) : null, "Refresh data"]) : null;
    var report = O.isObject(data) && O.isObject(data.report) ? data.report : null;
    return [
      h("header", { class: "oa-results-header" }, [
        h("h2", { class: "oa-results-title", text: "What it changed" }),
        h("div", { class: "oa-actions" }, [
          h("span", { class: "oa-status", "data-tone": tone }, [h("span", { class: "oa-status-dot", "aria-hidden": "true" }),
            h("span", { role: "status" }, busy() ? status.text : collected ? ["Updated ", timeNode(collected, agoLong(collected))]
              : "report" in (data || {}) ? (report ? "Dashboard saved" : "No dashboard yet") : "Waiting for the first numbers")]),
          refresh
        ])
      ]),
      h("p", { class: "oa-meta" }, [h("span", { class: "oa-meta-item", text: "Results from the numbers OMA saved" }),
        report ? h("span", { class: "oa-meta-item" }, ["Layout generated ", timeNode(report.generatedAt, agoLong(report.generatedAt))]) : null]),
      problem()
    ];
  }
  function trackingRow(count) {
    var id = str(currentArgs().id);
    return h("div", { class: "oa-tracking" }, [
      h("div", { class: "oa-tracking-text" }, count ? [h("b", { text: "Tracking " + count + (count === 1 ? " measure" : " measures") })] : null),
      id ? periodPicker(id) : null
    ]);
  }

  function kpiStrip(measurements) {
    var ids = Object.keys(measurements);
    if (!ids.length) return null;
    var cells = ids.map(function (id) {
      var m = measurements[id];
      var latest = O.num(m.latest), previous = O.num(m.previous);
      var text = latest !== null ? O.number(latest) : str(list(m.display).filter(Boolean).slice(-1)[0]) || "—";
      var change = delta(latest, previous);
      return h("div", { class: "oa-kpi-cell" }, h("div", { class: "oa-kpi", title: str(m.note) || null }, [
        h("div", { class: "oa-kpi-main" }, [
          h("div", { class: "oa-kpi-value" + (latest === null ? " oa-kpi-text" : ""), text: text }),
          latest !== null && previous !== null ? h("span", { class: "oa-kpi-vs", text: "vs " + O.number(previous) }) : null,
          change ? h("span", { class: "oa-delta oa-delta-" + change.tone, text: change.text }) : null]),
        h("div", { class: "oa-kpi-label" }, h("span", { text: O.words(id) }))
      ]));
    });
    var rows = [];
    for (var i = 0; i < cells.length; i += 4) rows.push(h("div", { class: "oa-kpis-row" }, cells.slice(i, i + 4)));
    return h("section", { class: "oa-section" }, [
      h("div", { class: "oa-section-head" }, [h("h3", { class: "oa-section-title", text: "Campaign at a glance" }),
        h("p", { class: "oa-section-description", text: "The latest saved value of the measurements that matter most, with change against the previous period when one exists." })]),
      h("div", { class: "oa-kpis" }, rows)
    ]);
  }
  function records(table) {
    if (!table) return null;
    var cols = ["source", "account", "metric", "period", "value", "dimensions"];
    var count = list(table.metric).length;
    var rows = [];
    for (var i = 0; i < count; i++) rows.push(h("tr", {}, cols.map(function (col) { return h("td", { text: str(list(table[col])[i]) }); })));
    if (!rows.length && !table.note) return null;
    return h("details", { class: "oa-drawer" }, [
      h("summary", {}, [h("span", { text: "Saved numbers behind this dashboard" }), h("span", { class: "oa-drawer-chevron" }, icon(CHEVRON, 16, 1.6))]),
      h("div", { class: "oa-drawer-body" }, [
        table.note ? h("p", { text: str(table.note) }) : null,
        rows.length ? h("div", { class: "oa-records-table", tabindex: "0", role: "region", "aria-label": "Saved numbers" }, h("table", {}, [
          h("thead", {}, h("tr", {}, ["Source", "Account", "Name", "Period", "Value", "Details"].map(function (name) { return h("th", { scope: "col", text: name }); }))),
          h("tbody", {}, rows)])) : null
      ])
    ]);
  }
  function observations(data) {
    var measurements = O.isObject(data.measurements) ? data.measurements : {};
    var snapshots = O.isObject(data.snapshots) ? data.snapshots : {};
    var table = O.isObject(data.observations) ? data.observations : null;
    var trends = Object.keys(measurements).filter(function (id) { return list(measurements[id].values).filter(function (v) { return O.num(v) !== null; }).length > 1; });
    var nothing = !Object.keys(measurements).length && !(table && list(table.metric).length);
    return [
      trackingRow(Object.keys(measurements).length),
      h("div", { class: "oa-canvas" }, [
        kpiStrip(measurements),
        trends.map(function (id) { var m = measurements[id]; return card(O.words(id) + " over time", str(m.note), lineChart(m.labels, m.values, O.words(id))); }),
        Object.keys(snapshots).map(function (id) { var group = snapshots[id]; return card(O.words(id), str(group.note), barChart(group.labels, group.values, O.words(id))); }),
        data.sources && list(data.sources.labels).length ? card("Saved records by source", str(data.sources.note), barChart(data.sources.labels, data.sources.counts, "Saved records by source")) : null,
        nothing ? h("div", { class: "oa-empty" }, [h("strong", { text: "Nothing saved yet" }), h("span", { text: "Nothing saved in this period yet." })]) : null
      ]),
      records(table)
    ];
  }
  function legacy(data) {
    var series = function (title, value) {
      if (!O.isObject(value)) return null;
      var counts = list(value.counts);
      var chart = title === "Activity" && counts.length > 4 ? lineChart(value.labels, counts, title) : barChart(value.labels, counts, title);
      return card(title + (O.num(value.total) !== null ? " · " + O.number(value.total) : ""), str(value.note), chart);
    };
    return [trackingRow(0), h("div", { class: "oa-canvas" }, [series("Tasks", data.tasks), series("Activity", data.timeline),
      series("Scheduled jobs", data.schedules), series("Publications", data.publications)])];
  }
  function dashboard(data) {
    var report = O.isObject(data.report) ? data.report : null;
    return [
      data.generating ? h("p", { class: "oa-banner", role: "status", text: "oma-agent is generating your dashboard. You can return to this tab when it’s ready." }) : null,
      report && report.fallback && !data.generating ? h("p", { class: "oa-banner oa-fallback", role: "note",
        text: "oma-agent’s drafts didn’t pass validation, so this dashboard was designed by the console from your campaign’s measurements." }) : null,
      report ? [trackingRow(0), h("div", { class: "oa-empty oa-empty-tall" }, [h("strong", { text: "Pick a period" }),
        h("span", { text: "The dashboard was saved " + (O.dateTime(report.generatedAt) || "") + ". Pick a period to see its numbers here." })])] : null,
      !report && !data.generating ? h("div", { class: "oa-first" }, [
        picture("/design-system/objects/lighthouse.webp", "oa-first-art"),
        h("h3", { text: "Create your analytics dashboard" }),
        h("p", { text: "oma-agent designs a saved dashboard from your campaign’s measurements and their sources, once the campaign has a monitoring plan." })
      ]) : null
    ];
  }

  // ---- Progress (components/campaign-progress.tsx)
  var NAMES = { running: "In progress", ready: "Ready", todo: "To do", triage: "Triage", review: "In review",
    pending_approval: "Needs approval", ok: "Succeeded", error: "Failed", delivery_failed: "Delivery failed",
    claimed: "Agent started", completed: "Completed", gave_up: "Retries exhausted", rate_limited: "Waiting to try again" };
  function label(value) {
    value = str(value);
    if (Object.prototype.hasOwnProperty.call(NAMES, value)) return NAMES[value];
    return value ? value.charAt(0).toUpperCase() + value.slice(1).split("_").join(" ") : "Unknown";
  }
  /** An agent's id as a name, as the tasks widget writes it: "social__writer" is "Writer". */
  function agentName(id) {
    id = str(id);
    var role = id.split("__").pop() || id;
    return role.split(/[-_]+/).filter(Boolean).map(function (word) { return word.charAt(0).toUpperCase() + word.slice(1); }).join(" ") || id;
  }
  var GROUPS = [["attention", "Needs attention"], ["running", "In progress"], ["todo", "To do"], ["done", "Done"]];
  function group(status) {
    if (status === "running" || status === "done") return status;
    if (status === "blocked" || status === "review" || status === "failed" || status === "triage") return "attention";
    return "todo";
  }
  var BOARD = {
    unconfigured: "This campaign has no Kanban board yet. Starting a draft creates its board.",
    missing: "The saved Kanban board is missing or archived.",
    ambiguous: "More than one Kanban board has the saved name. Set a specific board ID in the campaign configuration.",
    unavailable: "The Kanban board is unavailable. Refresh to try again."
  };
  function failureLine(task) {
    var failure = str(task.failure);
    if (!failure || (task.waiting && task.status === "running")) return "";
    return task.waiting ? failure : "Latest failure · " + failure;
  }
  function plain(text) { return str(text).replace(/[*_#>]+/g, "").replace(/\\[([^\\]]*)\\]\\([^)]*\\)/g, "$1").trim(); }
  function taskInfo(task) {
    if (task.status === "done" && task.completedAt) return ["Completed ", timeNode(task.completedAt, relative(task.completedAt))];
    if (task.status === "running" && task.startedAt) return ["Started ", timeNode(task.startedAt, relative(task.startedAt))];
    if (task.createdAt) return ["Added ", timeNode(task.createdAt, relative(task.createdAt))];
    return null;
  }
  function taskDetail(task) {
    return [
      task.userSummary || task.body ? h("p", { class: "oa-text", text: str(task.userSummary) || str(task.body) }) : null,
      task.blockReason ? h("div", { class: "oa-warning" }, [h("strong", { text: "Needs you" }), h("p", { class: "oa-text", text: task.blockReason })]) : null,
      task.result ? h("div", {}, [h("h4", { text: "Result" }), h("p", { class: "oa-text", text: task.result })]) : null,
      list(task.runs).length ? h("div", {}, [h("h4", { text: "Recent run attempts" }), h("ul", { class: "oa-list" }, list(task.runs).map(function (run) {
        var at = run.endedAt || run.startedAt;
        return h("li", {}, [
          h("div", { class: "oa-row" }, [h("strong", { text: label(run.outcome || run.status) }), run.profile ? h("span", { text: agentName(run.profile) }) : null,
            timeNode(at, O.dateTime(toDate(at)))]),
          run.error ? h("p", { class: "oa-warning", text: run.error }) : null,
          run.summary && run.summary !== task.result ? h("p", { class: "oa-text", text: run.summary }) : null
        ]);
      }))]) : null,
      list(task.events).length ? h("div", {}, [h("h4", { text: "Recent task events" }), h("ol", { class: "oa-list" }, list(task.events).map(function (event) {
        return h("li", { class: "oa-row" }, [h("span", { text: label(event.kind) }), timeNode(event.at, O.dateTime(toDate(event.at)))]);
      }))]) : null,
      !task.body && !str(task.userSummary).trim() && !task.blockReason && !task.result && !list(task.runs).length && !list(task.events).length
        ? h("p", { text: "This task has no recorded activity yet." }) : null
    ];
  }
  function openTask(id, taskId) {
    expanded = expanded === taskId ? null : taskId;
    if (expanded && !activity[taskId]) {
      activity[taskId] = { loading: true };
      O.callTool("read_campaign_progress", { id: id, task: taskId }).then(function (answer) {
        activity[taskId] = { data: answer.data };
        O.render();
      }, function (error) {
        activity[taskId] = { error: error.message };
        O.render();
      });
    }
    O.render();
  }
  function progressHeader(name) {
    var refresh = h("button", { type: "button", class: "oa-cushion", disabled: busy(), onClick: function () { load(name, currentArgs(), refresh); } },
      [h("span", { class: busy() ? "oa-spin" : "oa-still" }, icon(REFRESH, 15)), "Refresh"]);
    var failed = status && status.tone === "error";
    return h("header", { class: "oa-progress-header" }, [
      h("div", {}, [h("h2", { text: "Tasks" }),
        h("p", { class: "oa-live", "data-error": failed ? "" : null }, [h("span", { "aria-hidden": "true" }),
          busy() ? "Loading…" : failed ? "Couldn’t refresh" : "Live", busy() ? null : " · updated " + relative(loadedAt)])]),
      str(currentArgs().id) ? refresh : null
    ]);
  }
  function budgetAlert(budget) {
    var link = O.consoleLink("/settings");
    return h("section", { class: "oa-alert", role: "alert" }, [
      picture("/design-system/objects/lifebuoy.webp", "oa-object"),
      h("div", {}, [h("strong", { text: "Campaign work is paused" }), h("span", { text: str(budget.text) })]),
      link ? h("button", { type: "button", class: "oa-cushion oa-navy", opens: link, text: "Model settings" }) : null
    ]);
  }
  function taskList(id, tasks, totals) {
    var order = { attention: 0, running: 1, todo: 2, done: 3 };
    var filtered = tasks.filter(function (task) { return filter === "all" || group(str(task.status)) === filter; })
      .sort(function (a, b) { return order[group(str(a.status))] - order[group(str(b.status))]; });
    var choose = function (value) { filter = value; shown = 20; expanded = null; O.render(); };
    var current = GROUPS.filter(function (g) { return g[0] === filter; })[0];
    return [
      h("div", { class: "oa-summary", role: "group", "aria-label": "Filter tasks by status" }, GROUPS.map(function (g) {
        return h("button", { type: "button", "data-group": g[0], "aria-pressed": filter === g[0] ? "true" : "false", disabled: totals[g[0]] === 0 && filter !== g[0],
          onClick: function () { choose(filter === g[0] ? "all" : g[0]); } },
          [h("span", { class: "oa-summary-label", text: g[1] }), h("span", { class: "oa-summary-count", text: String(totals[g[0]]) })]);
      })),
      h("div", { class: "oa-tools" }, h("p", {}, filter === "all" ? "All " + totals.all + " tasks" : [filtered.length + " of " + totals.all + " tasks · " + (current ? current[1] : ""),
        " · ", h("button", { type: "button", class: "oa-link-button", text: "Show all", onClick: function () { choose("all"); } })])),
      !filtered.length ? h("p", { class: "oa-progress-empty", text: "No tasks match this status." }) : null,
      h("ul", { class: "oa-tasks" }, filtered.slice(0, shown).map(function (task) {
        var taskId = str(task.id);
        var open = Boolean(taskId) && expanded === taskId;
        var failure = failureLine(task);
        var state = open ? activity[taskId] || {} : null;
        return h("li", { "data-open": open ? "" : null }, [
          h("button", { type: "button", class: "oa-task", "aria-label": (str(task.title) || "Untitled task") + ", " + label(task.status), "aria-expanded": open ? "true" : "false", disabled: !taskId || !id,
            onClick: function () { openTask(id, taskId); } }, [
            h("span", { class: "oa-task-dot", "data-group": group(str(task.status)), "aria-hidden": "true" }),
            h("span", { class: "oa-task-title", text: str(task.title) || "Untitled task" }),
            h("span", { class: "oa-state", "data-state": str(task.status), text: label(task.status) }),
            h("span", { class: "oa-chevron" }, icon(CHEVRON, 16)),
            h("span", { class: "oa-task-meta" }, [h("span", { text: agentName(task.assignee) || "Unassigned" }), h("span", {}, taskInfo(task))])
          ]),
          task.summary || failure ? h("p", { class: failure ? "oa-warning" : "oa-preview", text: failure || plain(task.summary) }) : null,
          open ? h("div", { class: "oa-task-detail" }, state.loading ? h("p", { class: "oa-muted", text: "Loading task activity…" })
            : state.error ? h("p", { class: "oa-problem", text: state.error }) : taskDetail(O.isObject(state.data) ? state.data : {})) : null
        ]);
      })),
      filtered.length > shown ? h("button", { type: "button", class: "oa-cushion oa-more", text: "Show " + Math.min(20, filtered.length - shown) + " more tasks",
        onClick: function () { shown += 20; O.render(); } }) : null
    ];
  }
  function progress(data) {
    var id = str(currentArgs().id);
    var board = O.isObject(data.board) ? data.board : {};
    var tasks = board.state === "ready" ? list(board.tasks) : [];
    var totals = { all: tasks.length, attention: 0, running: 0, todo: 0, done: 0 };
    tasks.forEach(function (task) { totals[group(str(task.status))]++; });
    var jobs = data.schedule ? list(data.schedule.jobs) : [];
    var next = jobs.map(function (job) { return { job: job, at: toDate(job.nextRun) }; }).filter(function (j) { return j.at; })
      .sort(function (a, b) { return a.at.getTime() - b.at.getTime(); })[0];
    var pubs = O.isObject(data.publications) ? data.publications : { state: "unavailable" };
    var items = pubs.state === "ready" ? list(pubs.items) : [];
    var approvals = id ? O.consoleLink("/approvals?campaign=" + encodeURIComponent(id)) : "";
    return h("section", { class: "oa-progress" }, [
      data.modelBudget && data.modelBudget.text ? budgetAlert(data.modelBudget) : null,
      progressHeader("read_campaign_progress"),
      problem(),
      board.state && board.state !== "ready" ? h("p", { class: "oa-progress-empty", text: BOARD[board.state] || "The Kanban board is unavailable." })
        : !tasks.length ? h("div", { class: "oa-empty-state" }, h("p", {}, [h("strong", { text: "No tasks yet." }), " Tasks appear here as the campaign’s agents add them to Kanban."]))
        : taskList(id, tasks, totals),
      h("div", { class: "oa-panels" }, [
        h("section", { class: "oa-panel" }, [
          h("header", {}, [h("h3", { text: "Scheduled jobs" }), next ? h("span", { class: "oa-next" }, ["Next ", timeNode(next.job.nextRun, relative(next.job.nextRun))]) : null]),
          data.schedule && data.schedule.state === "partial" ? h("p", { text: "Some schedule details are unavailable." }) : null,
          !(data.schedule && data.schedule.state === "partial") && !jobs.length ? h("p", { class: "oa-panel-empty", text: "No scheduled jobs." }) : null,
          jobs.length ? h("ul", { class: "oa-list" }, jobs.map(function (job) {
            return h("li", { class: "oa-job" }, [
              h("div", { class: "oa-row oa-job-title" }, [h("strong", { text: str(job.name) || str(job.id) }),
                job.state ? h("span", { class: "oa-state", "data-state": str(job.state), text: label(job.state) }) : null]),
              h("div", { class: "oa-row oa-job-times" }, [
                job.agent ? h("span", { text: agentName(job.agent) }) : null,
                job.schedule ? h("span", { title: str(job.schedule), text: str(job.schedule) }) : null,
                job.timezone ? h("span", { text: str(job.timezone) }) : null,
                job.repeat ? h("span", { text: job.repeat + (job.repeat === 1 ? " run" : " runs") }) : null,
                job.nextRun ? h("span", {}, ["Next ", timeNode(job.nextRun, relative(job.nextRun)) || str(job.nextRun)]) : null,
                job.lastRun ? h("span", {}, ["Last ", timeNode(job.lastRun, relative(job.lastRun)) || str(job.lastRun), job.lastStatus ? " · " + label(job.lastStatus) : null]) : null
              ])
            ]);
          })) : null
        ]),
        h("section", { class: "oa-panel" }, [
          h("header", {}, [h("h3", { text: "Recent publications" }),
            approvals ? h("button", { type: "button", class: "oa-panel-link", text: "Open approvals", opens: approvals }) : null]),
          pubs.state !== "ready" ? h("p", { text: "Publication activity is unavailable." })
            : !items.length ? h("p", { class: "oa-panel-empty", text: pubs.skipped ? "Publication previews could not be read." : "No publications yet." })
            : h("ul", { class: "oa-list" }, items.map(function (item) {
              return h("li", { class: "oa-row" }, [h("strong", { text: O.platform(item.platform) }), h("span", { text: str(item.account) }),
                h("span", { class: "oa-pill", "data-state": str(item.status), text: label(item.status) }),
                item.note ? h("p", { class: "oa-note", text: str(item.note) }) : null]);
            })),
          pubs.state === "ready" && pubs.skipped > 0 && items.length ? h("p", { text: "Some publication previews could not be read." }) : null
        ])
      ])
    ]);
  }
  function taskActivity(data) {
    return h("section", { class: "oa-progress" }, [
      progressHeader("read_campaign_progress"),
      problem(),
      h("div", { class: "oa-task-detail oa-task-detail-alone" }, taskDetail(data))
    ]);
  }

  O.start("analytics", function (view) {
    var data = view.data;
    if (!O.isObject(data)) return h("p", { class: "oa-muted", text: "No analytics to show." });
    var name = currentTool(data);
    if (data.board && data.schedule) return progress(data);
    if (Array.isArray(data.events) && Array.isArray(data.runs)) return taskActivity(data);
    var body;
    if ("report" in data || "generating" in data) body = dashboard(data);
    else if (data.measurements || data.sources) body = observations(data);
    else if (data.tasks && data.timeline) body = legacy(data);
    else body = h("p", { class: "oa-muted", text: "No analytics to show." });
    return h("section", { class: "oa-results" + (menuOpen ? " oa-menu-open" : "") }, [resultsHeader(data, name), body]);
  });
})();
`,
  css: `
#app { gap: 0; }
body { color: #14232e; line-height: normal; }
.oa-icon { display: block; flex: none; }
.oa-muted { color: #6b7680; font-size: 13px; }
.oa-problem { margin: 0; color: #a33a1a; font-size: 13.5px; font-weight: 700; line-height: 1.45; }
.oa-spin { display: inline-flex; animation: oa-spin 1s linear infinite; }
.oa-still { display: inline-flex; }
@keyframes oa-spin { to { transform: rotate(360deg); } }
@keyframes oa-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .oa-spin, .oa-status-dot { animation: none !important; } }

/* ── Results: "What it changed" (workspace-analytics.css, the design's Campaign · Results) ── */
.oa-results { display: flex; flex-direction: column; gap: 14px; min-width: 0; color: #14232e; }
.oa-results.oa-menu-open { min-height: 250px; }
.oa-results-header { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.oa-results-title { flex: 1; margin: 0; color: #14232e; font-size: 20px; font-weight: 600; line-height: 21px; letter-spacing: 0; }
.oa-actions { display: flex; align-items: center; gap: 10px; }
.oa-status { display: inline-flex; align-items: center; gap: 6px; color: #6b7680; font-size: 12px; font-weight: 400; line-height: 16px; white-space: nowrap; }
.oa-status time { color: inherit; font-variant-numeric: tabular-nums; }
.oa-status-dot { width: 6px; height: 6px; border-radius: 50%; background: #a3adb1; }
.oa-status[data-tone="ok"] .oa-status-dot { background: #3f9a5c; }
.oa-status[data-tone="warning"] { color: #8a3a1c; }
.oa-status[data-tone="warning"] .oa-status-dot { background: #c2522b; }
.oa-status[data-tone="busy"] { color: #3b2c8c; }
.oa-status[data-tone="busy"] .oa-status-dot { background: #8670e6; animation: oa-pulse 1.2s ease-in-out infinite; }
.oa-results .oa-refresh {
  display: inline-flex; flex: none; align-items: center; gap: 6px; height: 28px; padding: 0 10px; border: 0; border-radius: 8px;
  background: #f4f2ee; color: #14232e; cursor: pointer; font: inherit; font-size: 13px; font-weight: 500; line-height: 16px; white-space: nowrap;
}
.oa-results .oa-refresh:hover:not(:disabled) { background: #ebe7e0; }
.oa-results .oa-refresh:disabled { color: #6b7680; cursor: default; opacity: 1; }
.oa-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 0; margin: -6px 0 0; color: #6b7680; font-size: 12px; font-weight: 400; line-height: 16px; }
.oa-meta-item { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
.oa-meta-item time { color: inherit; font-variant-numeric: tabular-nums; }
.oa-meta-item + .oa-meta-item::before { content: "·"; margin-left: 4px; }

/* Tracking N measures, with the Period picker at its right. */
.oa-tracking { position: relative; z-index: 3; display: flex; align-items: center; justify-content: space-between; gap: 8px 10px; min-height: 36px; color: #6b7680; font-size: 13px; }
.oa-tracking-text { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; min-width: 0; }
.oa-tracking-text > b { color: #14232e; font-size: 13.5px; font-weight: 600; line-height: 18px; }
.oa-period { position: relative; display: flex; align-items: center; gap: 8px; margin-left: auto; }
.oa-period-label { color: #6b7680; font-size: 12px; font-weight: 400; white-space: nowrap; }
.oa-results .oa-period-field {
  position: relative; box-sizing: border-box; display: inline-flex; align-items: center; width: 150px; height: 36px; padding: 0 36px 0 14px;
  border: 0; border-radius: 12px; background: #f4f2ee; box-shadow: inset 0 -1px 1px #ffffffcc, inset 0 0 1px #3d33240f, inset 0 2px 5px #3d33241f;
  color: #14232e; cursor: pointer; font: inherit; font-size: 14px; font-weight: 400; line-height: 22px; text-align: left; white-space: nowrap;
}
.oa-results .oa-period-field:hover:not(:disabled) { background: #f4f2ee; }
.oa-period-caret { position: absolute; top: 10px; right: 14px; width: 16px; height: 16px; color: #3e4d53; }
.oa-menu {
  position: absolute; top: calc(100% + 6px); right: 0; z-index: 20; display: flex; flex-direction: column; gap: 2px; min-width: 190px; padding: 6px;
  border-radius: 18px; background: #fff; box-shadow: 0 10px 18px -12px rgba(10, 37, 48, 0.4), 0 0 0 1px rgba(10, 37, 48, 0.12);
}
.oa-results .oa-menu-item {
  display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 36px; padding: 0 10px; border: 0; border-radius: 12px;
  background: transparent; color: #0a2530; cursor: pointer; font: inherit; font-size: 14px; font-weight: 600; text-align: left;
}
.oa-results .oa-menu-item:hover:not(:disabled) { background: #fbf8f3; }
.oa-results .oa-menu-item[aria-selected="true"] { background: #f4f1eb; }
.oa-menu-check { color: #1f6b45; }

/* The dashboard canvas: a section of headline numbers in one white card, then chart cards. */
.oa-canvas { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.oa-section {
  display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 20px 24px; border: 1px solid #e0e0e0; border-radius: 12px; background: #fff;
}
.oa-section-head { display: flex; flex-direction: column; gap: 2px; }
.oa-section-title { margin: 0; color: #14232e; font-size: 16px; font-weight: 600; line-height: 21px; }
.oa-section-description { margin: 0; color: #6b7680; font-size: 13.5px; line-height: 19px; }
.oa-kpis { display: flex; flex-direction: column; gap: 16px; }
.oa-kpis-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px 14px; }
.oa-kpi-cell { position: relative; min-width: 0; }
.oa-kpi-cell + .oa-kpi-cell { padding-left: 15px; }
.oa-kpi-cell + .oa-kpi-cell::before { content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 1px; background: #e0e0e0; }
.oa-kpi { display: flex; flex-direction: column; gap: 4px; min-width: 0; height: 100%; }
.oa-kpi-main { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; min-width: 0; }
.oa-kpi-value { color: #14232e; font-size: 22px; font-weight: 700; line-height: 26px; font-variant-numeric: tabular-nums; }
.oa-kpi-text { overflow: hidden; max-width: 100%; text-overflow: ellipsis; white-space: nowrap; font-size: 18px; }
.oa-kpi-vs { color: #6b7680; font-size: 15px; font-weight: 500; line-height: 20px; white-space: nowrap; }
.oa-kpi .oa-delta { align-self: center; }
.oa-kpi-label { margin: auto 0 0; color: #6b7680; font-size: 12.5px; font-weight: 400; line-height: 16px; }
.oa-kpi-label > span { display: block; overflow: hidden; max-width: 100%; text-overflow: ellipsis; white-space: nowrap; }
.oa-delta {
  display: inline-flex; align-items: center; gap: 4px; height: 22px; box-sizing: border-box; padding: 0 9px 0 7px; border-radius: 999px;
  background: #f1ede6; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8), 0 0 0 1px rgba(10, 37, 48, 0.03);
  color: #3e4d53; font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap;
}
.oa-delta-good { background: linear-gradient(180deg, #e0f7e9 0%, #c6eed6 100%); color: #1f6b45; }
.oa-delta-bad { background: linear-gradient(180deg, #ffe2d7 0%, #ffcbb8 100%); color: #8a2e12; }
.oa-card { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 20px 24px; border: 1px solid #e0e0e0; border-radius: 12px; background: #fff; }
.oa-card-head { min-width: 0; }
.oa-card-title { margin: 0; color: #14232e; font-size: 16px; font-weight: 600; line-height: 1.25; letter-spacing: 0; }
.oa-card-subtitle { margin: 4px 0 0; color: #6b7680; font-size: 14px; line-height: 1.4; }
.oa-chart { display: block; width: 100%; height: auto; overflow: visible; }
.oa-chart .oa-tick { fill: #6b7680; font-size: 12px; font-weight: 400; font-family: var(--font-sans); }
.oa-chart .oa-value { fill: #3e4d53; font-size: 12px; font-weight: 600; font-family: var(--font-sans); }
.oa-chart .oa-grid { stroke: #ece9e4; stroke-dasharray: 3 4; stroke-width: 1; }
.oa-chart .oa-line { fill: none; stroke: #2e5262; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
.oa-chart .oa-hit { fill: transparent; }
.oa-chart .oa-hit:hover { fill: #2e5262; fill-opacity: .15; }
.oa-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; min-height: 120px; box-sizing: border-box; padding: 18px;
  border-radius: 12px; background: #fbf8f3; box-shadow: inset 0 0 0 1px rgba(10, 37, 48, 0.06); text-align: center;
}
.oa-empty-tall { min-height: 150px; }
.oa-empty strong { color: #0a2530; font-size: 15px; font-weight: 600; }
.oa-empty span { max-width: 300px; color: #56656b; font-size: 13px; line-height: 1.45; text-wrap: balance; }
.oa-banner {
  margin: 0; padding: 11px 14px; border-radius: 14px; background: linear-gradient(180deg, #efeaff 0%, #e2d9ff 100%);
  box-shadow: inset 0 0 0 1px rgba(110, 85, 210, 0.16); color: #3b2c8c; font-size: 14px; font-weight: 600; line-height: 1.5;
}
.oa-fallback { background: #fff6da; box-shadow: inset 0 0 0 1px rgba(190, 150, 30, 0.22); color: #6b5310; }
.oa-first {
  display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 28px 0; text-align: center;
}
.oa-first-art { width: auto; height: 72px; margin-bottom: 4px; }
.oa-first h3 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
.oa-first p { max-width: 46ch; margin: 0; color: #56656b; font-size: 14px; line-height: 1.5; text-wrap: balance; }

/* The saved records, folded under the dashboard as the design's accordion row. */
.oa-drawer { border: 1px solid #e0e0e0; border-radius: 12px; background: #fff; }
.oa-drawer > summary { display: flex; align-items: center; padding: 13px 14px 13px 16px; border-radius: 12px; color: #14232e; cursor: pointer; font-size: 14px; font-weight: 600; line-height: 19px; list-style: none; }
.oa-drawer > summary::-webkit-details-marker { display: none; }
.oa-drawer-chevron { display: inline-flex; margin-left: auto; transition: transform 0.2s ease; }
.oa-drawer[open] .oa-drawer-chevron { transform: rotate(180deg); }
.oa-drawer-body { padding: 0 16px 16px; font-size: 14px; line-height: 1.5; }
.oa-drawer-body > p { max-width: 70ch; margin: 0 0 10px; color: #48525c; }
.oa-records-table { max-height: 24rem; overflow: auto; border-radius: 10px; }
.oa-records-table table { width: 100%; min-width: 600px; border-collapse: collapse; font-size: 13px; }
.oa-records-table th { position: sticky; top: 0; padding: 6px 8px; border-bottom: 1px solid #e0e0e0; background: #faf8f5; color: #3e4d53; font-weight: 700; text-align: start; }
.oa-records-table td { padding: 6px 8px; border-bottom: 1px solid #e0e0e0; color: #48525c; overflow-wrap: anywhere; vertical-align: top; }
.oa-records-table td:nth-child(4) { white-space: nowrap; }

/* ── Progress: summary first, then tasks, schedules and publications (campaign-pages.css) ── */
.oa-progress { display: grid; gap: 14px; min-width: 0; color: #000; font-size: 14px; }
.oa-progress-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px 16px; }
.oa-progress-header h2 { margin: 0; font-size: 20px; font-weight: 650; letter-spacing: -0.015em; }
.oa-live { display: inline-flex; align-items: center; gap: 7px; margin: 2px 0 0; color: #48525c; font-size: 13px; }
.oa-live > span { width: 7px; height: 7px; border-radius: 50%; background: #006f2c; }
.oa-live[data-error] > span { background: #7a5904; }
.oa-progress .oa-cushion {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border: 0; border-radius: 8px;
  background: #f4f2ee; box-shadow: inset 0 0 0 1px rgba(20, 35, 46, 0.05); color: #14232e; cursor: pointer; font: inherit; font-size: 14px; font-weight: 500;
  line-height: 18px; white-space: nowrap; transition: background-color 0.15s ease;
}
.oa-progress .oa-cushion:hover:not(:disabled) { background: #ece9e4; }
.oa-progress .oa-cushion:disabled { cursor: not-allowed; opacity: 0.6; }
.oa-progress .oa-cushion.oa-navy { height: 40px; padding: 0 16px; border-radius: 13px; background: #000; color: #fff;
  box-shadow: inset 2px 0 6px #8a847e40, inset 0 -3px 5px #00000073, inset 0 2px 3px #ffffff47; }
.oa-progress .oa-cushion.oa-navy:hover:not(:disabled) { background: #262422; }
.oa-progress .oa-more { justify-self: start; }
.oa-alert {
  display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 20px; background: linear-gradient(180deg, #ffd6c6 0%, #ffb59a 55%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -2px 0 rgba(10, 37, 48, 0.06), 0 6px 12px -8px rgba(214, 110, 74, 0.38), 0 1px 2px rgba(214, 110, 74, 0.38);
}
.oa-alert img { flex: none; width: auto; height: 44px; }
.oa-alert > div { display: flex; flex: 1 1 260px; flex-direction: column; gap: 2px; min-width: 0; }
.oa-alert strong { font-size: 17px; font-weight: 600; }
.oa-alert span { color: #6a3320; font-size: 14px; line-height: normal; }
.oa-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.oa-progress .oa-summary button {
  display: grid; gap: 4px; min-width: 0; padding: 12px 14px; border: 1px solid #e0e0e0; border-radius: 10px; background: #fff; color: #000;
  font: inherit; text-align: start; cursor: pointer; transition: border-color 0.15s, background 0.15s;
}
.oa-progress .oa-summary button:hover:not(:disabled) { border-color: #276392; background: #fff; }
.oa-progress .oa-summary button:disabled { cursor: default; opacity: 0.6; }
.oa-progress .oa-summary button[aria-pressed="true"] { border-color: #276392; box-shadow: inset 0 0 0 1px #276392; }
.oa-summary-label { color: #48525c; font-size: 13px; font-weight: 550; }
.oa-summary-count { font-size: 25.6px; font-weight: 650; line-height: 1.1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.oa-summary [data-group="running"]:not(:disabled) .oa-summary-count { color: #006f2c; }
.oa-summary [data-group="attention"]:not(:disabled) .oa-summary-count { color: #7a5904; }
.oa-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.oa-tools > p { margin: 0; color: #48525c; font-size: 14px; }
.oa-progress .oa-link-button { padding: 0; border: 0; border-radius: 0; background: none; color: #276392; font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.oa-progress .oa-link-button:hover:not(:disabled) { background: none; }
.oa-tasks { margin: 0; padding: 0; overflow: hidden; list-style: none; border: 1px solid #e0e0e0; border-radius: 10px; background: #fff; }
.oa-tasks > li { border-bottom: 1px solid #e0e0e0; }
.oa-tasks > li:last-child { border-bottom: 0; }
.oa-tasks > li[data-open] { background: #edeeef; }
.oa-progress .oa-task {
  display: grid; grid-template-columns: 10px minmax(0, 1fr) auto 16px; align-items: start; gap: 2px 10px; width: 100%; padding: 12px 14px;
  border: 0; border-radius: 0; background: transparent; color: #000; font: inherit; line-height: 18px; text-align: left; cursor: pointer;
}
.oa-progress .oa-task:hover:not(:disabled) { background: #f6f7f7; }
.oa-progress .oa-tasks > li[data-open] .oa-task:hover { background: transparent; }
.oa-progress .oa-task:disabled { opacity: 1; cursor: default; }
.oa-task-title { min-width: 0; font-weight: 650; overflow-wrap: anywhere; }
.oa-task-meta { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; color: #48525c; font-size: 13px; }
.oa-chevron { margin-top: 1px; color: #48525c; }
.oa-task[aria-expanded="true"] .oa-chevron { transform: rotate(180deg); }
.oa-task-dot { width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; background: #7c8590; }
.oa-task-dot[data-group="attention"] { background: #7a5904; }
.oa-task-dot[data-group="running"], .oa-task-dot[data-group="done"] { background: #006f2c; }
.oa-state { color: #48525c; font-size: 13px; font-weight: 600; white-space: nowrap; }
.oa-state[data-state="running"], .oa-state[data-state="done"], .oa-state[data-state="published"] { color: #276392; }
.oa-state[data-state="blocked"], .oa-state[data-state="failed"], .oa-state[data-state="pending_approval"], .oa-warning { color: #7a5904; }
.oa-preview, .oa-warning { margin: 0 4px 10px; font-size: 14px; white-space: pre-wrap; }
.oa-preview { color: #48525c; }
.oa-tasks .oa-preview, .oa-tasks .oa-warning { margin: -4px 14px 12px 34px; overflow-wrap: anywhere; }
.oa-task-detail { display: grid; gap: 12px; margin: 0 14px 14px 34px; padding: 14px; min-width: 0; border-radius: 6px; background: #f6f7f7; }
.oa-task-detail-alone { margin: 0; padding: 0; background: none; }
.oa-task-detail h4 { margin: 0 0 2px; font-size: 14px; }
.oa-task-detail p { margin: 0; }
.oa-task-detail .oa-warning { margin: 0; }
.oa-task-detail .oa-list > li > p { margin-top: 3px; }
.oa-text { max-width: 72ch; white-space: pre-wrap; overflow-wrap: anywhere; }
.oa-progress-empty { margin: 0; padding: 4px 0; color: #48525c; }
.oa-empty-state { display: flex; align-items: center; padding: 18px; border: 1px dashed #c4c8cc; border-radius: 10px; color: #48525c; }
.oa-empty-state p { margin: 0; }
.oa-empty-state strong { color: #000; }
.oa-panels { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 14px; margin-top: 6px; }
.oa-panel { display: grid; align-content: start; gap: 8px; min-width: 0; padding: 16px; border: 1px solid #e0e0e0; border-radius: 10px; background: #fff; }
.oa-panel > header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; }
.oa-panel h3 { margin: 0; font-size: 16px; font-weight: 650; }
.oa-panel p { margin: 0; color: #48525c; font-size: 14px; }
.oa-panel-empty { padding: 6px 0; }
.oa-progress .oa-panel-link { padding: 0; border: 0; border-radius: 0; background: none; color: #276392; cursor: pointer; font: inherit; font-size: 13px; font-weight: 600; text-decoration: underline; text-underline-offset: 2px; }
.oa-progress .oa-panel-link:hover:not(:disabled) { background: none; }
.oa-next { padding: 2px 9px; border-radius: 999px; background: #e6f4f8; color: #276392; font-size: 12px; font-weight: 600; }
.oa-next time { color: inherit; }
.oa-list { margin: 0; padding: 0; list-style: none; }
.oa-list > li { padding: 6px 0; }
.oa-panel .oa-list > li { padding: 9px 0; }
.oa-panel .oa-list > li:last-child { padding-bottom: 0; }
.oa-list > li + li { border-top: 1px solid #e0e0e0; }
.oa-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: 14px; }
.oa-row span, .oa-row time { color: #48525c; }
.oa-row .oa-state[data-state="published"] { color: #276392; }
.oa-row .oa-state[data-state="failed"], .oa-row .oa-state[data-state="pending_approval"] { color: #7a5904; }
.oa-job { display: grid; grid-template-columns: minmax(0, 1fr); align-items: center; gap: 3px 10px; }
.oa-job-title, .oa-job-times { min-width: 0; overflow-wrap: anywhere; }
.oa-job-times { font-size: 13px; }
.oa-job .oa-state { white-space: normal; }
.oa-row .oa-pill { margin-inline-start: auto; padding: 1px 8px; border-radius: 999px; background: #f6f7f7; color: #48525c; font-size: 12px; font-weight: 600; }
.oa-row .oa-pill[data-state="published"], .oa-row .oa-pill[data-state="queued"], .oa-row .oa-pill[data-state="approved"] { color: #006f2c; background: #e3f4ea; }
.oa-row .oa-pill[data-state="failed"], .oa-row .oa-pill[data-state="pending_approval"], .oa-row .oa-pill[data-state="rejected"] { color: #7a5904; background: #f3edde; }
.oa-row .oa-note { flex-basis: 100%; color: #0a2530; font-size: 13px; }
@media (max-width: 560px) {
  .oa-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .oa-results-header { flex-wrap: wrap; }
  .oa-results-title { flex-basis: 100%; }
  .oa-actions { flex: 1; justify-content: space-between; }
  .oa-meta { flex-direction: column; align-items: flex-start; margin-top: -4px; }
  .oa-meta-item + .oa-meta-item::before { content: none; }
  .oa-section, .oa-card { padding: 16px; }
  .oa-kpis-row { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .oa-kpi-cell:nth-child(odd) { padding-left: 0; }
  .oa-kpi-cell:nth-child(odd)::before { content: none; }
  .oa-progress .oa-task { grid-template-columns: 10px minmax(0, 1fr) 16px; gap: 3px 8px; }
  .oa-task .oa-state { grid-row: 2; grid-column: 2; }
  .oa-chevron { grid-row: 1; grid-column: 3; }
  .oa-tasks .oa-preview, .oa-tasks .oa-warning { margin-left: 32px; }
  .oa-task-detail:not(.oa-task-detail-alone) { margin-left: 14px; }
  .oa-task-detail .oa-warning { margin: 0; }
}
`,
};
