/**
 * Kanban tasks: `list_kanban_tasks` (grouped by status) and `read_kanban_task` (one task with its thread). A task
 * opens in place; the owner comments with `comment_on_task` and answers a blocked one with `answer_blocked_task`.
 */

import type { WidgetSource } from "./types";

export const tasksWidget: WidgetSource = {
  title: "OMA tasks",
  description: "Kanban tasks by status; open one to read its thread, comment, or answer it when it is blocked on you.",
  script: `
(function () {
  var O = window.OMA, h = O.h, str = O.str, list = O.list;
  var opened = {}, drafts = {}, notes = {}, loading = {};

  function keyOf(board, id) { return str(board) + "/" + str(id); }
  function read(board, id) {
    var key = keyOf(board, id);
    loading[key] = true;
    O.render();
    return O.callTool("read_kanban_task", { board: board, task_id: id }).then(function (answer) {
      loading[key] = false;
      opened[key] = answer.data;
      O.render();
    }, function (error) {
      loading[key] = false;
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    });
  }
  function send(board, id, button, tool, args) {
    var key = keyOf(board, id);
    button.disabled = true;
    notes[key] = { text: "Sending…", tone: "muted" };
    O.render();
    O.callTool(tool, Object.assign({ board: board, task_id: id }, args)).then(function (answer) {
      drafts[key] = "";
      var message = answer.data && answer.data.message ? answer.data.message : "Sent.";
      return read(board, id).then(function () { notes[key] = { text: message, tone: "ok" }; O.render(); });
    }, function (error) {
      notes[key] = { text: error.message, tone: "error" };
      O.render();
    });
  }

  function detail(board, id, data) {
    var key = keyOf(board, id);
    var task = O.isObject(data.task) ? data.task : {};
    var block = task.status === "blocked" && O.isObject(data.block) ? data.block : null;
    var comments = list(data.comments);
    var post, answer;
    return h("div", { class: "stack" }, [
      data.userSummary || data.body ? h("p", { class: "text", text: str(data.userSummary) || str(data.body) }) : null,
      data.blockReason ? h("div", { class: "notice tone-warning", text: "Blocked: " + data.blockReason }) : null,
      data.stopSummary ? h("div", { class: "notice tone-danger", text: data.stopSummary }) : null,
      task.failure ? h("div", { class: "notice tone-danger", text: task.failure }) : null,
      block && list(block.options).length ? h("div", { class: "row oma-write" }, list(block.options).map(function (option, index) {
        var button = h("button", { text: option, onClick: function () {
          send(board, id, button, "answer_blocked_task", { block_event: block.event, option: index });
        } });
        return button;
      })) : null,
      comments.length ? h("div", { class: "stack" }, [
        h("div", { class: "section-title", text: "Thread" + (data.commentsOmitted ? " (" + data.commentsOmitted + " older left out)" : "") }),
        comments.map(function (comment) {
          return h("div", { class: "quote" }, [h("div", { class: "small", text: [str(comment.author), O.dateTime(comment.at)].filter(Boolean).join(" · ") }),
            h("div", { text: str(comment.userSummary) || str(comment.body) })]);
        })
      ]) : null,
      h("div", { class: "stack oma-write" }, [
        h("textarea", { value: drafts[key] || "", maxlength: 4000, placeholder: block ? "Your answer or instructions" : "Comment for the task's agent",
          onInput: function (event) { drafts[key] = event.target.value; } }),
        h("div", { class: "row" }, [
          block ? answer = h("button", { class: "primary", text: "Send as answer", onClick: function () {
            if (!str(drafts[key]).trim()) { notes[key] = { text: "Write your answer first.", tone: "error" }; O.render(); return; }
            send(board, id, answer, "answer_blocked_task", { block_event: block.event, instructions: str(drafts[key]).trim() });
          } }) : null,
          post = h("button", { class: block ? "" : "primary", text: "Comment", onClick: function () {
            if (!str(drafts[key]).trim()) { notes[key] = { text: "Write a comment first.", tone: "error" }; O.render(); return; }
            send(board, id, post, "comment_on_task", { comment: str(drafts[key]).trim() });
          } })
        ])
      ])
    ]);
  }

  function taskRow(task) {
    var key = keyOf(task.board, task.id);
    var open = opened[key];
    return h("div", { class: "card" }, [
      h("div", { class: "row spread" }, [
        h("strong", { text: str(task.title) || str(task.id) }),
        h("div", { class: "row" }, [task.commentCount ? O.badge(task.commentCount + " comments") : null, O.statusBadge(task.status, task.statusLabel)])
      ]),
      h("div", { class: "muted small", text: [str(task.boardName), str(task.assignee), O.dateTime(task.createdAt)].filter(Boolean).join(" · ") }),
      !open && task.summary ? h("p", { class: "muted", text: task.summary }) : null,
      h("div", { class: "row" }, [h("button", { text: open ? "Close" : loading[key] ? "Opening…" : "Open", disabled: loading[key], onClick: function () {
        if (open) { opened[key] = null; O.render(); } else read(task.board, task.id);
      } })]),
      open ? detail(task.board, task.id, open) : null,
      notes[key] ? h("div", { class: "status " + notes[key].tone, text: notes[key].text }) : null
    ]);
  }

  O.start("tasks", function (view) {
    var data = O.isObject(view.data) ? view.data : {};
    if (O.isObject(data.task)) {
      var board = str((view.input || {}).board), id = str(data.task.id) || str((view.input || {}).task_id);
      var key = keyOf(board, id);
      if (!opened[key]) opened[key] = data;
      var current = opened[key];
      return [
        h("div", { class: "row spread" }, [h("h1", { text: str(current.task.title) || id }), O.statusBadge(current.task.status, current.statusLabel)]),
        h("div", { class: "muted small", text: [board, str(current.task.assignee), O.dateTime(current.task.createdAt)].filter(Boolean).join(" · ") }),
        detail(board, id, current),
        notes[key] ? h("div", { class: "status " + notes[key].tone, text: notes[key].text }) : null
      ];
    }
    var groups = list(data.groups);
    var unavailable = list(data.boards).filter(function (board) { return board.unavailable; });
    return [
      h("div", { class: "row spread" }, [h("h1", { text: "Tasks" }), h("span", { class: "muted small", text: list(data.boards).length + " boards" })]),
      unavailable.length ? h("div", { class: "notice tone-warning", text: "Couldn’t read: " + unavailable.map(function (board) { return str(board.name) || str(board.slug); }).join(", ") }) : null,
      !groups.length ? h("p", { class: "muted", text: "No tasks." }) : null,
      groups.map(function (group) {
        return h("div", { class: "stack" }, [h("div", { class: "section-title", text: (str(group.label) || O.words(group.status)) + " · " + list(group.tasks).length }),
          list(group.tasks).map(function (task) { return taskRow(Object.assign({ status: group.status, statusLabel: group.label }, task)); })]);
      })
    ];
  });
})();
`,
};
