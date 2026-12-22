/**
 * Kanban tasks: `list_kanban_tasks` (grouped by status) and `read_kanban_task` (one task with its thread). A task
 * opens in place; the owner comments with `comment_on_task` and answers a blocked one with `answer_blocked_task`.
 *
 * The look follows the Console: the task list is the campaign page's Tasks section (components/campaign-progress.tsx,
 * `.campaign-progress-*` in components/campaign-pages.css), a task's activity is its TaskDetail, its comments are
 * components/task-thread.tsx, and a blocked task is the TaskBlocker in Approvals (approvals/blockers.tsx, the flat
 * review look in approvals.css). Console tokens are written out as literal values: they don't exist in the iframe.
 */

import type { WidgetSource } from "./types";

export const tasksWidget: WidgetSource = {
  title: "OMA tasks",
  description: "Kanban tasks by status; open one to read its thread, comment, or answer it when it is blocked on you.",
  css: `
body { font-family: var(--font-sans); color: light-dark(#000, #f2f2f2); line-height: normal; }
#app { gap: 14px; }
button { font-family: inherit; }
.tk-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* Tasks: campaign-progress.tsx */
.cp { display: grid; gap: 14px; min-width: 0; }
.cp-header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 10px 16px; }
.cp-header h2 { margin: 0; color: light-dark(#000, #f2f2f2); font-size: 20px; font-weight: 650; letter-spacing: -0.015em; }
.cp-live { display: inline-flex; align-items: center; gap: 7px; margin: 2px 0 0; color: light-dark(#48525c, #a9b1b9); font-size: 13px; }
.cp-live > span { width: 7px; height: 7px; border-radius: 50%; background: #006f2c; }
.cp-live[data-error] > span { background: #7a5904; }
.ds-cushion {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border: 0;
  border-radius: 8px; background: #f4f2ee; box-shadow: inset 0 0 0 1px rgba(20, 35, 46, 0.05); color: #14232e; font: inherit;
  font-size: 14px; font-weight: 500; line-height: 18px; white-space: nowrap; cursor: pointer;
  transition: background-color 0.15s ease, filter 0.15s ease, color 0.2s ease;
}
.ds-cushion:hover:not(:disabled) { background: #ece9e4; }
.ds-cushion:active:not(:disabled) { filter: brightness(0.96); }
.ds-cushion:disabled { cursor: not-allowed; opacity: 0.6; }
.ds-problem { margin: 0; color: light-dark(#a33a1a, #ff9b9b); font-size: 13.5px; font-weight: 700; line-height: 1.45; }

.cp-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.cp-summary button {
  display: grid; gap: 4px; min-width: 0; padding: 12px 14px; border: 1px solid #e0e0e0; border-radius: 10px; background: #fff;
  color: #000; font: inherit; text-align: start; cursor: pointer; transition: border-color 0.15s, background 0.15s;
}
.cp-summary button:hover:not(:disabled) { border-color: #276392; background: #fff; }
.cp-summary button:disabled { cursor: default; opacity: 0.6; }
.cp-summary button[aria-pressed="true"] { border-color: #276392; box-shadow: inset 0 0 0 1px #276392; }
.cp-summary-label { color: #48525c; font-size: 13px; font-weight: 550; }
.cp-summary-count { font-size: 1.6rem; font-weight: 650; line-height: 1.1; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.cp-summary [data-group="running"]:not(:disabled) .cp-summary-count { color: #006f2c; }
.cp-summary [data-group="attention"]:not(:disabled) .cp-summary-count { color: #7a5904; }
@media (max-width: 520px) { .cp-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } }

.cp-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.cp-tools > p { margin: 0; color: light-dark(#48525c, #a9b1b9); font-size: 14px; }
.cp-link { padding: 0; border: 0; background: none; color: light-dark(#276392, #8ab4ff); font: inherit; text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.cp-link:hover:not(:disabled) { background: none; }
.cp-empty { margin: 0; padding: 16px 0; color: light-dark(#48525c, #a9b1b9); }
.cp-empty-state { display: flex; align-items: center; padding: 18px; border: 1px dashed #e0e0e0; border-radius: 10px; color: light-dark(#48525c, #a9b1b9); }
.cp-empty-state p { margin: 0; }
.cp-empty-state strong { color: light-dark(#000, #f2f2f2); }

.cp-tasks, .cp-list { margin: 0; padding: 0; list-style: none; }
.cp-tasks { overflow: hidden; border: 1px solid #e0e0e0; border-radius: 10px; background: #fff; color: #000; color-scheme: light; }
.cp-tasks > li { border-bottom: 1px solid #e0e0e0; }
.cp-tasks > li:last-child { border-bottom: 0; }
.cp-tasks > li[data-open] { background: #edeeef; }
.cp-task {
  display: grid; grid-template-columns: 10px minmax(0, 1fr) auto 16px; align-items: center; gap: 2px 10px; width: 100%;
  padding: 12px 14px; border: 0; border-radius: 0; background: transparent; color: #000; font: inherit; font-size: 15px;
  font-weight: 400; text-align: left; cursor: pointer;
}
.cp-task:hover:not(:disabled) { background: #f7f7f8; }
.cp-task:disabled { opacity: 1; cursor: progress; }
.cp-task-title { min-width: 0; font-weight: 650; overflow-wrap: anywhere; }
.cp-task-meta { grid-column: 2 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 12px; color: #48525c; font-size: 13px; }
.cp-chevron { align-self: center; color: #48525c; }
.cp-task[aria-expanded="true"] .cp-chevron { transform: rotate(180deg); }
.cp-state { color: #48525c; font-size: 13px; font-weight: 600; white-space: nowrap; }
.cp-state:is([data-state="running"], [data-state="done"], [data-state="published"]) { color: #276392; }
.cp-state:is([data-state="blocked"], [data-state="failed"], [data-state="pending_approval"]), .cp-warning { color: light-dark(#7a5904, #f3c66b); }
.cp-preview, .cp-warning { margin: -4px 14px 12px 34px; font-size: 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.cp-preview { color: light-dark(#48525c, #a9b1b9); }
.cp-dot { width: 9px; height: 9px; border-radius: 50%; background: #7c8590; }
.cp-dot[data-group="attention"] { background: #7a5904; }
.cp-dot:is([data-group="running"], [data-group="done"]) { background: #006f2c; }
.cp-detail {
  display: grid; gap: 12px; margin: 0 14px 14px 34px; padding: 14px; border-radius: 6px; background: #f7f7f8; min-width: 0;
  font-size: 15px;
}
.cp-activity { display: grid; gap: 12px; min-width: 0; font-size: 15px; }
.cp-activity h4 { margin: 0 0 2px; font-size: 14px; font-weight: 600; }
.cp-activity p { margin: 0; }
.cp-activity > .cp-warning { margin: 0; }
.cp-text { max-width: 72ch; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.5; }
.cp-original summary { color: light-dark(#48525c, #a9b1b9); font-size: 14px; cursor: pointer; }
.cp-original .cp-text { margin-top: 6px; }
.cp-needs { display: grid; gap: 4px; color: light-dark(#7a5904, #f3c66b); }
.cp-needs .cp-text { color: inherit; }
.cp-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; font-size: 14px; }
.cp-row span, .cp-row time { color: light-dark(#48525c, #a9b1b9); }
.cp-list > li { padding: 6px 0; }
.cp-list > li + li { border-top: 1px solid #e0e0e0; }
.cp-loading { color: light-dark(#48525c, #a9b1b9); font-size: 14px; }

/* A task's comments: task-thread.css */
.task-comments { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
.task-comments > li { display: grid; gap: 6px; }
.task-comments > li + li { padding-top: 14px; border-top: 1px solid #f0ece6; }
.task-comments time { color: light-dark(#56656b, #a9b1b9); font-size: 12.5px; font-weight: 600; }
.task-comment-heading { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 13.5px; }
.task-comment-heading strong { min-width: 0; overflow: hidden; color: light-dark(#0a2530, #f2f2f2); font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.task-comment-heading time { flex: none; margin-left: auto; }
.task-comment-avatar {
  display: grid; flex: none; place-items: center; width: 26px; height: 26px; border-radius: 50%;
  background: radial-gradient(circle at 34% 28%, #fff0bf 0%, #ffe18e 60%, #f4cc5e 100%);
  box-shadow: 0 0 0 2px #fff, 0 3px 6px -3px rgba(10, 37, 48, 0.35); color: #0a2530; font-size: 10px; font-weight: 600;
}
.task-comments > li > .task-detail-text { padding-left: 34px; }
.task-thread { display: grid; gap: 16px; }
.task-thread section { display: grid; gap: 8px; min-width: 0; }
.task-thread h4 { margin: 0; color: light-dark(#56656b, #a9b1b9); font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
.task-detail-text { margin: 0; color: light-dark(#3e4d53, #d4d8dc); font-size: 14px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.kanban-summary.task-detail-text { color: light-dark(#0a2530, #f2f2f2); font-weight: 700; }
.task-thread-note { margin: 0; color: light-dark(#56656b, #a9b1b9); font-size: 13px; }

/* A review in Approvals, in the flat look (approvals.css). */
.ap-d { display: flex; flex-direction: column; gap: 14px; min-width: 0; color: light-dark(#14232e, #f2f2f2); }
.ap-dh { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.ap-pill {
  display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 8px; background: #f0efeb; color: #45515c;
  font-size: 11px; font-weight: 600; line-height: normal;
}
.ap-pill::before { width: 6px; height: 6px; border-radius: 999px; background: currentColor; content: ""; }
.ap-pill[data-tone="blocked"] { background: #fde4e4; color: #c4272d; }
.ap-pill[data-tone="running"] { background: #e4eff6; color: #276392; }
.ap-pill[data-tone="done"] { background: #e3f2e7; color: #2f7a45; }
.ap-dh .cp-b { height: auto; padding: 4px 8px; border-radius: 8px; background: #f0efeb; color: #45515c; font-size: 11px; font-weight: 600; }
.ap-by { display: flex; align-items: center; gap: 6px; color: light-dark(#6e6e73, #a9b1b9); font-size: 12.5px; }
.ap-by b { color: light-dark(#0a2530, #f2f2f2); font-weight: 600; }
.q-h { margin: 0; color: light-dark(#1a1a1a, #f2f2f2); font-size: 19px; font-weight: 600; letter-spacing: 0; line-height: 1.3; overflow-wrap: anywhere; }
.ap-waiting { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; border: 1px solid #e5484d4d; border-radius: 12px; background: #fdeeee; }
.ap-waiting > b { color: #c4272d; font-size: 10px; font-weight: 700; letter-spacing: 0.02em; line-height: normal; }
.ap-waiting .q-p { margin: 0; color: #3d3d42; font-size: 13.5px; line-height: 1.55; white-space: pre-line; overflow-wrap: anywhere; }
.ap-waiting .q-details { margin: 0; color: #5a5a5f; font-size: 12.5px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.q-c { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.q-o {
  display: flex; flex-direction: row; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid #e3e2de; border-radius: 12px;
  background: #fff; color: inherit; font: inherit; text-align: left; cursor: pointer; box-shadow: none;
}
.q-o:not(:disabled):hover { border-color: #c9c6bf; background: #f6f5f2; box-shadow: none; }
.q-o:disabled { cursor: default; opacity: 0.6; }
.q-o .qi { display: flex; flex: none; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; color: #0a2530; }
.q-o .qi svg { width: 17px; height: 17px; }
.q-o .qi[data-tone="lemon"] { background: linear-gradient(180deg, #fff0bf 0%, #ffe18e 55%); }
.q-o .qi[data-tone="mint"] { background: linear-gradient(180deg, #d3f3df 0%, #aee6c4 55%); }
.q-o .qi[data-tone="sand"] { background: linear-gradient(180deg, #f4f2ee 0%, #e8e4dd 55%); }
.q-o strong { flex: 1; min-width: 0; color: #1a1a1a; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.q-o em { flex: none; margin: 0; color: #6e6e73; font-size: 12px; font-style: normal; font-weight: 500; }
.askb {
  display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; border: 1px solid #e3e2de; border-radius: 12px; background: #fff;
  box-shadow: inset 0 1px 2px #8c85781a;
}
.askb:focus-within { border-color: #c9c6bf; }
.askb input {
  flex: 1; min-width: 0; height: 28px; padding: 0; border: 0; border-radius: 0; outline: none; background: transparent; color: #1a1a1a;
  font: inherit; font-size: 14px;
}
.askb input:focus-visible { outline: none; }
.askb input::placeholder { color: #9a978f; }
.askb .qb { flex: none; padding: 0 4px; }
.ap-send {
  display: inline-flex; flex: none; align-items: center; justify-content: center; width: 28px; min-width: 0; height: 28px; padding: 0;
  border: 0; border-radius: 8px; background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%);
  color: #fff; box-shadow: 0 3px 8px #1f334038; cursor: pointer;
}
.ap-send:hover:not(:disabled) { background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); filter: brightness(1.15); }
.ap-send:disabled { cursor: default; opacity: 0.55; }
.ap-send svg { width: 14px; height: 14px; }
.ap-acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; padding-top: 2px; }
.cb {
  display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 6px; height: auto; padding: 8px 14px;
  border: 1px solid #e3e2de; border-radius: 11px; background: #fff; color: #1a1a1a; font: inherit; font-size: 13px; font-weight: 600;
  line-height: 18px; white-space: nowrap; cursor: pointer; box-shadow: none;
}
.cb svg { width: 14px; height: 14px; }
.cb:not(:disabled):hover { background: #f6f5f2; }
.cb.pri {
  border: 0; background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); color: #fff;
  box-shadow: 0 3px 8px #1f334038;
}
.cb.pri:not(:disabled):hover { background: linear-gradient(180deg, rgb(69, 66, 63) 0%, rgb(38, 36, 34) 55%, rgb(21, 20, 19) 100%); filter: brightness(1.15); }
.cb:disabled { cursor: default; opacity: 0.55; }
.qb { padding: 0; border: 0; border-radius: 0; background: none; color: #3e4d53; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.qb:hover:not(:disabled) { background: none; color: #0a2530; text-decoration: underline; }
.qb:disabled { cursor: default; opacity: 0.5; text-decoration: none; }
.q-thread, .tech { min-width: 0; }
.q-thread summary, .tech summary {
  display: inline-flex; align-items: center; gap: 6px; color: light-dark(#6e6e73, #a9b1b9); font-size: 12.5px; font-weight: 600; list-style: none; cursor: pointer;
}
.q-thread summary::-webkit-details-marker, .tech summary::-webkit-details-marker { display: none; }
.q-thread[open] summary svg, .tech[open] summary svg { transform: rotate(180deg); }
.q-thread .task-thread { margin-top: 10px; padding: 14px 16px; border-radius: 12px; background: #f6f5f2; color: #000; color-scheme: light; }
.tech pre {
  margin: 10px 0 0; padding: 12px 14px; border-radius: 12px; background: #f6f5f2; color: #3e4d53;
  font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere;
}
.cp-detail .q-o, .cp-detail .askb { background: #fff; }
.cp-detail .q-thread .task-thread { background: #fff; }

.flash {
  display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 14px; background: linear-gradient(180deg, #e7f7ec 0%, #d6f1e0 100%);
  color: #245a40; font-size: 14px; font-weight: 700;
}
.flash svg { flex: none; color: #2e9e62; }
.tk-sending { margin: 0; color: light-dark(#56656b, #a9b1b9); font-size: 13px; font-weight: 600; }
`,
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list, svg = O.svg;
  var opened = {}, drafts = {}, notes = {}, loading = {}, busy = {};
  var filter = "all", refreshing = false, refreshNote = "";

  // ---- Icons (lucide-react path data)
  var ICONS = {
    chevronDown: ["m6 9 6 6 6-6"],
    refresh: ["M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"],
    arrowUp: ["m5 12 7-7 7 7", "M12 19V5"],
    arrowRight: ["M5 12h14", "m12 5 7 7-7 7"],
    check: ["M20 6 9 17l-5-5"],
    x: ["M18 6 6 18", "m6 6 12 12"],
    rotate: ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5"],
    keyRound: ["M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z",
      ["circle", { cx: "16.5", cy: "7.5", r: ".5", fill: "currentColor" }]],
    upload: ["M12 3v12", "m17 8-5-5-5 5", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"],
    plug: ["M12 22v-5", "M15 8V2", "M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1z", "M9 8V2"],
    coins: ["M13.744 17.736a6 6 0 1 1-7.48-7.48", "M15 6h1v4", "m6.134 14.768.866-.5 2 3.464", ["circle", { cx: "16", cy: "8", r: "6" }]],
    calendarClock: ["M16 14v2.2l1.6 1", "M16 2v3", "M21 7.338V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h2.338", "M3 9h5.859", "M8 2v3",
      ["circle", { cx: "16", cy: "16", r: "6" }]],
    skipForward: ["M21 4v16", "M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z"],
    circleCheck: [["circle", { cx: "12", cy: "12", r: "10" }], "m9 12 2 2 4-4"]
  };
  function icon(name, size, stroke, cls) {
    return svg("svg", { class: cls, width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": stroke || 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
      ICONS[name].map(function (part) { return typeof part === "string" ? svg("path", { d: part }) : svg(part[0], part[1]); }));
  }

  // ---- Console helpers, ported (lib/campaign-task-groups.ts, components/campaign-progress.tsx, lib/agent-name.ts, lib/tasks.ts)
  var GROUPS = [{ id: "attention", label: "Needs attention" }, { id: "running", label: "In progress" }, { id: "todo", label: "To do" }, { id: "done", label: "Done" }];
  var ORDER = { attention: 0, running: 1, todo: 2, done: 3 };
  function taskGroup(status) {
    if (status === "running" || status === "done") return status;
    if (status === "blocked" || status === "review" || status === "failed" || status === "triage") return "attention";
    return "todo";
  }
  var NAMES = { running: "In progress", ready: "Ready", todo: "To do", triage: "Triage", review: "In review",
    pending_approval: "Needs approval", ok: "Succeeded", error: "Failed", delivery_failed: "Delivery failed",
    claimed: "Agent started", completed: "Completed", gave_up: "Retries exhausted", rate_limited: "Waiting to try again" };
  function label(value) {
    value = str(value);
    return Object.prototype.hasOwnProperty.call(NAMES, value) ? NAMES[value] : value ? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ") : "Unknown";
  }
  function agentName(id) {
    id = str(id);
    var role = id.split("__").pop() || id;
    return role.split(/[-_]+/).filter(Boolean).map(function (word) { return word.charAt(0).toUpperCase() + word.slice(1); }).join(" ") || id;
  }
  function initials(name) {
    var parts = str(name).match(/[A-Za-z0-9\\u00C0-\\u024F]+/g) || [];
    var first = parts[0] || "?";
    return (parts[1] ? first.charAt(0) + parts[1].charAt(0) : first.slice(0, 2)).toUpperCase();
  }
  function toDate(value) {
    if (value === null || value === undefined || value === "") return null;
    var date = typeof value === "number" ? new Date(value < 100000000000 ? value * 1000 : value) : new Date(String(value));
    return isNaN(date.getTime()) ? null : date;
  }
  function shortDate(value) {
    var date = toDate(value);
    if (!date) return "";
    try { return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" }).format(date); } catch (e) { return ""; }
  }
  function relative(value) {
    var date = toDate(value);
    if (!date) return "";
    var units = [[60, "s"], [60, "min"], [24, "h"], [7, "day"], [Infinity, "week"]];
    var n = Math.round((date.getTime() - Date.now()) / 1000), future = n > 0, unit = "s";
    n = Math.abs(n);
    if (n < 45) return future ? "in a moment" : "just now";
    for (var i = 0; i < units.length; i++) { unit = units[i][1]; if (n < units[i][0]) break; n = Math.round(n / units[i][0]); }
    var text = n + " " + unit + (n !== 1 && (unit === "day" || unit === "week") ? "s" : "");
    return future ? "in " + text : text + " ago";
  }
  function timeNode(value, text) {
    var date = toDate(value);
    return date ? h("time", { datetime: date.toISOString(), title: O.dateTime(value), text: text }) : null;
  }
  var squash = function (text) { return str(text).replace(/\\s+/g, " ").trim().toLowerCase(); };
  function isRunFailure(text) {
    return /^(?:pid \\d+ (?:killed|not alive)|stale_lock=)|\\bexited (?:with code -?\\d+|cleanly \\(rc=0\\))|\\bprotocol violation\\b|Worker's last output:|Traceback \\(most recent call last\\)/i
      .test(str(text).trim());
  }
  function blockedReason(blockReason, failure) {
    return [str(blockReason), str(failure)].map(function (v) { return v.trim(); }).filter(function (v) { return v && !/^[a-z][a-z0-9_]*$/.test(v); })[0] || "";
  }
  function stoppedSummary(reason) {
    return /exited with code 1(?:30|43)\\b|interrupted/i.test(reason)
      ? "Its run was stopped before it finished, for example by a restart, so OMA paused the task."
      : "Its runs kept failing, so OMA paused the task.";
  }
  function plain(text) { text = str(text).trim(); return text && !/^[a-z][a-z0-9_]*$/.test(text) && !isRunFailure(text) ? text : ""; }
  /** What a blocked task's card says (lib/server/campaign-blockers.ts blockerText). */
  function blocker(data) {
    var task = O.isObject(data.task) ? data.task : {};
    var block = O.isObject(data.block) ? data.block : null;
    var options = block ? list(block.options) : [];
    var reason = blockedReason(data.blockReason, task.failure) || str(data.userSummary).trim() || blockedReason("", task.failure);
    var stopped = Boolean(str(data.stopSummary).trim()) || (!options.length && isRunFailure(reason));
    var comments = list(data.comments), asked = null;
    if (!stopped) for (var i = comments.length - 1; i >= 0; i--) {
      if (squash(comments[i].body).indexOf(squash(reason).slice(0, 200)) === 0) { asked = comments[i]; break; }
    }
    var summary = stopped ? str(data.stopSummary).trim() || stoppedSummary(reason)
      : [asked && asked.userSummary, reason, data.userSummary].map(plain).filter(Boolean)[0] || "The agent needs an answer before it can continue.";
    var details = !stopped && reason && squash(reason) !== squash(summary) ? reason : "";
    return { block: block, options: stopped ? [] : options, stopped: stopped, summary: summary, details: details, reason: reason };
  }
  function answerIcon(text) {
    if (/sign ?in|log ?in|password|key/i.test(text)) return "keyRound";
    if (/\\bupload|\\bmyself\\b/i.test(text)) return "upload";
    if (/connect|plug|install/i.test(text)) return "plug";
    if (/budget|raise|spend|\\$|€|£|pay/i.test(text)) return "coins";
    if (/wait|later|until|tomorrow|next week|month/i.test(text)) return "calendarClock";
    if (/skip|drop|ignore/i.test(text)) return "skipForward";
    if (/^(no|don[’']t|stop|cancel)\\b/i.test(text)) return "x";
    if (/^(yes|ok|approve|go ahead|continue|do it)\\b/i.test(text)) return "check";
    return "arrowRight";
  }
  var TONES = ["lemon", "mint", "sand"];

  // ---- Calls
  function keyOf(board, id) { return str(board) + "/" + str(id); }
  function read(board, id) {
    var key = keyOf(board, id);
    loading[key] = true;
    O.render();
    return O.hold("open/" + key, O.callTool("read_kanban_task", { board: board, task_id: id }).then(function (answer) {
      loading[key] = false;
      opened[key] = answer.data;
      O.render();
    }, function (error) {
      loading[key] = false;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    }));
  }
  function send(board, id, which, tool, args) {
    var key = keyOf(board, id);
    busy[key] = which;
    notes[key] = { text: "Sending…", tone: "muted" };
    O.render();
    O.hold("task/" + key + "#" + which, O.callTool(tool, Object.assign({ board: board, task_id: id }, args)).then(function (answer) {
      busy[key] = null;
      drafts[key] = "";
      var message = answer.data && answer.data.message ? answer.data.message : "Sent.";
      return read(board, id).then(function () { notes[key] = { text: message, tone: "ok" }; O.render(); });
    }, function (error) {
      busy[key] = null;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    }));
  }
  function refresh() {
    refreshing = true;
    refreshNote = "";
    O.render();
    O.hold("refresh", O.callTool("list_kanban_tasks", O.isObject(O.view.input) ? O.view.input : {}).then(function (answer) {
      refreshing = false;
      O.show(answer.result);
    }, function (error) {
      refreshing = false;
      refreshNote = error.message;
      O.render();
    }));
  }

  // ---- Pieces
  function noteNode(key) {
    var note = notes[key];
    if (!note) return null;
    if (note.tone === "ok") return h("div", { class: "flash", role: "status" }, [icon("circleCheck", 18, 2.4), note.text]);
    if (note.tone === "error") return h("p", { class: "ds-problem", role: "alert", text: note.text });
    return h("p", { class: "tk-sending", role: "status", text: note.text });
  }
  /** KanbanBody, expanded: the agent's plain summary, then the full text when it says more. */
  function kanbanExpanded(body, summary) {
    summary = str(summary).trim();
    var full = str(body).trim() && str(body).trim() !== summary ? str(body) : "";
    return [summary ? h("p", { class: "kanban-summary task-detail-text", text: summary }) : null,
      full ? h("p", { class: "task-detail-text", text: full }) : null];
  }
  function commentList(comments) {
    return h("ol", { class: "task-comments" }, comments.map(function (comment) {
      var author = comment.author ? agentName(comment.author) : "Unknown author";
      return h("li", {}, [
        h("div", { class: "task-comment-heading" }, [
          h("span", { class: "task-comment-avatar", "aria-hidden": "true", text: initials(author) }),
          h("strong", { title: str(comment.author) || null, text: author }),
          comment.at ? timeNode(comment.at, shortDate(comment.at)) : null
        ]),
        kanbanExpanded(comment.body, comment.userSummary)
      ]);
    }));
  }
  function threadNode(data, withTask) {
    var comments = list(data.comments), omitted = Number(data.commentsOmitted) || 0;
    var body = str(data.body), summary = str(data.userSummary);
    return h("div", { class: "task-thread" }, [
      withTask && (body.trim() || summary.trim()) ? h("section", { "aria-label": "Original task description" }, [h("h4", { text: "Task" }), kanbanExpanded(body, summary)]) : null,
      h("section", { "aria-label": "Comments" }, [
        h("h4", { text: "Comments" }),
        omitted > 0 ? h("p", { class: "task-thread-note", text: omitted + " older " + (omitted === 1 ? "comment isn’t" : "comments aren’t") + " shown here." }) : null,
        comments.length ? commentList(comments) : h("p", { class: "task-thread-note", text: "No comments yet." })
      ])
    ]);
  }
  /** AskBox: one line and a round send button. */
  function askBox(key, placeholder, sendLabel, onSend, extra) {
    var input, button;
    var pending = Boolean(busy[key]);
    function go() {
      var text = str(drafts[key]).trim();
      if (!text) { notes[key] = { text: "Write your " + (sendLabel === "Comment" ? "comment" : "answer") + " first.", tone: "error" }; O.render(); return; }
      onSend(text);
    }
    input = h("input", { "aria-label": placeholder, placeholder: placeholder, value: drafts[key] || "", maxlength: 4000, disabled: pending,
      onInput: function (event) { drafts[key] = event.target.value; O.disable(button, pending || !str(drafts[key]).trim()); },
      onKeydown: function (event) { if (event.key === "Enter") { event.preventDefault(); go(); } } });
    button = h("button", { type: "button", class: "ap-send", busy: "task/" + key + "#" + (sendLabel === "Comment" ? "comment" : "note"), "aria-label": sendLabel, title: sendLabel, disabled: pending || !str(drafts[key]).trim(), onClick: go },
      [icon("arrowUp", 17, 2.6)]);
    return h("div", { class: "askb oma-write" }, [input, extra || null, button]);
  }
  function technical(board, id, task, info) {
    var block = info.block;
    var lines = ["Task " + board + "/" + id, task.assignee ? "Assigned to " + task.assignee : "",
      block ? "Open question: event " + block.event + ", " + list(block.options).length + " " + (list(block.options).length === 1 ? "answer" : "answers") + " offered"
        : "The open question couldn’t be read.",
      info.reason && info.reason !== info.summary && !info.details ? "\\n" + (info.stopped ? "Last error" : "Reason") + ":\\n" + info.reason : ""].filter(Boolean);
    return h("details", { class: "tech" }, [h("summary", {}, [icon("chevronDown", 15, 2.6), "Technical details"]), h("pre", { text: lines.join("\\n") })]);
  }

  /** TaskBlocker: what it waits on, the answers offered, a box for anything else, the thread folded away. */
  function blockedBody(board, id, data) {
    var key = keyOf(board, id);
    var task = O.isObject(data.task) ? data.task : {};
    var info = blocker(data);
    var agent = task.assignee ? agentName(task.assignee) : "the agent";
    var pending = busy[key];
    var size = list(data.comments).length + (Number(data.commentsOmitted) || 0);
    var placeholder = info.stopped ? "Or tell " + agent + " what to do differently"
      : info.options.length ? "Or tell " + agent + " something else" : "How should " + agent + " unblock this?";
    return [
      h("div", { class: "ap-waiting" }, [
        h("b", { text: info.stopped ? "WHY IT STOPPED" : "WAITING ON YOU" }),
        h("p", { class: "q-p", text: info.summary }),
        info.details ? h("p", { class: "q-details", text: info.details }) : null
      ]),
      h("details", { class: "q-thread" }, [
        h("summary", {}, [icon("chevronDown", 15, 2.6), "Task and comments (" + size + ")"]),
        threadNode(data, true)
      ]),
      info.stopped && info.block ? h("div", { class: "ap-acts oma-write" }, [
        h("button", { type: "button", class: "cb pri", busy: "task/" + key + "#retry", disabled: Boolean(pending), onClick: function () {
          send(board, id, "retry", "answer_blocked_task", { block_event: info.block.event, instructions: "Try again from where the last run stopped." });
        } }, [icon("rotate", 16, 2.6), pending === "retry" ? "Starting…" : "Try again"])
      ]) : null,
      info.block && info.options.length ? h("div", { class: "q-c oma-write", role: "group", "aria-label": "Answers the agent offered" },
        info.options.map(function (option, index) {
          return h("button", { type: "button", class: "q-o", busy: "task/" + key + "#option-" + index, disabled: Boolean(pending), onClick: function () {
            send(board, id, "option-" + index, "answer_blocked_task", { block_event: info.block.event, option: index });
          } }, [
            h("span", { class: "qi", "data-tone": TONES[index % TONES.length] }, [icon(answerIcon(str(option)), 22, 2)]),
            h("strong", { text: option }),
            h("em", { "data-spin": "", text: pending === "option-" + index ? "Sending…" : "Choose this →" })
          ]);
        })) : null,
      info.block ? askBox(key, placeholder, "Send", function (text) {
        send(board, id, "note", "answer_blocked_task", { block_event: info.block.event, instructions: text });
      }, h("button", { type: "button", class: "qb", busy: "task/" + key + "#comment", disabled: Boolean(pending), title: "Post it as a comment instead of an answer", onClick: function () {
        var text = str(drafts[key]).trim();
        if (!text) { notes[key] = { text: "Write a comment first.", tone: "error" }; O.render(); return; }
        send(board, id, "comment", "comment_on_task", { comment: text });
      }, text: "Comment" })) : askBox(key, "Comment for " + agent, "Comment", function (text) {
        send(board, id, "comment", "comment_on_task", { comment: text });
      }),
      noteNode(key),
      technical(board, id, task, info)
    ];
  }

  /** TaskDetail: the task as written, why it waits, its runs, then its comments and a box to add one. */
  function activityBody(board, id, data) {
    var key = keyOf(board, id);
    var task = O.isObject(data.task) ? data.task : {};
    var summary = str(data.userSummary).trim(), body = str(data.body);
    var runs = list(data.runs);
    var agent = task.assignee ? agentName(task.assignee) : "the agent";
    return [
      summary ? h("p", { class: "cp-text", text: summary }) : body.trim() ? h("p", { class: "cp-text", text: body }) : null,
      summary && body.trim() && body.trim() !== summary ? h("details", { class: "cp-original" }, [h("summary", { text: "Original task description" }),
        h("p", { class: "cp-text", text: body })]) : null,
      data.blockReason && !isRunFailure(data.blockReason) && blockedReason(data.blockReason, "") ? h("div", { class: "cp-needs" }, [h("strong", { text: "Needs you" }),
        h("p", { class: "cp-text", text: data.blockReason })]) : null,
      data.stopSummary ? h("p", { class: "cp-warning", text: data.stopSummary }) : null,
      task.failure ? h("p", { class: "cp-warning", text: task.failure }) : null,
      runs.length ? h("div", {}, [h("h4", { text: "Recent run attempts" }), h("ul", { class: "cp-list" }, runs.map(function (run) {
        return h("li", {}, [h("div", { class: "cp-row" }, [
          h("strong", { text: label(run.outcome || run.status) }),
          run.profile ? h("span", { text: agentName(run.profile) }) : null,
          timeNode(run.endedAt || run.startedAt, O.dateTime(run.endedAt || run.startedAt))
        ])]);
      }))]) : null,
      threadNode(data, false),
      askBox(key, "Comment for " + agent, "Comment", function (text) { send(board, id, "comment", "comment_on_task", { comment: text }); }),
      noteNode(key)
    ];
  }
  function detailBody(board, id, data) {
    var task = O.isObject(data.task) ? data.task : {};
    return task.status === "blocked" ? blockedBody(board, id, data) : h("div", { class: "cp-activity" }, activityBody(board, id, data));
  }

  function taskInfo(task) {
    if (task.createdAt) return ["Added ", timeNode(task.createdAt, relative(task.createdAt))];
    return null;
  }
  function taskRow(task, several) {
    var key = keyOf(task.board, task.id);
    var open = opened[key];
    var group = taskGroup(task.status);
    return h("li", { "data-open": open ? "" : null }, [
      h("button", { type: "button", class: "cp-task", busy: "open/" + key, "aria-expanded": open ? "true" : "false", disabled: loading[key],
        title: open ? "Close" : "Open", "aria-label": (open ? "Close " : "Open ") + (str(task.title) || "Untitled task"), onClick: function () {
          if (open) { opened[key] = null; O.render(); } else read(task.board, task.id);
        } }, [
        h("span", { class: "cp-dot", "data-group": group, "aria-hidden": "true" }),
        h("span", { class: "cp-task-title", text: str(task.title) || "Untitled task" }),
        h("span", { class: "cp-state", "data-state": task.status, text: task.status === "blocked" ? "Needs you" : label(task.status) }),
        icon("chevronDown", 16, 2, "cp-chevron"),
        h("span", { class: "cp-task-meta" }, [
          h("span", { class: "cp-assignee", text: task.assignee ? agentName(task.assignee) : "Unassigned" }),
          several && task.boardName ? h("span", { text: task.boardName }) : null,
          h("span", { "data-spin": "" }, loading[key] ? "Opening…" : taskInfo(task)),
          task.commentCount ? h("span", { text: task.commentCount + (task.commentCount === 1 ? " comment" : " comments") }) : null
        ])
      ]),
      !open && task.summary ? h("p", { class: "cp-preview", text: task.summary }) : null,
      open ? h("div", { class: "cp-detail" }, detailBody(task.board, task.id, open)) : !open && notes[key] ? h("div", { class: "cp-detail" }, [noteNode(key)]) : null
    ]);
  }

  O.start("tasks", function (view) {
    var data = O.isObject(view.data) ? view.data : {};

    // One task: the review Approvals opens for it.
    if (O.isObject(data.task)) {
      var input = view.input || {};
      var board = str(input.board), id = str(data.task.id) || str(input.task_id);
      var key = keyOf(board, id);
      if (!opened[key]) opened[key] = data;
      var current = opened[key];
      var task = O.isObject(current.task) ? current.task : {};
      var blocked = task.status === "blocked";
      var info = blocked ? blocker(current) : null;
      var pill = blocked ? (info.stopped ? "Paused by OMA" : "Needs you") : str(current.statusLabel) || label(task.status);
      return h("section", { class: "ap-d", "aria-live": "polite" }, [
        h("div", { class: "ap-dh" }, [
          h("strong", { class: "ap-pill", "data-tone": blocked ? "blocked" : taskGroup(str(task.status)) === "attention" ? "blocked" : str(task.status), text: pill }),
          board ? h("span", { class: "cp-b", text: board }) : null
        ]),
        h("div", { class: "ap-by" }, [
          h("span", { class: "task-comment-avatar", "aria-hidden": "true", text: initials(task.assignee ? agentName(task.assignee) : "OMA") }),
          h("span", {}, [h("b", { text: task.assignee ? agentName(task.assignee) : "OMA" }),
            task.createdAt ? [" · ", timeNode(task.createdAt, relative(task.createdAt))] : null])
        ]),
        h("h2", { class: "q-h", text: str(task.title) || id }),
        loading[key] ? h("p", { class: "tk-sending", text: "Loading task activity…" }) : null,
        detailBody(board, id, current)
      ]);
    }

    // Every task, as the campaign's Tasks section lists them.
    var boards = list(data.boards);
    var unavailable = boards.filter(function (b) { return b.unavailable; });
    var tasks = [];
    list(data.groups).forEach(function (group) {
      list(group.tasks).forEach(function (task) { tasks.push(Object.assign({ status: group.status, statusLabel: group.label }, task)); });
    });
    var totals = { all: tasks.length, attention: 0, running: 0, todo: 0, done: 0 };
    tasks.forEach(function (task) { totals[taskGroup(task.status)]++; });
    if (filter !== "all" && !totals[filter]) filter = "all";
    var shown = tasks.map(function (task, index) { return { task: task, index: index }; })
      .filter(function (row) { return filter === "all" || taskGroup(row.task.status) === filter; })
      .sort(function (a, b) { return ORDER[taskGroup(a.task.status)] - ORDER[taskGroup(b.task.status)] || a.index - b.index; })
      .map(function (row) { return row.task; });
    var several = boards.length > 1;
    var where = boards.length === 1 ? str(boards[0].name) || str(boards[0].slug) : boards.length + " boards";
    var current = GROUPS.filter(function (g) { return g.id === filter; })[0];

    return h("section", { class: "cp", "aria-label": "Tasks" }, [
      h("header", { class: "cp-header" }, [
        h("div", {}, [
          h("h2", { text: "Tasks" }),
          h("p", { class: "cp-live", "data-error": unavailable.length || refreshNote ? "" : null }, [h("span", { "aria-hidden": "true" }),
            refreshing ? "Loading…" : where])
        ]),
        h("button", { type: "button", class: "ds-cushion", busy: "refresh", disabled: refreshing, onClick: refresh }, [icon("refresh", 15, 2), " Refresh"])
      ]),
      refreshNote ? h("p", { class: "ds-problem", role: "status", text: refreshNote }) : null,
      unavailable.length ? h("p", { class: "ds-problem", role: "status", text: "Couldn’t read: " + unavailable.map(function (b) { return str(b.name) || str(b.slug); }).join(", ") + "." }) : null,
      !tasks.length ? h("div", { class: "cp-empty-state" }, [h("p", {}, [h("strong", { text: "No tasks yet." }), " Tasks appear here as the campaign’s agents add them to Kanban."])]) : [
        h("div", { class: "cp-summary", role: "group", "aria-label": "Filter tasks by status" }, GROUPS.map(function (g) {
          return h("button", { type: "button", "data-group": g.id, "aria-pressed": filter === g.id ? "true" : "false",
            disabled: totals[g.id] === 0 && filter !== g.id, onClick: function () { filter = filter === g.id ? "all" : g.id; O.render(); } }, [
            h("span", { class: "cp-summary-label", text: g.label }),
            h("span", { class: "cp-summary-count", text: String(totals[g.id]) })
          ]);
        })),
        h("div", { class: "cp-tools" }, [h("p", {}, filter === "all" ? "All " + totals.all + " tasks"
          : [shown.length + " of " + totals.all + " tasks · " + (current ? current.label : ""), " · ",
            h("button", { type: "button", class: "cp-link", text: "Show all", onClick: function () { filter = "all"; O.render(); } })])]),
        shown.length ? h("ul", { class: "cp-tasks" }, shown.map(function (task) { return taskRow(task, several); }))
          : h("p", { class: "cp-empty", text: "No tasks match this status." })
      ]
    ]);
  });
})();
`,
};
