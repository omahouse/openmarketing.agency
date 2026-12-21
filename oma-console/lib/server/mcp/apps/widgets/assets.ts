/**
 * Asset gallery: `list_asset_library`. Opening an asset gets a fresh signed link with `get_asset_preview_link` and asks
 * the host to open it. Pictures load from the Console's own address only when OMA knows it (OMA_APP_URL); the
 * resource's CSP then names that origin and nothing else.
 */

import type { WidgetSource } from "./types";

export const assetsWidget: WidgetSource = {
  title: "OMA asset library",
  description: "Pages, images, videos and documents OMA's agents made, with links to open each one.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var notes = {}, status = null;

  function open(asset, button) {
    var key = str(asset.campaign) + "/" + str(asset.name);
    button.disabled = true;
    notes[key] = { text: "Getting a link…", tone: "muted" };
    O.render();
    O.callTool("get_asset_preview_link", { campaign: asset.campaign, name: asset.name }).then(function (answer) {
      var data = answer.data || {};
      var url = str(data.url) || O.consoleLink(data.src);
      if (!url) {
        notes[key] = { text: "OMA doesn't know its public address (OMA_APP_URL), so it can't make a full link. Open it in Console.", tone: "error" };
        O.render();
        return;
      }
      notes[key] = null;
      O.render();
      return O.openLink(url).catch(function (error) { notes[key] = { text: error.message, tone: "error" }; O.render(); });
    }, function (error) {
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    });
  }
  function filter(campaign) {
    status = { text: "Loading…", tone: "muted" };
    O.render();
    O.callTool("list_asset_library", campaign ? { campaign: campaign } : {}).then(function (answer) {
      status = null;
      O.view.input = campaign ? { campaign: campaign } : {};
      O.show(answer.result);
    }, function (error) { status = { text: error.message, tone: "error" }; O.render(); });
  }
  function thumb(asset) {
    var picture = O.consoleLink(asset.image);
    if (picture) return h("img", { class: "thumb", src: picture, alt: str(asset.title), loading: "lazy" });
    return h("div", { class: "thumb", text: O.words(asset.type) || "Asset" });
  }
  function card(asset) {
    var key = str(asset.campaign) + "/" + str(asset.name);
    var button;
    return h("div", { class: "card" }, [
      thumb(asset),
      h("strong", { text: str(asset.title) || str(asset.name) }),
      h("div", { class: "row" }, [O.badge(str(asset.kind) || O.words(asset.type)), asset.status ? O.statusBadge(asset.status) : null,
        O.num(asset.versions) > 1 ? O.badge("v" + asset.version + " of " + asset.versions) : null]),
      h("div", { class: "muted small", text: [str(asset.campaignName), str(asset.seriesTitle), O.dateTime(asset.createdAt)].filter(Boolean).join(" · ") }),
      h("div", {}, button = h("button", { text: "Open", onClick: function () { open(asset, button); } })),
      notes[key] ? h("div", { class: "status " + notes[key].tone, text: notes[key].text }) : null
    ]);
  }

  O.start("assets", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var assets = list(data.assets);
    var campaigns = list(data.campaigns);
    var chosen = str((view.input || {}).campaign);
    return [
      h("div", { class: "row spread" }, [h("h1", { text: "Assets" }), campaigns.length > 1 || chosen ? h("select", { onChange: function (event) { filter(event.target.value); } },
        [h("option", { value: "", text: "Every campaign", selected: !chosen })].concat(campaigns.map(function (campaign) {
          return h("option", { value: str(campaign.id), text: str(campaign.name) || str(campaign.id), selected: chosen === str(campaign.id) });
        }))) : null]),
      status ? h("div", { class: "status " + status.tone, text: status.text }) : null,
      data.error ? h("div", { class: "notice tone-danger", text: str(data.error) }) : null,
      assets.length ? h("div", { class: "grid" }, assets.map(card)) : h("p", { class: "muted", text: "No assets yet." })
    ];
  });
})();
`,
};
