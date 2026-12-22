/**
 * What a tool shows when it needs a secret (`needs_owner`): the fields of Console's own page for the request
 * (app/secrets/[id]), drawn in the AI client's chat. What the owner types goes from this page straight to Console
 * (`lib/server/mcp/secret-form-http.ts`), never through a tool call or a message to the client. Where the client doesn't
 * let the page reach Console, there are no inputs, only a button that opens the Console page.
 *
 * Each step's elements are built once and handed back on every render, so what is being typed survives a render the host
 * causes; only moving to another step replaces them.
 */

import type { WidgetSource } from "./types";

export const secretWidget: WidgetSource = {
  title: "OMA secret form",
  description: "Enter a key or password OMA asked for. It goes straight to Console, not through the AI client.",
  css: `
/* The card, buttons and colours of the tool-connections widget: always light, so it reads the same in dark hosts. */
body { font-family: Figtree, system-ui, sans-serif; color: #3e4d53; }
.se-card {
  display: flex; flex-direction: column; gap: 14px; padding: 18px 20px 20px; border: 1px solid #ece9e4; border-radius: 16px;
  background: #fff; color: #3e4d53; color-scheme: light; font-size: 13.5px; line-height: 19px; overflow-wrap: anywhere;
  box-shadow: 0 16px 40px -12px #1f4d730d, 0 8px 20px -6px #1b1b220d, 0 1px 2px #1b1b220a, inset 0 -3px 6px #8c85780f, inset 0 2px 3px #ffffffe6;
}
.se-head { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.se-head h2 { color: #14232e; font-size: 16px; font-weight: 600; line-height: 21px; outline: none; }
.se-head p, .se-fine { color: #56656b; }
.se-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.se-field label, .se-list b { color: #14232e; font-weight: 600; }
.se-field input, .se-field textarea {
  width: 100%; padding: 8px 10px; border: 1px solid #d5d0c7; border-radius: 8px; background: #fff; color: #14232e; font-size: 14px; line-height: 20px;
}
.se-field textarea { font-family: ui-monospace, monospace; font-size: 12.5px; }
.se-field :is(input, textarea):focus-visible { outline: 2px solid #0a6e7e; outline-offset: 1px; }
.se-field :is(input, textarea)[aria-invalid] { border-color: #a33a1a; }
.se-field :is(input, textarea):disabled { background: #f7f5f1; color: #6b7680; }
.se-field small, .se-list span { color: #56656b; font-size: 12.5px; line-height: 17px; }
.se-field small strong, .se-list strong { color: #14232e; font-weight: 600; }
.se-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.se-list li { display: flex; flex-direction: column; gap: 2px; padding: 10px 14px; border-radius: 12px; background: #f7f5f1; }
.se-steps { display: flex; flex-direction: column; gap: 6px; margin: 0; padding-left: 20px; }
.se-problem { color: #a33a1a; font-weight: 600; }
.se-problem:empty, .se-fine:empty { display: none; }
.se-actions { display: flex; flex-wrap: wrap; gap: 8px; }
button.se-go {
  min-height: 32px; padding: 6px 12px; border: 0; border-radius: 8px; background: #000; color: #fff; font-size: 13px; font-weight: 500; line-height: 18px;
  box-shadow: inset 2px 0 6px #8a847e40, inset 0 -3px 5px #00000073, inset 0 2px 3px #ffffff47;
}
button.se-go:hover:not(:disabled) { background: #262422; }
button.se-other { min-height: 32px; padding: 6px 12px; border: 1px solid #d5d0c7; border-radius: 8px; background: #fff; color: #14232e; font-size: 13px; line-height: 18px; }
button.se-other:hover:not(:disabled) { background: #f7f5f1; }
.se-card button:focus-visible { outline: 2px solid #14232e; outline-offset: 2px; }
.se-card button:disabled { cursor: not-allowed; opacity: .6; }
`,
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var POLL = 4000, PROBE = 5000, OPEN = 10000;
  // The request on show: its id and url, the step it is at (opening, form, link, saving, saved, expired) and that step's node.
  var current = null;

  function card(title, lead, children) {
    return h("section", { class: "se-card", "aria-labelledby": "se-title" }, [
      h("div", { class: "se-head" }, [h("h2", { id: "se-title", tabindex: "-1", text: title }), lead ? h("p", { role: "status", text: lead }) : null]), children]);
  }
  function button(label, primary, onClick, busy) {
    return h("button", { type: "button", class: primary ? "se-go" : "se-other", busy: busy, text: label, onClick: onClick });
  }
  function sentTo(field) { return ["Sent to ", h("strong", { text: str(field.destination) })]; }
  /** Hosts refuse a request with a JSON-RPC error or with an isError result. */
  function accepted(request) { return request.then(function (result) { if (result && result.isError) throw new Error("refused"); }); }
  function openButton(s, primary, note) {
    return button("Open in Console", primary, function () {
      note.textContent = "";
      accepted(O.openLink(s.url)).catch(function () { note.textContent = "This app didn’t open the page. Open this link yourself: " + s.url; });
    }, s.url);
  }

  // ---- Console, reached from this page only. A redirect could carry the secret somewhere else, so none is followed.
  function send(s, options) {
    return fetch(s.submitUrl, Object.assign({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error" }, options));
  }
  function reachable(s) {
    var abort = new AbortController();
    var timer = setTimeout(function () { abort.abort(); }, PROBE);
    return send(s, { method: "GET", signal: abort.signal }).then(function (response) { return response.ok; }, function () { return false; })
      .then(function (ok) { clearTimeout(timer); return ok; });
  }
  /** The answer is JSON, or lines of JSON (pings, then the result) when saving takes long. Null when it was cut off. */
  function readAnswer(text) {
    try {
      var last = JSON.parse(text.trim().split("\\n").pop());
      return last.type === "result" ? last.body : last;
    } catch (e) { return null; }
  }

  // ---- Steps
  function formView(s) {
    var problem = h("p", { class: "se-problem", role: "alert" }), progress = h("p", { class: "se-fine", role: "status" });
    var inputs = s.fields.map(function (field, i) {
      var id = "se-field-" + i;
      var input = h(field.multiline ? "textarea" : "input", { id: id, type: field.multiline ? null : "password", rows: field.multiline ? 6 : null,
        autocomplete: field.multiline ? "off" : "new-password", spellcheck: "false", autocapitalize: "off", maxlength: field.maxLength, "aria-required": "true",
        "aria-describedby": id + "-problem " + id + "-hint", onInput: function () { mark(item, ""); },
        onKeydown: field.multiline ? null : function (event) { if (event.key === "Enter" && !event.isComposing) { event.preventDefault(); save(s); } } });
      var item = { field: field, input: input, problem: h("small", { id: id + "-problem", class: "se-problem", role: "alert" }) };
      item.node = h("div", { class: "se-field" }, [h("label", { for: id, text: str(field.label) }), input, item.problem,
        h("small", { id: id + "-hint" }, [field.hint ? str(field.hint) + " " : "", sentTo(field)])]);
      return item;
    });
    var submit = button("Save", true, function () { save(s); }), open = openButton(s, false, problem);
    s.form = {
      inputs: inputs,
      sync: function (error) {
        var busy = s.saving || s.elsewhere;
        inputs.forEach(function (item) { item.input.disabled = busy; });
        submit.disabled = busy;
        submit.setAttribute("aria-busy", String(Boolean(busy)));
        submit.textContent = busy ? "Saving…" : "Save";
        O.disable(open, busy);
        progress.textContent = s.saving ? "This can take a few minutes." : s.elsewhere ? "This is being saved from your Console." : "";
        if (error !== undefined) problem.textContent = error;
      }
    };
    return card(s.title, "Goes straight to your Console. Your AI client won’t see what you enter here.", [
      inputs.map(function (item) { return item.node; }),
      h("p", { class: "se-fine", text: "Only continue if you just asked for this and recognize where it’s sent." }),
      problem, progress, h("div", { class: "se-actions" }, [submit, open])
    ]);
  }
  function linkView(s) {
    var note = h("p", { class: "se-problem", role: "alert" });
    return card(s.title, s.note || "This app can’t send it from the chat, so enter it in your Console.", [
      h("ul", { class: "se-list" }, s.fields.map(function (field) {
        return h("li", {}, [h("b", { text: str(field.label) }), field.destination ? h("span", {}, sentTo(field)) : null]);
      })),
      note, h("div", { class: "se-actions" }, openButton(s, true, note))
    ]);
  }
  function savedView() {
    var note = h("p", { class: "se-fine", role: "status" });
    var go = button("Continue", true, function () {
      go.disabled = true;
      note.textContent = "";
      accepted(O.sendMessage("I entered it. Check the request and continue.", "continue")).catch(function () {
        O.disable(go, false);
        note.textContent = "Tell your AI client to continue.";
      });
    }, "continue");
    return card("Saved", "OMA has what it needs.", [h("div", { class: "se-actions" }, go), note]);
  }
  var VIEWS = {
    opening: function (s) { return card(s.title, "Loading…"); },
    form: formView, link: linkView, saved: savedView,
    saving: function () { return card("Saving…", "This can take a few minutes."); },
    expired: function () { return card("This request has expired", "Ask for a new one."); }
  };

  function forget(s) {
    if (s.form) s.form.inputs.forEach(function (item) { item.input.value = ""; });
    s.form = null;
    s.token = s.submitUrl = "";
  }
  /** Move the request to another step. Leaving the form clears it. */
  function step(s, name, note) {
    if (s !== current) return;
    if (name !== "form") forget(s);
    // Saving disables the control that had the focus, so then the page has it.
    var focused = document.hasFocus() && (s.saving || document.activeElement !== document.body);
    s.step = name;
    s.note = note || "";
    s.saving = s.elsewhere = false;
    s.node = VIEWS[name](s);
    O.render();
    // What had the focus is gone; the new heading takes it, so a screen reader reads on from there.
    if (focused) s.node.querySelector("h2").focus({ preventScroll: true });
  }

  function mark(item, error) {
    if (error) item.input.setAttribute("aria-invalid", "true");
    else item.input.removeAttribute("aria-invalid");
    item.problem.textContent = error;
  }
  function save(s) {
    if (s !== current || !s.form || s.saving || s.elsewhere) return;
    var values = {}, form = s.form, focused = document.activeElement;
    var empty = form.inputs.filter(function (item) {
      var value = values[item.field.name] = item.input.value;
      var missing = !(item.field.verbatim ? value : value.trim());
      mark(item, missing ? "Enter the " + str(item.field.label) + "." : "");
      return missing;
    });
    if (empty.length) { empty[0].input.focus(); return; }
    s.saving = true;
    form.sync("");
    send(s, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: s.token, values: values }) })
      .then(function (response) { return response.text(); }).then(readAnswer, function () { return null; })
      .then(function (answer) {
        if (s !== current) return;
        if (answer && answer.saved === true) step(s, "saved");
        else if (answer && typeof answer.error === "string") {
          s.saving = false;
          form.sync(answer.error);
          if (document.hasFocus() && document.activeElement === document.body) focused.focus();
          // It may be refused because the request expired or was saved in Console meanwhile.
          follow(s);
        } else lost(s);
      });
  }
  /** The connection dropped before Console answered: it may have saved it, so ask before showing anything. */
  function lost(s) {
    check(s).then(function (status) {
      if (status === "saved" || status === "expired" || status === "saving") step(s, status);
      else step(s, "link", "The connection to your Console dropped before this was saved. Enter it there instead.");
    }, function () { step(s, "link", "The connection to your Console dropped, so this may not be saved. Check there."); });
  }

  // ---- The request's status: it can also be saved on its Console page.
  function check(s) {
    return O.callTool("check_secret_request", { request_id: s.id }).then(function (answer) { return str((answer.data || {}).status); });
  }
  function follow(s) {
    return check(s).then(function (status) {
      if (s !== current || s.saving || s.step === status) return;
      if (status === "saved" || status === "expired") step(s, status);
      else if (s.form) { if (s.elsewhere !== (status === "saving")) { s.elsewhere = !s.elsewhere; s.form.sync(); } }
      else if (status === "saving") step(s, status);
      else if (s.step === "saving") step(s, "link", "It wasn’t saved. Try again in your Console.");
    }).then(function () { s.misses = 0; return true; }, function (error) { s.misses++; return !error.readOnly; });
  }
  function poll(s) {
    setTimeout(function () {
      if (s !== current || s.step === "saved" || s.step === "expired") return;
      if (document.hidden || s.saving) { poll(s); return; }
      // A client that refuses the call isn't asked again; one that fails is asked less and less often.
      follow(s).then(function (again) { if (again) poll(s); });
    }, Math.min(POLL * Math.pow(2, s.misses), 60000));
  }

  function begin(data) {
    var s = current = { id: data.request_id, url: str(data.url), title: "OMA needs something from you", misses: 0, step: "opening",
      fields: list(data.asks_for).map(function (label) { return { label: label }; }) };
    s.node = VIEWS.opening(s);
    // Some clients leave a call they don't allow unanswered.
    var timer = setTimeout(function () { step(s, "link"); }, OPEN);
    O.callTool("open_secret_form", { request_id: s.id }).then(function (answer) {
      clearTimeout(timer);
      var form = answer.data || {};
      if (list(form.fields).length) s.fields = form.fields;
      s.title = str(form.title) || s.title;
      if (form.status === "saved" || form.status === "expired" || form.status === "saving") return step(s, form.status);
      if (!form.submit_url || !form.token || !list(form.fields).length) return step(s, "link");
      s.submitUrl = form.submit_url;
      return reachable(s).then(function (ok) {
        if (ok) s.token = form.token;
        step(s, ok ? "form" : "link");
      });
    }).catch(function () { clearTimeout(timer); step(s, "link"); }).then(function () { poll(s); });
  }

  /** The runtime takes the node out and puts it back; the input being typed in keeps its focus, cursor and scroll. */
  function keepFocus(node) {
    var active = document.activeElement;
    if (!document.hasFocus() || !node.contains(active)) return;
    var from = active.selectionStart, to = active.selectionEnd, top = active.scrollTop;
    Promise.resolve().then(function () {
      if (!node.isConnected) return;
      active.focus({ preventScroll: true });
      if (typeof from === "number") active.setSelectionRange(from, to);
      active.scrollTop = top;
    });
  }

  O.start("secret", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    if (data.status !== "needs_owner") {
      if (current) { forget(current); current = null; }
      var steps = list(data.steps).filter(function (text) { return typeof text === "string" && text; });
      return steps.length ? card("Plan ready", "", h("ol", { class: "se-steps" }, steps.map(function (text) { return h("li", { text: text }); })))
        : card("Saved", "Nothing else is needed.");
    }
    if (!current || current.id !== data.request_id) {
      if (current) forget(current);
      begin(data);
    }
    keepFocus(current.node);
    return current.node;
  });
})();
`,
};
