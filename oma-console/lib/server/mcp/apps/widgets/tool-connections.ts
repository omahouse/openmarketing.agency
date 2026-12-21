/**
 * A campaign's tool connections: `read_campaign_tools` (and `refresh_campaign_tools`, whose answer has the same
 * shape). A Composio tool that isn't connected gets a sign-in link from `request_composio_sign_in`, which the host
 * opens; "Check again" then asks Composio afresh.
 */

import type { WidgetSource } from "./types";

export const toolConnectionsWidget: WidgetSource = {
  title: "OMA campaign tools",
  description: "A campaign's tools and whether each is connected, with Composio sign-in links.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var notes = {}, status = null;
  var SOURCES = { "oma-managed": "OMA-managed (Local)", composio: "Composio", "external-mcp": "External MCP" };

  function campaignId() { return str((O.view.input || {}).id); }
  // The same test as Console's toolConnected: a saved source that works now.
  function connected(row, data) {
    var binding = row.binding;
    if (!O.isObject(binding)) return false;
    if (binding.source === "oma-managed") {
      return list(row.deployments).some(function (d) {
        return d.instance_id === binding.instance_id && d.app_id === binding.app_id && d.deployment_id === binding.deployment_id && d.state === "running" && Boolean(d.url);
      }) && (!row.local_status || ["ready", "running", "connected"].indexOf(row.local_status) >= 0);
    }
    if (binding.source === "composio") {
      var connections = O.isObject(data.connections) ? data.connections : {};
      return Boolean(row.composio && data.configured && (connections[row.composio] === true || row.composio_instant));
    }
    if (binding.source === "external-mcp") return list(row.external_endpoints).some(function (e) { return e.id === binding.endpoint_id; });
    return false;
  }
  function checkAgain(button) {
    status = { text: "Checking with Composio…", tone: "muted" };
    if (button) button.disabled = true;
    O.render();
    O.callTool("refresh_campaign_tools", { id: campaignId(), fresh: true }).then(function (answer) {
      status = { text: "Checked just now.", tone: "ok" };
      O.show(answer.result);
    }, function (error) { status = { text: error.message, tone: "error" }; O.render(); });
  }
  function signIn(row, button) {
    var key = str(row.id);
    button.disabled = true;
    notes[key] = { text: "Getting a sign-in link…", tone: "muted" };
    O.render();
    O.callTool("request_composio_sign_in", { id: campaignId(), integrationId: row.id }).then(function (answer) {
      var url = answer.data && str(answer.data.url);
      if (!url) throw new Error("OMA got no sign-in link from Composio.");
      notes[key] = { text: "Sign in in the page that opened (the link works for about 10 minutes), then select Check again.", tone: "ok" };
      O.render();
      return O.openLink(url);
    }).catch(function (error) {
      var signedIn = /signedIn"?:\\s*true/.test(error.message);
      notes[key] = { text: signedIn ? "This tool is already signed in. Select Check again." : error.message, tone: signedIn ? "ok" : "error" };
      O.render();
    });
  }
  function row(item, data) {
    var key = str(item.id);
    var ok = connected(item, data);
    var source = item.binding && item.binding.source ? item.binding.source : item.effective_source;
    var canSignIn = !ok && item.composio && data.configured !== false && item.connectable !== false && !item.composio_instant
      && (!item.binding || item.binding.source === "composio");
    var button;
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [h("strong", { text: str(item.name) || key }),
        ok ? O.badge("Connected", "tone-success") : item.composio_instant ? O.badge("Instant", "tone-info") : O.badge("Not connected", "tone-warning")]),
      h("div", { class: "muted small", text: [source ? (SOURCES[source] || O.words(source)) : "No connection chosen",
        item.composio_status && item.composio_status !== "connected" ? "Composio: " + O.words(item.composio_status) : "",
        item.applied === false ? "Not applied to the agents yet" : ""].filter(Boolean).join(" · ") }),
      item.connectable === false && !ok ? h("p", { class: "muted small", text: "Needs your own credentials; connect it in Console." }) : null,
      canSignIn ? h("div", { class: "row oma-write" }, [button = h("button", { class: "primary", text: "Sign in", onClick: function () { signIn(item, button); } })]) : null,
      notes[key] ? h("div", { class: "status " + notes[key].tone, text: notes[key].text }) : null
    ]);
  }

  O.start("tool-connections", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var rows = list(data.integrations);
    var missing = rows.filter(function (item) { return !connected(item, data); }).length;
    var again;
    var elsewhere = list(data.elsewhere).filter(function (tool) { return list(tool.connections).length; });
    return [
      h("div", { class: "row spread" }, [h("h1", { text: "Campaign tools" }), h("span", { class: "muted small", text: rows.length ? (missing ? missing + " not connected" : "All connected") : "" })]),
      data.configured === false ? h("div", { class: "notice tone-warning", text: "Composio isn't set up for OMA yet. Add its key in Console settings." }) : null,
      rows.length ? rows.map(function (item) { return row(item, data); }) : h("p", { class: "muted", text: "This campaign has no tools." }),
      elsewhere.length ? h("div", { class: "stack" }, [h("div", { class: "section-title", text: "Connections you can reuse" }),
        elsewhere.map(function (tool) {
          return h("div", { class: "muted small", text: str(tool.name) + ": " + list(tool.connections).map(function (c) {
            return (str(c.account) || SOURCES[c.binding && c.binding.source] || "connection") + " (" + list(c.used_in).join(", ") + ")";
          }).join("; ") });
        })]) : null,
      campaignId() ? h("div", { class: "row oma-write" }, [again = h("button", { text: "Check again", onClick: function () { checkAgain(again); } })]) : null,
      status ? h("div", { class: "status " + status.tone, text: status.text }) : null
    ];
  });
})();
`,
};
