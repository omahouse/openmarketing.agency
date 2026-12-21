/**
 * Campaign analytics and progress: `read_campaign_analytics` (the saved dashboard, or its data for a date range,
 * from saved observations or the older progress summary) and `read_campaign_progress` (tasks, jobs, budget and recent
 * publications, or one task's activity). Charts are inline SVG drawn from the result itself.
 */

import type { WidgetSource } from "./types";

export const analyticsWidget: WidgetSource = {
  title: "OMA campaign analytics",
  description: "A campaign's measurements, task progress and recent publications as simple charts.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var args = null, tool = null, status = null;

  function currentTool(data) {
    if (tool) return tool;
    var info = O.view.context.toolInfo;
    var name = info && info.tool && info.tool.name;
    if (name === "read_campaign_progress" || name === "read_campaign_analytics") return name;
    return O.isObject(data) && (data.board || data.events) ? "read_campaign_progress" : "read_campaign_analytics";
  }
  function currentArgs() { return args || Object.assign({}, O.view.input || {}); }
  function load(name, next, button) {
    status = { text: "Loading…", tone: "muted" };
    if (button) button.disabled = true;
    O.render();
    O.callTool(name, next).then(function (answer) {
      tool = name; args = next; status = null;
      O.show(answer.result);
    }, function (error) {
      status = { text: error.message, tone: "error" };
      O.render();
    });
  }
  function toolbar(data) {
    var name = currentTool(data);
    var current = currentArgs();
    var id = str(current.id);
    var buttons = [];
    if (id && name === "read_campaign_analytics") {
      ["7d", "28d", "90d", "all"].forEach(function (range) {
        var button = h("button", { class: current.dateRange === range ? "primary" : "", text: range === "all" ? "All time" : "Last " + range.replace("d", " days"),
          onClick: function () { load("read_campaign_analytics", { id: id, dateRange: range }, button); } });
        buttons.push(button);
      });
    }
    if (id) {
      var refresh = h("button", { text: "Refresh", onClick: function () { load(name, current, refresh); } });
      buttons.push(refresh);
    }
    return h("div", { class: "stack" }, [
      buttons.length ? h("div", { class: "row" }, buttons) : null,
      status ? h("div", { class: "status " + status.tone, text: status.text }) : null
    ]);
  }
  function chartCard(title, chart, note, extra) {
    return h("div", { class: "card" }, [h("h3", { text: title }), extra || null, chart || h("p", { class: "muted small", text: "No data in this period." }),
      note ? h("p", { class: "muted small", text: note }) : null]);
  }
  function series(title, value) {
    if (!O.isObject(value)) return null;
    var counts = list(value.counts);
    return chartCard(title + (O.num(value.total) !== null ? " · " + O.number(value.total) : ""),
      counts.length > 4 && title === "Activity" ? O.lineChart(value.labels, counts, { title: title }) : O.barChart(value.labels, counts, { title: title }),
      str(value.note));
  }

  function measurementCard(id, m) {
    var values = list(m.values);
    var numeric = values.filter(function (v) { return O.num(v) !== null; });
    var latest = O.num(m.latest);
    var previous = O.num(m.previous);
    var shown = latest !== null ? O.number(latest) : str(list(m.display).filter(Boolean).slice(-1)[0]) || "–";
    var change = latest !== null && previous !== null && previous !== 0 ? (latest - previous) / Math.abs(previous) * 100 : null;
    var big = h("div", { class: "row" }, [h("strong", { style: "font-size:22px", text: shown }),
      change !== null ? O.badge((change >= 0 ? "+" : "") + change.toFixed(1) + "%", change >= 0 ? "tone-success" : "tone-danger") : null]);
    return chartCard(O.words(id), numeric.length > 1 ? O.lineChart(m.labels, values, { title: id }) : null, str(m.note), big);
  }

  function observations(data) {
    var measurements = O.isObject(data.measurements) ? data.measurements : {};
    var snapshots = O.isObject(data.snapshots) ? data.snapshots : {};
    var table = O.isObject(data.observations) ? data.observations : null;
    var rows = table ? list(table.metric).slice(0, 12).map(function (metric, i) {
      return h("tr", {}, [str(list(table.source)[i]), metric, str(list(table.period)[i]), str(list(table.value)[i])].map(function (cell) { return h("td", { text: cell }); }));
    }) : [];
    return [
      data.lastCollectedAt ? h("p", { class: "muted small", text: "Last collected " + O.dateTime(data.lastCollectedAt) }) : null,
      Object.keys(measurements).length ? h("div", { class: "grid" }, Object.keys(measurements).map(function (id) { return measurementCard(id, measurements[id]); })) : null,
      Object.keys(snapshots).map(function (id) { var group = snapshots[id]; return chartCard(O.words(id), O.barChart(group.labels, group.values, { title: id }), str(group.note)); }),
      data.sources && list(data.sources.labels).length ? chartCard("Saved records by source", O.barChart(data.sources.labels, data.sources.counts), str(data.sources.note)) : null,
      rows.length ? h("div", { class: "card" }, [h("h3", { text: "Newest records" }),
        h("table", {}, [h("tr", {}, ["Source", "Metric", "Period", "Value"].map(function (name) { return h("th", { text: name }); })), rows]),
        table && table.note ? h("p", { class: "muted small", text: table.note }) : null]) : null,
      !Object.keys(measurements).length && !rows.length ? h("p", { class: "muted", text: "Nothing saved in this period yet." }) : null
    ];
  }

  function progress(data) {
    var board = O.isObject(data.board) ? data.board : {};
    var tasks = board.state === "ready" ? list(board.tasks) : [];
    var byStatus = {};
    tasks.forEach(function (task) { byStatus[str(task.status)] = (byStatus[str(task.status)] || 0) + 1; });
    var statuses = Object.keys(byStatus);
    var jobs = data.schedule ? list(data.schedule.jobs) : [];
    var pubs = data.publications && data.publications.state === "ready" ? list(data.publications.items) : [];
    return [
      data.modelBudget && data.modelBudget.text ? h("div", { class: "notice tone-danger", text: data.modelBudget.text }) : null,
      board.state && board.state !== "ready" ? h("div", { class: "notice tone-warning", text: "The campaign's board is " + board.state + "." }) : null,
      statuses.length ? chartCard("Tasks by status · " + tasks.length, O.barChart(statuses.map(O.words), statuses.map(function (key) { return byStatus[key]; }))) : null,
      tasks.length ? h("div", { class: "card" }, [h("h3", { text: "Tasks" }), tasks.slice(0, 15).map(function (task) {
        return h("div", { class: "row spread" }, [h("span", { text: str(task.title) }), h("div", { class: "row" }, [
          task.waiting ? O.badge("Waiting for the AI service", "tone-warning") : null, O.statusBadge(task.status)])]);
      })]) : null,
      jobs.length ? h("div", { class: "card" }, [h("h3", { text: "Scheduled jobs" }), h("table", {}, [
        h("tr", {}, ["Job", "Runs", "Next", "Last"].map(function (name) { return h("th", { text: name }); })),
        jobs.map(function (job) {
          return h("tr", {}, [str(job.name) || str(job.id), str(job.schedule), str(job.nextRun) && O.dateTime(job.nextRun) || str(job.nextRun),
            [str(job.lastRun) && (O.dateTime(job.lastRun) || job.lastRun), str(job.lastStatus)].filter(Boolean).join(" · ")].map(function (cell) { return h("td", { text: cell }); }));
        })])]) : null,
      pubs.length ? h("div", { class: "card" }, [h("h3", { text: "Recent publications" }), pubs.map(function (item) {
        return h("div", { class: "row spread" }, [h("span", { text: [O.platform(item.platform), str(item.account)].filter(Boolean).join(" · ") }), O.statusBadge(item.status)]);
      })]) : null
    ];
  }

  function activity(data) {
    return [
      data.userSummary || data.body ? h("div", { class: "card" }, [h("h3", { text: "Task" }), h("p", { class: "text", text: str(data.userSummary) || str(data.body) })]) : null,
      data.blockReason ? h("div", { class: "notice tone-warning", text: "Blocked: " + data.blockReason }) : null,
      data.result ? h("div", { class: "card" }, [h("h3", { text: "Result" }), h("p", { class: "text", text: data.result })]) : null,
      list(data.runs).length ? h("div", { class: "card" }, [h("h3", { text: "Runs" }), h("table", {}, list(data.runs).map(function (run) {
        return h("tr", {}, [str(run.profile), O.dateTime(run.startedAt), str(run.outcome) || str(run.status), str(run.summary) || str(run.error)]
          .map(function (cell) { return h("td", { text: cell }); }));
      }))]) : null
    ];
  }

  function dashboard(data) {
    var report = O.isObject(data.report) ? data.report : null;
    return h("div", { class: "card" }, [
      data.generating ? h("p", { text: "OMA is designing this campaign's dashboard. Refresh in a minute." }) : null,
      report ? h("p", { text: "Dashboard saved " + (O.dateTime(report.generatedAt) || "") + (report.fallback ? " (starter layout)" : "") + ". Pick a period to see its numbers here." }) : null,
      !report && !data.generating ? h("p", { class: "muted", text: "No dashboard yet. It is designed once the campaign has a monitoring plan." }) : null
    ]);
  }

  O.start("analytics", function (view) {
    var data = view.data;
    if (!O.isObject(data)) return h("p", { class: "muted", text: "No analytics to show." });
    var title = "Analytics", body;
    if (data.board && data.schedule) { title = "Campaign progress"; body = progress(data); }
    else if (Array.isArray(data.events) && Array.isArray(data.runs)) { title = "Task activity"; body = activity(data); }
    else if ("report" in data || "generating" in data) { title = "Campaign dashboard"; body = dashboard(data); }
    else if (data.measurements || data.sources) { body = observations(data); }
    else if (data.tasks && data.timeline) {
      body = [data.updatedAt ? h("p", { class: "muted small", text: "Updated " + O.dateTime(data.updatedAt) }) : null,
        h("div", { class: "grid" }, [series("Tasks", data.tasks), series("Activity", data.timeline), series("Scheduled jobs", data.schedules), series("Publications", data.publications)])];
    } else body = h("p", { class: "muted", text: "No analytics to show." });
    var id = str(currentArgs().id);
    return [h("div", { class: "row spread" }, [h("h1", { text: title }), id ? h("span", { class: "muted small", text: id }) : null]), toolbar(data), body];
  });
})();
`,
};
