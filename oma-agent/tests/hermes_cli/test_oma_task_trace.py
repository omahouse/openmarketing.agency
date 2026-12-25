"""A task's thinking trace: each run is matched to its worker session, and its reasoning and tool calls come back."""

import json
import sqlite3

from hermes_cli.oma_workspace import task_trace as task_trace_module
from hermes_cli.oma_workspace.task_trace import newest_messages, task_trace


def _board(path, runs):
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE task_runs (id INTEGER PRIMARY KEY, task_id TEXT, profile TEXT, status TEXT, "
                 "outcome TEXT, started_at INTEGER, ended_at INTEGER)")
    conn.executemany("INSERT INTO task_runs VALUES (?,?,?,?,?,?,?)", runs)
    conn.commit()
    conn.close()


def _profile(home, name, sessions):
    folder = home if name == "default" else home / "profiles" / name
    folder.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(folder / "state.db")
    conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, started_at REAL)")
    conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, "
                 "tool_calls TEXT, tool_name TEXT, reasoning TEXT, reasoning_content TEXT, timestamp REAL, active INTEGER)")
    for session_id, source, started, messages in sessions:
        conn.execute("INSERT INTO sessions VALUES (?,?,?)", (session_id, source, started))
        for role, content, tool_calls, tool_name, reasoning in messages:
            conn.execute("INSERT INTO messages (session_id, role, content, tool_calls, tool_name, reasoning, "
                         "reasoning_content, timestamp, active) VALUES (?,?,?,?,?,?,NULL,?,1)",
                         (session_id, role, content, tool_calls, tool_name, reasoning, started))
    conn.commit()
    conn.close()


def test_each_run_shows_its_own_session_thinking_and_tools(tmp_path):
    board = tmp_path / "kanban.db"
    _board(board, [(1, "t_abc", "news__designer", "done", "completed", 1000, 1100),
                   (2, "t_abc", "news__designer", "running", None, 2000, None)])
    call = json.dumps([{"function": {"name": "read_file", "arguments": json.dumps({"path": f"{tmp_path.resolve()}/oma/brand/config.yaml"})}}])
    _profile(tmp_path, "news__designer", [
        ("s-other", "kanban", 1001, [("user", "Work on kanban task t_zzz", None, None, None)]),
        ("s-run1", "kanban", 1002, [("user", "Work on kanban task t_abc", None, None, None),
                                    ("assistant", "Reading the brand.", call, None, "I need the palette first."),
                                    ("tool", "palette: {primary: '#6938EF'}", None, "read_file", None)]),
        ("s-chat", "cli", 2001, [("user", "about t_abc", None, None, None)]),
    ])
    listed = task_trace(tmp_path, board, "t_abc")["runs"]
    assert [run["id"] for run in listed] == [2, 1], "newest run first"
    assert all(run["steps"] == [] for run in listed), "the list carries no steps"
    [second] = task_trace(tmp_path, board, "t_abc", 2)["runs"]
    assert second["found"] is False and second["steps"] == [], "a chat that mentions the task is not its run"
    [first] = task_trace(tmp_path, board, "t_abc", 1)["runs"]
    assert first["found"] and [step["kind"] for step in first["steps"]] == ["thinking", "message", "tool", "result"]
    assert first["steps"][0]["text"] == "I need the palette first."
    assert first["steps"][2] == {"kind": "tool", "name": "read_file", "text": "oma/brand/config.yaml", "at": 1002}
    assert "#6938EF" in first["steps"][3]["text"]


def test_credentials_stay_out_of_every_step(tmp_path):
    board = tmp_path / "kanban.db"
    _board(board, [(1, "t_abc", "news__writer", "done", "completed", 1000, 1100)])
    listmonk, wordpress = "plain-words-listmonk", "abcd efgh ijkl mnop"
    github = "ghp_" + "a1B2" * 9
    call = json.dumps([{"function": {"name": "terminal", "arguments": json.dumps(
        {"command": f"curl -u oma:{listmonk} https://lists.example"})}}])
    # The last one starts just before the limit, so only part of it would fit.
    long_result = "x" * (task_trace_module.LIMITS["result"] - 6) + listmonk + " and more"
    _profile(tmp_path, "news__writer", [
        ("s-run1", "kanban", 1002, [("user", "Work on kanban task t_abc", None, None, None),
                                    ("assistant", f"The password is {wordpress}.", call, None, f"The token {github} works."),
                                    ("tool", f"LISTMONK_API_KEY={listmonk}", None, "terminal", None),
                                    ("tool", long_result, None, "terminal", None)])])
    (tmp_path / ".env").write_text(f"LISTMONK_API_KEY={listmonk}\n")
    (tmp_path / "profiles/news__writer/.env").write_text(f"WORDPRESS_APP_PASSWORD='{wordpress}'\n")
    [run] = task_trace(tmp_path, board, "t_abc", 1)["runs"]
    assert [step["kind"] for step in run["steps"]] == ["thinking", "message", "tool", "result", "result"]
    text = json.dumps(run["steps"])
    assert not any(secret in text for secret in (listmonk, listmonk[:6], wordpress, github)), text
    assert "https://lists.example" in text and "[redacted]" in text

    # Without the saved credentials there is nothing to compare with, so nothing is shown.
    (tmp_path / ".env").unlink()
    (tmp_path / ".env").symlink_to(tmp_path / "elsewhere")
    [hidden] = task_trace(tmp_path, board, "t_abc", 1)["runs"]
    assert hidden["steps"] == [] and hidden["found"] is False


def test_a_screen_follows_the_newest_run_from_where_it_left_off(tmp_path):
    board = tmp_path / "kanban.db"
    _board(board, [(1, "t_abc", "default", "done", "completed", 1000, 1100), (2, "t_abc", "default", "running", None, 2000, None)])
    saved, token = "plain-words-listmonk", "ghp_" + "a1B2" * 9
    (tmp_path / ".env").write_text(f"LISTMONK_API_KEY={saved}\n")
    call = json.dumps([{"function": {"name": "terminal", "arguments": "{}"}}])
    asked = ("user", "Work on kanban task t_abc", None, None, None)
    thought = f"The key {saved} and the token {token} are in {tmp_path.resolve()}/oma/brand."
    _profile(tmp_path, "default", [
        ("s-run1", "kanban", 1001, [asked, ("assistant", "", None, None, "An older try.")]),
        ("s-run2", "kanban", 2001, [asked, ("assistant", "", call, None, thought), ("tool", "palette", None, "terminal", None),
                                    ("assistant", "Only words, no thoughts.", None, None, None)])])

    def newest(cursor="", task="t_abc"):
        return newest_messages(tmp_path, board, task, lambda raw: [("terminal", f"Checked {saved}")] if raw else [], cursor)

    first = newest()
    assert (first["startedAt"], first["endedAt"]) == (2000, None)
    assert [message["thought"] for message in first["messages"]] == [
        "The key [redacted] and the token ghp_a1...a1B2 are in oma/brand.", "Only words, no thoughts."]
    assert [message["calls"] for message in first["messages"]] == [[("terminal", "Checked [redacted]")], []]
    assert newest(first["cursor"]) == {**first, "messages": []}, "nothing new"
    assert newest("1:999")["messages"] == first["messages"], "a new run is told from its start"
    assert newest(task="t_none") is None


def test_unknown_tasks_and_profiles_return_nothing(tmp_path):
    board = tmp_path / "kanban.db"
    _board(board, [(1, "t_abc", "../escape", "done", "completed", 1000, 1100)])
    assert task_trace(tmp_path, board, "t_abc", 1)["runs"][0]["found"] is False
    assert task_trace(tmp_path, board, "t_abc", 99) == {"runs": []}
    assert task_trace(tmp_path, board, "../x") == {"runs": []}
    assert task_trace(tmp_path, tmp_path / "missing.db", "t_abc") == {"runs": []}
