/** Campaign list: `list_campaigns`. Opening a campaign reads it with `read_campaign` and shows it in place. */

import type { WidgetSource } from "./types";

export const campaignsWidget: WidgetSource = {
  title: "OMA campaigns",
  description: "OMA's campaigns with their status, team and tasks; open one to see its plan and what waits on you.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var opened = {}, loading = {}, problems = {};

  function counts(kanban) {
    if (!O.isObject(kanban) || kanban.state !== "ready" || !O.isObject(kanban.counts)) return null;
    var keys = Object.keys(kanban.counts).filter(function (key) { return kanban.counts[key] > 0; });
    if (!keys.length) return h("span", { class: "muted small", text: "No tasks yet" });
    return h("div", { class: "row" }, keys.map(function (key) { return O.statusBadge(key, O.words(key) + " " + kanban.counts[key]); }));
  }

  function open(id) {
    if (opened[id]) { opened[id] = null; O.render(); return; }
    loading[id] = true;
    problems[id] = null;
    O.render();
    O.callTool("read_campaign", { id: id }).then(function (answer) {
      loading[id] = false;
      opened[id] = answer.data;
      O.render();
    }, function (error) {
      loading[id] = false;
      problems[id] = error.message;
      O.render();
    });
  }

  function detail(campaign) {
    if (!O.isObject(campaign)) return null;
    var waiting = campaign.publications ? list(campaign.publications.waitingForApproval).length : 0;
    var blockers = campaign.blockers ? list(campaign.blockers.items) : [];
    var unconnected = campaign.tools ? list(campaign.tools.unconnected) : [];
    return h("div", { class: "stack" }, [
      list(campaign.goals).length ? h("div", { class: "stack" }, [h("div", { class: "section-title", text: "Goals" }),
        h("ul", {}, list(campaign.goals).map(function (goal) { return h("li", { text: goal }); }))]) : null,
      list(campaign.plans).length ? h("div", { class: "stack" }, [h("div", { class: "section-title", text: "Plan" }),
        h("ol", {}, list(campaign.plans).map(function (step) { return h("li", { text: step }); }))]) : null,
      list(campaign.agents).length ? h("div", { class: "stack" }, [h("div", { class: "section-title", text: "Team" }),
        h("div", { class: "row" }, list(campaign.agents).map(function (agent) {
          return O.badge(str(agent.role) + (agent.name && agent.name !== agent.role ? " · " + agent.name : ""), agent.missing ? "tone-warning" : "");
        }))]) : null,
      h("div", { class: "row" }, [
        waiting ? O.badge(waiting + " waiting for approval", "tone-warning") : null,
        blockers.length ? O.badge(blockers.length + (blockers.length === 1 ? " task needs you" : " tasks need you"), "tone-danger") : null,
        unconnected.length ? O.badge("Connect: " + unconnected.map(function (tool) { return str(tool.name); }).join(", "), "tone-warning") : null,
        campaign.connectStep && campaign.connectStep.needed ? O.badge("Finish the connect step before it starts", "tone-info") : null
      ])
    ]);
  }

  function card(campaign) {
    var id = str(campaign.id);
    var link = O.consoleLink("/campaigns/" + encodeURIComponent(id));
    var tools = list(campaign.tools).map(function (tool) { return str(tool.name) || str(tool.id); }).filter(Boolean);
    var awaiting = O.num(campaign.awaitingApproval);
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [
        h("div", { class: "row" }, [h("h2", { text: str(campaign.name) || id }), O.statusBadge(str(campaign.status).toLowerCase(), str(campaign.status) || "Unknown")]),
        h("span", { class: "muted small", text: [campaign.brand && campaign.brand.name, campaign.mode && O.words(campaign.mode) + " mode"].filter(Boolean).join(" · ") })
      ]),
      campaign.description ? h("p", { class: "muted", text: campaign.description }) : null,
      campaign.notice ? h("div", { class: "notice tone-info", text: str(campaign.notice) }) : null,
      campaign.blocked ? h("div", { class: "notice tone-danger", text: "A tool's saved connection is invalid. Check the campaign's tools." }) : null,
      counts(campaign.kanban),
      h("div", { class: "muted small", text: [
        O.num(campaign.agentCount) !== null ? campaign.agentCount + " agent" + (campaign.agentCount === 1 ? "" : "s") : "",
        tools.length ? "Tools: " + tools.join(", ") : "",
        list(campaign.channels).length ? "Also posts on: " + list(campaign.channels).join(", ") : "",
        awaiting ? awaiting + " waiting for approval" : ""
      ].filter(Boolean).join(" · ") }),
      h("div", { class: "row" }, [
        h("button", { text: opened[id] ? "Close" : loading[id] ? "Opening…" : "Open", disabled: loading[id], onClick: function () { open(id); } }),
        h("button", { text: "Ask OMA about it", onClick: function () {
          O.sendMessage("Tell me how the campaign \\"" + (str(campaign.name) || id) + "\\" (id " + id + ") is doing and what needs me.");
        } }),
        link ? h("button", { class: "link", text: "Open in Console", onClick: function () { O.openLink(link); } }) : null
      ]),
      problems[id] ? h("div", { class: "status error", text: problems[id] }) : null,
      opened[id] ? detail(opened[id]) : null
    ]);
  }

  O.start("campaigns", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var campaigns = list(data.campaigns);
    return [
      h("div", { class: "row spread" }, [h("h1", { text: "Campaigns" }), h("span", { class: "muted small", text: campaigns.length + " saved" })]),
      data.error ? h("div", { class: "notice tone-danger", text: str(data.error) }) : null,
      data.setup && data.setup.complete === false ? h("div", { class: "notice tone-info", text: "Project setup isn’t finished yet." }) : null,
      campaigns.length ? campaigns.map(card) : h("p", { class: "muted", text: "No campaigns yet." })
    ];
  });
})();
`,
};
