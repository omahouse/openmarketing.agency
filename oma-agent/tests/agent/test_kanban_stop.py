"""Tests for the kanban worker turn-end stop guard."""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from agent.kanban_stop import build_kanban_stop_nudge, kanban_stop_nudge_enabled
from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc


@pytest.fixture
def clear_kanban_env(monkeypatch):
    for var in ("HERMES_KANBAN_TASK", "HERMES_KANBAN_RUN_ID", "HERMES_KANBAN_CLAIM_LOCK", "HERMES_KANBAN_DB",
                "HERMES_KANBAN_BOARD", "HERMES_KANBAN_STOP_NUDGE", "HERMES_SESSION_ID"):
        monkeypatch.delenv(var, raising=False)
    return monkeypatch


def _hold(monkeypatch, task, *, worker_pid):
    """Pin what the dispatcher gives the worker of this claim, whose run row names ``worker_pid``."""
    with kbc.connect() as conn, kb.write_txn(conn):
        conn.execute("UPDATE tasks SET worker_pid = ? WHERE id = ?", (worker_pid, task.id))
        conn.execute("UPDATE task_runs SET worker_pid = ? WHERE id = ?", (worker_pid, task.current_run_id))
    for key, value in (("TASK", task.id), ("RUN_ID", str(task.current_run_id)),
                       ("CLAIM_LOCK", task.claim_lock), ("DB", str(kb.kanban_db_path()))):
        monkeypatch.setenv(f"HERMES_KANBAN_{key}", value)


@pytest.fixture(params=["own process", "managed worker"])
def held_card(request, clear_kanban_env, tmp_path):
    """A card this worker's run holds on a real board. A managed worker's run row names the
    process the dispatcher spawned, not the one that runs the agent."""
    home = tmp_path / ".hermes"
    (home / "profiles" / "reviewer").mkdir(parents=True)
    (home / "profiles" / "reviewer" / "config.yaml").write_text("{}\n")
    clear_kanban_env.setenv("HERMES_HOME", str(home))
    clear_kanban_env.setenv("HERMES_PROFILE", "builder")
    clear_kanban_env.setattr(Path, "home", lambda: tmp_path)
    kb._INITIALIZED_PATHS.clear()
    kb.init_db()
    with kbc.connect() as conn:
        task = kb.claim_task(conn, kb.create_task(conn, title="write the playbook", assignee="builder"),
                             claimer="builder:1")
    assert task is not None
    _hold(clear_kanban_env, task, worker_pid=os.getpid() if request.param == "own process" else 999_999_999)
    return task.id


def test_worker_stop_nudge_is_not_the_user_request(clear_kanban_env, held_card):
    from types import SimpleNamespace

    from agent.conversation_compression import _ensure_compressed_has_user_turn
    from agent.turn_context import _previous_user_message_text
    from agent.turn_stop_gates import apply_stop_gates

    ask = "Review the release checklist"
    history = [{"role": "user", "content": ask}]
    verdict = apply_stop_gates(
        SimpleNamespace(_interim_content_was_streamed=lambda _: False, _emit_diagnostic_status=lambda *a, **kw: None),
        {"role": "assistant", "content": "Done"}, final_response="Done", messages=history,
        conversation_history=[], pending_verification_response=None, pending_verification_response_previewed=False,
    )
    assert verdict.continue_turn and history[-1]["_kanban_stop_synthetic"]
    compressed = [{"role": "assistant", "content": "Progress"}]
    _ensure_compressed_has_user_turn(history, compressed)
    assert [m["content"] for m in compressed if m["role"] == "user"] == [ask]
    assert _previous_user_message_text(history) == ask
    # The same words pasted by a person are still their message.
    quoted = history[-1]["content"]
    assert _previous_user_message_text([{"role": "user", "content": quoted}]) == quoted


def test_env_can_disable(clear_kanban_env):
    clear_kanban_env.setenv("HERMES_KANBAN_TASK", "t_abc")
    clear_kanban_env.setenv("HERMES_KANBAN_STOP_NUDGE", "0")
    assert kanban_stop_nudge_enabled() is False
    assert build_kanban_stop_nudge() is None


def test_nudge_disabled_inside_delegated_child(clear_kanban_env):
    from agent.delegation_context import delegated_child_context

    clear_kanban_env.setenv("HERMES_KANBAN_TASK", "t_parent")

    assert kanban_stop_nudge_enabled() is True
    with delegated_child_context():
        assert kanban_stop_nudge_enabled() is False
        assert build_kanban_stop_nudge() is None
    assert kanban_stop_nudge_enabled() is True


def test_nudge_disabled_inside_non_dispatcher_context(clear_kanban_env):
    from agent.delegation_context import non_dispatcher_owned_context

    clear_kanban_env.setenv("HERMES_KANBAN_TASK", "t_parent")

    assert kanban_stop_nudge_enabled() is True
    with non_dispatcher_owned_context():
        assert kanban_stop_nudge_enabled() is False
        assert build_kanban_stop_nudge() is None
    assert kanban_stop_nudge_enabled() is True


def test_nudge_while_the_run_holds_the_card(held_card):
    nudge = build_kanban_stop_nudge()
    assert nudge is not None and held_card in nudge
    # The nudge offers every worker exit, not just close-out; a card that must go
    # through review must never be steered to ``kanban_complete`` alone.
    assert all(tool in nudge for tool in ("kanban_complete", "kanban_request_review", "kanban_block"))
    assert build_kanban_stop_nudge(attempts=2) is None


# ── Integration: agent nudge + dispatcher bounded retry ──────────────
# These tests verify the two layers compose correctly: the agent-side
# nudge fires first (up to 2 attempts), and if the worker still exits
# without a terminal call, the dispatcher's bounded retry (streak of 3)
# handles it.  See also tests/hermes_cli/test_kanban_core_functionality.py
# for the dispatcher-side streak tests.


def _call(tool_name, **args):
    from tools import kanban_tools

    return json.loads(getattr(kanban_tools, tool_name.replace("kanban_", "_handle_", 1))(args))


def test_nudge_until_a_refused_handoff_goes_through(held_card):
    """The board refused the call, so the card is still ``running``: the worker is told to fix it
    and call again, and is left alone once a call goes through."""
    assert "error" in _call("kanban_complete")
    assert "returned an error" in build_kanban_stop_nudge()
    assert _call("kanban_complete", summary="playbook written")["ok"] is True
    assert build_kanban_stop_nudge() is None


@pytest.mark.parametrize(
    ("tool_name", "args"),
    [
        ("kanban_block", {"reason": "no access to the site", "user_summary": "The site needs a login."}),
        ("kanban_schedule", {"reason": "wait for the crawl"}),
        ("kanban_request_review", {"summary": "ready", "reviewer": "reviewer"}),
    ],
)
def test_no_nudge_after_a_handoff(held_card, tool_name, args):
    """Every handoff moves the card out of ``running``, so the worker did the right thing and must
    not be asked to ``kanban_complete`` a card it no longer owns."""
    result = _call(tool_name, **args)
    assert result.get("ok") is True, result
    assert build_kanban_stop_nudge() is None


def test_no_nudge_after_a_reviewer_sends_the_card_back(clear_kanban_env, held_card):
    assert _call("kanban_request_review", summary="ready", reviewer="reviewer")["ok"] is True
    with kbc.connect() as conn:
        review = kb.claim_review_task(conn, held_card, claimer="reviewer:1")
    _hold(clear_kanban_env, review, worker_pid=os.getpid())
    clear_kanban_env.setenv("HERMES_PROFILE", "reviewer")
    assert build_kanban_stop_nudge() is not None
    assert _call("kanban_request_changes", reason="add the missing section")["ok"] is True
    assert build_kanban_stop_nudge() is None


def test_no_nudge_for_a_card_someone_else_closed(held_card):
    """The owner archived the card while the worker ran: its own call is refused, and there is
    nothing left for it to close."""
    with kbc.connect() as conn:
        assert kb.archive_task(conn, held_card)
    assert "error" in _call("kanban_complete", summary="playbook written")
    assert build_kanban_stop_nudge() is None
