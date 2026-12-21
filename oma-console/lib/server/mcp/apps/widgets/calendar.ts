/** Publication calendar: `read_publication_calendar`, by day, with reschedule through `schedule_publication`. */

import type { WidgetSource } from "./types";

export const calendarWidget: WidgetSource = {
  title: "OMA publication calendar",
  description: "Every campaign's publications by day, with week navigation and rescheduling.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var args = null, editing = {}, notes = {}, status = null;

  function currentArgs() { return args || Object.assign({}, O.view.input || {}); }
  function load(next) {
    status = { text: "Loading…", tone: "muted" };
    O.render();
    return O.callTool("read_publication_calendar", next).then(function (answer) {
      args = next; status = null;
      O.show(answer.result);
    }, function (error) { status = { text: error.message, tone: "error" }; O.render(); });
  }
  function dayKey(value) {
    var date = O.toDate(value);
    if (!date) return "";
    return date.getFullYear() + "-" + ("0" + (date.getMonth() + 1)).slice(-2) + "-" + ("0" + date.getDate()).slice(-2);
  }
  function shiftWeek(data, days) {
    var base = O.toDate(data.start) || new Date();
    var next = new Date(base.getTime() + days * 86400000 + 43200000);
    var query = { week: next.toISOString().slice(0, 10) };
    if (currentArgs().campaign) query.campaign = currentArgs().campaign;
    load(query);
  }
  function reschedule(item, key, button) {
    var at = O.isoWithOffset(editing[key]);
    if (!at) { notes[key] = { text: "Pick a date and time.", tone: "error" }; O.render(); return; }
    button.disabled = true;
    O.callTool("schedule_publication", {
      campaign_id: item.campaignId, publication_id: item.id, revision: item.revision,
      schedule_version: O.num(item.scheduleVersion) || 0, status: item.status, scheduled_at: at
    }).then(function (answer) {
      editing[key] = null;
      notes[key] = { text: answer.data && answer.data.message ? answer.data.message : "Release time saved.", tone: "ok" };
      return load(currentArgs());
    }, function (error) {
      button.disabled = false;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    });
  }
  function entry(item) {
    var key = str(item.campaignId) + "/" + str(item.id);
    var canMove = item.scheduleEditable && ["draft", "pending_approval", "approved"].indexOf(str(item.status)) >= 0;
    var save;
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [
        h("div", { class: "row" }, [item.at ? h("strong", { text: O.timeOnly(item.at) }) : null, O.badge(O.platform(item.platform) || O.words(item.kind)), O.statusBadge(item.status)]),
        h("span", { class: "muted small", text: str(item.campaignName) })
      ]),
      item.title ? h("strong", { text: item.title }) : null,
      item.excerpt ? h("p", { class: "text", text: item.excerpt }) : null,
      item.error ? h("div", { class: "notice tone-danger", text: item.error }) : null,
      item.blocked && item.blocked.error ? h("div", { class: "notice tone-danger", text: item.blocked.error }) : null,
      item.url ? h("div", {}, h("button", { class: "link", text: "View the live post", onClick: function () { O.openLink(item.url); } })) : null,
      canMove ? h("div", { class: "row oma-write" }, editing[key] !== undefined && editing[key] !== null ? [
        h("input", { type: "datetime-local", value: editing[key], onInput: function (event) { editing[key] = event.target.value; } }),
        save = h("button", { class: "primary", text: "Save time", onClick: function () { reschedule(item, key, save); } }),
        h("button", { text: "Cancel", onClick: function () { editing[key] = null; O.render(); } })
      ] : [h("button", { text: item.scheduledAt ? "Reschedule" : "Set a time", onClick: function () { editing[key] = O.localInput(item.scheduledAt); notes[key] = null; O.render(); } })]) : null,
      notes[key] ? h("div", { class: "status " + notes[key].tone, text: notes[key].text }) : null
    ]);
  }

  O.start("calendar", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var items = list(data.publications);
    var days = {}, order = [], open = [];
    items.forEach(function (item) {
      if (!O.isObject(item)) return;
      var key = item.at ? dayKey(item.at) : "";
      if (!key) { open.push(item); return; }
      if (!days[key]) { days[key] = []; order.push(key); }
      days[key].push(item);
    });
    order.sort();
    order.forEach(function (key) { days[key].sort(function (a, b) { return String(a.at).localeCompare(String(b.at)); }); });
    var range = [O.dateOnly(data.start), O.dateOnly(data.end)].filter(Boolean).join(" – ");
    return [
      h("div", { class: "row spread" }, [h("h1", { text: "Publication calendar" }), h("span", { class: "muted small", text: range })]),
      h("div", { class: "row" }, [
        h("button", { text: "← Previous week", onClick: function () { shiftWeek(data, -7); } }),
        h("button", { text: "This week", onClick: function () { var query = {}; if (currentArgs().campaign) query.campaign = currentArgs().campaign; load(query); } }),
        h("button", { text: "Next week →", onClick: function () { shiftWeek(data, 7); } })
      ]),
      status ? h("div", { class: "status " + status.tone, text: status.text }) : null,
      data.truncated ? h("div", { class: "notice tone-info", text: "Some publications are left out. Pick a shorter range." }) : null,
      list(data.unavailableCampaigns).length ? h("div", { class: "notice tone-warning", text: "Couldn’t read: " + list(data.unavailableCampaigns).join(", ") }) : null,
      !items.length ? h("p", { class: "muted", text: "Nothing scheduled in this range." }) : null,
      order.map(function (key) {
        return h("div", { class: "stack" }, [h("div", { class: "section-title", text: O.dateOnly(days[key][0].at) }), days[key].map(entry)]);
      }),
      open.length ? h("div", { class: "stack" }, [h("div", { class: "section-title", text: "No time yet or waiting on you" }), open.map(entry)]) : null
    ];
  });
})();
`,
};
