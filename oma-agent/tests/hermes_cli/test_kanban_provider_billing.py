"""A model provider account with no money left is not a rate limit, and the owner hears about it once.

A worker whose provider refused the call for the account's spending or credit limit (an OpenRouter
key limit 403, a 402 "insufficient credits") exits ``KANBAN_BILLING_EXIT_CODE``. The dispatcher
books it like a rate limit (requeued, no failure counted) but marks the run, waits longer before
each new try, and the workspace reads one owner notice per episode from those runs. The notice
clears when a run that began after the limit was hit finishes its work.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli import kanban_db_dispatch as kbd
from hermes_cli.oma_workspace import model_budget
from hermes_cli.quiet_single_query import KANBAN_WORKER_EXIT_TRAILER
from hermes_cli.turn_exit import turn_exit_code

BILLING = kb.KANBAN_BILLING_EXIT_CODE
NOW = 5_000_000


@pytest.fixture
def kanban_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_KANBAN_CRASH_GRACE_SECONDS", "0")
    monkeypatch.setenv("HERMES_KANBAN_RATE_LIMIT_COOLDOWN_SECONDS", "300")
    monkeypatch.delenv("HERMES_KANBAN_BILLING_COOLDOWN_MAX_SECONDS", raising=False)
    monkeypatch.setattr(kb, "_pid_alive", lambda _pid: False)
    kbd._recent_worker_exits.clear()
    kb.init_db()
    return home


def _worker_exits(conn, tid: str, pid: int, rc: int) -> None:
    """Claim ``tid`` for a worker that already exited ``rc`` (read from its log trailer)."""
    host = kb._claimer_id().split(":", 1)[0]
    assert kb.claim_task(conn, tid, claimer=f"{host}:w{pid}")
    conn.execute("UPDATE tasks SET worker_pid=?, worker_started_at=NULL, started_at=? WHERE id=?",
                 (pid, int(time.time()) - 120, tid))
    conn.commit()
    log = kb.worker_log_path(tid)
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "a", encoding="utf-8") as f:
        f.write(f"Error code: 403 - Key limit exceeded (total limit)\n\n{KANBAN_WORKER_EXIT_TRAILER}{rc}\n")


def _run(conn, tid: str, outcome: str, *, started: int, ended: int, billing: bool = False,
         claimed: bool = True) -> None:
    metadata = {kbd.PROVIDER_BILLING_MARKER: True} if billing else {}
    conn.execute(
        "INSERT INTO task_runs(task_id, status, claim_lock, started_at, ended_at, outcome, metadata) "
        "VALUES (?, ?, ?, ?, ?, ?, ?)",
        (tid, outcome, "host:w1" if claimed else None, started, ended, outcome, json.dumps(metadata)),
    )
    conn.commit()


# --- The worker's exit ---------------------------------------------------------------------

def test_only_a_verified_billing_wall_gets_its_own_exit_code():
    billing = {"failed": True, "failure_reason": "billing"}
    assert turn_exit_code(billing, kanban_worker=True) == BILLING
    assert turn_exit_code(billing, kanban_worker=False) == 1
    # Ambiguous, or a window that resets by itself: an ordinary rate-limited exit, as before.
    for extra in ({"billing_unverified": True}, {"usage_window_message": "You've hit your daily limit"},
                  {"failure_resets_at": NOW + 3600}):
        assert turn_exit_code({**billing, **extra}, kanban_worker=True) == kb.KANBAN_RATE_LIMIT_EXIT_CODE
    assert turn_exit_code({"failed": True, "failure_reason": "rate_limit"},
                          kanban_worker=True) == kb.KANBAN_RATE_LIMIT_EXIT_CODE
    assert turn_exit_code({"failed": True, "failure_reason": "auth"},
                          kanban_worker=True) == kb.KANBAN_TERMINAL_PROVIDER_EXIT_CODE


# --- The dispatcher's booking and backoff --------------------------------------------------

def test_a_billing_exit_is_requeued_marked_and_never_counted(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        for attempt in range(kbd.DEFAULT_FAILURE_LIMIT + 2):
            _worker_exits(conn, tid, 91000 + attempt, BILLING)
            kbd.detect_crashed_workers(conn)
            assert tid in getattr(kbd.detect_crashed_workers, "_last_rate_limited", [])
        task = kb.get_task(conn, tid)
        run = conn.execute("SELECT outcome, error, metadata FROM task_runs WHERE task_id=? ORDER BY id DESC LIMIT 1",
                           (tid,)).fetchone()
        assert task.status == "ready" and task.consecutive_failures == 0
        assert run["outcome"] == "rate_limited"
        assert kb._json_dict(run["metadata"])[kbd.PROVIDER_BILLING_MARKER] is True
        assert "spending or credit limit" in run["error"] and "Key limit" not in run["error"]
        assert kbd.check_respawn_guard(conn, tid) == "billing_cooldown"


def test_each_further_hit_waits_longer_up_to_the_cap(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        waits = []
        for hit in range(6):
            _run(conn, tid, "rate_limited", started=NOW + hit * 10, ended=NOW + hit * 10 + 1, billing=True)
            waits.append(kbd._billing_cooldown_seconds(conn, tid, 300))
        assert waits == [300, 600, 1200, 1800, 1800, 1800]

        # An ordinary rate-limited run is neutral; a run that did its work ends the streak.
        _run(conn, tid, "rate_limited", started=NOW + 100, ended=NOW + 101)
        _run(conn, tid, "rate_limited", started=NOW + 110, ended=NOW + 111, billing=True)
        assert kbd._billing_cooldown_seconds(conn, tid, 300) == 1800
        _run(conn, tid, "completed", started=NOW + 120, ended=NOW + 130)
        _run(conn, tid, "rate_limited", started=NOW + 140, ended=NOW + 141, billing=True)
        assert kbd._billing_cooldown_seconds(conn, tid, 300) == 300


def test_the_guard_holds_a_card_for_the_longer_wait_then_lets_it_try(kanban_home, monkeypatch):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        # Another card has waited longer, so it is the board's scout, not this one.
        scout = kb.create_task(conn, title="Reply to comments", assignee="writer")
        _run(conn, scout, "rate_limited", started=NOW - 10, ended=NOW - 10, billing=True)
        for hit in range(3):  # third hit in a row: 300 * 2**2 = 1200 s
            _run(conn, tid, "rate_limited", started=NOW + hit, ended=NOW + hit, billing=True)
        conn.execute("UPDATE tasks SET last_failure_error=? WHERE id=?",
                     ("pid 1 stopped: the model provider account reached its spending or credit limit", tid))
        conn.commit()
        monkeypatch.setattr(kb.time, "time", lambda: NOW + 2 + 900)
        assert kbd.check_respawn_guard(conn, tid) == "billing_cooldown"
        monkeypatch.setattr(kb.time, "time", lambda: NOW + 2 + 1300)
        # Past the wait the card tries again; the stamped "billing" text does not park it for good.
        assert kbd.check_respawn_guard(conn, tid) is None


def _waiting_cards(conn, *ended_at: int) -> list[str]:
    """Ready cards whose last four runs the provider refused for money (a 30-minute wait each)."""
    cards = []
    for n, ended in enumerate(ended_at):
        tid = kb.create_task(conn, title=f"Card {n}", assignee="writer")
        for hit in range(4):
            _run(conn, tid, "rate_limited", started=ended - 3 + hit, ended=ended - 3 + hit, billing=True)
        cards.append(tid)
    return cards


def _guards(conn, cards, monkeypatch, at: int) -> list:
    monkeypatch.setattr(kb.time, "time", lambda: at)
    return [kbd.check_respawn_guard(conn, tid) for tid in cards]


def test_one_card_per_board_tries_every_five_minutes_while_the_rest_wait(kanban_home, monkeypatch):
    with kbc.connect() as conn:
        a, b, c = _waiting_cards(conn, NOW, NOW + 1, NOW + 2)
        # A refused run started 2 s ago (300 s apart at most): nobody goes yet.
        assert _guards(conn, [a, b, c], monkeypatch, NOW + 100) == ["billing_cooldown"] * 3
        # Five minutes after the newest start, the card that waited longest tries; the rest wait.
        assert _guards(conn, [a, b, c], monkeypatch, NOW + 400) == [None, "billing_cooldown", "billing_cooldown"]
        # The scout is claimed: its run counts as a start, so no second scout goes for 5 minutes.
        conn.execute("UPDATE tasks SET status='running' WHERE id=?", (a,))
        conn.execute("INSERT INTO task_runs(task_id, status, claim_lock, started_at) VALUES (?, 'running', 'host:w1', ?)",
                     (a, NOW + 400))
        conn.commit()
        assert _guards(conn, [b, c], monkeypatch, NOW + 500) == ["billing_cooldown"] * 2
        # Refused again: the next scout is the card that now waited longest.
        conn.execute("UPDATE task_runs SET status='rate_limited', outcome='rate_limited', ended_at=?, metadata=? "
                     "WHERE task_id=? AND ended_at IS NULL", (NOW + 405, json.dumps({kbd.PROVIDER_BILLING_MARKER: True}), a))
        conn.execute("UPDATE tasks SET status='ready' WHERE id=?", (a,))
        conn.commit()
        assert _guards(conn, [a, b, c], monkeypatch, NOW + 600) == ["billing_cooldown"] * 3
        assert _guards(conn, [a, b, c], monkeypatch, NOW + 700) == ["billing_cooldown", None, "billing_cooldown"]


def test_a_run_that_works_after_the_refusal_frees_every_waiting_card(kanban_home, monkeypatch):
    with kbc.connect() as conn:
        a, b = _waiting_cards(conn, NOW, NOW + 1)
        other = kb.create_task(conn, title="Read the brand's pages", assignee="writer")
        # Started before the refusals: it proves nothing about the account now.
        _run(conn, other, "completed", started=NOW - 50, ended=NOW + 40)
        assert _guards(conn, [a, b], monkeypatch, NOW + 60) == ["billing_cooldown"] * 2
        # Began after both refusals and did its work: the account works, nobody waits.
        _run(conn, other, "completed", started=NOW + 50, ended=NOW + 90)
        assert _guards(conn, [a, b], monkeypatch, NOW + 100) == [None, None]


def test_a_saved_model_key_or_sign_in_frees_the_cards_that_read_it(kanban_home, monkeypatch):
    import os

    with kbc.connect() as conn:
        a, b = _waiting_cards(conn, NOW, NOW + 1)
        conn.execute("UPDATE tasks SET assignee='default'")
        conn.commit()
        for name in ("config.yaml", ".env", "auth.json"):
            path = kanban_home / name
            path.write_text("saved before the refusals\n", encoding="utf-8")
            os.utime(path, (NOW - 100, NOW - 100))
        assert _guards(conn, [a, b], monkeypatch, NOW + 60) == ["billing_cooldown"] * 2
        # The owner signs in to another provider: both cards try at the next tick.
        os.utime(kanban_home / "auth.json", (NOW + 30, NOW + 30))
        assert _guards(conn, [a, b], monkeypatch, NOW + 60) == [None, None]


def test_the_cap_is_configurable_and_never_below_the_rate_limit_cooldown(kanban_home, monkeypatch):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        for hit in range(5):
            _run(conn, tid, "rate_limited", started=NOW + hit, ended=NOW + hit, billing=True)
        monkeypatch.setenv("HERMES_KANBAN_BILLING_COOLDOWN_MAX_SECONDS", "3600")
        assert kbd._billing_cooldown_seconds(conn, tid, 300) == 3600
        monkeypatch.setenv("HERMES_KANBAN_BILLING_COOLDOWN_MAX_SECONDS", "60")
        assert kbd._billing_cooldown_seconds(conn, tid, 300) == 300


# --- The owner's notice --------------------------------------------------------------------

def test_the_notice_opens_once_per_episode_and_clears_when_work_succeeds(kanban_home):
    home = kanban_home
    with kbc.connect() as conn:
        first = kb.create_task(conn, title="Write the first post", assignee="writer")
        second = kb.create_task(conn, title="Reply to comments", assignee="writer")
        _run(conn, first, "completed", started=NOW - 500, ended=NOW - 400)
        assert model_budget.read_model_budget(home, now=NOW)[0] is None

        _run(conn, first, "rate_limited", started=NOW, ended=NOW + 5, billing=True)
        # A run that was already working when the limit was hit proves nothing.
        _run(conn, second, "completed", started=NOW - 10, ended=NOW + 20)
        budget, partial = model_budget.read_model_budget(home, now=NOW + 30)
        assert not partial and budget is not None and budget.since == NOW + 5

        # More refused runs keep the same episode (the same key), however many there are.
        _run(conn, second, "rate_limited", started=NOW + 600, ended=NOW + 605, billing=True)
        _run(conn, first, "rate_limited", started=NOW + 900, ended=NOW + 905, billing=True)
        budget = model_budget.read_model_budget(home, now=NOW + 1000)[0]
        assert (budget.since, budget.last_seen, budget.cards) == (NOW + 5, NOW + 905, 2)

        # An owner's own block or done on a card nobody ran is not a run of the model.
        _run(conn, second, "blocked", started=NOW + 1500, ended=NOW + 1500, claimed=False)
        _run(conn, first, "completed", started=NOW + 1600, ended=NOW + 1600, claimed=False)
        assert model_budget.read_model_budget(home, now=NOW + 1700)[0] is not None

        # A run that began after the last refusal and finished its work: the account works again.
        _run(conn, second, "completed", started=NOW + 2000, ended=NOW + 2100)
        assert model_budget.read_model_budget(home, now=NOW + 2200)[0] is None

        # The money runs out again: a new episode, so a new key.
        _run(conn, first, "rate_limited", started=NOW + 3000, ended=NOW + 3005, billing=True)
        assert model_budget.read_model_budget(home, now=NOW + 3100)[0].since == NOW + 3005


def test_an_episode_keeps_its_key_however_long_the_refusals_last(kanban_home):
    day = 24 * 3600
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        ended = range(NOW, NOW + 10 * day, day // 2)
        for at in ended:
            _run(conn, tid, "rate_limited", started=at - 5, ended=at, billing=True)
            assert model_budget.read_model_budget(kanban_home, now=at + 60)[0].since == NOW

        # Nothing tried for longer than the window: the notice cleared, and the next refusal opens a new one.
        quiet = ended[-1] + model_budget.EPISODE_WINDOW_SECONDS + 60
        assert model_budget.read_model_budget(kanban_home, now=quiet)[0] is None
        _run(conn, tid, "rate_limited", started=quiet, ended=quiet + 5, billing=True)
        assert model_budget.read_model_budget(kanban_home, now=quiet + 60)[0].since == quiet + 5


def test_ordinary_rate_limits_and_old_hits_raise_no_notice(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, tid, "rate_limited", started=NOW, ended=NOW + 5)
        assert model_budget.read_model_budget(kanban_home, now=NOW + 10)[0] is None
        _run(conn, tid, "rate_limited", started=NOW + 10, ended=NOW + 15, billing=True)
        later = NOW + 15 + model_budget.EPISODE_WINDOW_SECONDS + 1
        assert model_budget.read_model_budget(kanban_home, now=later)[0] is None


def test_the_notice_names_the_provider_in_plain_words(kanban_home, monkeypatch):
    monkeypatch.setattr("hermes_cli.config.load_config_readonly",
                        lambda: {"model": {"provider": "openrouter", "default": "anthropic/claude-sonnet-4"}})
    now = int(time.time())
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, tid, "rate_limited", started=now - 10, ended=now - 5, billing=True)
    view = model_budget.projection(kanban_home)
    assert view is not None and view["provider"] == "OpenRouter" and view["cards"] == 1
    assert view["text"].startswith("Your AI model account (OpenRouter) reached its spending limit")
    assert "http" not in view["text"] and "key" not in view["text"].lower()
    # An unknown or custom endpoint is not named: no host, no URL.
    monkeypatch.setattr("hermes_cli.config.load_config_readonly",
                        lambda: {"model": {"provider": "custom", "base_url": "https://llm.internal.example/v1"}})
    assert model_budget.projection(kanban_home)["text"].startswith("Your AI model account reached")


def test_the_attention_item_is_keyed_by_the_episode(kanban_home):
    from gateway.oma_alert_actions import build_alert
    from hermes_cli.oma_workspace.attention import read_attention

    assert read_attention(kanban_home, "model_budget") == ([], False)
    now = int(time.time())
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, tid, "rate_limited", started=now - 10, ended=now - 5, billing=True)
    [item], partial = read_attention(kanban_home, "model_budget")
    assert not partial and item.key == ("model", "provider-billing", now - 5)
    alert = build_alert("model_budget", item, "https://console.example")
    assert alert.buttons == () and not alert.typed_hint
    assert alert.text.startswith("💳 Your AI model account reached its spending limit")
    assert "https://console.example/settings" in alert.text


def test_a_campaign_progress_carries_the_notice_only_while_it_is_open(kanban_home, monkeypatch):
    """The Console reads the notice where the held-back cards are: the campaign's progress."""
    from hermes_cli.oma_workspace import server

    monkeypatch.setattr(server, "read_saved_campaign", lambda root, campaign_id: {"id": campaign_id})
    monkeypatch.setattr(server, "resolve_campaign_board", lambda home, data: ("", "unconfigured"))
    monkeypatch.setattr(server, "campaign_schedule", lambda root, campaign_id, data: {"state": "ready", "jobs": []})
    root = kanban_home / "workspace"
    assert "modelBudget" not in server.campaign_progress(root, "demo")
    now = int(time.time())
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Write the first post", assignee="writer")
        _run(conn, tid, "rate_limited", started=now - 10, ended=now - 5, billing=True)
    notice = server.campaign_progress(root, "demo")["modelBudget"]
    assert notice["since"] == now - 5 and notice["cards"] == 1
    assert notice["text"].startswith("Your AI model account")
    with kbc.connect() as conn:
        _run(conn, tid, "completed", started=now - 2, ended=now - 1)
    assert "modelBudget" not in server.campaign_progress(root, "demo")
