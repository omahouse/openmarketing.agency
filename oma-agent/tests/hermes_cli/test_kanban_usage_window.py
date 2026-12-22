"""A plan's usage limit with a known reset time holds the cards until then.

A worker whose provider refused the turn on a usage limit and said when it resets (a ChatGPT
plan's window: "Limit resets at 14:03") exits ``KANBAN_RATE_LIMIT_EXIT_CODE`` with that time in
its ``worker_result``. The dispatcher keeps it on the run, holds every card of that profile on
the board until the reset (or until a run works, or the owner changes the model setup), shows a
plain wait text on the card, and the owner hears about it once, with about when OMA goes on.
"""

from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli import kanban_db_dispatch as kbd
from hermes_cli.kanban_db_respawn_guard import _RESPAWN_BLOCKER_RE
from hermes_cli.oma_workspace import model_budget
from hermes_cli.oma_workspace.kanban_projection import progress_task


@pytest.fixture
def kanban_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_KANBAN_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_KANBAN_CRASH_GRACE_SECONDS", "0")
    monkeypatch.setenv("HERMES_KANBAN_RATE_LIMIT_COOLDOWN_SECONDS", "300")
    monkeypatch.setattr(kbd, "_model_setup_changed_since", lambda _assignee, _since: False)
    kbd._recent_worker_exits.clear()
    kb.init_db()
    return home


def _dead_pid() -> int:
    proc = subprocess.Popen(["true"])
    proc.wait()
    return proc.pid


def _managed_exit(conn, tid: str, *, resets_at) -> int:
    """Claim ``tid`` for a managed worker that already exited 75 and said when the limit resets."""
    host = kb._claimer_id().split(":", 1)[0]
    task = kb.claim_task(conn, tid, claimer=f"{host}:owner")
    assert task is not None
    submitter, interpreter = _dead_pid(), _dead_pid()
    kbd._set_worker_pid(conn, tid, submitter)
    result = {"pid": interpreter, "claim_lock": task.claim_lock,
              "exit_code": kb.KANBAN_RATE_LIMIT_EXIT_CODE, "last_output": "Limit resets at 14:03 (in 3h 43m)."}
    if resets_at is not None:
        result["resets_at"] = resets_at
    with kb.write_txn(conn):
        kb._append_event(conn, tid, "worker_bound", {"pid": interpreter, "claim_lock": task.claim_lock,
                         "started_at": "x"}, run_id=task.current_run_id)
        kb._append_event(conn, tid, "worker_result", result, run_id=task.current_run_id)
    kbd.detect_crashed_workers(conn)
    return task.current_run_id


def _run(conn, tid: str, outcome: str, *, started: int, ended: int, resets_at=None) -> None:
    metadata = {kbd.USAGE_RESETS_AT: resets_at} if resets_at is not None else {}
    conn.execute(
        "INSERT INTO task_runs(task_id, status, claim_lock, started_at, ended_at, outcome, metadata) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (tid, outcome, "host:w1", started, ended, outcome, json.dumps(metadata)),
    )
    conn.commit()


def test_the_worker_hands_on_a_future_reset_time_of_a_rate_limited_turn_only():
    from gateway.session_kanban import _usage_resets_at

    later = time.time() + 3600
    assert _usage_resets_at({"failure_resets_at": later}, kb.KANBAN_RATE_LIMIT_EXIT_CODE) == int(later)
    assert _usage_resets_at({"failure_resets_at": time.time() - 5}, kb.KANBAN_RATE_LIMIT_EXIT_CODE) is None
    assert _usage_resets_at({"failure_resets_at": later}, 1) is None
    assert _usage_resets_at({"failure_resets_at": True}, kb.KANBAN_RATE_LIMIT_EXIT_CODE) is None
    assert _usage_resets_at({}, kb.KANBAN_RATE_LIMIT_EXIT_CODE) is None


def test_a_usage_limit_holds_every_card_of_that_profile_until_it_resets(kanban_home):
    resets_at = int(time.time()) + 4 * 3600
    with kbc.connect() as conn:
        hit = kb.create_task(conn, title="Write the first post", assignee="writer")
        same = kb.create_task(conn, title="Write the second post", assignee="writer")
        other = kb.create_task(conn, title="Check the site", assignee="analyst")
        run_id = _managed_exit(conn, hit, resets_at=resets_at)

        run = conn.execute("SELECT outcome, error, metadata FROM task_runs WHERE id=?", (run_id,)).fetchone()
        assert run["outcome"] == "rate_limited"
        assert kb._json_dict(run["metadata"])[kbd.USAGE_RESETS_AT] == resets_at
        task = kb.get_task(conn, hit)
        assert task.status == "ready" and task.consecutive_failures == 0
        assert task.last_failure_error.startswith(kb.USAGE_LIMIT_REQUEUE_ERROR)

        # Not "a few minutes": the card and its profile's other cards wait for the reset.
        assert kbd.check_respawn_guard(conn, hit) == "usage_limit_wait"
        assert kbd.check_respawn_guard(conn, same) == "usage_limit_wait"
        # Another profile may use another model: it is not held.
        assert kbd.check_respawn_guard(conn, other) is None


def test_a_reset_time_that_already_passed_is_an_ordinary_rate_limit(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        run_id = _managed_exit(conn, tid, resets_at=int(time.time()) - 5)
        run = conn.execute("SELECT metadata FROM task_runs WHERE id=?", (run_id,)).fetchone()
        assert kbd.USAGE_RESETS_AT not in kb._json_dict(run["metadata"])
        assert kb.get_task(conn, tid).last_failure_error.startswith(kb.RATE_LIMITED_REQUEUE_ERROR)
        assert kbd.check_respawn_guard(conn, tid) == "rate_limit_cooldown"


def test_the_wait_ends_at_the_reset_or_sooner(kanban_home, monkeypatch):
    now = int(time.time())
    with kbc.connect() as conn:
        # The reset time passed (with the margin): the card may try.
        reset = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, reset, "rate_limited", started=now - 3000, ended=now - 2000,
             resets_at=now - kbd._USAGE_RESET_MARGIN_SECONDS - 1)
        assert kbd._usage_window_hold(conn, reset, now) is False

        # A wrong, far reset time holds at most _USAGE_WAIT_MAX_SECONDS after the refusal.
        tid = kb.create_task(conn, title="Check the site", assignee="analyst")
        old = now - kbd._USAGE_WAIT_MAX_SECONDS + 60
        _run(conn, tid, "rate_limited", started=old - 10, ended=old, resets_at=now + 30 * 86400)
        assert kbd._usage_window_hold(conn, tid, now) is True
        assert kbd._usage_window_hold(conn, tid, now + 61) is False

        # The owner changed the model setup after the refusal: try now.
        monkeypatch.setattr(kbd, "_model_setup_changed_since", lambda _assignee, _since: True)
        assert kbd._usage_window_hold(conn, tid, now) is False
        monkeypatch.setattr(kbd, "_model_setup_changed_since", lambda _assignee, _since: False)

        # A run on this board that began after the refusal did its work: the plan works again.
        _run(conn, reset, "completed", started=old + 5, ended=old + 50)
        assert kbd._usage_window_hold(conn, tid, now) is False


def test_the_card_text_is_a_plain_wait_that_names_the_reset():
    waiting = progress_task({"id": "t_1", "last_failure_error": kb.USAGE_LIMIT_REQUEUE_ERROR + " [owner note]"})
    assert waiting["waiting"] is True and waiting["failure"] == kb.USAGE_LIMIT_REQUEUE_ERROR
    assert "few minutes" not in waiting["failure"]
    assert not _RESPAWN_BLOCKER_RE.search(kb.USAGE_LIMIT_REQUEUE_ERROR)
    plain = progress_task({"id": "t_2", "last_failure_error": kb.RATE_LIMITED_REQUEUE_ERROR})
    assert plain["waiting"] is True and plain["failure"] == kb.RATE_LIMITED_REQUEUE_ERROR
    failed = progress_task({"id": "t_3", "last_failure_error": "The page did not load."})
    assert failed["waiting"] is False and failed["failure"] == "The page did not load."


def test_the_owner_hears_once_about_when_oma_goes_on(kanban_home):
    from gateway.oma_alert_actions import build_alert
    from hermes_cli.oma_workspace.attention import read_attention

    now = int(time.time())
    with kbc.connect() as conn:
        a = kb.create_task(conn, title="Write the first post", assignee="writer")
        b = kb.create_task(conn, title="Write the second post", assignee="writer")
        _run(conn, a, "rate_limited", started=now - 60, ended=now - 50, resets_at=now + 3 * 3600 + 600)
        _run(conn, b, "rate_limited", started=now - 20, ended=now - 10, resets_at=now + 3 * 3600 + 600)

    budget, partial = model_budget.read_model_budget(kanban_home, now=now)
    assert not partial and budget is not None and budget.kind == "usage-limit"
    assert budget.cards == 2 and budget.since == now - 50
    assert budget.text.startswith("Your AI model plan reached its usage limit, so campaign work is paused.")
    assert "in about 4 hours" in budget.text and "http" not in budget.text

    view = model_budget.projection(kanban_home)
    assert view is not None and view["resetsAt"] == now + 3 * 3600 + 600

    [item], _ = read_attention(kanban_home, "model_budget")
    assert item.key == ("model", "usage-limit", now - 50)
    alert = build_alert("model_budget", item, "https://console.example")
    assert alert.text.startswith("⏳ Your AI model plan reached its usage limit")

    # Once the limit resets the notice is gone, even before a run works again.
    later = now + 3 * 3600 + 600 + kbd._USAGE_RESET_MARGIN_SECONDS + 1
    assert model_budget.read_model_budget(kanban_home, now=later)[0] is None


def test_a_limit_that_resets_in_days_is_one_episode(kanban_home):
    """OMA tries again every 12 hours at the latest: a try the same limit refuses is not told as a new limit."""
    now, resets_at = 5_000_000, 5_000_000 + 5 * 86400
    with kbc.connect() as conn:
        a = kb.create_task(conn, title="Write the first post", assignee="writer")
        b = kb.create_task(conn, title="Check the site", assignee="analyst")
        for wait in range(0, 4 * 86400, kbd._USAGE_WAIT_MAX_SECONDS + 300):
            _run(conn, a, "rate_limited", started=now + wait - 5, ended=now + wait, resets_at=resets_at)
            _run(conn, b, "rate_limited", started=now + wait + 55, ended=now + wait + 60, resets_at=resets_at)
            for later in (90, kbd._USAGE_WAIT_MAX_SECONDS + 30):  # Then the first of the two is over its wait.
                assert model_budget.read_model_budget(kanban_home, now=now + wait + later)[0].since == now

        # The limit reset, and the next one is told on its own.
        assert model_budget.read_model_budget(kanban_home, now=resets_at + 120)[0] is None
        _run(conn, a, "rate_limited", started=resets_at + 200, ended=resets_at + 205, resets_at=resets_at + 7 * 86400)
        assert model_budget.read_model_budget(kanban_home, now=resets_at + 300)[0].since == resets_at + 205


def test_money_comes_first_when_both_are_open(kanban_home):
    now = int(time.time())
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, tid, "rate_limited", started=now - 60, ended=now - 50, resets_at=now + 3600)
        conn.execute(
            "INSERT INTO task_runs(task_id, status, claim_lock, started_at, ended_at, outcome, metadata) "
            "VALUES (?, 'rate_limited', 'host:w1', ?, ?, 'rate_limited', ?)",
            (tid, now - 30, now - 20, json.dumps({kbd.PROVIDER_BILLING_MARKER: True})),
        )
        conn.commit()
    budget, _ = model_budget.read_model_budget(kanban_home, now=now)
    assert budget is not None and budget.kind == "provider-billing"
    assert budget.text.startswith("Your AI model account reached its spending limit")


def test_the_wait_text_counts_minutes_and_hours():
    assert "in about 1 minute." in model_budget.usage_notice_text("", 1030, now=1000)
    assert "in about 45 minutes." in model_budget.usage_notice_text("", 1000 + 45 * 60, now=1000)
    assert "in about 1 hour." in model_budget.usage_notice_text("", 1000 + 3600, now=1000)
    assert model_budget.usage_notice_text("ChatGPT", 1000 + 7200, now=1000).startswith(
        "Your AI model plan (ChatGPT) reached its usage limit")
