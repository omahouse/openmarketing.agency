/**
 * Asset gallery: `list_asset_library`, drawn like a campaign's Assets tab in Console (components/campaign-assets.tsx
 * and the card pictures of previews/asset-parts.tsx): the types with their counts, then a grid of cards, each the
 * asset as it will look, its type, its status and its day. Opening an asset gets a fresh signed link with
 * `get_asset_preview_link` and asks the host to open it. Pictures load from the Console's own address only when OMA
 * knows it (OMA_APP_URL); the resource's CSP then names that origin and nothing else. Pages can't be framed here, so
 * a page, email or doc shows Console's own drawn stand-in on its sheet.
 */

import type { WidgetSource } from "./types";

export const assetsWidget: WidgetSource = {
  title: "OMA asset library",
  description: "Pages, images, videos and documents OMA's agents made, with links to open each one.",
  css: `
.cas {
  --cas-on-a: #f4ede2; --cas-on-b: #e8dcc8; --cas-on-edge: #c9b48f59;
  display: flex; flex-direction: column; gap: 16px; color: #14232e; font-family: Figtree, system-ui, sans-serif;
}
.cas[data-tint="lemon"] { --cas-on-a: #faedb8; --cas-on-b: #f5db8c; --cas-on-edge: #e2bb4f59; }
.cas[data-tint="peach"] { --cas-on-a: #fde6d6; --cas-on-b: #f9cdb0; --cas-on-edge: #e0946659; }
.cas[data-tint="sky"] { --cas-on-a: #e2effb; --cas-on-b: #c6ddf4; --cas-on-edge: #6f9fd459; }
.cas[data-tint="mint"] { --cas-on-a: #def4e6; --cas-on-b: #c0e6cd; --cas-on-edge: #6fb98a59; }
.cas[data-tint="lilac"] { --cas-on-a: #ede6fb; --cas-on-b: #d8ccf5; --cas-on-edge: #9a86d659; }
.cas[data-tint="coral"] { --cas-on-a: #fde2dc; --cas-on-b: #f8c4b8; --cas-on-edge: #de826d59; }
.cas[data-tint="pink"] { --cas-on-a: #fbe3ef; --cas-on-b: #f5c8de; --cas-on-edge: #d97fa859; }
.cas-top { display: flex; align-items: flex-start; gap: 16px; }
.cas-head { display: flex; flex: 1; flex-direction: column; gap: 4px; min-width: 0; }
.cas-head h2 { margin: 0; color: #14232e; font-size: 16px; font-weight: 600; line-height: 21px; }
.cas-head p { margin: 0; color: #6b7680; font-size: 13.5px; line-height: 19px; }
.cas .cas-link {
  display: inline; padding: 0; border: 0; border-radius: 0; background: none; color: #1f6f8b; font: inherit; cursor: pointer;
}
.cas .cas-link:hover:not(:disabled) { background: none; text-decoration: underline; }
.al-select { position: relative; display: inline-flex; flex: none; align-items: center; margin-left: auto; }
.cas .al-select select {
  height: 40px; max-width: 220px; padding: 0 38px 0 14px; border: 0; border-radius: 13px; -webkit-appearance: none; appearance: none;
  background: #fff; color: #0a2530; font: inherit; font-size: 14px; font-weight: 600; text-overflow: ellipsis; cursor: pointer;
  box-shadow: inset 0 -2px 0 rgba(10, 37, 48, 0.05), 0 3px 8px -4px rgba(10, 37, 48, 0.4), 0 0 0 1px rgba(10, 37, 48, 0.07);
}
.cas .al-select select:focus-visible { outline: 2px solid #0a6e7e; outline-offset: 2px; }
.al-select svg { position: absolute; right: 12px; color: #56656b; pointer-events: none; }
.cmp-problem { margin: 0; color: #a33a1a; font-size: 14px; font-weight: 700; }
.cas-library { display: flex; min-height: 420px; border: 1px solid #ece9e4; border-radius: 12px; background: #fff; }
.cas-types { display: flex; flex: none; flex-direction: column; gap: 2px; width: 166px; padding: 16px 12px 16px 20px; border-right: 1px solid #ece9e4; }
.cas .cas-type-item {
  height: 40px; padding: 0 14px; border: 0; border-radius: 10px; background: none; color: #6b7680; font: inherit;
  font-size: 13.5px; font-weight: 400; line-height: 19px; text-align: left; cursor: pointer;
}
.cas .cas-type-item:hover:not(:disabled) { background: #f7f5f1; color: #14232e; }
.cas .cas-type-item[aria-pressed="true"], .cas .cas-type-item[aria-pressed="true"]:hover:not(:disabled) {
  background: linear-gradient(180deg, var(--cas-on-a), var(--cas-on-b)); box-shadow: inset 0 -2px 0 var(--cas-on-edge); color: #14232e;
}
.cas .cas-type-item:focus-visible { outline: 2px solid #0a6e7e; outline-offset: 2px; }
.cas-pane { display: flex; flex: 1; flex-direction: column; gap: 16px; min-width: 0; padding: 20px 20px 20px 28px; }
.cas-pane-head h3 { margin: 0; color: #14232e; font-size: 13.5px; font-weight: 600; line-height: 19px; }
.cas-pane-head p { margin: 2px 0 0; color: #6b7680; font-size: 12.5px; line-height: 16px; }
.cas-pane > .status { margin: -8px 0 0; font-size: 12.5px; }
.cas-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; margin: 0; padding: 0; list-style: none; }
.cas-grid > li { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cas .cas-card {
  display: flex; flex: none; flex-direction: column; width: 100%; padding: 0; overflow: hidden; border: 1px solid #ece9e4;
  border-radius: 14px; background: #fff; color: inherit; font: inherit; text-align: left; text-decoration: none; cursor: pointer;
  transition: translate 0.2s ease, box-shadow 0.2s ease;
  box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a, inset 0 -3px 6px #8c85780f, inset 0 2px 3px #ffffffe6;
}
.cas .cas-card:hover:not(:disabled) { translate: 0 -2px; background: #fff; box-shadow: 0 20px 40px -14px #1f4d7326, 0 8px 20px -6px #1b1b2214, 0 1px 2px #1b1b220a; }
.cas .cas-card:focus-visible { outline: 2px solid #0a6e7e; outline-offset: 3px; }
.cas .cas-card:disabled { opacity: 1; cursor: progress; }
.cas-pic { position: relative; display: block; flex: none; width: 100%; height: 168px; overflow: hidden; background: #f7f5f1; }
.cas-type {
  position: absolute; top: 10px; left: 10px; padding: 3px 7px; border-radius: 999px; background: #ffffffe6; color: #14232e;
  font-size: 12px; line-height: 16px; box-shadow: 0 0 0 1px #14232e14;
}
.cas-body { display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 10px 12px 12px; }
.cas-body strong { overflow: hidden; color: #14232e; font-size: 13.5px; font-weight: 600; line-height: 19px; text-overflow: ellipsis; white-space: nowrap; }
.cas-row { display: flex; align-items: center; gap: 8px; min-height: 20px; }
.cas-status { padding: 2px 6px; border-radius: 6px; background: #f4f2ee; color: #5c6670; font-size: 11.5px; font-weight: 500; line-height: 16px; white-space: nowrap; }
.cas-status[data-tone="done"] { background: #e3f2e7; color: #2d6e41; }
.cas-status[data-tone="wait"] { background: #fbf3e1; color: #855b06; }
.cas-status[data-tone="sch"] { background: #e8f0fb; color: #2a55c7; }
.cas-date { margin-left: auto; color: #6b7680; font-size: 12px; line-height: 16px; white-space: nowrap; }
.cas-note { padding: 0 4px; font-size: 12px; line-height: 16px; }

/* The card pictures (previews.css), with the Assets tab's warm paper behind sheets, pages and scripts. */
.al-th { position: absolute; inset: 0; display: flex; box-sizing: border-box; }
.al-stand-in { display: flex; flex-direction: column; gap: 8px; padding: 14px; }
.al-stand-in b {
  display: -webkit-box; overflow: hidden; color: #14232e; font-family: inherit; font-size: 11px; font-weight: 600;
  line-height: 14px; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.al-ln { display: block; width: 100%; height: 5px; border-radius: 3px; background: #e7e2da; }
.al-ln:nth-of-type(2) { width: 82%; }
.al-ln[data-short] { width: 64%; }
.al-th-email { justify-content: center; padding-top: 42px; background: #f7f5f1; }
.al-sheet {
  position: relative; width: 84%; overflow: hidden; border-radius: 8px; background: #fff;
  box-shadow: 0 6px 16px -8px #1b1b2233, 0 0 0 1px #ece9e4;
}
.al-th-doc { align-items: center; justify-content: center; padding: 26px 0 0; background: #f7f5f1; }
.al-th-doc .al-paper { width: min(62%, 160px); height: 104px; }
.al-th-doc[data-script] { flex-direction: column; gap: 8px; background: #f7f5f1; }
.al-paper {
  position: relative; width: 84%; overflow: hidden; border-radius: 8px; background: #fff;
  box-shadow: 0 6px 16px -8px #1b1b2233, 0 0 0 1px #ece9e4;
}
.al-note {
  position: absolute; bottom: 10px; left: 50%; display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 9px;
  border-radius: 999px; background: rgba(255, 255, 255, 0.95); color: #56656b; font-size: 11px; font-weight: 600;
  white-space: nowrap; transform: translateX(-50%); box-shadow: 0 2px 6px -2px rgba(10, 37, 48, 0.35);
}
.al-th-page { display: block; padding: 42px 18px 0; background: #f7f5f1; }
.al-win {
  display: flex; flex-direction: column; height: 100%; overflow: hidden; border-radius: 9px 9px 0 0; background: #fff;
  box-shadow: 0 10px 20px -10px rgba(10, 90, 110, 0.5);
}
.al-bar { display: flex; flex: none; align-items: center; gap: 4px; height: 20px; padding: 0 8px; background: #eef1f3; }
.al-bar i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: #c3cacd; }
.al-bar em {
  flex: 1; height: 11px; margin-left: 6px; padding: 0 6px; overflow: hidden; border-radius: 4px; background: #fff;
  color: #5f6b70; font-size: 7px; font-style: normal; line-height: 11px; white-space: nowrap;
}
.al-view { position: relative; flex: 1; }
.al-th-video { flex-direction: column; justify-content: center; padding: 0 18px; color: #fff; background: #0a2530; }
.al-th-video b { position: relative; max-width: 68%; font-size: 21px; font-weight: 600; line-height: 1; letter-spacing: -0.02em; overflow-wrap: anywhere; }
.al-th img, .al-th video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.al-play {
  position: absolute; top: 50%; right: 26px; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px;
  margin-top: -22px; border-radius: 50%; background: rgba(255, 255, 255, 0.95); color: #0a2530; box-shadow: 0 8px 16px -6px rgba(0, 0, 0, 0.6);
}
.al-th-image { align-items: flex-end; padding: 16px; color: #fff; background-color: #f7f5f1; }
.al-th-image b { position: relative; max-width: 75%; font-size: 21px; font-weight: 600; line-height: 1; letter-spacing: -0.02em; }
@media (max-width: 720px) {
  .cas-library { flex-direction: column; min-height: 0; }
  .cas-types { flex-flow: row wrap; width: auto; padding: 12px; border-right: 0; border-bottom: 1px solid #ece9e4; }
  .cas .cas-type-item { flex: none; }
  .cas-pane { padding: 16px; }
}
@media (max-width: 520px) {
  .cas-top { flex-direction: column; gap: 12px; }
  .cas .al-select, .cas .al-select select { width: 100%; max-width: none; }
  .cas-types { padding: 10px; }
  .cas .cas-type-item { height: 34px; padding: 0 10px; }
  .cas-pane { padding: 12px; }
}
@media (prefers-reduced-motion: reduce) { .cas .cas-card { transition: none; } .cas .cas-card:hover:not(:disabled) { translate: none; } }
`,
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list, svg = O.svg;
  var notes = {}, status = null, open = "all", opening = {};
  var TYPES = ["email", "video", "image", "page", "doc", "template"];
  var TYPE_LABELS = { email: "Email", video: "Video", image: "Image", page: "Page", doc: "Doc", template: "Template" };
  var TAB_LABELS = { email: "Emails", video: "Videos", image: "Images", page: "Pages", doc: "Docs", template: "Templates" };
  var POSTERS = ["linear-gradient(135deg, #0a2530, #2e5262)", "linear-gradient(135deg, #24175e, #6b4ee6)",
    "linear-gradient(135deg, #0a6e7e, #2e5262)", "linear-gradient(135deg, #f39a78, #e2572b)"];

  // The campaign's colour, as lib/campaign-tone.ts gives it: its kind's own, else one from its id.
  var WORDS = [
    [/\\bai\\b.*(search|answer|citation)|\\b[ag]eo\\b|citation|llm/i, "AEO"], [/technical|site health|crawl|index/i, "Tech SEO"],
    [/\\babm\\b|named account/i, "ABM"], [/\\bvs\\b|comparison pages?|alternatives to/i, "VS"], [/tutorial|\\bdocs\\b|developer/i, "Docs"],
    [/\\bpr\\b|authority|backlink|outreach|press/i, "PR"], [/social|community|founder posts/i, "Social"], [/launch|release/i, "Launch"],
    [/recruit|hiring|talent/i, "Recruit"], [/email|newsletter|nurture/i, "Email"], [/director|listing/i, "Listings"], [/discord/i, "Discord"],
    [/\\bseo\\b|search|content|commercial page/i, "SEO"], [/\\bads?\\b|paid|ppc/i, "Ads"], [/video|youtube/i, "Video"]
  ];
  var WORD_TONES = { SEO: "mint", AEO: "sky", Social: "lemon", ABM: "peach", Docs: "lilac", Launch: "coral", Email: "pink", VS: "beige", Listings: "sky" };
  var SPARE = ["lilac", "coral", "pink", "beige"];
  function hash(text) {
    var value = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) { value ^= text.charCodeAt(i); value = Math.imul(value, 0x01000193) >>> 0; }
    return value;
  }
  function campaignTone(id, name) {
    var known = WORDS.filter(function (word) { return word[0].test(name); })[0];
    return (known && WORD_TONES[known[1]]) || SPARE[hash(id) % SPARE.length];
  }

  function icon(size, paths, attrs) {
    return svg("svg", Object.assign({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, attrs || {}),
      paths.map(function (d) { return svg("path", { d: d }); }));
  }
  function poster(name) {
    var sum = 0;
    str(name).split("").forEach(function (letter) { sum = (sum + letter.charCodeAt(0)) % 997; });
    return POSTERS[sum % POSTERS.length];
  }
  function seconds(value) { var time = Date.parse(str(value)); return isNaN(time) ? 0 : time; }
  function things(count) { return count === 1 ? "1 thing" : count + " things"; }
  function keyOf(asset) { return str(asset.campaign) + "/" + str(asset.name); }
  // A day, such as "Dec 19", in the reader's time zone (Console's LocalDate).
  function shortDay(date) {
    var context = O.view.context || {};
    try { return new Intl.DateTimeFormat(context.locale || undefined, { month: "short", day: "numeric", timeZone: context.timeZone || undefined }).format(date); }
    catch (e) { return date.toDateString(); }
  }

  function openAsset(asset) {
    var key = keyOf(asset);
    opening[key] = true;
    notes[key] = { text: "Getting a link…", tone: "muted" };
    O.render();
    O.hold("asset/" + key, O.callTool("get_asset_preview_link", { campaign: asset.campaign, name: asset.name }).then(function (answer) {
      var data = answer.data || {};
      var url = str(data.url) || O.consoleLink(data.src);
      opening[key] = false;
      if (!url) {
        notes[key] = { text: "OMA doesn't know its public address (OMA_APP_URL), so it can't make a full link. Open it in Console.", tone: "error" };
        O.render();
        return;
      }
      notes[key] = null;
      O.render();
      return O.openLink(url).catch(function (error) { notes[key] = { text: error.message, tone: "error" }; O.render(); });
    }, function (error) {
      opening[key] = false;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    }));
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

  // The card's picture, as AssetThumb draws it: the picture, or the asset on a sheet, a paper or a browser window.
  function standIn(title) {
    return h("span", { class: "al-stand-in" }, [h("b", { text: title }), h("i", { class: "al-ln" }), h("i", { class: "al-ln" }),
      h("i", { class: "al-ln", "data-short": "" })]);
  }
  function thumb(asset) {
    var type = str(asset.type), title = str(asset.title) || str(asset.name);
    var picture = O.consoleLink(asset.image), video = O.consoleLink(asset.video);
    if (type === "image") {
      return h("span", { class: "al-th al-th-image", style: picture ? null : "background: " + poster(asset.name) },
        picture ? h("img", { src: picture, alt: "", loading: "lazy", onError: function (event) { event.target.remove(); } }) : h("b", { text: title }));
    }
    if (type === "video" && asset.recorded) {
      return h("span", { class: "al-th al-th-video", style: picture || video ? null : "background: " + poster(asset.name) }, [
        picture ? h("img", { src: picture, alt: "", loading: "lazy", onError: function (event) { event.target.remove(); } })
          : video ? h("video", { src: video + "#t=0.5", preload: "metadata", muted: "", playsinline: "", tabindex: "-1", "aria-hidden": "true" })
          : h("b", { text: title }),
        h("span", { class: "al-play" }, icon(20, ["M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"],
          { fill: "currentColor", "stroke-width": 0 }))
      ]);
    }
    if (type === "video") {
      return h("span", { class: "al-th al-th-doc", "data-script": "" }, [
        h("span", { class: "al-paper" }, standIn(title)),
        h("span", { class: "al-note" }, [icon(14, ["M15 12h-5", "M15 8h-5", "M19 17V5a2 2 0 0 0-2-2H4",
          "M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"], { "stroke-width": 2.4 }),
          "Script ready, not recorded yet"])
      ]);
    }
    if (type === "page") {
      return h("span", { class: "al-th al-th-page" }, h("span", { class: "al-win" }, [
        h("span", { class: "al-bar" }, [h("i"), h("i"), h("i"), h("em", { text: title })]),
        h("span", { class: "al-view" }, standIn(title))
      ]));
    }
    if (type === "email" || type === "template") {
      return h("span", { class: "al-th al-th-email", "data-template": type === "template" ? "" : null }, h("span", { class: "al-sheet" }, standIn(title)));
    }
    return h("span", { class: "al-th al-th-doc" }, h("span", { class: "al-paper" }, standIn(title)));
  }

  function card(asset) {
    var key = keyOf(asset);
    var title = str(asset.title) || str(asset.name);
    var state = O.isObject(asset.status) ? asset.status : null;
    var made = O.toDate(asset.createdAt);
    return h("li", {}, [
      h("button", { type: "button", class: "cas-card", busy: "asset/" + key, title: "Open " + title, disabled: opening[key], onClick: function () { openAsset(asset); } }, [
        h("span", { class: "cas-pic", "data-type": str(asset.type) }, [thumb(asset),
          h("span", { class: "cas-type", "data-spin": "", text: str(asset.kind) || TYPE_LABELS[str(asset.type)] || O.words(asset.type) || "Asset" })]),
        h("span", { class: "cas-body" }, [
          h("strong", { text: title }),
          h("span", { class: "cas-row" }, [
            state && str(state.text) ? h("span", { class: "cas-status", "data-tone": str(state.tone), text: str(state.text) }) : null,
            made ? h("span", { class: "cas-date" }, h("time", { datetime: made.toISOString(), text: shortDay(made) })) : null
          ])
        ])
      ]),
      notes[key] ? h("div", { class: "status cas-note " + notes[key].tone, text: notes[key].text }) : null
    ]);
  }

  O.start("assets", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var assets = list(data.assets).filter(O.isObject).slice().sort(function (a, b) { return seconds(b.createdAt) - seconds(a.createdAt); });
    var campaigns = list(data.campaigns).filter(O.isObject);
    var chosen = str((view.input || {}).campaign);
    var only = chosen || (campaigns.length === 1 ? str(campaigns[0].id) : "");
    var named = campaigns.filter(function (item) { return str(item.id) === only; })[0];
    var tone = only ? campaignTone(only, str(named && named.name) || str(assets[0] && assets[0].campaignName)) : "";
    var scope = only ? " for this campaign" : " across your campaigns";
    if (open !== "all" && TYPES.indexOf(open) < 0) open = "all";
    var shown = open === "all" ? assets : assets.filter(function (asset) { return asset.type === open; });
    var brand = O.consoleLink("/brand");
    var count = function (type) { return type === "all" ? assets.length : assets.filter(function (asset) { return asset.type === type; }).length; };
    var summary = !assets.length ? "Nothing yet. What the agents make" + scope + " shows here, newest first."
      : open === "all" ? things(assets.length) + " the agents made" + scope + ", newest first."
        : shown.length ? shown.length + " " + (shown.length === 1 ? TYPE_LABELS : TAB_LABELS)[open].toLowerCase() + ", newest first." : "Nothing here yet.";

    return h("section", { class: "cas", "data-tint": tone || null, "aria-labelledby": "cas-h" }, [
      h("div", { class: "cas-top" }, [
        h("header", { class: "cas-head" }, [
          h("h2", { id: "cas-h", text: "Assets" }),
          h("p", {}, ["Everything your agents made, shown the way it will look. Your own logos and files live in ",
            brand ? h("button", { type: "button", class: "cas-link", text: "Brand", opens: brand }) : "Brand", "."])
        ]),
        campaigns.length > 1 || chosen ? h("label", { class: "al-select" }, [
          h("select", { "aria-label": "Campaign", onChange: function (event) { filter(event.target.value); } },
            [h("option", { value: "", text: "Every campaign", selected: !chosen })].concat(campaigns.map(function (campaign) {
              return h("option", { value: str(campaign.id), text: str(campaign.name) || str(campaign.id), selected: chosen === str(campaign.id) });
            }))),
          icon(16, ["m6 9 6 6 6-6"])
        ]) : null
      ]),
      data.error ? h("p", { role: "alert", class: "cmp-problem", text: str(data.error) }) : h("div", { class: "cas-library" }, [
        h("nav", { class: "cas-types", "aria-label": "Asset types" }, ["all"].concat(TYPES).map(function (type) {
          return h("button", { type: "button", class: "cas-type-item", "aria-pressed": open === type ? "true" : "false",
            text: (type === "all" ? "All" : TAB_LABELS[type]) + " (" + count(type) + ")",
            onClick: function () { open = type; O.render(); } });
        })),
        h("div", { class: "cas-pane" }, [
          h("div", { class: "cas-pane-head" }, [h("h3", { text: open === "all" ? "All assets" : TAB_LABELS[open] }), h("p", { text: summary })]),
          status ? h("div", { class: "status " + status.tone, text: status.text }) : null,
          shown.length ? h("ul", { class: "cas-grid" }, shown.map(card)) : null
        ])
      ])
    ]);
  });
})();
`,
};
