"""Tool schemas for tools.kanban_tools (model-facing; strings are byte-frozen)."""
from __future__ import annotations

from typing import Any

from hermes_cli.kanban_workflow import ARCHIVED, DEFAULT_WORKFLOW

KANBAN_LIST_DEFAULT_LIMIT = 50
KANBAN_LIST_MAX_LIMIT = 200

_DESC_TASK_ID_DEFAULT = (
    "Task id. If omitted, defaults to HERMES_KANBAN_TASK from the env — the "
    "task the dispatcher spawned you to work on. That default only exists for "
    "a dispatcher-spawned worker; any other caller has no default and must "
    "pass an explicit task_id (use kanban_list to discover ids)."
)

_DESC_BOARD = (
    "Kanban board slug to target. When omitted, the call resolves the "
    "active board the usual way: HERMES_KANBAN_DB env → "
    "HERMES_KANBAN_BOARD env → the 'current' symlink under the kanban "
    "home → 'default'. Pass an explicit slug only when the caller (e.g. "
    "a Telegram routing layer) needs to override the env-pinned active "
    "board for this one call."
)


def _prop(type_: str, description: str) -> dict[str, str]:
    return {"type": type_, "description": description}


_DESC_USER_SUMMARY = (
    "Summarize the body in one or two plain sentences for the person reading the board. "
    "Lead with what needs doing, what changed, or what's blocked. "
    "Keep important caveats. Don't add facts or present planned work as done. "
    "Skip jargon, internal commands, and credentials. Leave out task and run ids, file paths, "
    "error codes, tool names, and timestamps: the person already sees the card. "
    "When it is about something online the person should look at (a post, a comment, a page), link it in "
    "Markdown, such as [Michelle's comment](https://x.com/michelle/status/123)."
)


def _board_schema_prop() -> dict[str, str]:
    """Schema fragment for the optional ``board`` parameter (one place to tweak)."""
    return _prop("string", _DESC_BOARD)


def _schema(name: str, description: str, properties: dict[str, Any], required: list[str]) -> dict[str, Any]:
    """Build a tool schema; every kanban tool takes an optional trailing ``board``."""
    return {
        "name": name,
        "description": description,
        "parameters": {
            "type": "object",
            "properties": {**properties, "board": _board_schema_prop()},
            "required": required,
        },
    }


KANBAN_SHOW_SCHEMA = _schema(
    "kanban_show",
    (
        "Read a task's full state: body, assignee, parent handoffs, attempts, comments. "
        "It also carries the title and recent events. Use this to (re)orient yourself before "
        "starting work, especially on retries. The response includes a "
        "pre-formatted ``worker_context`` string suitable for inclusion "
        "verbatim in your reasoning. Outside a dispatcher-spawned worker "
        "there is no default task: a bare call returns a pointer to "
        "``kanban_list`` instead of task state."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
    },
    [],
)

KANBAN_LIST_SCHEMA = _schema(
    "kanban_list",
    (
        "List Kanban task summaries so an orchestrator can discover work to route. Supports the same core filters as the CLI: assignee, "
        "status, tenant, include_archived, and limit. Returns compact rows "
        "with ids, title, status, assignee, priority, parent/child ids, and "
        "counts. Bounded, with truncation "
        "metadata. Also recomputes ready tasks before listing, matching the "
        "CLI. Orchestrator-only — dispatcher-spawned task workers never see "
        "this tool."
    ),
    {
        "assignee": _prop("string", "Optional assignee/profile filter."),
        "status": {
            "type": "string",
            "enum": [*DEFAULT_WORKFLOW.keys(), ARCHIVED],
            "description": "Optional task status filter.",
        },
        "tenant": _prop("string", "Optional tenant/project namespace filter."),
        "include_archived": {**_prop("boolean", "Include archived tasks."), "default": False},
        "limit": {**_prop("integer", "Optional maximum rows to return."),
                  "default": KANBAN_LIST_DEFAULT_LIMIT, "maximum": KANBAN_LIST_MAX_LIMIT},
    },
    [],
)

KANBAN_COMPLETE_SCHEMA = _schema(
    "kanban_complete",
    (
        "Mark your current task done with a structured handoff for others. Prefer ``summary`` for a "
        "human-readable 1-3 sentence description of what you did; put "
        "machine-readable facts in ``metadata`` (changed_files, "
        "tests_run, decisions, findings, etc). At least one of "
        "``summary`` or ``result`` is required. If you created new "
        "tasks via ``kanban_create`` during this run, list their ids "
        "in ``created_cards`` — the kernel verifies them so phantom "
        "references are caught before they leak into downstream "
        "automation. If you produced deliverable files (charts, PDFs, "
        "spreadsheets, generated images), list their absolute paths "
        "in ``artifacts`` — the gateway notifier will upload them as "
        "native attachments to the human who subscribed to the task, "
        "so the deliverable lands in their chat alongside the summary "
        "instead of being a path they have to fetch by hand."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "summary": _prop("string", (
                "Human-readable handoff, 1-3 sentences. Appears in "
                "Run History on the dashboard and in downstream "
                "workers' context."
        )),
        "metadata": _prop("object", (
                "Free-form dict of structured facts about this "
                "attempt — {\"changed_files\": [...], \"tests_run\": 12, "
                "\"findings\": [...]}. Surfaced to downstream "
                "workers alongside ``summary``."
        )),
        "result": _prop("string", (
                "Short result log line (legacy field, maps to "
                "task.result). Use ``summary`` instead when "
                "possible; this exists for compatibility with "
                "callers that still set --result on the CLI."
        )),
        "created_cards": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Optional structured manifest of task ids you "
                "created via ``kanban_create`` during this run. "
                "The kernel verifies each id exists and was "
                "created by this worker's profile; any phantom "
                "id blocks the completion with an error listing "
                "what went wrong (auditable in the task's events). "
                "Only list ids you got back from a successful "
                "``kanban_create`` call — do not invent or "
                "remember ids from prose. Omit the field if you "
                "did not create any cards."
            ),
        },
        "artifacts": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Optional list of absolute paths to deliverable "
                "files you produced during this run — generated "
                "charts, PDFs, spreadsheets, images, archives. "
                "Examples: [\"~/.hermes/cache/scratch/q3-revenue.png\", "
                "\"~/.hermes/cache/scratch/report.pdf\"]. The gateway notifier "
                "uploads each path as a native attachment to the "
                "subscribed chat (images embed inline, everything "
                "else uploads as a file) so the deliverable "
                "lands with the completion notification. Skip "
                "intermediate scratch files and references that "
                "are not the deliverable. The path must exist "
                "on disk at completion. Files inside a managed scratch "
                "workspace are copied to durable task attachments before "
                "cleanup; a missing declared scratch artifact keeps the "
                "task in-flight so you can fix the path and retry."
            ),
        },
    },
    [],
)

# A blocker that waits for the person to connect campaign tools: OMA resumes it once they are connected.
_TOOLS_PROP = {
    "type": "array",
    "items": {"type": "string", "maxLength": 64},
    "minItems": 1,
    "maxItems": 8,
    "description": (
        "Only with a needs_input blocker whose step is the person connecting campaign tools in Campaign -> Tools: "
        "those tools' ids from the campaign's tools (e.g. ['youtube', 'github']), and only ones the campaign has "
        "no connection for yet. A tool the campaign doesn't have yet is allowed only when another campaign or OMA "
        "connects it (`workspace-tools` lists them): the person adds it there, reusing that connection or "
        "connecting another account. OMA resumes the card by itself as soon as all of them are connected, with a "
        "comment that names them, so nobody has to answer it. A tool the work can do without is no blocker: "
        "use the fallback instead."
    ),
}

KANBAN_BLOCK_SCHEMA = _schema(
    "kanban_block",
    (
        "Stop work on this task and route it according to WHY you're stuck. "
        "Set ``kind`` to say which: 'dependency' (waiting on another task — "
        "goes to todo and auto-resumes when that task finishes, no human "
        "needed) or 'needs_input' (only a person can move it on: a decision, "
        "an answer, access or credentials, or an action no agent can do). "
        "``reason`` is shown to the human on the board. If a task keeps "
        "getting unblocked and re-blocked for the same reason, it is "
        "auto-escalated to triage. Use for genuine blockers only — don't "
        "block on things you can resolve yourself, and retry a flaky "
        "failure instead of blocking on it."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "reason": _prop("string", (
                "What you need answered or what stopped you, in one or "
                "two sentences; ask a question as a question, ending in '?'. Don't paste the whole conversation; the "
                "human has the board and can ask follow-ups via comments. "
                "Link what it asks about (the post, the comment, the page) in Markdown."
        )),
        "user_summary": _prop("string", _DESC_USER_SUMMARY + " Saved on the blocker comment for every block kind."),
        "kind": {
            "type": "string",
            "enum": ["dependency", "needs_input"],
            "description": (
                "Why you're blocked. 'dependency' waits in todo and "
                "resumes automatically when an incomplete parent finishes; "
                "if no parent is open it is recorded as needs_input instead. "
                "'needs_input' surfaces to a human. Omit only if neither applies."
            ),
        },
        "options": {
            "type": "array",
            "items": {"type": "string", "maxLength": 80},
            "minItems": 1,
            "maxItems": 5,
            "description": (
                "Only with kind='needs_input': the answers the human can pick with one click, as short labels "
                "(e.g. ['Use the blue logo', 'Use the green logo']). Their pick resumes the task and "
                "reaches you only as a comment 'Chose: \"<label>\"', so every label must be a complete answer. "
                "Never offer an answer that needs details from them (a name, URL, bio, text to write): they "
                "can always type their own reply instead, and that covers it. "
                "One option is fine (e.g. ['Keep the brand byline']) when the alternative needs their details. "
                "Omit when every answer is open-ended."
            ),
        },
        "questions": {
            "type": "array",
            "minItems": 1,
            "maxItems": 8,
            "items": {
                "type": "object",
                "required": ["label"],
                "properties": {
                    "label": {"type": "string", "maxLength": 200, "description": "The question, in plain words."},
                    "type": {"type": "string", "enum": ["text", "yes_no", "link", "files", "app_settings"],
                             "description": "text (default): a few lines; yes_no: two buttons; link: a URL; "
                                            "files: the person uploads photos, videos or documents (several, up to "
                                            "1 GB each) or pastes a link. Use files whenever you ask for pictures, "
                                            "videos or documents. app_settings: the settings form of an OMA app "
                                            "(Workspace -> Apps) inside the card, for a setting only the person may "
                                            "type, such as an SMTP password or an API key: give app and the values you "
                                            "know; the person types the rest and saves it on the host. Never ask for a "
                                            "password or a key in any other way."},
                    "hint": {"type": "string", "maxLength": 200, "description": "One short example or note under it."},
                    "optional": {"type": "boolean", "description": "true when the person may leave it empty."},
                    "app": {"type": "string", "description": "app_settings only: the OMA app's id, such as 'listmonk'."},
                    "values": {"type": "object", "additionalProperties": {"type": "string"},
                               "description": "app_settings only: the settings you know, by the app's setting name, "
                                              "such as {\"SMTP_HOST\": \"smtp.resend.com\", \"SMTP_PORT\": \"465\"}. "
                                              "Never a password, a key or a token."},
                },
            },
            "description": (
                "Only with a needs_input blocker: when you ask the human two or more things, or one thing with "
                "a fixed shape (yes/no, a link, files), list them here. The Console shows them as a form instead of "
                "one reply box, and their answers reach you as one comment with a line per question: "
                "'<label>: <answer>' (empty optional ones say 'skipped'). A files answer names the folder the files "
                "are saved in, then each one as '<id>/<name>' inside it, then any link; open them with read_file, or "
                "vision_analyze for images. An app_settings answer starts 'Saved in <app>.' and lists each setting the "
                "app now holds; for a password it says only entered, kept or not set. Keep the questions also in the "
                "reason, in short."
            ),
        },
        "tools": _TOOLS_PROP,
        "mail": {
            "type": "object",
            "properties": {"directory_id": {"type": "string"}, "email": {"type": "string"}},
            "required": ["directory_id", "email"],
            "description": (
                "Only when `directory-inbox` said to: asks the owner whether the mail it left closed is real. OMA "
                "writes the question and its answers, so leave out options."
            ),
        },
        "app_login": _prop("boolean", (
            "true with a needs_input blocker when this campaign's own product needs a sign-in and no test account for it "
            "is saved, or the saved one failed. OMA writes the question and shows the form for the account on the card, "
            "so give no steps and no link to another page. OMA resumes the card by itself once an account is saved. "
            "Leave out options, questions and tools; put what you found so far in a comment."
        )),
    },
    ["reason", "user_summary"],
)

KANBAN_SCHEDULE_SCHEMA = _schema(
    "kanban_schedule",
    (
        "Park your task as 'scheduled' while it waits for a time or external event. This ends the current run and makes the "
        "task non-dispatchable. To wait for a time, give an ``until`` deadline or put "
        "``SCHEDULED_UNTIL=<ISO8601 with time zone>`` in ``reason``: the task goes back to ready at that time "
        "and runs again. Without one (an event-park) it waits until an "
        "orchestrator unblocks it. A marker or ``until`` that cannot be read is refused instead of parked."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "reason": _prop("string", (
            "Why the task waits, recorded on the completed run and scheduled event. Include "
            "``SCHEDULED_UNTIL=<ISO8601>`` to wake it at that time, e.g. "
            "\"SCHEDULED_UNTIL=2026-05-04T08:00:00Z YouTube's daily quota resets\"."
        )),
        "until": _prop("string", (
            "Optional ISO8601 wake deadline, e.g. 2026-10-14T09:30:00+03:00; "
            "a stamp without an offset is in the configured Hermes timezone."
        )),
    },
    [],
)


KANBAN_REQUEST_REVIEW_SCHEMA = _schema(
    "kanban_request_review",
    (
        "Hand a finished, self-verified task to a human or reviewer before it is done. Moves the task to the 'review' "
        "column and notifies the subscriber. Unlike ``kanban_block`` this is "
        "NOT a blocker — it never counts toward unblock-loop detection, so a "
        "task can cycle through review across follow-ups without ever being "
        "falsely escalated to triage. Use this instead of blocking with a "
        "free-form 'review-required:' reason."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "summary": _prop("string", (
                "What was implemented and how it was verified, in one or "
                "two sentences — shown to the reviewer. Don't paste "
                "the whole diff; the reviewer has the board and the PR."
        )),
        "reviewer": _prop("string", (
                "Optional reviewer profile. When provided, the task is "
                "reassigned to that profile before review dispatch."
        )),
        "metadata": {
            "type": "object",
            "description": (
                "Optional structured handoff facts for the reviewer, such "
                "as changed_files, tests_run, commit, or decisions."
            ),
            "additionalProperties": True,
        },
        "artifacts": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Optional list of absolute paths to deliverable "
                "files this handoff names — generated charts, "
                "PDFs, spreadsheets, images, archives. Examples: "
                "['~/.hermes/cache/scratch/q3-revenue.png', '~/.hermes/cache/scratch/report.pdf']. "
                "A review handoff is the last implementer "
                "transition, so the kernel copies these into the "
                "task's durable attachments before the reviewer's "
                "completion cleans the scratch workspace up, and "
                "the gateway notifier uploads them as native "
                "attachments to the subscribed chat. A missing "
                "declared scratch artifact keeps the task in place "
                "so you can fix the path and retry."
            ),
        },
    },
    ["summary"],
)

KANBAN_REQUEST_CHANGES_SCHEMA = _schema(
    "kanban_request_changes",
    (
        "Reviewer verdict: send the task back to its implementer with required changes. This closes the review "
        "run, reapplies parent dependency gating, and requeues the task without "
        "using block-loop accounting. Only use from a task claimed from the "
        "review column; use kanban_block only for a genuine external blocker."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "reason": _prop("string", (
                "Specific, actionable changes the implementer must make "
                "before requesting another review."
        )),
    },
    ["reason"],
)

KANBAN_HEARTBEAT_SCHEMA = _schema(
    "kanban_heartbeat",
    (
        "Signal you're still alive during a long operation (training, encoding, crawls). Call every few minutes so "
        "humans see liveness separately from PID checks. Pure side "
        "effect — no work changes."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "note": _prop("string", (
                "Optional short note describing current progress. "
                "Shown in the event log."
        )),
    },
    [],
)

KANBAN_COMMENT_SCHEMA = _schema(
    "kanban_comment",
    (
        "Append a comment to a task's thread. Use for durable notes "
        "that should outlive this run (questions for the next worker, "
        "partial findings, rationale). Ephemeral reasoning doesn't "
        "belong here — use your normal response instead."
    ),
    {
        "task_id": _prop("string", (
                "Task id. Required (may be your own task or "
                "another's — comment threads are per-task). Outside a "
                "dispatcher-spawned worker there is no default; use "
                "kanban_list to discover ids."
        )),
        "body": _prop("string", "Markdown-supported comment body."),
        "user_summary": _prop("string", _DESC_USER_SUMMARY),
    },
    ["task_id", "body", "user_summary"],
)

KANBAN_ATTACH_SCHEMA = _schema(
    "kanban_attach",
    (
        "Attach a file to a task by passing its bytes inline (base64). "
        "Use for genuine file artifacts the next worker or a human should "
        "be able to download — generated reports, images, exports. The "
        "file is stored as a real attachment (not a comment link) under "
        "the task's attachments dir, capped at 25 MB. Prefer "
        "kanban_attach_url when you only have a URL."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "filename": _prop("string", (
                "File name to store it under (e.g. 'report.pdf'). "
                "Directory components are stripped; only the leaf is kept."
        )),
        "content_base64": {
            "type": "string",
            "description": "The file contents, base64-encoded. Max 25 MB decoded.",
        },
        "content_type": _prop("string", "Optional MIME type (e.g. 'application/pdf')."),
    },
    ["filename", "content_base64"],
)

KANBAN_ATTACH_URL_SCHEMA = _schema(
    "kanban_attach_url",
    (
        "Attach a file to a task by URL (Hermes downloads it server-side, max 25 MB). Use when "
        "you have a link rather than the bytes. Only http/https URLs are "
        "accepted."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
        "url": _prop("string", "http(s) URL to fetch and store."),
        "filename": _prop("string", (
                "Optional name to store it under. Defaults to the URL "
                "path's leaf component."
        )),
        "content_type": _prop("string", (
                "Optional MIME type override. Defaults to the "
                "Content-Type the server returns."
        )),
    },
    ["url"],
)

KANBAN_ATTACHMENTS_SCHEMA = _schema(
    "kanban_attachments",
    (
        "List a task's attached files, with the absolute on-disk path you can read. "
        "Rows carry id, filename, content_type, size and uploader."
    ),
    {
        "task_id": _prop("string", _DESC_TASK_ID_DEFAULT),
    },
    [],
)

KANBAN_CREATE_SCHEMA = _schema(
    "kanban_create",
    (
        "Create a kanban task, optionally a child of the current one (via ``parents``). Used by "
        "orchestrator workers to fan out — decompose work into child "
        "tasks with specific assignees, link them into a pipeline, "
        "then complete your own task. The dispatcher picks up the new "
        "tasks on its next tick and spawns the assigned profiles. To correct "
        "or join your own cards that wait for a person, create the new card "
        "with 'replaces': the old cards close in the same call."
    ),
    {
        "title": _prop("string", (
                "Short task title (required). A card created blocked for a person shows it as the headline: "
                "a question for them is the question itself, ending in '?' (\"Does the Team plan have a minimum "
                "number of seats?\"); a step for them names their action (\"Connect Search Console\")."
        )),
        "assignee": _prop("string", (
                "Profile name that should execute this task "
                "(e.g. 'researcher-a', 'reviewer', 'writer'). "
                "Required — tasks without an assignee are never "
                "dispatched."
        )),
        "body": _prop("string", (
                "Opening post: full spec, acceptance criteria, "
                "links. The assigned worker reads this as part of "
                "its context."
        )),
        "user_summary": _prop("string", _DESC_USER_SUMMARY),
        "parents": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Parent task ids. The new task stays in 'todo' "
                "until every parent reaches 'done'; then it "
                "auto-promotes to 'ready'. Typical fan-in: list "
                "all the researcher task ids when creating a "
                "synthesizer task."
            ),
        },
        "tenant": _prop("string", (
                "Optional namespace for multi-project isolation. "
                "Defaults to HERMES_TENANT env if set."
        )),
        "priority": _prop("integer", (
                "Dispatcher tiebreaker. Higher = picked sooner "
                "when multiple ready tasks share an assignee."
        )),
        "workspace_kind": {
            "type": "string",
            "enum": ["scratch", "dir", "worktree"],
            "description": (
                "Workspace flavor: 'scratch' (fresh tmp dir, "
                "default), 'dir' (shared directory, requires "
                "absolute workspace_path), 'worktree' (git worktree)."
            ),
        },
        "workspace_path": _prop("string", (
                "Absolute path for 'dir' or 'worktree' workspace. "
                "Relative paths are rejected at dispatch."
        )),
        "project": _prop("string", (
                "Optional project id or slug to link the task to. When "
                "set, the task becomes a git worktree under the project's "
                "primary repo with a deterministic branch (project slug + "
                "task id), instead of a random branch."
        )),
        "triage": _prop("boolean", (
                "If true, task lands in 'triage' instead of 'todo' "
                "— a specifier profile is expected to flesh out "
                "the body before work starts."
        )),
        "idempotency_key": _prop("string", (
                "If a non-archived task with this key already "
                "exists, return that task's id instead of creating "
                "a duplicate. Useful for retry-safe automation."
        )),
        "max_runtime_seconds": _prop("integer", (
                "Per-task runtime cap. When exceeded, the "
                "dispatcher SIGTERMs the worker and re-queues the "
                "task with outcome='timed_out'."
        )),
        "initial_status": {
            "type": "string",
            "enum": ["running", "blocked"],
            "description": (
                "Initial card status. Use 'blocked' for tasks that "
                "require immediate human ops (R3 gate) to skip the "
                "brief running-to-blocked transition; then 'block_reason' is required. "
                "'running' preserves the usual dispatch path."
            ),
            "default": "running",
        },
        "block_reason": _prop("string", (
                "Required with initial_status='blocked', and only then: the question or step the human sees on the "
                "blocked card, recorded as a needs_input blocker. Link what it asks about (the post, the comment, "
                "the page) in Markdown, so the person can open it from the card."
        )),
        "options": {
            "type": "array",
            "items": {"type": "string", "maxLength": 80},
            "minItems": 1,
            "maxItems": 5,
            "description": (
                "Only with initial_status='blocked': the answers the human can pick with one click, as on "
                "kanban_block. Their pick unblocks the card and reaches its worker only as a comment "
                "'Chose: \"<label>\"', so every label must be a complete answer. Omit when every answer is "
                "open-ended."
            ),
        },
        "questions": {
            "type": "array",
            "minItems": 1,
            "maxItems": 8,
            "items": {
                "type": "object",
                "required": ["label"],
                "properties": {
                    "label": {"type": "string", "maxLength": 200, "description": "The question, in plain words."},
                    "type": {"type": "string", "enum": ["text", "yes_no", "link", "files", "app_settings"],
                             "description": "text (default): a few lines; yes_no: two buttons; link: a URL; "
                                            "files: the person uploads photos, videos or documents (several, up to "
                                            "1 GB each) or pastes a link. Use files whenever you ask for pictures, "
                                            "videos or documents. app_settings: the settings form of an OMA app "
                                            "(Workspace -> Apps) inside the card, for a setting only the person may "
                                            "type, such as an SMTP password or an API key: give app and the values you "
                                            "know; the person types the rest and saves it on the host. Never ask for a "
                                            "password or a key in any other way."},
                    "hint": {"type": "string", "maxLength": 200, "description": "One short example or note under it."},
                    "optional": {"type": "boolean", "description": "true when the person may leave it empty."},
                    "app": {"type": "string", "description": "app_settings only: the OMA app's id, such as 'listmonk'."},
                    "values": {"type": "object", "additionalProperties": {"type": "string"},
                               "description": "app_settings only: the settings you know, by the app's setting name, "
                                              "such as {\"SMTP_HOST\": \"smtp.resend.com\", \"SMTP_PORT\": \"465\"}. "
                                              "Never a password, a key or a token."},
                },
            },
            "description": (
                "Only with initial_status='blocked': when you ask the human two or more things, or one thing with "
                "a fixed shape (yes/no, a link, files), list them here. The Console shows them as a form instead of "
                "one reply box, and their answers reach you as one comment with a line per question: "
                "'<label>: <answer>' (empty optional ones say 'skipped'). A files answer names the folder the files "
                "are saved in, then each one as '<id>/<name>' inside it, then any link; open them with read_file, or "
                "vision_analyze for images. An app_settings answer starts 'Saved in <app>.' and lists each setting the "
                "app now holds; for a password it says only entered, kept or not set. Keep the questions also in the "
                "reason, in short."
            ),
        },
        "tools": {**_TOOLS_PROP, "description": "Only with initial_status='blocked'. " + _TOOLS_PROP["description"]},
        "replaces": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Ids of your own cards that wait for a person and that this card replaces: a corrected "
                "version, or several cards joined into one. Each one closes in the same call (archived, with "
                "a comment that names this card), so the person sees only the new card, and cards that "
                "waited for it wait for this one. Put the whole corrected content on this card: the person "
                "reads only it. Allowed only for blocked cards on this board that are assigned to you, with "
                "this card also assigned to you. When one doesn't qualify, nothing is created or closed."
            ),
        },
        "skills": {
            "type": "array",
            "items": {"type": "string"},
            "description": (
                "Skill names to force-load into the dispatched "
                "worker. The kanban lifecycle is already injected "
                "automatically; use this to pin a task to a specialist "
                "context — e.g. ['translation'] for a translation "
                "task, ['github-code-review'] for a reviewer task. "
                "The names must match skills installed on the "
                "assignee's profile."
            ),
        },
        "goal_mode": {**_prop("boolean", (
                "Run the dispatched worker in a goal loop. When true, "
                "after each turn an auxiliary judge checks the worker's "
                "response against this card's title/body; if the work "
                "isn't done and budget remains, the worker keeps going "
                "in the same session until the judge agrees it's "
                "complete (or the goal-turn budget is exhausted, which "
                "blocks the task for human review). Use this for "
                "open-ended cards where one shot rarely finishes the "
                "work. When false, the worker is a classic single-shot worker."
        )), "default": False},
        "completion_contract": {**_prop("string", (
            "Declare at creation: local-only, OWNER/REPO for PR publication, or an exact GitHub PR URL. "
            "PR tasks cannot complete until repository-required exact-head CI passes. On publication pass metadata.published_pr."
        )), "default": "local-only"},
        "goal_max_turns": _prop("integer", (
                "Turn budget for goal_mode workers. Caps how many "
                "continuation turns the worker may take before the task "
                "is blocked for review. Ignored unless goal_mode is "
                "true. Defaults to the goal-engine default (250)."
        )),
        "model": _prop("string", (
                "Pin the dispatched worker to this model instead of "
                "the assignee profile's configured model. Use the "
                "exact model name the target provider expects. Omit "
                "to use the profile default."
        )),
        "provider": _prop("string", (
                "Provider the 'model' belongs to (e.g. 'openrouter', "
                "'anthropic', 'nous'). Set this whenever the model "
                "is not from the assignee profile's configured "
                "provider — a model name alone is resolved against "
                "the profile's provider and will fail if it belongs "
                "to a different one. Requires 'model'."
        )),
    },
    ["title", "assignee", "user_summary"],
)

KANBAN_UNBLOCK_SCHEMA = _schema(
    "kanban_unblock",
    (
        "Unblock a Kanban task. It moves to ready when all parents are done, "
        "or todo while any parent remains open. Orchestrator-only — only "
        "profiles with the kanban toolset can unblock routed work; "
        "dispatcher-spawned task workers never see this tool."
    ),
    {
        "task_id": _prop("string", "Blocked task id to move to ready or parent-gated todo."),
    },
    ["task_id"],
)

KANBAN_LINK_SCHEMA = _schema(
    "kanban_link",
    (
        "Add a parent→child dependency edge after both tasks already "
        "exist. The child won't promote to 'ready' until all parents "
        "are 'done'. Cycles and self-links are rejected. A running child "
        "is rejected unless the active owning worker is linking its own "
        "card for a dependency handoff."
    ),
    {
        "parent_id": {"type": "string", "description": "Parent task id."},
        "child_id":  {"type": "string", "description": "Child task id."},
    },
    ["parent_id", "child_id"],
)
