/**
 * A campaign's tool connections: `read_campaign_tools` (and `refresh_campaign_tools`, whose answer has the same
 * shape), drawn like the Connections card on the campaign's Setup tab in Console (components/campaign-tools.tsx and
 * campaign-integration-row.tsx). A Composio tool that isn't connected gets a sign-in link from
 * `request_composio_sign_in`, which the host opens; "Check again" then asks Composio afresh. Steps Console takes on
 * its own pages (reusing a connection, saving a source, Apps, Settings) open those Console pages.
 */

import type { WidgetSource } from "./types";

export const toolConnectionsWidget: WidgetSource = {
  title: "OMA campaign tools",
  description: "A campaign's tools and whether each is connected, with Composio sign-in links.",
  css: `
/* Ported from the campaign Setup tab (app/(console)/(workspace)/campaigns/[id]/campaign.css: .set-cards .set-card,
   .set-tool, .set-row, .set-logo, .set-status, .set-go, .set-again, .set-note, .set-more, .set-suggested) and
   components/composio-wallet-note.css, with the design-system tokens written out. */
body { font-family: Figtree, system-ui, sans-serif; color: #3e4d53; }
.tc-card {
  display: flex; flex-direction: column; gap: 16px; min-width: 0;
}
.tc-head { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.tc-head h2 { margin: 0; color: #14232e; font-size: 16px; font-weight: 600; line-height: 21px; }
.tc-head > span { color: #6b7680; font-size: 13.5px; line-height: 19px; }
.tc-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.tc-tool { border-radius: 12px; background: #f7f5f1; transition: background 0.15s ease; }
.tc-tool:hover { background: #f4f1ec; }
.tc-row { display: flex; align-items: center; gap: 12px; padding: 12px 14px; }
.tc-logo {
  display: inline-flex; flex: none; align-items: center; justify-content: center; width: 40px; height: 40px;
  box-sizing: border-box; border: 1px solid #ece9e4; border-radius: 10px; background: #fff;
}
.tc-logo img { display: block; flex: none; width: auto; max-width: 22px; height: 22px; object-fit: contain; }
.tc-letter { color: #0a2530; font-size: 17px; font-weight: 600; }
.tc-text { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.tc-text strong { color: #14232e; font-size: 13.5px; font-weight: 600; line-height: 18px; }
.tc-text > span:last-child { color: #56656b; font-size: 12.5px; line-height: 16px; }
.tc-name { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tc-status {
  display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 7px; border-radius: 999px;
  background: #f1efea; color: #56656b; font-size: 11px; font-weight: 600; line-height: 14px; white-space: nowrap;
}
.tc-status i { display: none; }
.tc-status[data-state="connected"] { background: #e3f2e7; color: #1f6b45; }
.tc-status:is([data-state="attention"], [data-state="missing"]) { background: #fbeee8; color: #c2410c; }
.tc-actions { display: inline-flex; flex: none; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
button.tc-go {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 12px;
  border: 0; border-radius: 8px; background: #000; color: #fff; font: inherit; font-size: 13px; font-weight: 500; line-height: 18px;
  white-space: nowrap; cursor: pointer; transition: background-color 0.15s ease, filter 0.15s ease, color 0.2s ease;
  box-shadow: inset 2px 0 6px #8a847e40, inset 0 -3px 5px #00000073, inset 0 2px 3px #ffffff47;
}
button.tc-go:hover:not(:disabled) { background: #262422; }
button.tc-go:active:not(:disabled) { filter: brightness(0.96); }
button.tc-go:focus-visible { outline: 2px solid #14232e; outline-offset: 2px; }
button.tc-go:disabled { cursor: not-allowed; opacity: 0.6; }
button.tc-other {
  padding: 0; border: 0; border-radius: 0; background: none; color: #14232e; cursor: pointer; font: inherit; text-align: start;
  font-size: 12.5px; font-weight: 500; text-decoration: underline; text-decoration-color: #c9c4bc; text-underline-offset: 3px;
}
button.tc-other:hover:not(:disabled) { background: none; color: #0a2530; }
button.tc-other:disabled { opacity: 0.55; cursor: default; }
button.tc-again {
  display: block; margin: -4px 14px 12px 66px; padding: 0; border: 0; border-radius: 0; background: none; color: #0a6e7e;
  cursor: pointer; font: inherit; font-size: 13px; font-weight: 700;
}
button.tc-again:hover:not(:disabled) { background: none; text-decoration: underline; }
.tc-tool > :is(.tc-wallet, .tc-fine, .tc-problem) { margin: -4px 14px 12px 66px; }
.tc-tool > .tc-fine { color: #56656b; font-size: 12.5px; line-height: 16px; }
.tc-wallet {
  display: flex; align-items: flex-start; gap: 8px; max-width: 44rem; padding: 8px 12px; border-radius: 12px;
  background: #fff0bf; box-shadow: inset 0 0 0 1px rgba(190, 150, 30, 0.34); color: #3e4d53; font-size: 12.5px; line-height: 1.45;
}
.tc-wallet-icon { flex: none; margin-top: 1px; color: #8a6a10; }
.tc-wallet p { margin: 0; }
.tc-wallet strong { color: #0a2530; }
.tc-note { display: flex; align-items: center; gap: 8px; margin: 0; color: #6b7680; font-size: 12px; line-height: 16px; }
.tc-note > svg { flex: none; color: #9aa3aa; }
.tc-fine { margin: 0; color: #56656b; font-size: 13px; }
.tc-saved { margin: 0; color: #1f6b45; font-size: 13px; font-weight: 700; }
.tc-problem { margin: 0; color: #a33a1a; font-size: 13.5px; font-weight: 700; line-height: 1.45; }
.tc-empty { margin: 0; color: #56656b; font-size: 14px; }
.tc-more { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 20px; margin-top: -8px; }
.tc-more > .tc-fine, .tc-more > .tc-saved, .tc-more > .tc-problem { font-size: 12px; }
button.tc-quiet {
  padding: 0; border: 0; border-radius: 0; background: none; color: #6b7680; cursor: pointer; font: inherit; font-size: 12px; font-weight: 500;
}
button.tc-quiet:hover:not(:disabled) { background: none; color: #0a2530; text-decoration: underline; }
button.tc-quiet:disabled { opacity: 0.55; cursor: default; }
button.tc-quiet:focus-visible, button.tc-again:focus-visible, button.tc-other:focus-visible { outline: 2px solid #0a6e7e; outline-offset: 3px; border-radius: 4px; }
.tc-suggested { display: flex; flex-direction: column; gap: 10px; margin-top: 4px; padding-top: 12px; border-top: 1px solid #ece9e4; }
.tc-overline { margin: 8px 0 0; color: #6b7680; font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; }
.tc-tool[data-state="suggested"] { border: 1px dashed #cfccc5; background: none; }
.tc-tool[data-state="suggested"]:hover { background: #fdfbf8; }
.tc-tool[data-state="suggested"] .tc-row { padding: 11px 13px; }
/* No room for the button beside the text: it goes under it. */
@media (max-width: 520px) {
  .tc-row { flex-wrap: wrap; align-items: flex-start; }
  .tc-actions { flex-wrap: wrap; justify-content: flex-start; width: 100%; padding-left: 52px; }
}
`,
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var notes = {}, signedOut = {}, status = null, checking = false;
  // The Console's toolSourceLabels and localReadiness (lib/campaign-tools-view.ts).
  var SOURCES = { "oma-managed": "OMA-managed (Local)", composio: "Composio", "external-mcp": "External MCP" };
  var READINESS = {
    unsupported: "No local connector available", unavailable: "Couldn’t verify the local app. Refresh connections or check Apps.",
    uninitialized: "Set up the apps runtime in Apps", missing: "Not installed", stopped: "Stopped",
    starting: "Starting · Refresh in a moment", unhealthy: "Unhealthy · Check the app in Apps",
    "no-url": "No reachable site URL · Check the app in Apps", replaced: "Saved installation is missing or replaced",
    "needs-setup": "Connection setup required", ready: "Ready to connect", connected: "Connected"
  };
  var STATE_LABELS = { connected: "Connected", attention: "Needs attention", missing: "Not connected", off: "Not used" };
  // The design system's tool logos (components/design-system/art.ts logos), served by Console from public/.
  var LOGOS = {
    x: "x.svg", linkedin: "linkedin.svg", youtube: "youtube.svg", github: "github.svg", discord: "discord.svg", reddit: "reddit.svg",
    ghost: "ghost.svg", wordpress: "wordpress.svg", webflow: "webflow.svg", elevenlabs: "elevenlabs.svg", listmonk: "listmonk.svg",
    umami: "umami.svg", openscreen: "openscreen.png", shlink: "shlink.png", openrouter: "openrouter.svg", whatsapp: "whatsapp.svg",
    telegram: "telegram.svg", slack: "slack.svg", cloudflare: "cloudflare.svg", tiktok: "tiktok.svg", instagram: "instagram.svg"
  };

  function campaignId() { return str((O.view.input || {}).id); }
  function icon(nodes, size, width, cls) {
    return O.svg("svg", { class: cls, width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
      nodes.map(function (n) { return O.svg(n[0], n[1]); }));
  }
  // lucide-react Info and Wallet.
  function infoIcon() { return icon([["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "M12 16v-4" }], ["path", { d: "M12 8h.01" }]], 14, 2); }
  function walletIcon() {
    return icon([["path", { d: "M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" }],
      ["path", { d: "M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" }]], 16, 2.2, "tc-wallet-icon");
  }
  function webUrl(value) {
    try {
      var url = new URL(str(value));
      return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && !url.search && !url.hash ? url : null;
    } catch (e) { return null; }
  }
  function sameBinding(a, b) {
    if (!O.isObject(a) || !O.isObject(b) || a.source !== b.source) return false;
    return Object.keys(a).concat(Object.keys(b)).every(function (key) { return a[key] === b[key]; });
  }

  // The same test as Console's toolConnected: a saved source that works now. Until the campaign's own plan is written
  // nothing can be saved on it, so there a signed-in account counts.
  function connected(row, data) {
    if (data.early) return signedInTo(row, data);
    var binding = row.binding;
    if (!O.isObject(binding)) return false;
    if (binding.source === "oma-managed") {
      return list(row.deployments).some(function (d) {
        return d.instance_id === binding.instance_id && d.app_id === binding.app_id && d.deployment_id === binding.deployment_id && d.state === "running" && Boolean(d.url);
      }) && (!row.local_status || ["ready", "running", "connected"].indexOf(row.local_status) >= 0);
    }
    if (binding.source === "composio") {
      var connections = O.isObject(data.connections) ? data.connections : {};
      return Boolean(row.composio && data.configured && !row.account_missing && (connections[row.composio] === true || row.composio_instant));
    }
    if (binding.source === "external-mcp") return list(row.external_endpoints).some(function (e) { return e.id === binding.endpoint_id; });
    return false;
  }
  // Console's toolState.
  function toolState(row, data) {
    if (connected(row, data)) return "connected";
    return O.isObject(row.binding) ? "attention" : row.explicit ? "off" : "missing";
  }
  function signedInTo(row, data) { return Boolean(row.composio && O.isObject(data.connections) && data.connections[row.composio] === true); }
  // Console's localAppPreview, reduced to the state and the site address.
  function localPreview(row) {
    var reported = row.local_status;
    var saved = O.isObject(row.binding) && row.binding.source === "oma-managed" ? row.binding : null;
    var wasReplaced = Boolean(saved && reported === "replaced");
    var deployments = list(row.deployments), app = deployments[0];
    if (!row.local || reported === "unsupported") return { state: "unsupported" };
    if (deployments.length > 1 || (app && app.app_id !== row.id) || reported === "unavailable") return { state: "unavailable" };
    if (reported === "uninitialized") return { state: "uninitialized" };
    if (!app) {
      var missing = reported === "missing" || reported === "not-installed";
      return { state: wasReplaced ? "replaced" : missing ? "missing" : "unavailable" };
    }
    var same = Boolean(saved) && saved.instance_id === app.instance_id && saved.app_id === app.app_id && saved.deployment_id === app.deployment_id;
    var replaced = wasReplaced || Boolean(saved && !same);
    var url = webUrl(app.url);
    var preview = function (state) { return { state: state, url: url }; };
    if (["stopped", "starting", "unhealthy", "unavailable"].indexOf(app.state) >= 0) return preview(app.state);
    if (app.state === "needs-setup") return preview("needs-setup");
    if (app.state !== "running") return preview("unavailable");
    if (reported === "missing" || reported === "not-installed" || (wasReplaced && same)) return preview("unavailable");
    if (reported === "stopped" || reported === "starting" || reported === "unhealthy") return preview(reported);
    if (!url) return preview("no-url");
    if (!replaced && same && (reported === "connected" || reported === "ready")) return preview("connected");
    return preview(!replaced && same && reported === "needs-setup" ? "needs-setup" : "ready");
  }
  function appsLink(row, intent) {
    return "/apps?app=" + encodeURIComponent(str(row.id)) + "&intent=" + intent + "&campaign=" + encodeURIComponent(campaignId());
  }
  // Console's toolStep: what to tell the person and what Connect does (open a page, sign in, save, or check again).
  function toolStep(row, data) {
    var name = str(row.name) || str(row.id);
    var binding = O.isObject(row.binding) ? row.binding : null;
    if (!(binding && binding.source === "oma-managed") && row.composio) {
      if (data.hostKeys && !data.configured) return { note: name + " can't be connected yet: your hosting service hasn't turned on app sign-ins.", check: true };
      if (!data.configured) return { note: "Add your Composio key in Settings to connect " + name + ".", href: "/settings#composio-url" };
      var signedIn = signedInTo(row, data) && !row.account_missing;
      if (signedIn || (row.composio_instant && !row.account_missing)) {
        return { note: signedIn ? "Your " + name + " account is signed in. Use it for this campaign."
          : data.hostKeys ? name + " needs no account."
            : name + " runs on Composio Instant: no account needed, each call is paid from your Composio wallet.", save: true };
      }
      if (row.connectable === false) {
        if (data.hostKeys) return { note: name + " can't be connected here yet. Remove it to run this campaign without it." };
        // Console links Composio's own guide here; widgets carry no outside addresses, so Connect opens the Setup tab.
        return { note: "Composio has no one-click sign-in for " + name + ". Add your own " + name + " credentials as a custom auth config in Composio, or remove " + name + " from this campaign.",
          setup: true };
      }
      if (row.account_missing) return { note: "The " + name + " account this campaign uses isn't signed in any more. Sign in again.", composio: true };
      return { note: "Composio opens the " + name + " sign-in. Sign in to the account OMA should use, then come back here.", composio: true };
    }
    var local = localPreview(row);
    if (local.state === "ready") return { note: name + " is running on your server. Use it for this campaign.", save: true };
    if (local.state === "missing") return { note: "We set up " + name + " on your own server.", href: appsLink(row, "install") };
    if (local.state === "stopped") return { note: "Your " + name + " is stopped. Start it, then come back here.", href: appsLink(row, "start") };
    if (local.state === "starting") return { note: name + " is starting. Check again in a moment.", check: true };
    return { note: READINESS[local.state] + ".", href: "/apps" };
  }
  // Console's toolAccounts: Instagram, Threads and X accounts go by their @handle.
  function accountName(row, account) {
    var name = str(account.name);
    return ["instagram", "threads", "x"].indexOf(row.id) >= 0 && /^[\\w.]+$/.test(name) ? "@" + name : name;
  }
  // Console's toolVia: how a connected tool is connected, in a few words.
  function toolVia(row, data) {
    var binding = O.isObject(row.binding) ? row.binding : {};
    if (binding.source === "oma-managed") {
      var url = webUrl(localPreview(row).url);
      return url ? "Runs on your server · " + url.host + url.pathname.replace(/\\/$/, "") : "Runs on your server";
    }
    if (binding.source === "external-mcp") {
      var endpoint = list(row.external_endpoints).filter(function (e) { return e.id === binding.endpoint_id; })[0];
      return "Connected through " + (endpoint ? str(endpoint.name) : "an External MCP");
    }
    if (!row.composio_instant || signedInTo(row, data)) {
      var accounts = list(row.accounts);
      var account = binding.account ? accounts.filter(function (a) { return a.id === binding.account; })[0] : accounts.length === 1 ? accounts[0] : null;
      if (account && account.name) return accountName(row, account) + " · through Composio";
      return !account && accounts.length > 1 ? accounts.length + " accounts signed in · the agents pick one" : "Connected through Composio";
    }
    return data.hostKeys ? "No account needed" : "Runs on Composio Instant · paid from your Composio wallet";
  }
  function runsOnInstant(row, data) { return Boolean(row.composio_instant && row.composio && data.configured && !signedInTo(row, data)); }
  function usedIn(places) {
    var campaigns = list(places).filter(function (p) { return p !== "OMA"; });
    var parts = [campaigns.length ? "in " + joinNames(campaigns) : "", list(places).indexOf("OMA") >= 0 ? "by OMA" : ""];
    return "used " + parts.filter(Boolean).join(" and ");
  }
  function joinNames(names) {
    names = list(names).map(str);
    try { return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(names); } catch (e) { return names.join(", "); }
  }
  // Console's reuseChoices: a working connection another campaign or OMA has for this tool.
  function reuseChoices(data, row) {
    var tool = list(data.elsewhere).filter(function (t) { return t && t.id === row.id; })[0];
    if (!tool) return [];
    return list(tool.connections).filter(function (c) { return c && c.working === true && !sameBinding(c.binding, row.binding); })
      .map(function (c) {
        var account = str(c.account);
        return { button: "Use " + (account || "that " + str(tool.name)),
          note: str(tool.name) + (account ? " · " + account : "") + " is connected and " + usedIn(c.used_in) + "." };
      });
  }
  function setupLink() { return O.consoleLink("/campaigns/" + encodeURIComponent(campaignId()) + "?view=tools"); }

  function checkAgain() {
    status = { text: "Checking with Composio…", tone: "muted" };
    checking = true;
    O.render();
    O.hold("check", O.callTool("refresh_campaign_tools", { id: campaignId(), fresh: true }).then(function (answer) {
      checking = false;
      signedOut = {};
      status = { text: "Checked just now.", tone: "ok" };
      O.show(answer.result);
    }, function (error) { checking = false; status = { text: error.message, tone: "error" }; O.render(); }));
  }
  function signIn(row) {
    var key = str(row.id);
    notes[key] = { text: "Getting a sign-in link…", tone: "muted" };
    O.render();
    O.hold("sign-in/" + key, O.callTool("request_composio_sign_in", { id: campaignId(), integrationId: row.id }).then(function (answer) {
      var url = answer.data && str(answer.data.url);
      if (!url) throw new Error("OMA got no sign-in link from Composio.");
      signedOut[key] = true;
      notes[key] = { text: "Sign in in the page that opened (the link works for about 10 minutes), then select Check again.", tone: "ok" };
      O.render();
      return O.openLink(url);
    }).catch(function (error) {
      var signedIn = /signedIn"?:\\s*true/.test(error.message);
      if (signedIn) signedOut[key] = true;
      notes[key] = { text: signedIn ? "This tool is already signed in. Select Check again." : error.message, tone: signedIn ? "ok" : "error" };
      O.render();
    }));
  }

  function logo(row) {
    // As Console's ToolLogo: the design system's logo, else the tool's first letter (also when Console's address is unknown).
    var file = Object.prototype.hasOwnProperty.call(LOGOS, str(row.id)) ? LOGOS[str(row.id)] : "";
    var src = file ? O.consoleLink("/design-system/logos/" + file) : "";
    var letter = h("span", { class: "tc-letter", "aria-hidden": "true", text: (str(row.name).trim() || str(row.id)).slice(0, 1) });
    if (src) {
      var img = h("img", { src: src, alt: "", referrerpolicy: "no-referrer" });
      img.addEventListener("error", function () { if (img.parentNode) img.parentNode.replaceChild(letter, img); });
      return h("span", { class: "tc-logo" }, img);
    }
    return h("span", { class: "tc-logo" }, letter);
  }
  function statusPill(state, label) {
    return h("span", { class: "tc-status", "data-state": state }, [h("i", { "aria-hidden": "true" }), label]);
  }
  /** The row's button: it starts work (a function) or opens a page (a link). */
  function go(label, action, busy, title) {
    var works = typeof action === "function";
    return h("button", { type: "button", class: "tc-go" + (works ? " oma-write" : ""), busy: busy, title: title, text: label,
      onClick: works ? action : null, opens: works ? null : action });
  }
  function walletNote(name) {
    return h("div", { class: "tc-wallet", role: "note" }, [walletIcon(), h("p", {}, [
      h("strong", { text: "Paid from your Composio wallet." }),
      " " + name + " does nothing until Instant is on for your Composio project and the wallet has credits. Each call is charged; calls stop when the credits run out."
    ])]);
  }

  function row(item, data) {
    var key = str(item.id), name = str(item.name) || key;
    var state = toolState(item, data);
    var step = state === "attention" || state === "missing" ? toolStep(item, data) : null;
    var choices = step ? reuseChoices(data, item) : [];
    var binding = O.isObject(item.binding) ? item.binding : null;
    var endpointGone = binding && binding.source === "external-mcp"
      && !list(item.external_endpoints).some(function (e) { return e.id === binding.endpoint_id; });
    var detail = state === "off" ? "Set to no connection."
      : choices.length ? choices[0].note
        : step ? (endpointGone ? "Saved External MCP is no longer approved." : step.note)
          : toolVia(item, data);
    var setup = setupLink();
    var label = state === "attention" ? "Reconnect" : "Connect";
    var action = null;
    if (step && !choices.length) {
      if (step.composio) action = go(label, function () { signIn(item); }, "sign-in/" + key, "Sign in with " + name);
      else if (step.check) action = go(label, checkAgain, "check", "Check again");
      else if (step.setup && setup) action = go(label, setup, setup + "#" + key, "Add your own credentials");
      else if (step.href && O.consoleLink(step.href)) action = go(label, O.consoleLink(step.href), O.consoleLink(step.href) + "#" + key);
      else if (step.save && setup) action = go(label, setup, setup + "#" + key, "Use " + name);
    }
    // A connection used elsewhere is reused on the campaign's Setup tab in Console.
    var reuse = setup ? choices.map(function (choice, index) { return go(choice.button, setup, setup + "#" + key + "-" + index, choice.button); }) : [];
    // "Connect another account": the row's own sign-in beside the reuse choices.
    var another = choices.length && step && step.composio
      ? h("button", { type: "button", class: "tc-other oma-write", busy: "sign-in/" + key, title: "Sign in with " + name, text: "Connect another account",
        onClick: function () { signIn(item); } }) : null;
    // Console's choosesAccount: with several accounts signed in, the owner switches on the campaign's Setup tab.
    var change = setup && binding && binding.source === "composio" && list(item.accounts).length > (item.account_missing ? 0 : 1)
      ? h("button", { type: "button", class: "tc-other", busy: setup + "#" + key + "-account", title: "Choose the " + name + " account on the Setup tab",
        text: "Switch account", opens: setup }) : null;
    var note = notes[key];
    return h("li", { class: "tc-tool", "data-state": state }, [
      h("div", { class: "tc-row" }, [
        logo(item),
        h("span", { class: "tc-text" }, [
          h("span", { class: "tc-name" }, [h("strong", { text: name }), statusPill(state, STATE_LABELS[state])]),
          h("span", {}, [detail, another ? " " : "", another, change ? " " : "", change])
        ]),
        action || reuse.length ? h("span", { class: "tc-actions" }, [reuse, action]) : null
      ]),
      signedOut[key] && step && step.composio
        ? h("button", { type: "button", class: "tc-again oma-write", busy: "check", disabled: checking, text: "I’ve signed in · Check again",
          onClick: checkAgain }) : null,
      !data.hostKeys && runsOnInstant(item, data) && (!binding || binding.source === "composio") ? walletNote(name) : null,
      note ? h("p", { class: note.tone === "error" ? "tc-problem" : "tc-fine", role: note.tone === "error" ? "alert" : "status", text: note.text }) : null
    ]);
  }
  function elsewhereRow(tool) {
    var connections = list(tool.connections);
    return h("li", { class: "tc-tool", "data-state": "suggested" }, [h("div", { class: "tc-row" }, [
      logo(tool),
      h("span", { class: "tc-text" }, [
        h("span", { class: "tc-name" }, [h("strong", { text: str(tool.name) || str(tool.id) })]),
        h("span", { text: connections.map(function (c) {
          var account = str(c.account) || SOURCES[c.binding && c.binding.source] || "A connection";
          return account + " · " + usedIn(c.used_in) + (c.working === false ? " · not working" : "");
        }).join("; ") })
      ])
    ])]);
  }

  O.start("tool-connections", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var rows = list(data.integrations);
    var shown = {};
    rows.forEach(function (item) {
      var state = toolState(item, data);
      if ((state === "attention" || state === "missing") && reuseChoices(data, item).length) shown[item.id] = true;
    });
    var elsewhere = list(data.elsewhere).filter(function (tool) { return tool && list(tool.connections).length && !shown[tool.id]; });
    var waiting = rows.some(function (item) { return item.applied === false; });
    return h("section", { class: "tc-card", "aria-labelledby": "tc-title" }, [
      h("div", { class: "tc-head" }, [
        h("h2", { id: "tc-title", text: "Connections" }),
        rows.length ? h("span", { text: "This campaign uses " + joinNames(rows.map(function (r) { return str(r.name) || str(r.id); })) + "." }) : null
      ]),
      data.configured === false ? h("p", { class: "tc-problem", role: "alert", text: data.hostKeys
        ? "Your hosting service hasn't turned on app sign-ins yet." : "Composio isn't set up for OMA yet. Add its key in Console settings." }) : null,
      rows.length ? h("ul", { class: "tc-list" }, rows.map(function (item) { return row(item, data); }))
        : h("p", { class: "tc-empty", text: "This campaign doesn’t use any tools yet." }),
      waiting ? h("p", { class: "tc-fine", text: "Some tool changes haven’t reached the agents yet." }) : null,
      rows.some(function (item) { return O.isObject(item.binding) && item.binding.source === "composio"; })
        ? h("p", { class: "tc-note" }, [infoIcon(), "Composio uses a shared router, so it can reach apps beyond the ones listed here."]) : null,
      campaignId() || status ? h("div", { class: "tc-more" }, [
        campaignId() ? h("button", { type: "button", class: "tc-quiet oma-write", busy: "check", disabled: checking, text: checking ? "Checking…" : "Check again",
          onClick: checkAgain }) : null,
        status ? h("span", { class: status.tone === "error" ? "tc-problem" : status.tone === "ok" ? "tc-saved" : "tc-fine",
          role: status.tone === "error" ? "alert" : "status", text: status.text }) : null
      ]) : null,
      elsewhere.length ? h("div", { class: "tc-suggested" }, [
        h("h3", { class: "tc-overline", text: "Connections you can reuse" }),
        h("ul", { class: "tc-list" }, elsewhere.map(elsewhereRow))
      ]) : null
    ]);
  });
})();
`,
};
