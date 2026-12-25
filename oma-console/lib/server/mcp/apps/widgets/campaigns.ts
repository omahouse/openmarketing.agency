/**
 * Campaign list: `list_campaigns`, drawn as the Console's Campaigns page (components/campaign-library.tsx and
 * app/(console)/(workspace)/campaigns/campaigns.css): the heading, the filter tabs and search, and each campaign as its
 * card in its colour. Opening a campaign reads it with `read_campaign` and shows its Overview in place, as the campaign
 * page draws it (components/campaign-overview.tsx, campaign-glance.tsx and campaigns/[id]/campaign.css).
 *
 * Pictures (agent mascots, tool logos, channel tiles, the lifebuoy) load from the Console's own public/design-system
 * files through O.consoleLink; when OMA doesn't know the Console's address they're left out (a tool shows its letter).
 */

import type { WidgetSource } from "./types";

const SCRIPT = String.raw`
  var O = window.OMA, h = O.h, str = O.str, list = O.list, s = O.svg;
  var opened = {}, loading = {}, problems = {};
  var filter = "all", query = "";

  // ---- Icons: OmaIcon glyphs (components/oma-icons.tsx) and lucide-react paths, drawn as inline SVG.
  function stroke(d, width) {
    return s("path", { d: d, stroke: "currentColor", "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" });
  }
  function glyph(width, height, view, kids, cls) {
    return s("svg", { width: width, height: height, viewBox: view, fill: "none", "aria-hidden": "true", class: cls }, kids);
  }
  function campaignsIcon() {
    return glyph(22, 22, "0 0 22 22", [
      stroke("M13.6829 2.66889L7.58451 5.59626C7.11517 5.82155 6.61368 5.87799 6.10247 5.76347C5.7679 5.68852 5.6006 5.65105 5.46589 5.63566C3.79309 5.44464 2.75045 6.76858 2.75045 8.29103V9.12653C2.75045 10.649 3.79309 11.9729 5.46589 11.7819C5.6006 11.7665 5.76791 11.729 6.10247 11.6541C6.61368 11.5395 7.11517 11.596 7.58451 11.8213L13.6829 14.7487C15.0827 15.4207 15.7827 15.7567 16.5631 15.4948C17.3435 15.2329 17.6114 14.6709 18.1471 13.5469C19.6182 10.4607 19.6182 6.95689 18.1471 3.87058C17.6114 2.74665 17.3435 2.18469 16.5631 1.92279C15.7827 1.6609 15.0827 1.99689 13.6829 2.66889Z", 1.375),
      stroke("M10.5042 19.04L9.13708 20.1667C6.05562 17.7227 6.43208 16.5573 6.43208 11.9167H7.47142C7.8932 14.5392 8.88809 15.7813 10.2609 16.6806C11.1065 17.2344 11.2808 18.3998 10.5042 19.04Z", 1.375),
      stroke("M6.875 11.4583V5.95833", 1.375)
    ]);
  }
  function plusIcon() { return glyph(12, 12, "0 0 12 12", [stroke("M6 11.2V0.8", 1.6), stroke("M0.8 6H11.2", 1.6)]); }
  function arrowIcon() { return glyph(14, 14, "0 0 14 14", [stroke("M2.917 7h8.166M7.583 3.5 11.083 7l-3.5 3.5", 1.5)]); }
  function searchIcon() {
    return glyph(18, 18, "0 0 18 18", [
      stroke("M13.5 8.25C13.5 11.1495 11.1495 13.5 8.25 13.5C5.35051 13.5 3 11.1495 3 8.25C3 5.35051 5.35051 3 8.25 3C11.1495 3 13.5 5.35051 13.5 8.25Z", 1.5),
      stroke("M15 15L12.375 12.375", 1.5)
    ]);
  }
  function infoIcon() {
    return glyph(15, 15, "0 0 24 24", [s("circle", { cx: 12, cy: 12, r: 10, stroke: "currentColor", "stroke-width": 2.4 }), stroke("M12 16v-4", 2.4), stroke("M12 8h.01", 2.4)]);
  }
  function checkIcon(size, width) { return glyph(size, size, "0 0 24 24", [stroke("M20 6 9 17l-5-5", width)]); }
  function chevronIcon() { return glyph(14, 14, "0 0 24 24", [stroke("m9 18 6-6-6-6", 2)]); }

  // ---- Pictures the Console hosts (public/design-system): none when OMA doesn't know the Console's address.
  function art(path, size, alt, cls) {
    var src = O.consoleLink("/design-system/" + path);
    return src ? h("img", { src: src, alt: alt || "", width: size, height: size, class: cls, title: alt || null, onError: function (event) { event.target.remove(); } }) : null;
  }
  // The design system's own tool logos (components/design-system/art.ts, logos).
  var LOGOS = { x: "svg", linkedin: "svg", youtube: "svg", github: "svg", discord: "svg", reddit: "svg", ghost: "svg", wordpress: "svg",
    webflow: "svg", elevenlabs: "svg", listmonk: "svg", umami: "svg", openscreen: "png", shlink: "png", openrouter: "svg", whatsapp: "svg",
    telegram: "svg", slack: "svg", cloudflare: "svg", tiktok: "svg", instagram: "svg" };
  function logoPath(id) {
    var key = str(id).toLowerCase();
    if (key === "twitter") key = "x";
    return LOGOS[key] ? "logos/" + key + "." + LOGOS[key] : "";
  }
  function mascot(name, size, title) { return art("agents/" + name + ".webp", size, title); }

  // ---- A campaign's word and colour (app/onboarding/campaign-look.ts, lib/campaign-tone.ts).
  var WORDS = [
    [/\bai\b.*(search|answer|citation)|\b[ag]eo\b|citation|llm/i, "AEO"],
    [/technical|site health|crawl|index/i, "Tech SEO"],
    [/\babm\b|named account/i, "ABM"],
    [/\bvs\b|comparison pages?|alternatives to/i, "VS"],
    [/tutorial|\bdocs\b|developer/i, "Docs"],
    [/\bpr\b|authority|backlink|outreach|press/i, "PR"],
    [/social|community|founder posts/i, "Social"],
    [/launch|release/i, "Launch"],
    [/recruit|hiring|talent/i, "Recruit"],
    [/email|newsletter|nurture/i, "Email"],
    [/director|listing/i, "Listings"],
    [/discord/i, "Discord"],
    [/\bseo\b|search|content|commercial page/i, "SEO"],
    [/\bads?\b|paid|ppc/i, "Ads"],
    [/video|youtube/i, "Video"]
  ];
  var WORD_TONES = { SEO: "mint", AEO: "sky", Social: "lemon", ABM: "peach", Docs: "lilac", Launch: "coral", Email: "pink", VS: "beige", Listings: "sky" };
  var KINDS = {
    SEO: "Search & content", AEO: "AI search", "Tech SEO": "Technical SEO", ABM: "Account-based", VS: "Comparison pages",
    Docs: "Docs & tutorials", PR: "PR & outreach", Social: "Social & community", Launch: "Launch", Recruit: "Recruiting",
    Email: "Email", Listings: "Directory listings", Discord: "Discord community", Ads: "Paid ads", Video: "Video"
  };
  var SPARE = ["lilac", "coral", "pink", "beige"];
  function find(text) {
    for (var i = 0; i < WORDS.length; i++) if (WORDS[i][0].test(text)) return WORDS[i][1];
    return "";
  }
  function campaignWord(name, description) {
    var known = find(name) || find(description || "");
    if (known) return known;
    var longest = name.split(/[^A-Za-z]+/).filter(function (word) { return word.length > 2; })
      .sort(function (a, b) { return b.length - a.length; })[0];
    return longest ? (longest.charAt(0).toUpperCase() + longest.slice(1).toLowerCase()).slice(0, 12) : "Plan";
  }
  function hash(text) {
    var value = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      value ^= text.charCodeAt(i);
      value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value;
  }
  function toneOf(campaign) {
    return WORD_TONES[campaignWord(str(campaign.name), str(campaign.description))] || SPARE[hash(str(campaign.id)) % SPARE.length];
  }

  // ---- Agents as mascots (components/design-system/crew.tsx).
  var AGENT_KINDS = [
    [/lead|orchestrat|coordinat|manager of/i, "blob"],
    [/research|scout|analy|insight|monitor|listen/i, "stone"],
    [/writ|copy|content|editor|blog|pitch/i, "cloud"],
    [/publish|schedul|distribut|send/i, "ball"],
    [/seo|\bsearch|\bgeo\b|technical|audit|optimi[sz]/i, "clover"],
    [/outreach|\bpr\b|partner|link|social|community|video|film|design|creative|visual|\bart\b/i, "flower"]
  ];
  var AGENT_ORDER = ["blob", "stone", "cloud", "ball", "clover", "flower", "puff"];
  function kindOf(role) {
    var parts = role.trim().split(/[\s_-]+/);
    var last = parts[parts.length - 1] || role;
    var i;
    for (i = 0; i < AGENT_KINDS.length; i++) if (AGENT_KINDS[i][0].test(last)) return AGENT_KINDS[i][1];
    for (i = 0; i < AGENT_KINDS.length; i++) if (AGENT_KINDS[i][0].test(role)) return AGENT_KINDS[i][1];
    return "";
  }
  function teamAgents(team) {
    var taken = {};
    return team.map(function (member) {
      var kind = member.lead ? "blob" : kindOf(member.role);
      var name = kind && !taken[kind] ? kind : AGENT_ORDER.filter(function (other) { return !taken[other]; })[0] || AGENT_ORDER[0];
      taken[name] = true;
      return name;
    });
  }
  function roleLabel(role) { return str(role).replace(/\b(seo|geo|pr|ai|ux|ui|cms|crm)\b/gi, function (word) { return word.toUpperCase(); }); }

  // ---- Tools and channels (components/tool-logo.tsx, lib/platform-look.ts).
  var TILES = { x: "x", twitter: "x", linkedin: "linkedin", instagram: "instagram", tiktok: "tiktok", email: "email", listmonk: "email" };
  function toolLogo(tool) {
    var name = str(tool.name) || str(tool.id);
    var path = logoPath(tool.id);
    var logo = path ? art(path, 24) : null;
    return h("span", { class: "camp-tool", title: name }, [
      logo || h("span", { class: "camp-tool-letter", "aria-hidden": "true", text: name.trim().slice(0, 1) }),
      h("span", { class: "sr-only", text: name })
    ]);
  }
  function channelTile(platform) {
    var key = str(platform).toLowerCase();
    return art("calendar/" + (TILES[key] || "web") + ".svg", 24, O.platform(platform)) ||
      h("span", { class: "camp-tool-letter", title: O.platform(platform), text: O.platform(platform).slice(0, 1) });
  }

  // ---- The card's foot: how far the board is, and who runs it.
  var KANBAN_MESSAGES = { unconfigured: "No board configured", missing: "Board not found", ambiguous: "Board name matches multiple boards", unavailable: "Status unavailable" };
  function kanbanEmpty(kanban) {
    if (!O.isObject(kanban)) return false;
    if (kanban.state !== "ready") return true;
    var counts = O.isObject(kanban.counts) ? kanban.counts : {};
    return !Object.keys(counts).some(function (key) { return counts[key] > 0; });
  }
  function taskBar(kanban, tone) {
    if (!O.isObject(kanban)) return null;
    if (kanban.state !== "ready") return h("span", { class: "camp-note", text: KANBAN_MESSAGES[kanban.state] || "Status unavailable" });
    var counts = O.isObject(kanban.counts) ? kanban.counts : {};
    function count() {
      var sum = 0;
      for (var i = 0; i < arguments.length; i++) sum += O.num(counts[arguments[i]]) || 0;
      return sum;
    }
    var named = ["done", "blocked", "running", "review"];
    var other = Object.keys(counts).filter(function (stage) { return named.indexOf(stage) < 0; });
    var parts = [
      { label: "done", value: count("done") },
      { label: "waiting on you", value: count("blocked") },
      { label: "in progress", value: count("running", "review") },
      { label: "to do", value: count.apply(null, other) }
    ].filter(function (part) { return part.value > 0; });
    if (!parts.length) return h("span", { class: "camp-note", text: "No tasks yet" });
    var total = parts.reduce(function (sum, part) { return sum + part.value; }, 0);
    return h("div", { class: "camp-bar", "data-tint": tone, role: "img",
      "aria-label": parts.map(function (part) { return part.value + " " + part.label; }).join(", ") },
      h("span", { style: "width: " + (count("done") / total * 100) + "%" }));
  }
  function managing(team) {
    if (!team.length) return "OMA is running it";
    var lead = team[0], rest = team.slice(1);
    if (!rest.length) return lead + " is running it";
    var named = rest.slice(0, 2), more = rest.length - named.length;
    return lead + " is managing " + (more ? named.join(", ") + " and " + more + " more" : named.join(" and "));
  }

  // ---- Opening a campaign in place.
  function open(id) {
    if (opened[id]) { opened[id] = null; O.render(); return; }
    loading[id] = true;
    problems[id] = null;
    O.render();
    O.hold("campaign/" + id + "#open", O.callTool("read_campaign", { id: id }).then(function (answer) {
      loading[id] = false;
      opened[id] = answer.data;
      O.render();
    }, function (error) {
      loading[id] = false;
      problems[id] = error.message;
      O.render();
    }));
  }
  function ask(campaign) {
    var id = str(campaign.id);
    O.sendMessage("Tell me how the campaign \"" + (str(campaign.name) || id) + "\" (id " + id + ") is doing and what needs me.", "ask/" + id);
  }

  function card(campaign) {
    var id = str(campaign.id), name = str(campaign.name) || id, description = str(campaign.description);
    var status = str(campaign.status) || "Unknown", running = status === "Running";
    var tone = toneOf(campaign);
    var tools = list(campaign.tools), channels = list(campaign.channels);
    var team = list(campaign.team).map(roleLabel);
    var agentCount = O.num(campaign.agentCount);
    var link = O.consoleLink("/campaigns/" + encodeURIComponent(id));
    var awaiting = O.num(campaign.awaitingApproval);
    var faces = teamAgents(team.map(function (role, index) { return { role: role, lead: index === 0 && /lead|orchestr/i.test(role) }; }));

    var openButton = h("button", { type: "button", class: "camp-go", busy: "campaign/" + id + "#open", disabled: loading[id], "aria-expanded": opened[id] ? "true" : "false",
      onClick: function () { open(id); } }, [opened[id] ? "Close" : loading[id] ? "Opening…" : "Open campaign", opened[id] || loading[id] ? null : arrowIcon()]);
    var meta = [campaign.brand && str(campaign.brand.name), campaign.mode && O.words(campaign.mode) + " mode"].filter(Boolean).join(" · ");

    return h("article", { class: "camp-card", "data-tint": tone, "data-status": running ? "running" : status.toLowerCase() }, [
      h("div", { class: "camp-band" }, [
        h("span", { class: "camp-word", "aria-hidden": "true", text: campaignWord(name, description) }),
        h("span", { class: "sr-only", text: status })
      ]),
      h("div", { class: "camp-body" }, [
        h("div", { class: "camp-copy" }, [
          h("h3", {}, h("button", { type: "button", class: "camp-name", busy: "campaign/" + id + "#name", text: name, onClick: function () { open(id); } })),
          description ? h("p", { class: "camp-description", text: description }) : null,
          campaign.notice ? h("p", { class: "camp-notice" }, [infoIcon(), str(campaign.notice)]) : null,
          campaign.blocked ? h("p", { class: "camp-notice", "data-bad": "" }, [infoIcon(), "A tool’s saved connection is invalid. Check the campaign’s tools."]) : null,
          h("div", { class: "camp-groups" }, [
            h("div", { class: "camp-group" }, [
              h("span", { class: "camp-label", text: "TOOLS" }),
              h("span", { class: "camp-channels" }, !tools.length && !channels.length
                ? [0, 1, 2].map(function () { return h("span", { class: "camp-slot", "aria-hidden": "true" }); }).concat([h("span", { class: "sr-only", text: "No tools yet" })])
                : tools.map(toolLogo).concat(channels.map(channelTile)))
            ]),
            h("div", { class: "camp-group" }, [
              h("span", { class: "camp-label", text: "AGENTS" }),
              team.length
                ? h("span", { class: "camp-team" }, [
                  h("span", { class: "camp-mascots", role: "img", "aria-label": team.join(", ") }, faces.map(function (face, index) {
                    return mascot(face, 26, team[index]);
                  })),
                  h("span", { class: "sr-only", text: team.length + (team.length === 1 ? " agent" : " agents") })
                ])
                : h("span", { class: "camp-crew", text: agentCount ? agentCount + (agentCount === 1 ? " agent" : " agents") : "No agents yet" })
            ])
          ])
        ]),
        h("div", { class: "camp-foot" }, [
          running ? taskBar(campaign.kanban, tone) : null,
          running
            ? h("div", { class: "camp-foot-line" }, [h("span", { text: managing(team) }), openButton])
            : h("div", { class: "camp-foot-line" }, [openButton, h("span", { class: "camp-foot-end" }, [
              kanbanEmpty(campaign.kanban) ? taskBar(campaign.kanban, tone) : null,
              h("span", { class: "cmp-status", text: status })
            ])]),
          h("div", { class: "camp-foot-line camp-more" }, [
            h("span", { class: "camp-meta" }, [
              meta ? h("span", { text: meta }) : null,
              awaiting ? h("span", { class: "camp-awaiting" }, [h("i", { "aria-hidden": "true" }), awaiting + " waiting for approval"]) : null
            ]),
            h("span", { class: "camp-actions" }, [
              h("button", { type: "button", class: "camp-quiet", busy: "ask/" + id, text: "Ask OMA about it", onClick: function () { ask(campaign); } }),
              link ? h("button", { type: "button", class: "camp-quiet", text: "Open in Console", opens: link }) : null
            ])
          ]),
          problems[id] ? h("p", { class: "camp-error", role: "alert", text: problems[id] }) : null
        ])
      ])
    ]);
  }

  // ---- An opened campaign: its Overview as the campaign page draws it.
  function harborWord(word, tone) {
    var size = word.length <= 4 ? "lg" : word.length <= 6 ? "md" : "sm";
    return h("span", { class: "ds-harbor-word", "data-tint": tone, "data-size": size, "aria-hidden": "true" }, [
      h("span", { class: "ds-harbor-word-back", text: word }),
      h("span", { class: "ds-harbor-word-face", text: word })
    ]);
  }
  function cushion(text, path) {
    var link = O.consoleLink(path);
    return link ? h("button", { type: "button", class: "ds-cushion cmp-alert-go", "data-tone": "navy", text: text, opens: link }) : null;
  }
  function alert(title, text, action) {
    return h("section", { class: "cmp-alert", role: "alert" }, [
      art("objects/lifebuoy.webp", 44, "", "cmp-alert-art"),
      h("div", {}, [h("strong", { text: title }), h("span", { text: text })]),
      action
    ]);
  }
  function host(url) {
    try { return new URL(str(url)).host || str(url); } catch (e) { return str(url) || "Your product"; }
  }
  function tile(label, dot, value, note) {
    return h("div", { class: "cmp-tile" }, [
      h("span", { class: "cmp-tile-label", title: label }, [h("i", { "data-dot": dot, "aria-hidden": "true" }), label]),
      h("strong", { class: "cmp-tile-value", text: String(value) }),
      h("span", { class: "cmp-tile-note", title: note, text: note })
    ]);
  }
  function taskGroups(counts) {
    var totals = { all: 0, attention: 0, running: 0, todo: 0, done: 0 };
    Object.keys(counts).forEach(function (status) {
      var value = O.num(counts[status]) || 0;
      var group = status === "running" || status === "done" ? status
        : status === "blocked" || status === "review" || status === "failed" || status === "triage" ? "attention" : "todo";
      totals[group] += value;
      totals.all += value;
    });
    return totals;
  }
  function commandWords(title) {
    var command = /^\/?[a-z0-9_-]+(?::[a-z0-9_-]+)+$/i.test(title) || /^[a-z0-9]+(?:[-_][a-z0-9]+)+$/i.test(title);
    var words = command ? title.split(":").pop().replace(/[-_]+/g, " ") : title;
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
  }
  var STATE_WORDS = { blocked: "Blocked", held: "Held", publishing: "Going out", running: "Running", ready: "Ready", todo: "To do" };
  function shortWhen(value) {
    var at = O.toDate(value);
    if (!at) return "";
    var now = new Date();
    var days = Math.round((new Date(at.getTime()).setHours(0, 0, 0, 0) - new Date(now.getTime()).setHours(0, 0, 0, 0)) / 86400000);
    var clock = O.timeOnly(at);
    if (days === 0) return clock;
    if (days === 1) return "Tomorrow " + clock;
    if (days > 1 && days < 7) return O.dateOnly(at).split(",")[0] + " " + clock;
    try { return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(at); } catch (e) { return O.dateOnly(at); }
  }
  function stateLine(item) {
    var who = item.role ? (item.role === "orchestrator" ? "Team lead" : roleLabel(O.words(item.role))) : "";
    var where = item.source === "publication" && item.platform ? O.platform(item.platform) + (item.account ? " " + str(item.account) : "") : "";
    var details = [who, STATE_WORDS[str(item.status)] || "", where, item.at ? shortWhen(item.at) : "", str(item.reason)].filter(Boolean);
    var summary = str(item.summary);
    var url = str(item.url);
    return h("li", { "data-source": str(item.source) }, [
      url && /^https?:/i.test(url) ? h("a", { href: url, onClick: function (event) { event.preventDefault(); O.openLink(url); }, text: summary }) : summary,
      details.length ? h("span", { class: "cmp-state-meta", text: details.join(" · ") }) : null
    ]);
  }

  /** "X post", "GitHub pull request", "G2 listing", "Product Hunt launch". */
  var KIND_WORDS = { "directory-listing": "listing", "product-launch": "launch" };
  function draftName(item) { return O.platform(item.platform) + " " + (KIND_WORDS[str(item.kind)] || O.words(item.kind).toLowerCase() || "post"); }

  function overview(campaign, data) {
    var id = str(data.id) || str(campaign.id);
    var name = str(data.name) || str(campaign.name) || id;
    var description = str(data.description) || str(campaign.description);
    var word = campaignWord(name, description);
    var tone = toneOf({ id: id, name: name, description: description });
    var status = str(data.status) || str(campaign.status);
    var started = data.started === true;
    var tools = O.isObject(data.tools) ? data.tools : {};
    var unconnected = list(tools.unconnected);
    var publications = O.isObject(data.publications) ? data.publications : {};
    var waiting = list(publications.waitingForApproval);
    var blockers = O.isObject(data.blockers) ? data.blockers : {};
    var blocked = list(blockers.items);
    var more = O.num(blockers.more) || 0;
    var issues = O.num(publications.issues) || 0;
    var listing = list(publications.listingQuestions).length ? 1 : 0;
    var waitingCount = blocked.length + more + issues + waiting.length + listing;
    var next = blocked[0] ? str(blocked[0].title) : listing ? "Listing details"
      : waiting[0] ? draftName(waiting[0]) : "";
    var kanban = O.isObject(data.kanban) ? data.kanban : campaign.kanban;
    var tasks = O.isObject(kanban) && kanban.state === "ready" && O.isObject(kanban.counts) ? taskGroups(kanban.counts) : null;
    var left = tasks ? tasks.running + tasks.todo + tasks.attention : 0;
    var agents = list(data.agents);
    var names = {};
    agents.forEach(function (agent) { names[str(agent.id)] = str(agent.name) || roleLabel(agent.role); });
    var connectPath = "/campaigns/" + encodeURIComponent(id) + (started ? "?view=tools" : "/connect");
    var login = O.isObject(data.appLogin) ? data.appLogin : null;
    var state = O.isObject(data.state) ? data.state : null;
    var goals = list(data.goals), plans = list(data.plans);
    var approvals = O.consoleLink("/approvals?campaign=" + encodeURIComponent(id));
    var faces = teamAgents(agents.map(function (agent) { return { role: str(agent.role), lead: agent.lead === true }; }));
    function goalStrip() {
      return h("div", { class: "pln-callout" }, [
        h("strong", { text: goals.length === 1 ? "Goal" : "Goals" }),
        goals.length === 1 ? h("p", { text: str(goals[0]) }) : h("ul", {}, goals.map(function (goal) { return h("li", { text: str(goal) }); }))
      ]);
    }

    return h("section", { class: "camp-open cmp-overview", "data-tint": tone, "aria-label": name + " overview" }, [
      h("div", { class: "cmp-title" }, [
        h("p", { class: "cmp-kind" }, [h("i", { "aria-hidden": "true" }), KINDS[word] || word,
          status && status !== "Running" ? h("span", { class: "cmp-status", text: status }) : null]),
        h("h2", { class: "cmp-name", text: name }),
        description ? h("p", { class: "cmp-sub", text: description }) : null
      ]),
      unconnected.length ? alert(
        unconnected.length === 1 ? str(unconnected[0].name) + " isn’t connected" : unconnected.length + " tools aren’t connected",
        unconnected.length === 1 ? "Connect it, or remove it from the campaign, to start or resume."
          : unconnected.map(function (tool) { return str(tool.name); }).join(", ") + ". Connect them, or remove them from the campaign, to start or resume.",
        cushion("Connect", connectPath)) : null,
      data.appLoginProblem && login ? alert(
        data.appLoginProblem === "missing" ? host(login.url) + " needs a test account" : "OMA couldn’t sign in to " + host(login.url),
        data.appLoginProblem === "missing" ? (str(login.why) || "The team opens your product.") + " Add a test account with sample data, not your own."
          : (login.saved && str(login.saved.note) || "The saved account didn’t work.") + " Save another account, and OMA tries again.",
        cushion(data.appLoginProblem === "missing" ? "Add account" : "Fix account", connectPath)) : null,
      tools.error ? h("p", { class: "cmp-problem", role: "alert", text: str(tools.error) }) : null,
      data.connectStep && data.connectStep.needed && !unconnected.length ? h("div", { class: "cmp-next" }, [
        h("span", { text: "Finish the connect step before it starts." }), cushion("Connect", "/campaigns/" + encodeURIComponent(id) + "/connect")
      ]) : null,
      h("section", { class: "cmp-atg", "data-tint": tone }, [
        h("div", { class: "cmp-atg-head" }, [h("h2", { text: "At a glance" }), h("span", { class: "cmp-atg-word", "aria-hidden": "true" }, harborWord(word, tone))]),
        h("div", { class: "cmp-atg-tiles" }, [
          tile("Approvals", "amber", waitingCount, waitingCount ? next ? "Next: " + next : "Waiting for your answer" : "Nothing waiting on you"),
          tile("Tasks done", "slate", tasks ? tasks.done : "–", !tasks ? "The board isn’t available"
            : left ? left + " left for the team" : tasks.all ? "Nothing left to do" : "No tasks yet")
        ])
      ]),
      h("section", { class: "cmp-card cmp-waiting" }, [
        h("div", { class: "cmp-section-head" }, [
          h("h2", { class: "cmp-h2", text: "Approvals" }),
          waitingCount ? h("span", { class: "cmp-count", text: String(waitingCount) }) : null,
          approvals ? h("button", { type: "button", class: "cmp-see-all", opens: approvals }, ["See all", chevronIcon()]) : null
        ]),
        publications.error ? h("p", { class: "cmp-problem", role: "alert", text: str(publications.error) }) : null,
        blockers.error ? h("p", { class: "cmp-problem", role: "alert", text: str(blockers.error) }) : null,
        blocked.map(function (blocker) {
          var who = names[str(blocker.assignee)] || roleLabel(O.words(str(blocker.assignee).split("__").pop()));
          return h("article", { class: "cmp-dcard" }, [
            h("div", { class: "cmp-dcard-head", "data-blocker": "" }, [
              h("em", { class: "cmp-bq-status", text: blocker.stopped ? "Paused" : "Needs you" }),
              who ? h("strong", { text: who }) : null
            ]),
            h("div", { class: "cmp-bq" }, [
              h("h3", { class: "cmp-bq-h", text: str(blocker.title) }),
              blocker.summary ? h("div", { class: "cmp-bq-wait" }, [h("b", { text: "WAITING ON YOU" }), h("p", { class: "cmp-bq-p", text: str(blocker.summary) })]) : null
            ])
          ]);
        }),
        waiting.length ? h("ul", { class: "cmp-glance-list" }, waiting.map(function (item) {
          var path = logoPath(item.platform);
          return h("li", {}, [
            h("span", { class: "cmp-glance-mark", "aria-hidden": "true" }, path && art(path, 14) || O.platform(item.platform).slice(0, 1)),
            h("span", { class: "cmp-glance-what", text: draftName(item) }),
            h("span", { class: "cmp-glance-when", text: "Waiting for approval" })
          ]);
        })) : null,
        more ? h("p", { class: "cmp-note", text: more + " more " + (more === 1 ? "task needs" : "tasks need") + " your answer on the board." }) : null,
        !waitingCount && !publications.error && !blockers.error ? h("div", { class: "cmp-clear", role: "status" }, [
          h("div", { class: "cmp-clear-head" }, [
            h("span", { class: "cmp-clear-tile", "aria-hidden": "true" }, checkIcon(15, 2.4)),
            h("div", {}, [h("strong", { text: "All caught up" }), h("span", { text: "Nothing needs you right now. New drafts show up here as soon as the agents write them." })])
          ])
        ]) : null
      ]),
      agents.length ? h("section", { class: "cmp-card cmp-agents" }, [
        h("div", { class: "cmp-card-head" }, [h("h2", { text: "Your agents" }), status === "Running" ? h("span", { class: "cmp-tag-live", text: "Live" }) : null]),
        h("ul", { class: "cmp-agent-grid" }, agents.map(function (agent, index) {
          var jobs = list(agent.jobs);
          var line = agent.missing ? "Not in the workspace yet" : jobs.length
            ? "Runs " + commandWords(str(jobs[0].name).trim()).toLowerCase() + (jobs.length > 1 ? " and " + (jobs.length - 1) + " more" : "")
            : "Waiting for work";
          var named = agent.name && agent.name !== agent.role;
          return h("li", { class: "cmp-agent", "data-agent": faces[index] }, [
            h("span", { class: "cmp-agent-face", "aria-hidden": "true" }, [mascot(faces[index], 32), h("i", {}, checkIcon(8, 4))]),
            h("strong", { text: named ? str(agent.name) : roleLabel(agent.role) }),
            h("span", { class: "cmp-agent-line", title: line, text: named ? roleLabel(agent.role) + " · " + line : line })
          ]);
        }))
      ]) : null,
      state ? h("section", { class: "cmp-state" }, [
        h("div", { class: "cmp-section-head" }, [h("h2", { class: "cmp-h2", text: "What the team is up to" }), h("span", { class: "cmp-state-note", text: "From the board, posts and schedules" })]),
        h("div", { class: "cmp-state-cols" }, [["done", "Done"], ["doing", "Doing"], ["next", "Next"]].map(function (column) {
          var items = list(state[column[0]]);
          var total = state.counts && O.num(state.counts[column[0]]) !== null ? state.counts[column[0]] : items.length;
          return h("section", { class: "cmp-state-col", "data-col": column[0], "aria-label": column[1] }, [
            h("h3", { class: "cmp-state-h" }, [h("i", { "aria-hidden": "true" }), column[1], h("span", { class: "cmp-glance-n", text: String(total) })]),
            items.length ? h("ul", {}, items.map(stateLine)) : h("p", { class: "cmp-state-none", text: "Nothing yet." })
          ]);
        }))
      ]) : null,
      goals.length && !plans.length ? goalStrip() : null,
      plans.length ? h("section", { class: "pln-card" }, [
        h("div", { class: "pln-head" }, [h("h2", { text: "The plan in full" }), h("span", { text: "Every step as the team lead wrote it." })]),
        goals.length ? goalStrip() : null,
        h("ol", { class: "pln-steps" }, plans.map(function (step, index) {
          return h("li", {}, [h("span", { class: "pln-n", "aria-hidden": "true", text: String(index + 1) }), h("span", { text: str(step) })]);
        }))
      ]) : null
    ]);
  }

  // ---- The page.
  function header() {
    var link = O.consoleLink("/campaigns?chat=new");
    return h("header", { class: "camp-head" }, [
      h("div", { class: "camp-title" }, [
        h("h1", {}, [campaignsIcon(), "Campaigns"]),
        h("p", { text: "See what’s running, explore campaign ideas, or start your own with OMA." })
      ]),
      link ? h("button", { type: "button", class: "camp-new-button", opens: link }, [plusIcon(), "New campaign"]) : null
    ]);
  }
  function setupSection(setup) {
    var retry = setup.onboardingDone === true;
    var link = O.consoleLink("/onboarding");
    return h("section", { class: "campaign-setup" }, [
      h("h2", { text: retry ? "Finish sending your project" : "Start with your project" }),
      h("p", { text: retry ? "Your project links are saved. Reopen setup to send them to oma-agent."
        : "Share a website or GitHub repository so oma-agent has context to plan your campaigns." }),
      link ? h("button", { type: "button", class: "ds-cushion", "data-tone": "navy", opens: link },
        [retry ? "Finish project setup" : "Set up your project", arrowIcon()]) : null
    ]);
  }
  function toolbar(campaigns) {
    var running = campaigns.filter(function (campaign) { return campaign.status === "Running"; }).length;
    var tabs = [["all", "My campaign", campaigns.length], ["running", "Running", running], ["paused", "Paused", campaigns.length - running]];
    var input = h("input", { type: "search", placeholder: "Search…", value: query, "aria-label": "Search campaigns" });
    input.addEventListener("input", function () {
      query = input.value;
      var at = input.selectionStart;
      O.render();
      var again = document.querySelector(".camp-search input");
      if (again) { again.focus(); try { again.setSelectionRange(at, at); } catch (e) { /* not every input takes a selection */ } }
    });
    return h("div", { class: "camp-toolbar" }, [
      h("div", { role: "tablist", "aria-label": "Filter campaigns", class: "camp-tabs" }, tabs.map(function (tab) {
        return h("button", { type: "button", role: "tab", "aria-selected": filter === tab[0] ? "true" : "false", "data-empty": tab[2] === 0 ? "" : null,
          onClick: function () { filter = tab[0]; O.render(); } }, [tab[1], h("span", { class: "camp-count", text: String(tab[2]) })]);
      })),
      h("label", { class: "ds-search camp-search" }, [searchIcon(), input])
    ]);
  }

  O.start("campaigns", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    var campaigns = list(data.campaigns);
    var words = query.trim().toLowerCase();
    // Running campaigns first; each group keeps the saved order.
    var shown = campaigns
      .filter(function (campaign) { return filter === "all" || (filter === "running") === (campaign.status === "Running"); })
      .filter(function (campaign) { return !words || (str(campaign.name) + " " + str(campaign.description)).toLowerCase().indexOf(words) >= 0; })
      .map(function (campaign, index) { return { campaign: campaign, index: index }; })
      .sort(function (a, b) { return (Number(b.campaign.status === "Running") - Number(a.campaign.status === "Running")) || a.index - b.index; })
      .map(function (entry) { return entry.campaign; });
    var newLink = O.consoleLink("/campaigns?chat=new");
    var unavailable = data.error && !campaigns.length;
    return h("div", { class: "camp-page" }, [
      header(),
      data.setup && data.setup.complete === false ? setupSection(data.setup) : null,
      unavailable ? h("div", { class: "campaign-empty" }, [
        h("h3", { text: "Campaign workspace unavailable" }),
        h("p", { role: "alert", text: str(data.error) })
      ]) : null,
      data.error && campaigns.length ? h("p", { class: "camp-error", role: "alert", text: str(data.error) }) : null,
      campaigns.length ? toolbar(campaigns) : null,
      unavailable ? null : h("div", { class: "camp-grid" }, [
        shown.map(function (campaign) {
          var id = str(campaign.id);
          return [card(campaign), O.isObject(opened[id]) ? overview(campaign, opened[id]) : null];
        }),
        !campaigns.length ? h(newLink ? "button" : "div", { type: newLink ? "button" : null, class: "camp-new",
          opens: newLink || null }, [
          h("span", { class: "camp-new-icon" }, plusIcon()),
          h("span", { class: "camp-new-label", text: "New campaign" }),
          h("span", { class: "camp-new-hint", text: "Tell Orca the goal. The agents plan the rest." })
        ]) : null,
        campaigns.length && !shown.length ? h("p", { class: "camp-none",
          text: words ? "No campaign matches “" + query.trim() + "”." : "No campaigns here yet." }) : null
      ])
    ]);
  });
})();
`;

/** The Console's light look, ported from campaigns.css, campaigns/[id]/campaign.css and the design system's tokens. */
const CSS = String.raw`
#app { gap: 0; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

[data-tint="peach"] { --harbor: #ffb59a; --harbor-top: #ffd6c6; --harbor-deep: #f39a78; --harbor-shade: rgba(214, 110, 74, 0.38); --harbor-row: #fcdccd; --harbor-dot: #e99b7c; --harbor-ink: #8f4a2e; }
[data-tint="sky"] { --harbor: #a7e4ee; --harbor-top: #d0f2f7; --harbor-deep: #83d2e1; --harbor-shade: rgba(40, 150, 170, 0.34); --harbor-row: #cdebf2; --harbor-dot: #7fc4d4; --harbor-ink: #1f6577; }
[data-tint="mint"] { --harbor: #aee6c4; --harbor-top: #d3f3df; --harbor-deep: #8dd5aa; --harbor-shade: rgba(40, 140, 90, 0.32); --harbor-row: #dcf1e1; --harbor-dot: #7dbe8e; --harbor-ink: #2f6e43; }
[data-tint="lemon"] { --harbor: #ffe18e; --harbor-top: #fff0bf; --harbor-deep: #f4cc5e; --harbor-shade: rgba(190, 150, 30, 0.34); --harbor-row: #faeaa8; --harbor-dot: #e2bb4f; --harbor-ink: #7a5800; }
[data-tint="lilac"] { --harbor: #d2c6ff; --harbor-top: #e7e0ff; --harbor-deep: #bbaaf6; --harbor-shade: rgba(110, 85, 210, 0.32); --harbor-row: #e4def9; --harbor-dot: #9a8ad8; --harbor-ink: #4f3f99; }
[data-tint="coral"] { --harbor: #f7c2b6; --harbor-top: #fde0d9; --harbor-deep: #e69182; --harbor-shade: rgba(200, 92, 70, 0.34); --harbor-row: #fcdcd4; --harbor-dot: #e48877; --harbor-ink: #8f3a2c; }
[data-tint="pink"] { --harbor: #f3c2d0; --harbor-top: #fce3ea; --harbor-deep: #dd95aa; --harbor-shade: rgba(190, 80, 120, 0.32); --harbor-row: #f9dce4; --harbor-dot: #d98aa1; --harbor-ink: #8f3a55; }
[data-tint="beige"] { --harbor: #ded7c9; --harbor-top: #f0ece6; --harbor-deep: #c9bda6; --harbor-shade: rgba(140, 120, 90, 0.3); --harbor-row: #ebe6dc; --harbor-dot: #aea28c; --harbor-ink: #5f5546; }

/* The page */
.camp-page {
  --camp-ink-button: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%);
  box-sizing: border-box; display: flex; flex-direction: column; width: 100%; color: #191919;
  line-height: normal;
}
.camp-page button { font: inherit; }
.camp-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.camp-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.camp-title h1 {
  display: flex; align-items: center; gap: 8px; margin: 0; color: #1f1f1f; font-size: 22px; font-weight: 500;
  letter-spacing: -0.015em; line-height: normal;
}
.camp-title h1 svg { width: 22px; height: 22px; }
.camp-title p { margin: 0; color: #6e6e74; font-size: 16px; font-weight: 400; line-height: 20px; }
.camp-page .camp-new-button {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 14px; border: 0;
  border-radius: 8px; background: var(--camp-ink-button); color: #fff; font-size: 16px; font-weight: 500; line-height: 22.2px;
  text-decoration: none; filter: drop-shadow(0 3px 4px #1f334038); cursor: pointer;
}
.camp-page .camp-new-button:hover:not(:disabled) { background: var(--camp-ink-button); color: #fff; filter: drop-shadow(0 3px 4px #1f334038) brightness(1.15); }
.camp-new-button svg { width: 16px; height: 16px; }

.camp-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-top: 24px; }
.camp-tabs {
  display: inline-flex; gap: 2px; padding: 4px; border-radius: 14px; background: #f4f2ee;
  box-shadow: inset 0 -1px 1px #ffffffcc, inset 0 0 1px #3d33240f, inset 0 2px 5px #3d33241f;
}
.camp-page .camp-tabs button {
  display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 14px; border: 0; border-radius: 10px; background: none;
  color: #56656b; font-size: 13px; font-weight: 500; line-height: 16px; white-space: nowrap; cursor: pointer;
}
.camp-page .camp-tabs button[aria-selected="true"] { background: #fff; box-shadow: 0 1px 3px #1a1a2114; color: #14232e; font-weight: 600; }
.camp-page .camp-tabs button:hover:not(:disabled) { color: #14232e; }
.camp-page .camp-tabs button:not([aria-selected="true"]):hover:not(:disabled) { background: none; }
.camp-tabs button:focus-visible { outline: 2px solid #276392; outline-offset: 1px; }
.camp-count { padding: 1px 6px; border-radius: 99px; background: #efece6; color: #56656b; font-size: 11px; font-weight: 600; line-height: 13px; }
.camp-tabs button[aria-selected="true"] .camp-count { background: #14232e; color: #fff; }
.ds-search {
  position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 11px 14px;
  border: 1px solid #ffffffe6; border-radius: 999px; background: #f4f2ee;
  box-shadow: inset 0 -1px 1px #ffffffcc, inset 0 0 1px #3d33240f, inset 0 2px 5px #3d33241f; color: #4b5862; cursor: text;
}
.ds-search > svg { flex: none; width: 18px; height: 18px; }
.ds-search input {
  flex: 1 0 0; min-width: 0; height: auto; margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; color: #191919;
  font: inherit; font-size: 15px; font-weight: 400; line-height: 1.3; outline: none;
}
.ds-search input:focus-visible { outline: none; }
.ds-search input::placeholder { color: #56656b; opacity: 1; }
.camp-search { flex: none; width: 223px; }

.camp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr)); gap: 16px; margin-top: 24px; }
.camp-none { grid-column: 1 / -1; margin: 12px 0; color: #6e6e74; font-size: 14px; }
.camp-error { margin: 0; color: #b0412a; font-size: 12px; font-weight: 600; }
.camp-page > .camp-error { margin-top: 16px; }

/* A card */
.camp-card {
  position: relative; display: flex; flex-direction: column; gap: 20px; min-height: 346px; padding-bottom: 14px; overflow: hidden;
  border: 1px solid #edeeef; border-radius: 12px; background: #fff;
  --camp-top: color-mix(in srgb, var(--harbor-row, #ebe6dc) 70%, #fff);
  --camp-bottom: color-mix(in srgb, var(--harbor-dot, #aea28c) 30%, var(--harbor-row, #ebe6dc));
}
.camp-band {
  position: relative; display: grid; flex: none; place-items: center; height: 104px; overflow: hidden;
  background: linear-gradient(180deg, var(--camp-top), var(--camp-bottom));
  box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--harbor-dot, #aea28c) 35%, transparent);
}
.camp-word {
  max-width: 320px; overflow: hidden; background: linear-gradient(180deg, var(--harbor-dot, #aea28c), color-mix(in srgb, var(--harbor-dot, #aea28c) 85%, transparent));
  -webkit-background-clip: text; background-clip: text; color: transparent; font-size: 46px; font-weight: 900; letter-spacing: -0.02em;
  text-align: center; text-overflow: ellipsis; text-transform: uppercase; white-space: nowrap;
  filter: drop-shadow(0 2px 0 #ffffffd9) drop-shadow(0 3px 6px color-mix(in srgb, var(--harbor-dot, #aea28c) 25%, transparent));
}
.camp-body { display: flex; flex: 1; flex-direction: column; justify-content: space-between; gap: 16px; padding: 0 20px; }
.camp-copy { display: flex; flex-direction: column; gap: 4px; }
.camp-body h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; line-height: normal; }
.camp-page .camp-name {
  padding: 0; border: 0; border-radius: 0; background: none; color: #191919; font-size: 16px; font-weight: 600; letter-spacing: -0.01em;
  line-height: normal; text-align: left; cursor: pointer;
}
.camp-page .camp-name:hover:not(:disabled) { background: none; text-decoration: underline; }
.camp-description {
  display: -webkit-box; margin: 0; overflow: hidden; color: #4a4843; font-size: 14px; line-height: normal; -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
.camp-notice {
  display: flex; align-items: flex-start; gap: 8px; margin: 8px 0 0; padding: 8px 10px; border-radius: 8px; background: #fff4d6;
  color: #6b4a00; font-size: 13px; font-weight: 500; line-height: 1.4;
}
.camp-notice[data-bad] { background: #fde4e4; color: #c4272d; }
.camp-notice svg { flex: none; margin-top: 2px; }
.camp-groups { display: grid; grid-template-columns: 208px minmax(0, 1fr); }
.camp-group { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding-top: 12px; }
.camp-label { color: #6e6e73; font-size: 10px; font-weight: 600; letter-spacing: 0.1em; line-height: normal; }
.camp-channels { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 28px; padding: 4px 12px 0 0; }
.camp-channels img { display: block; width: 24px; height: 24px; border-radius: 6px; object-fit: contain; }
.camp-tool, .camp-tile { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px; }
.camp-tool-letter {
  display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px;
  background: #efece6; color: #0a2530; font-size: 12px; font-weight: 700; text-transform: uppercase;
}
.camp-slot { width: 24px; height: 24px; box-sizing: border-box; border: 1px dashed #bfbab2; border-radius: 7px; background: #efece6; }
.camp-team { display: inline-flex; align-items: center; min-height: 28px; }
.camp-mascots { display: inline-flex; flex-wrap: wrap; align-items: center; row-gap: 4px; }
.camp-mascots img { width: 26px; height: 26px; object-fit: contain; filter: drop-shadow(0 2px 2px #1b1b2224); }
.camp-mascots img + img { margin-left: -5px; }
.camp-crew, .camp-note { color: #6e6e73; font-size: 12px; }

.camp-foot { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 10px; padding-top: 24px; }
.camp-foot-line { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 12px; color: #6e6e73; font-size: 12px; }
.camp-foot-end { display: inline-flex; align-items: center; gap: 10px; }
.camp-bar { height: 4px; overflow: hidden; border-radius: 999px; background: #efece6; }
.camp-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--harbor-dot, #3f9a5c); }
.camp-page .camp-go {
  display: inline-flex; flex: none; align-items: center; gap: 6px; padding: 0; border: 0; border-radius: 0; background: none; color: #191919;
  font-size: 14px; font-weight: 500; text-decoration: none; white-space: nowrap; cursor: pointer;
}
.camp-page .camp-go:hover:not(:disabled) { background: none; }
.camp-go svg { width: 14px; height: 14px; transition: transform 0.15s ease; }
.camp-go:hover svg { transform: translateX(2px); }
.camp-go:disabled { cursor: default; opacity: 0.6; }
.camp-more { flex-wrap: wrap; padding-top: 10px; border-top: 1px solid #f1eee9; }
.camp-meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; min-width: 0; }
.camp-awaiting { display: inline-flex; align-items: center; gap: 6px; color: #9a6b0c; font-weight: 600; }
.camp-awaiting i { width: 6px; height: 6px; border-radius: 50%; background: #e9a23b; }
.camp-actions { display: inline-flex; align-items: center; gap: 14px; margin-left: auto; }
.camp-page .camp-quiet { padding: 0; border: 0; border-radius: 0; background: none; color: #6e6e73; font-size: 12px; font-weight: 500; cursor: pointer; }
.camp-page .camp-quiet:hover:not(:disabled) { background: none; color: #191919; }
.cmp-status { padding: 1px 7px; border-radius: 999px; background: #efece6; color: #56656b; font-size: 11px; font-weight: 600; line-height: 13px; white-space: nowrap; }

/* No campaigns yet */
.camp-page .camp-new {
  box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  min-height: 300px; border: 1px dashed #cfccc5; border-radius: 12px; background: #faf9f7; color: #191919; font-size: 16px;
  text-align: center; text-decoration: none; cursor: pointer;
}
.camp-page .camp-new:hover:not(:disabled) { color: #191919; background: #f6f5f2; }
.camp-new-icon { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 12px; background: var(--camp-ink-button); color: #fff; }
.camp-new-icon svg { width: 20px; height: 20px; }
.camp-new-label { font-weight: 500; }
.camp-new-hint { padding: 0 20px; color: #6e6e74; font-size: 14px; }
.campaign-empty {
  display: grid; justify-items: start; gap: 6px; margin-top: 24px; padding: 24px 20px; border: 1px dashed #cfccc5; border-radius: 12px;
  background: #faf9f7;
}
.campaign-empty h3 { margin: 0; font-size: 16px; font-weight: 650; }
.campaign-empty p { margin: 0; color: #6e6e74; font-size: 14px; }
.campaign-setup {
  display: flex; flex-direction: column; align-items: flex-start; gap: 10px; margin-top: 24px; padding: 20px; border: 1px solid #ece9e4;
  border-radius: 16px; background: #fff; box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a;
}
.campaign-setup h2 { margin: 0; color: #14232e; font-size: 22px; font-weight: 650; line-height: 1.14; }
.campaign-setup p { max-width: 46ch; margin: 0 0 8px; color: #56656b; font-size: 14px; }

/* Buttons from the design system */
.camp-page .ds-cushion {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 14px; border: 0;
  border-radius: 8px; background: #f4f2ee; box-shadow: inset 0 0 0 1px rgba(20, 35, 46, 0.05); color: #14232e; font-size: 14px;
  font-weight: 500; line-height: 18px; text-decoration: none; white-space: nowrap; cursor: pointer;
}
.camp-page .ds-cushion[data-tone="navy"] {
  background: #000; box-shadow: inset 2px 0 6px #8a847e40, inset 0 -3px 5px #00000073, inset 0 2px 3px #ffffff47; color: #fff;
}
.camp-page .ds-cushion[data-tone="navy"]:hover:not(:disabled) { background: #262422; }

/* An opened campaign: its Overview */
.camp-open { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 16px; min-width: 0; margin: 8px 0 16px; color: #14232e; overflow-wrap: anywhere; }
.camp-open:last-child { margin-bottom: 0; }
.cmp-title { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.cmp-kind { display: flex; align-items: center; gap: 6px; margin: 0; color: #6b7680; font-size: 11px; font-weight: 500; line-height: 13px; }
.cmp-kind > i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--harbor-dot, #aea28c); }
.cmp-kind .cmp-status { margin-left: 4px; }
.cmp-name { margin: 0; color: #1b1f23; font-size: 24px; font-weight: 600; line-height: normal; letter-spacing: 0; }
.cmp-sub { margin: 0; color: #6e6e74; font-size: 14px; line-height: 17px; }
.cmp-h2 { margin: 0; font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
.cmp-note { margin: 0; color: #56656b; font-size: 14px; }
.cmp-problem { margin: 0; color: #a33a1a; font-size: 14px; font-weight: 700; }
.cmp-section-head { display: flex; align-items: center; gap: 10px; }

.cmp-alert {
  display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 14px 16px; border-radius: 20px;
  background: linear-gradient(180deg, #ffd6c6 0%, #ffb59a 55%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -2px 0 rgba(10, 37, 48, 0.06), 0 6px 12px -8px rgba(214, 110, 74, 0.38), 0 1px 2px rgba(214, 110, 74, 0.38);
}
.cmp-alert img { flex: none; width: auto; height: 44px; }
.cmp-alert > div { display: flex; flex: 1 1 260px; flex-direction: column; gap: 2px; min-width: 0; }
.cmp-alert strong { font-size: 17px; font-weight: 600; }
.cmp-alert span { color: #6a3320; font-size: 14px; line-height: normal; }
.camp-page .cmp-alert-go.ds-cushion { height: 40px; padding: 0 16px; border-radius: 13px; font-size: 14px; }
.cmp-next {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 16px; border-radius: 16px;
  background: linear-gradient(180deg, #d0f2f7 0%, #a7e4ee 140%); color: #0a2530; font-size: 14px; font-weight: 500;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -2px 0 rgba(10, 37, 48, 0.05), 0 1px 2px rgba(40, 150, 170, 0.34);
}

.cmp-atg {
  position: relative; display: flex; flex-direction: column; gap: 10px; padding: 8px 14px 14px; border-radius: 20px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--harbor-row, #ebe6dc) 80%, #fff),
    color-mix(in srgb, var(--harbor-dot, #aea28c) 25%, var(--harbor-row, #ebe6dc)));
  box-shadow: inset 0 1px 0 #ffffff80;
}
.cmp-atg-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 41px; }
.cmp-atg-head h2 { margin: 0; color: var(--harbor-ink, #5f5546); font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; }
.ds-harbor-word { position: relative; display: inline-block; font-weight: 600; line-height: 1; letter-spacing: -0.012em; text-transform: uppercase; white-space: nowrap; }
.ds-harbor-word[data-tint="peach"] { --word-1: #f4a285; --word-2: #e98a68; --word-3: #d7714f; }
.ds-harbor-word[data-tint="lilac"] { --word-1: #bbaaf6; --word-2: #a592ec; --word-3: #8c77db; }
.ds-harbor-word[data-tint="sky"] { --word-1: #8fd6e3; --word-2: #72c3d3; --word-3: #58aebf; }
.ds-harbor-word[data-tint="lemon"] { --word-1: #f4cc5e; --word-2: #e6b843; --word-3: #d2a12e; }
.ds-harbor-word[data-tint="mint"] { --word-1: #97d9b1; --word-2: #7cc898; --word-3: #62b37f; }
.ds-harbor-word[data-tint="coral"] { --word-1: #f0a898; --word-2: #e69182; --word-3: #d4705f; }
.ds-harbor-word[data-tint="pink"] { --word-1: #eab0c1; --word-2: #dd95aa; --word-3: #c97790; }
.ds-harbor-word[data-tint="beige"] { --word-1: #cdc2ad; --word-2: #b3a793; --word-3: #9a8d77; }
.ds-harbor-word-back { display: block; color: transparent; text-shadow: 0 2px 0 rgba(255, 255, 255, 0.75), 0 -1px 0 rgba(10, 37, 48, 0.1); }
.ds-harbor-word-face {
  position: absolute; top: 0; left: 0; background: linear-gradient(180deg, var(--word-3) 0%, var(--word-2) 32%, var(--word-1) 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent;
}
.cmp-atg-word .ds-harbor-word { font-size: 34px; font-weight: 900; letter-spacing: -0.02em; text-transform: uppercase; }
.cmp-atg-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.cmp-tile {
  display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 12px 14px; border: 1px solid #edeeef; border-radius: 14px;
  background: #fff; color: inherit; text-decoration: none;
  box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a, inset 0 -3px 6px #8c85780f, inset 0 2px 3px #ffffffe6;
}
.cmp-tile-label {
  display: flex; align-items: center; gap: 6px; overflow: hidden; color: #6b7680; font-size: 11px; font-weight: 700;
  letter-spacing: 0.1em; text-overflow: ellipsis; text-transform: uppercase; white-space: nowrap;
}
.cmp-tile-label > i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: #9aa3aa; }
.cmp-tile-label > i[data-dot="amber"] { background: #e9a23b; }
.cmp-tile-label > i[data-dot="green"] { background: #3f9a5c; }
.cmp-tile-label > i[data-dot="slate"] { background: #4b5d6b; }
.cmp-tile-label > i[data-dot="blue"] { background: #3366f0; }
.cmp-tile-value { color: #14232e; font-size: 24px; font-weight: 600; line-height: normal; }
.cmp-tile-note { overflow: hidden; color: #6b7680; font-size: 12.5px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }

.cmp-card {
  display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 14px 16px 16px; border: 1px solid #edeeef; border-radius: 16px;
  background: #fff;
  box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a, inset 0 -3px 6px #8c85780f, inset 0 2px 3px #ffffffe6;
}
.cmp-card > h2, .cmp-card-head h2 { margin: 0; color: #14232e; font-size: 18px; font-weight: 600; line-height: 21px; }
.cmp-card-head { display: flex; align-items: center; gap: 8px; }
.cmp-tag-live {
  display: inline-flex; align-items: center; height: 22px; padding: 0 7px; border-radius: 999px; background: #e3f2e7; color: #1f6b45;
  font-size: 11px; font-weight: 600; line-height: 14px;
}
.cmp-waiting { gap: 12px; }
.cmp-waiting .cmp-section-head { gap: 8px; }
.cmp-waiting .cmp-h2 { color: #14232e; font-size: 13px; font-weight: 600; letter-spacing: 0; }
.cmp-count { padding: 1px 6px; border-radius: 999px; background: #efece6; color: #14232e; font-size: 11px; font-weight: 600; line-height: 13px; }
.camp-page .cmp-see-all {
  display: inline-flex; align-items: center; gap: 2px; margin-left: auto; padding: 0; border: 0; border-radius: 0; background: none;
  color: #6b7680; font-size: 12px; font-weight: 500; text-decoration: none; cursor: pointer;
}
.camp-page .cmp-see-all:hover:not(:disabled) { background: none; color: #14232e; }
.cmp-dcard { position: relative; z-index: 1; display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1.5px dashed #e1b187; border-radius: 12px; background: #fff; }
.cmp-dcard-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cmp-dcard-head > strong { min-width: 0; overflow: hidden; color: #14232e; font-size: 12px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
.cmp-bq-status {
  display: inline-flex; flex: none; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 8px; background: #fdeedd; color: #a8520c;
  font-size: 11px; font-style: normal; font-weight: 600; line-height: normal;
}
.cmp-bq-status::before { width: 6px; height: 6px; border-radius: 999px; background: currentColor; content: ""; }
.cmp-bq { display: flex; flex-direction: column; gap: 10px; }
.cmp-bq-h {
  display: -webkit-box; margin: 0; overflow: hidden; color: #1a1a1a; font-size: 15px; font-weight: 600; letter-spacing: 0; line-height: 1.35;
  overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2;
}
.cmp-bq-wait { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 10px 12px; border: 1px solid #f6d9ce; border-radius: 10px; background: #fff7f4; }
.cmp-bq-wait > b { color: #9a4a2a; font-size: 10px; font-weight: 700; letter-spacing: 0.02em; line-height: normal; }
.cmp-bq-p {
  display: -webkit-box; margin: 0; overflow: hidden; color: #3d3d42; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap;
  -webkit-box-orient: vertical; -webkit-line-clamp: 3;
}
.cmp-glance-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.cmp-glance-list li { display: flex; align-items: center; gap: 12px; padding: 10px 4px; border-top: 1px solid #f1eee9; font-size: 14px; }
.cmp-glance-list li:first-child { border-top: 0; }
.cmp-glance-mark { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px; overflow: hidden; border-radius: 50%; background: #f4f2ee;
  color: #0a2530; font-size: 12px; font-weight: 700; }
.cmp-glance-what { flex: 1; min-width: 0; color: #0a2530; font-weight: 700; overflow-wrap: anywhere; }
.cmp-glance-mark img { width: 14px; height: 14px; object-fit: contain; }
.cmp-glance-when { flex: none; color: #6b7680; font-size: 12px; }
.cmp-glance-n {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 20px; height: 20px; padding: 0 6px;
  border-radius: 999px; background: #e7f7ec; color: #1f6b45; font-size: 11.5px; letter-spacing: 0;
}
.cmp-clear { display: flex; flex-direction: column; gap: 12px; }
.cmp-clear-head { display: flex; align-items: center; gap: 12px; }
.cmp-clear-tile { display: grid; flex: none; place-items: center; width: 32px; height: 32px; border-radius: 10px; background: #e3f2e7; color: #3f9a5c; }
.cmp-clear-head > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cmp-clear-head strong { color: #14232e; font-size: 14px; font-weight: 600; line-height: 19px; }
.cmp-clear-head > div > span { color: #6b7680; font-size: 12.5px; line-height: 17px; }

.cmp-agent-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin: 0; padding: 0; list-style: none; }
.cmp-agent {
  --agent: #2b2b2b; --agent-ink: #4a4843;
  display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; padding: 12px 10px 10px; border: 1px solid
  color-mix(in srgb, var(--agent) 14%, transparent); border-radius: 14px; background: color-mix(in srgb, var(--agent) 6%, transparent);
  text-align: center;
}
.cmp-agent[data-agent="cloud"] { --agent: #f08a3c; --agent-ink: #b9561c; }
.cmp-agent[data-agent="ball"] { --agent: #2b2b2b; --agent-ink: #4a4843; }
.cmp-agent[data-agent="clover"] { --agent: #4caf6e; --agent-ink: #2f7a45; }
.cmp-agent[data-agent="flower"] { --agent: #a8683a; --agent-ink: #8a5a33; }
.cmp-agent[data-agent="blob"] { --agent: #3d7be0; --agent-ink: #2350a8; }
.cmp-agent[data-agent="stone"] { --agent: #8a8f96; --agent-ink: #55595e; }
.cmp-agent-face { position: relative; display: block; width: 44px; height: 44px; border-radius: 999px; background: #fff; }
.cmp-agent-face img { position: absolute; top: 6px; left: 6px; width: 32px; height: 32px; object-fit: contain; }
.cmp-agent-face i {
  position: absolute; top: -2px; left: 32px; display: grid; place-items: center; box-sizing: border-box; width: 16px; height: 16px;
  border: 2px solid #fff; border-radius: 999px; background: #b3bac0; color: #fff;
}
.cmp-agent > strong { max-width: 100%; overflow: hidden; color: #14232e; font-size: 13.5px; font-weight: 600; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
.cmp-agent-line { max-width: 100%; overflow: hidden; color: #56656b; font-size: 12.5px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }

.cmp-state { display: flex; flex-direction: column; gap: 12px; }
.cmp-state-note { margin-left: auto; color: #56656b; font-size: 13px; }
.cmp-state-cols { display: flex; flex-direction: column; border: 1px solid #ece8e1; border-radius: 16px; background: #fff; }
.cmp-state-col {
  --lane: #83d2e1; --lane-top: #d0f2f7; --lane-fill: #a7e4ee; --lane-shade: rgba(40, 150, 170, 0.34);
  display: grid; grid-template-columns: 1fr; gap: 8px; align-items: start; padding: 14px 16px;
}
.cmp-state-col + .cmp-state-col { border-top: 1px solid #f1ede7; }
.cmp-state-col[data-col="done"] { --lane: #8dd5aa; --lane-top: #d3f3df; --lane-fill: #aee6c4; --lane-shade: rgba(40, 140, 90, 0.32); }
.cmp-state-col[data-col="doing"] { --lane: #f4cc5e; --lane-top: #fff0bf; --lane-fill: #ffe18e; --lane-shade: rgba(190, 150, 30, 0.34); }
.cmp-state-h { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 14px; font-weight: 600; }
.cmp-state-h i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--lane); }
.cmp-state-h .cmp-glance-n { background: var(--lane-top); box-shadow: inset 0 0 0 1px var(--lane); color: #0a2530; }
.cmp-state-col ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; margin: 0; padding: 0; list-style: none; }
.cmp-state-col li {
  padding: 10px 14px; border-radius: 12px; background: linear-gradient(180deg, var(--lane-top) 0%, var(--lane-fill) 140%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -2px 0 rgba(10, 37, 48, 0.05), 0 4px 10px -8px var(--lane-shade), 0 1px 2px var(--lane-shade);
  color: #0a2530; font-size: 13px; line-height: 1.45; text-wrap: pretty;
}
.cmp-state-col li a { color: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.cmp-state-none { margin: 0; color: #56656b; font-size: 13px; }
.cmp-state-meta { display: block; margin-top: 2px; color: #56656b; font-size: 12px; }

.pln-callout { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; border-radius: 12px; background: #fcefc48c; }
.pln-callout strong { color: #7a5800; font-size: 11px; font-weight: 700; letter-spacing: 0.1em; line-height: 1; text-transform: uppercase; }
.pln-callout p, .pln-callout ul { margin: 0; color: #14232e; font-size: 12.5px; line-height: 16px; }
.pln-callout ul { display: flex; flex-direction: column; gap: 4px; padding-left: 18px; }
.pln-card {
  display: flex; flex-direction: column; gap: 16px; padding: 16px; border: 1px solid #ece9e4; border-radius: 16px; background: #fff;
  box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a, inset 0 -3px 6px #8c85780f, inset 0 2px 3px #ffffffe6;
}
.pln-head { display: flex; flex-direction: column; gap: 2px; }
.pln-head h2 { margin: 0; color: #14232e; font-size: 16px; font-weight: 600; line-height: 21px; }
.pln-head span { color: #6b7680; font-size: 13.5px; line-height: 19px; }
.pln-steps { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.pln-steps li { display: flex; align-items: flex-start; gap: 12px; padding: 10px 4px; border-top: 1px solid #f1eee9; color: #14232e; font-size: 14px; line-height: 1.45; }
.pln-steps li:first-child { border-top: 0; }
.pln-n {
  display: inline-grid; flex: none; place-items: center; width: 22px; height: 22px; border-radius: 7px; background: #f4f2ee;
  box-shadow: inset 0 0 0 1px rgba(20, 35, 46, 0.05); color: #56656b; font-size: 12px; font-weight: 600;
}
@media (max-width: 520px) {
  .camp-groups { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .camp-search { width: 100%; }
  .camp-tabs { width: 100%; }
  .camp-page .camp-tabs button { flex: auto; justify-content: center; padding: 0 6px; }
  .cmp-state .cmp-section-head { flex-wrap: wrap; gap: 2px 10px; }
  .cmp-state-note { margin-left: 0; }
  .cmp-tile { display: grid; grid-row: span 3; grid-template-rows: subgrid; }
  .cmp-tile-label { align-items: flex-start; white-space: normal; }
  .cmp-tile-label > i { margin-top: 5px; }
  .cmp-tile-note { display: -webkit-box; white-space: normal; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .cmp-agent-line { white-space: normal; }
}
`;

export const campaignsWidget: WidgetSource = {
  title: "OMA campaigns",
  description: "OMA's campaigns with their status, team and tasks; open one to see its plan and what waits on you.",
  script: "\n(function () {\n" + SCRIPT,
  css: CSS,
};
