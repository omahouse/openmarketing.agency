/**
 * Publication preview and approval: `read_publication`, `read_reply_publication` (one publication) and
 * `list_approvals` (the queue). The owner approves, edits and approves, skips or reschedules a draft through the
 * same write tools an MCP client calls, so scopes and revision checks still apply. Blocked tasks in the queue can be
 * answered with one of their offered options.
 */

import { skipReasonKeys } from "../../../../skip-reasons";
import type { WidgetSource } from "./types";

const skipLabels: Record<(typeof skipReasonKeys)[number], string> = {
  off_brand: "Off-brand", weak_facts: "Wrong or weak facts", weak_media: "The picture or video is weak",
  wrong_place: "Not for this network", bad_timing: "Bad timing", too_salesy: "Too salesy", other: "Other",
};
const skipChoices = JSON.stringify(skipReasonKeys.map((key) => ({ key, label: skipLabels[key] })));

export const publicationWidget: WidgetSource = {
  title: "OMA publication",
  description: "Preview OMA publications and approve, edit, skip or reschedule them.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var SKIP = ${skipChoices};
  var fresh = {}, forms = {}, notes = {};

  function input() { return O.view.input || {}; }
  function campaignOf(pub) { return str(pub.campaignId) || str(input().campaign_id) || str(input().campaign); }
  function keyOf(pub) { return campaignOf(pub) + "/" + str(pub.id); }
  function ids(pub) { return { campaign_id: campaignOf(pub), publication_id: str(pub.id) }; }
  function note(key, text, tone) { notes[key] = { text: text, tone: tone }; }

  function reload(pub) {
    return O.callTool("read_publication", ids(pub)).then(function (answer) {
      if (O.isObject(answer.data)) fresh[keyOf(pub)] = answer.data;
      return answer;
    });
  }
  /** Run one write, then read the publication again so the card shows its new revision and status. */
  function write(pub, button, tool, args, after) {
    var key = keyOf(pub);
    button.disabled = true;
    note(key, "Working…", "muted");
    O.render();
    O.callTool(tool, Object.assign(ids(pub), args)).then(function (answer) {
      var message = answer.data && typeof answer.data.message === "string" ? answer.data.message : "Done.";
      forms[key] = null;
      return reload(pub).catch(function () { return null; }).then(function () {
        note(key, message, "ok");
        if (after) after();
        O.render();
      });
    }, function (error) {
      note(key, error.message, "error");
      O.render();
    });
  }

  function accountPicker(pub, key) {
    var options = list(pub.accountOptions);
    if (pub.accountChoice !== "choose" || !options.length) return null;
    var form = forms[key] || (forms[key] = { mode: null });
    if (!form.account) form.account = str(options[0].id);
    return h("label", { class: "row small" }, [
      "Post from",
      h("select", { onChange: function (event) { form.account = event.target.value; } }, options.map(function (option) {
        var name = str(option.displayName) || str(option.handle) || str(option.id);
        return h("option", { value: str(option.id), selected: form.account === str(option.id), text: option.handle ? name + " (@" + option.handle + ")" : name });
      }))
    ]);
  }
  function chosenAccount(pub, key) {
    return pub.accountChoice === "choose" && forms[key] && forms[key].account ? { account_id: forms[key].account } : {};
  }
  function scheduleArgs(pub) { return O.num(pub.scheduleVersion) ? { schedule_version: pub.scheduleVersion } : {}; }

  function editForm(pub, key) {
    var form = forms[key];
    var content = pub.content || {};
    if (form.text === undefined) form.text = str(content.text);
    if (form.title === undefined) form.title = str(content.title);
    var save = h("button", { class: "primary", text: "Save and approve", onClick: function () {
      var args = Object.assign({ revision: pub.revision, text: form.text }, chosenAccount(pub, key));
      if (content.title !== undefined) args.title = form.title;
      if (!form.text.trim()) { note(key, "Write the post first.", "error"); O.render(); return; }
      write(pub, save, "edit_and_approve_publication", args);
    } });
    return h("div", { class: "stack" }, [
      content.title !== undefined ? h("input", { value: form.title, placeholder: "Title", onInput: function (event) { form.title = event.target.value; } }) : null,
      h("textarea", { value: form.text, maxlength: 16000, onInput: function (event) { form.text = event.target.value; } }),
      h("div", { class: "row" }, [save, h("button", { text: "Cancel", onClick: function () { forms[key].mode = null; O.render(); } })])
    ]);
  }
  function skipForm(pub, key) {
    var form = forms[key];
    form.why = form.why || [];
    if (form.note === undefined) form.note = "";
    var send = h("button", { class: "danger", text: "Skip it", onClick: function () {
      var args = { revision: pub.revision, why: form.why.slice() };
      if (form.note.trim()) args.note = form.note.trim();
      if (form.remake && (form.why.length || form.note.trim())) args.remake = true;
      write(pub, send, "skip_publication", args);
    } });
    return h("div", { class: "stack" }, [
      h("div", { class: "row" }, SKIP.map(function (reason) {
        return h("label", { class: "check" }, [
          h("input", { type: "checkbox", checked: form.why.indexOf(reason.key) >= 0, onChange: function (event) {
            form.why = form.why.filter(function (key) { return key !== reason.key; });
            if (event.target.checked) form.why.push(reason.key);
          } }), reason.label
        ]);
      })),
      h("textarea", { value: form.note, maxlength: 500, placeholder: "Why, in your words (optional)", onInput: function (event) { form.note = event.target.value; } }),
      h("label", { class: "check" }, [h("input", { type: "checkbox", checked: form.remake, onChange: function (event) { form.remake = event.target.checked; } }), "Make a better one"]),
      h("div", { class: "row" }, [send, h("button", { text: "Cancel", onClick: function () { forms[key].mode = null; O.render(); } })])
    ]);
  }
  function scheduleForm(pub, key) {
    var form = forms[key];
    if (form.when === undefined) form.when = O.localInput(pub.scheduledAt);
    var save = h("button", { class: "primary", text: "Save time", onClick: function () {
      var at = O.isoWithOffset(form.when);
      if (!at) { note(key, "Pick a date and time.", "error"); O.render(); return; }
      write(pub, save, "schedule_publication", { revision: pub.revision, schedule_version: O.num(pub.scheduleVersion) || 0, status: pub.status, scheduled_at: at });
    } });
    return h("div", { class: "row" }, [
      h("input", { type: "datetime-local", value: form.when, onInput: function (event) { form.when = event.target.value; } }),
      save, h("button", { text: "Cancel", onClick: function () { forms[key].mode = null; O.render(); } })
    ]);
  }

  function openForm(pub, key, mode) {
    var form = forms[key] || (forms[key] = { mode: null });
    var content = pub.content || {};
    // A queue card holds shortened text: read the whole post before editing it.
    if (mode === "edit" && O.num(content.textLength) !== null && content.textLength > str(content.text).length) {
      note(key, "Loading the whole post…", "muted");
      O.render();
      reload(pub).then(function () { notes[key] = null; form.mode = mode; O.render(); },
        function (error) { note(key, error.message, "error"); O.render(); });
      return;
    }
    form.mode = form.mode === mode ? null : mode;
    notes[key] = null;
    O.render();
  }

  function actions(pub, key) {
    var status = str(pub.status);
    var buttons = [];
    if (status === "pending_approval") {
      var approve = h("button", { class: "primary", text: "Approve", onClick: function () {
        write(pub, approve, "approve_publication", Object.assign({ revision: pub.revision }, scheduleArgs(pub), chosenAccount(pub, key)));
      } });
      buttons.push(approve);
      buttons.push(h("button", { text: "Edit and approve", onClick: function () { openForm(pub, key, "edit"); } }));
      buttons.push(h("button", { text: "Skip", onClick: function () { openForm(pub, key, "skip"); } }));
    }
    if (pub.scheduleEditable && ["draft", "pending_approval", "approved"].indexOf(status) >= 0) {
      buttons.push(h("button", { text: pub.scheduledAt ? "Change time" : "Set a time", onClick: function () { openForm(pub, key, "schedule"); } }));
    }
    if (!buttons.length) return null;
    var form = forms[key] || {};
    var panel = form.mode === "edit" ? editForm(pub, key) : form.mode === "skip" ? skipForm(pub, key) : form.mode === "schedule" ? scheduleForm(pub, key) : null;
    return h("div", { class: "stack oma-write" }, [accountPicker(pub, key), h("div", { class: "row" }, buttons), panel]);
  }

  function noticeLines(pub) {
    var out = [];
    if (pub.blocked && pub.blocked.error) out.push(["Blocked: " + pub.blocked.error, "tone-danger"]);
    else if (pub.blockedReason) out.push(["Blocked: " + pub.blockedReason, "tone-danger"]);
    if (pub.deliveryIssue && pub.deliveryIssue.error) out.push([pub.deliveryIssue.error, "tone-danger"]);
    if (pub.needsConnection) out.push(["Connect " + (str(pub.needsConnection.name) || "this platform") + " before it can go out.", "tone-warning"]);
    if (pub.personReason) out.push(["You post this one yourself: " + pub.personReason, "tone-info"]);
    if (pub.platformWait && pub.platformWait.reason) out.push([pub.platformWait.reason, "tone-info"]);
    if (pub.remadeAfter) out.push(["Remade after your skip" + (pub.remadeAfter.note ? ": " + pub.remadeAfter.note : ""), "tone-info"]);
    return out.map(function (line) { return h("div", { class: "notice " + line[1], text: line[0] }); });
  }

  function publicationCard(original) {
    var key = keyOf(original);
    var pub = fresh[key] || original;
    var content = O.isObject(pub.content) ? pub.content : {};
    var account = O.isObject(pub.account) ? pub.account : {};
    var target = O.isObject(pub.target) ? pub.target : null;
    var from = str(account.displayName) || str(account.handle);
    var when = pub.result && pub.result.publishedAt ? "Went out " + O.dateTime(pub.result.publishedAt)
      : pub.scheduledAt ? "Goes out " + O.dateTime(pub.scheduledAt) : pub.postBy ? "Post by " + O.dateTime(pub.postBy) : "";
    var shortened = O.num(content.textLength) !== null && content.textLength > str(content.text).length;
    var link = O.consoleLink(pub.consolePath);
    var message = notes[key];
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [
        h("div", { class: "row" }, [O.badge(O.platform(pub.platform) || "Post"), pub.kind && pub.kind !== "post" ? O.badge(O.words(pub.kind)) : null, O.statusBadge(pub.status)]),
        h("span", { class: "muted small", text: str(pub.campaignName) })
      ]),
      from || when ? h("p", { class: "muted small", text: [from && "From " + from + (account.handle && from !== account.handle ? " (@" + account.handle + ")" : ""), when].filter(Boolean).join(" · ") }) : null,
      target ? h("div", { class: "quote" }, [
        h("div", { class: "small", text: "Replying to " + (str(target.author) || str(target.handle) || "a post") + (target.title ? " · " + target.title : "") }),
        target.text ? h("div", { text: target.text }) : null
      ]) : null,
      content.title ? h("h3", { text: content.title }) : null,
      content.text ? h("p", { class: "text", text: content.text + (shortened ? " …" : "") }) : null,
      list(content.media).length ? h("div", { class: "row" }, list(content.media).map(function (media) {
        return O.badge(O.words(media.kind) + (media.alt ? ": " + str(media.alt).slice(0, 60) : media.title ? ": " + media.title : ""));
      })) : null,
      list(content.fields).length ? h("table", {}, list(content.fields).map(function (field) {
        return h("tr", {}, [h("th", { text: field.label }), h("td", { text: field.value })]);
      })) : null,
      pub.rationale ? h("p", { class: "muted small", text: "Why: " + pub.rationale }) : null,
      noticeLines(pub),
      pub.result && pub.result.url ? h("div", {}, h("button", { class: "link", text: "View the live post", onClick: function () { O.openLink(pub.result.url); } })) : null,
      actions(pub, key),
      message ? h("div", { class: "status " + message.tone, text: message.text }) : null,
      link ? h("div", {}, h("button", { class: "link", text: "Open in Console", onClick: function () { O.openLink(link); } })) : null
    ]);
  }

  function taskCard(task) {
    var key = "task/" + str(task.board) + "/" + str(task.id);
    var message = notes[key];
    var block = O.isObject(task.block) ? task.block : null;
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [h("strong", { text: str(task.title) || "Blocked task" }),
        h("span", { class: "muted small", text: task.campaign ? str(task.campaign.name) : str(task.boardName) })]),
      task.summary || task.reason ? h("p", { class: "text", text: str(task.summary) || str(task.reason) }) : null,
      block && list(block.options).length ? h("div", { class: "row oma-write" }, list(block.options).map(function (option, index) {
        var button = h("button", { text: option, onClick: function () {
          button.disabled = true;
          O.callTool("answer_blocked_task", { board: task.board, task_id: task.id, block_event: block.event, option: index }).then(function (answer) {
            note(key, answer.data && answer.data.message ? answer.data.message : "Sent.", "ok");
            task.block = null;
            O.render();
          }, function (error) { note(key, error.message, "error"); O.render(); });
        } });
        return button;
      })) : null,
      message ? h("div", { class: "status " + message.tone, text: message.text }) : null
    ]);
  }

  function row(item) {
    if (!O.isObject(item)) return null;
    if (item.type === "task" && O.isObject(item.task)) return taskCard(item.task);
    return O.isObject(item.publication) ? publicationCard(item.publication) : null;
  }

  O.start("publication", function (view) {
    var data = view.data;
    if (!O.isObject(data)) return h("p", { class: "muted", text: "Nothing to show." });
    if (Array.isArray(data.toApprove) || Array.isArray(data.needsYou)) {
      var approve = list(data.toApprove), needs = list(data.needsYou);
      return [
        h("div", { class: "row spread" }, [h("h1", { text: "Approvals" }), h("span", { class: "muted small", text: approve.length + " to approve · " + needs.length + " need you" })]),
        data.error ? h("div", { class: "notice tone-danger", text: data.error }) : null,
        !approve.length && !needs.length ? h("p", { class: "muted", text: "Nothing waits for you." }) : null,
        approve.length ? h("div", { class: "section-title", text: "To approve" }) : null,
        approve.map(row),
        needs.length ? h("div", { class: "section-title", text: "Needs you" }) : null,
        needs.map(row)
      ];
    }
    if (data.id && O.isObject(data.content)) return publicationCard(data);
    return h("p", { class: "muted", text: "Nothing to show." });
  });
})();
`,
};
