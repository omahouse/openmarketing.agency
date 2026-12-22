"""The thinking trace of a Kanban task: what each worker run reasoned, which tools it called, and what came back.

Each run of a task is a worker session in the assignee's profile. Sessions don't record their task, so a run is
matched to the ``kanban`` session that started within a minute of it and whose first prompt names the task. Both
databases are opened read-only. Saved credentials and anything shaped like one are left out, as in Activity.
"""

from __future__ import annotations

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
LIMITS = {"thinking": 6000, "message": 4000, "result": 800, "args": 300}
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


def task_trace(home: Path, board_db: Path, task_id: str, run_id: int | None = None) -> dict:
    """A task's runs, newest first. With ``run_id``, only that run, with its steps."""
    if not TASK.fullmatch(task_id) or not board_db.is_file():
        return {"runs": []}
    with _read_only(board_db) as kanban:
        runs = kanban.execute(
            "SELECT id, profile, status, outcome, started_at, ended_at FROM task_runs WHERE task_id = ? "
            + ("AND id = ? " if run_id is not None else "") + "ORDER BY started_at DESC LIMIT ?",
            (task_id, *([run_id] if run_id is not None else []), MAX_RUNS)).fetchall()
    result = []
    for run in runs:
        profile = run["profile"] or ""
        entry = {"id": run["id"], "profile": profile, "status": run["status"] or "", "outcome": run["outcome"] or "",
                 "startedAt": run["started_at"], "endedAt": run["ended_at"], "steps": [], "found": False}
        if run_id is None:
            result.append(entry)
            continue
        state = home / "profiles" / profile / "state.db"
        if PROFILE.fullmatch(profile) and state.is_file() and not state.is_symlink():
            try:
                with _read_only(state) as conn:
                    session_id = _session_for(conn, task_id, float(run["started_at"]))
                    if session_id:
                        prefix = str(home.resolve()) + "/"
                        with directory(home) as root, profile_directory(root, profile) as folder:
                            clean = redactor(root, folder)
                        steps = _steps(conn, session_id, clean)
                        for step in steps:
                            if step["kind"] == "tool":
                                step["text"] = step["text"].replace(prefix, "")
                        entry["steps"], entry["found"] = steps, True
            except (OSError, sqlite3.Error):
                pass  # Without the saved credentials nothing can be left out, so the steps stay hidden.
        result.append(entry)
    return {"runs": result}
