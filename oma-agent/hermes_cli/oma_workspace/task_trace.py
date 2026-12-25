"""The thinking trace of a Kanban task: what each worker run reasoned, which tools it called, and what came back.

Each run of a task is a worker session in the assignee's profile. Sessions don't record their task, so a run is
matched to the ``kanban`` session that started within a minute of it and whose first prompt names the task. Both
databases are opened read-only. Saved credentials and anything shaped like one are left out, as in Activity.
"""

from __future__ import annotations

from contextlib import closing, contextmanager
import json
from pathlib import Path
import re
import sqlite3
from typing import Callable

from .campaign_activity import directory, profile_directory, redactor

PROFILE = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
TASK = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
MAX_RUNS = 20
MAX_STEPS = 300
NEWEST_MESSAGES = 30
LIMITS = {"thinking": 6000, "message": 4000, "result": 800, "args": 300, "live": 3000}
# Read this much past a limit before redacting, so a credential that crosses the limit is still recognized.
MARGIN = 8192


def _read_only(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=2)
    conn.row_factory = sqlite3.Row
    return conn


def _clip(text: object, limit: int) -> str:
    text = text if isinstance(text, str) else ""
    text = text.strip()
    return text if len(text) <= limit else text[:limit].rstrip() + "…"


def _content(value: object) -> str:
    """Message content as text; structured content keeps only its text parts."""
    if not isinstance(value, str):
        return ""
    stripped = value.lstrip()
    if stripped.startswith("[") or stripped.startswith("{"):
        try:
            parsed = json.loads(value)
        except ValueError:
            return value
        items = parsed if isinstance(parsed, list) else [parsed]
        return "\n".join(str(item.get("text", "")) for item in items if isinstance(item, dict) and item.get("text"))
    return value


def _tool_args(raw: object) -> object:
    """A readable view of a tool call's arguments: the obvious one when there is one."""
    try:
        args = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return raw
    if not isinstance(args, dict):
        return json.dumps(args)
    for key in ("path", "command", "query", "url", "name", "task_id", "file_path"):
        if isinstance(args.get(key), str):
            return args[key]
    return json.dumps(args, ensure_ascii=False)


def _steps(conn: sqlite3.Connection, session_id: str, clean: Callable[[str], str]) -> list[dict]:
    def shown(text: object, limit: int) -> str:
        return _clip(clean(text.strip()[:limit + MARGIN]), limit) if isinstance(text, str) else ""

    steps: list[dict] = []
    rows = conn.execute(
        "SELECT role, content, tool_calls, tool_name, reasoning, reasoning_content, timestamp FROM messages "
        "WHERE session_id = ? AND active = 1 ORDER BY id", (session_id,))
    for row in rows:
        at = row["timestamp"]
        if row["role"] == "assistant":
            thinking = row["reasoning_content"] or row["reasoning"]
            if thinking:
                steps.append({"kind": "thinking", "text": shown(thinking, LIMITS["thinking"]), "at": at})
            text = _content(row["content"])
            if text.strip():
                steps.append({"kind": "message", "text": shown(text, LIMITS["message"]), "at": at})
            try:
                calls = json.loads(row["tool_calls"]) if row["tool_calls"] else []
            except ValueError:
                calls = []
            for call in calls if isinstance(calls, list) else []:
                function = call.get("function") if isinstance(call, dict) else None
                if isinstance(function, dict) and isinstance(function.get("name"), str):
                    steps.append({"kind": "tool", "name": _clip(function["name"], 80),
                                  "text": shown(_tool_args(function.get("arguments")), LIMITS["args"]), "at": at})
        elif row["role"] == "tool":
            steps.append({"kind": "result", "name": _clip(row["tool_name"], 80),
                          "text": shown(_content(row["content"]), LIMITS["result"]), "at": at})
    return steps[-MAX_STEPS:]


def _session_for(conn: sqlite3.Connection, task_id: str, started_at: float) -> str | None:
    candidates = conn.execute(
        "SELECT id FROM sessions WHERE source = 'kanban' AND started_at BETWEEN ? AND ? "
        "ORDER BY abs(started_at - ?) LIMIT 5", (started_at - 60, started_at + 60, started_at))
    for (session_id,) in candidates:
        first = conn.execute("SELECT content FROM messages WHERE session_id = ? AND role = 'user' ORDER BY id LIMIT 1",
                             (session_id,)).fetchone()
        if first and task_id in _content(first[0]):
            return session_id
    return None


@contextmanager
def _saved_run(home: Path, task_id: str, run: sqlite3.Row):
    """The worker session of one run: its database, its ID, and what takes the credentials out of its text. None when it
    isn't saved."""
    profile = run["profile"] or ""
    # The default agent's sessions are in the home itself.
    state = (home if profile == "default" else home / "profiles" / profile) / "state.db"
    if not PROFILE.fullmatch(profile) or not state.is_file() or state.is_symlink():
        yield None
        return
    with closing(_read_only(state)) as conn:
        session_id = _session_for(conn, task_id, float(run["started_at"]))
        if not session_id:
            yield None
            return
        with directory(home) as root, profile_directory(root, profile) as folder:
            clean = redactor(root, folder)
        yield conn, session_id, clean


def task_trace(home: Path, board_db: Path, task_id: str, run_id: int | None = None) -> dict:
    """A task's runs, newest first. With ``run_id``, only that run, with its steps."""
    if not TASK.fullmatch(task_id) or not board_db.is_file():
        return {"runs": []}
    with closing(_read_only(board_db)) as kanban:
        runs = kanban.execute(
            "SELECT id, profile, status, outcome, started_at, ended_at FROM task_runs WHERE task_id = ? "
            + ("AND id = ? " if run_id is not None else "") + "ORDER BY started_at DESC LIMIT ?",
            (task_id, *([run_id] if run_id is not None else []), MAX_RUNS)).fetchall()
    result = []
    for run in runs:
        entry = {"id": run["id"], "profile": run["profile"] or "", "status": run["status"] or "", "outcome": run["outcome"] or "",
                 "startedAt": run["started_at"], "endedAt": run["ended_at"], "steps": [], "found": False}
        if run_id is None:
            result.append(entry)
            continue
        try:
            with _saved_run(home, task_id, run) as saved:
                if saved:
                    prefix = str(home.resolve()) + "/"
                    steps = _steps(*saved)
                    for step in steps:
                        if step["kind"] == "tool":
                            step["text"] = step["text"].replace(prefix, "")
                    entry["steps"], entry["found"] = steps, True
        except (OSError, sqlite3.Error):
            pass  # Without the saved credentials nothing can be left out, so the steps stay hidden.
        result.append(entry)
    return {"runs": result}


def newest_messages(home: Path, board_db: Path, task_id: str, describe: Callable[[object], list[tuple[str, str]]],
                    cursor: str = "") -> dict | None:
    """What a task's newest run has written so far, for a screen that follows it: each of its messages, oldest first, as
    what it thought (or said, when it kept no thoughts) and its tool calls, each a name and what ``describe`` says of it.
    Credentials are left out of both. ``cursor`` comes from the answer before and leaves out what the screen has. None
    until the task has run."""
    if not TASK.fullmatch(task_id) or not board_db.is_file():
        return None
    with closing(_read_only(board_db)) as kanban:
        run = kanban.execute("SELECT id, profile, started_at, ended_at FROM task_runs WHERE task_id = ? "
                             "ORDER BY started_at DESC, id DESC LIMIT 1", (task_id,)).fetchone()
    if run is None:
        return None
    seen_run, _, seen = cursor.partition(":")
    last = int(seen) if seen_run == str(run["id"]) and seen.isdigit() else 0
    messages: list[dict] = []
    with _saved_run(home, task_id, run) as saved:
        if saved:
            conn, session_id, clean = saved
            root = str(home.resolve())
            rows = conn.execute(
                "SELECT id, content, tool_calls, reasoning, reasoning_content FROM messages WHERE session_id = ? "
                "AND role = 'assistant' AND active = 1 AND id > ? ORDER BY id DESC LIMIT ?",
                (session_id, last, NEWEST_MESSAGES)).fetchall()
            for row in reversed(rows):
                thought = row["reasoning_content"] or row["reasoning"] or _content(row["content"])
                thought = clean(thought.strip()[:LIMITS["live"] + MARGIN]).replace(root + "/", "").replace(root, "the workspace")
                messages.append({"thought": _clip(thought, LIMITS["live"]),
                                 "calls": [(name[:80], clean(text)) for name, text in describe(row["tool_calls"])]})
                last = row["id"]
    return {"startedAt": run["started_at"], "endedAt": run["ended_at"], "cursor": f"{run['id']}:{last}", "messages": messages}
