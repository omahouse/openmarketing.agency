"""A full disk on the host is not the card's failure.

A worker that cannot save its turn (disk full, store not writable), or whose owner cannot read
the claim for the same reason, says nothing about the card. It is requeued without counting a
failure and retried after the cooldown, so the breaker never blocks a card (and every card that
waits on it) for a fault the host fixes on its own. Real card errors still count.
"""

from __future__ import annotations

import errno
import sqlite3
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli import kanban_db_dispatch as kbd
from hermes_cli import kanban_worker_client
from hermes_cli.kanban_host_storage import HOST_STORAGE_REFUSAL, is_host_storage_output
from hermes_cli.quiet_single_query import KANBAN_WORKER_EXIT_TRAILER
from hermes_cli.turn_exit import turn_exit_code, worker_failure_flags

DISK_REPLY = ("⚠️ No reply: Hermes couldn't save this conversation to disk, so it stopped rather than lose "
              "your messages. The disk is probably full: free some space (or fix the permissions on "
              "/srv/oma/profiles/campaign__lead/state.db), then send your message again.")


@pytest.fixture
def kanban_home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_KANBAN_CRASH_GRACE_SECONDS", "0")
    monkeypatch.setattr(kb, "_pid_alive", lambda _pid: False)
    kbd._recent_worker_exits.clear()
    kb.init_db()
    return home


def _worker_exits(conn, tid: str, pid: int, rc: int, output: str) -> None:
    """Claim ``tid`` for a worker that already printed ``output`` and exited ``rc``."""
    host = kb._claimer_id().split(":", 1)[0]
    assert kb.claim_task(conn, tid, claimer=f"{host}:w{pid}")
    conn.execute("UPDATE tasks SET worker_pid=?, worker_started_at=NULL, started_at=? WHERE id=?",
                 (pid, int(time.time()) - 120, tid))
    conn.commit()
    log = kb.worker_log_path(tid)
    log.parent.mkdir(parents=True, exist_ok=True)
    with open(log, "a", encoding="utf-8") as f:
        f.write(f"Session: 20261218_campaign\n{output}\n\n{KANBAN_WORKER_EXIT_TRAILER}{rc}\n")


def _latest_run(conn, tid: str) -> sqlite3.Row:
    return conn.execute("SELECT outcome, metadata FROM task_runs WHERE task_id=? ORDER BY id DESC LIMIT 1",
                        (tid,)).fetchone()


@pytest.mark.parametrize("rc, output", [
    (kb.KANBAN_HOST_STORAGE_EXIT_CODE, "Kanban owner refused: kanban_host_storage_full"),
    (1, DISK_REPLY),
    (1, f"Kanban owner refused: {HOST_STORAGE_REFUSAL}"),
    (1, "Kanban owner refused: [Errno 28] No space left on device: '/srv/oma/profiles/lead/state.db-wal'"),
])
def test_a_host_storage_crash_is_requeued_without_counting_a_failure(kanban_home, rc, output):
    with kbc.connect() as conn:
        lead = kb.create_task(conn, title="Plan the campaign", assignee="lead")
        child = kb.create_task(conn, title="Write the first post", assignee="writer", parents=[lead])
        for attempt in range(kbd.DEFAULT_FAILURE_LIMIT + 1):
            _worker_exits(conn, lead, 81000 + attempt, rc, output)
            kbd.detect_crashed_workers(conn)
        task = kb.get_task(conn, lead)
        run = _latest_run(conn, lead)
        assert task.status == "ready", "the full disk never blocks the card"
        assert task.consecutive_failures == 0
        assert run["outcome"] == "rate_limited"
        assert kb._json_dict(run["metadata"])["host_storage"] is True
        assert kbd.check_respawn_guard(conn, lead) == "rate_limit_cooldown", "retries are spaced"
        assert kb.get_task(conn, child).status == "todo", "the children still wait for the card"


@pytest.mark.parametrize("output", [
    # The model's own words are not evidence: a card that fails on a full disk in its own work counts.
    "I could not build the site: npm ERR! nospc No space left on device",
    "Kanban owner refused: invalid_kanban_claim",
    "Kanban owner refused: Kanban execution unknown; retained by owner",
])
def test_a_real_card_error_still_counts(kanban_home, output):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Build the site", assignee="dev")
        for attempt in range(kbd.DEFAULT_FAILURE_LIMIT):
            _worker_exits(conn, tid, 82000 + attempt, 1, output)
            kbd.detect_crashed_workers(conn)
        task = kb.get_task(conn, tid)
        assert task.status == "blocked"
        assert task.consecutive_failures == kbd.DEFAULT_FAILURE_LIMIT


def test_an_earlier_host_storage_attempt_does_not_excuse_a_later_crash(kanban_home):
    """The log is append-mode: only the attempt that just ended is read."""
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Plan the campaign", assignee="lead")
        _worker_exits(conn, tid, 83000, 1, DISK_REPLY)
        kbd.detect_crashed_workers(conn)
        _worker_exits(conn, tid, 83001, 1, "")
        kbd.detect_crashed_workers(conn)
        assert kb.get_task(conn, tid).consecutive_failures == 1
        assert _latest_run(conn, tid)["outcome"] == "crashed"


def test_the_worker_exit_code_marks_only_a_disk_persistence_failure():
    host_storage = kb.KANBAN_HOST_STORAGE_EXIT_CODE
    disk = {"failed": True, "failure_reason": "session_persistence_failed:disk"}
    assert turn_exit_code(disk, kanban_worker=True) == host_storage
    assert turn_exit_code(disk, kanban_worker=False) == 1
    for cause in ("locked", "corrupt", "unknown"):
        assert turn_exit_code({"failed": True, "failure_reason": f"session_persistence_failed:{cause}"},
                              kanban_worker=True) == 1

    try:
        try:
            raise OSError(errno.ENOSPC, "No space left on device")
        except OSError as exc:
            raise RuntimeError("could not open the session") from exc
    except RuntimeError as wrapped:
        assert worker_failure_flags(wrapped) == {"host_storage": True}
        assert turn_exit_code(None, kanban_worker=True, **worker_failure_flags(wrapped)) == host_storage
    assert turn_exit_code(None, kanban_worker=True, **worker_failure_flags(ValueError("bad card"))) == 1


def test_the_owner_refuses_a_claim_it_cannot_read_for_a_full_disk(monkeypatch, tmp_path):
    from gateway.session_kanban import build_kanban_policy
    from persistence.core.errors import AuthorityRefusal
    from gateway.session_contract import SessionActor

    profile = str(tmp_path / "profile")
    connection = SimpleNamespace(authority=SimpleNamespace(profile_id=profile), native_owner=True,
                                 actor=SessionActor("owner", profile, frozenset({"session:create"}), "transport"))
    params = {"board": "default", "task_id": "t_lead", "run_id": 1, "claim_lock": "host:w1"}
    for exc, reason in [(OSError(errno.ENOSPC, "No space left on device"), HOST_STORAGE_REFUSAL),
                        (sqlite3.OperationalError("database or disk is full"), HOST_STORAGE_REFUSAL),
                        (sqlite3.OperationalError("unable to open database file"), "invalid_kanban_claim")]:
        def refuse(_slug, exc=exc):
            raise exc
        monkeypatch.setattr(kb, "_require_slug", refuse)
        with pytest.raises(AuthorityRefusal) as refused:
            build_kanban_policy(connection, params, {})
        assert refused.value.reason == reason


@pytest.mark.parametrize("exc, rc", [
    (ValueError(HOST_STORAGE_REFUSAL), kb.KANBAN_HOST_STORAGE_EXIT_CODE),
    (OSError(errno.ENOSPC, "No space left on device"), kb.KANBAN_HOST_STORAGE_EXIT_CODE),
    (ValueError("invalid_kanban_claim"), 1),
    (ValueError("Kanban execution unknown; retained by owner"), 1),
])
def test_the_submitter_exits_host_storage_for_a_full_disk(monkeypatch, capsys, exc, rc):
    for key, value in {"HERMES_KANBAN_BOARD": "default", "HERMES_KANBAN_TASK": "t_lead",
                       "HERMES_KANBAN_RUN_ID": "1", "HERMES_KANBAN_CLAIM_LOCK": "host:w1",
                       "HERMES_KANBAN_DB": "/tmp/kanban.db"}.items():
        monkeypatch.setenv(key, value)

    async def refused(_params, _board_db):
        raise exc

    # The worker adopts its run before it submits; the board itself isn't under test here.
    monkeypatch.setattr(kanban_worker_client, "_register_worker", lambda _params, _board_db: True)
    monkeypatch.setattr(kanban_worker_client, "run", refused)
    assert kanban_worker_client.main() == rc
    assert f"{KANBAN_WORKER_EXIT_TRAILER}{rc}" in capsys.readouterr().err


def _trip(conn, tid: str, error: str) -> None:
    conn.execute("UPDATE tasks SET status='blocked', consecutive_failures=? WHERE id=?",
                 (kbd.DEFAULT_FAILURE_LIMIT, tid))
    kb._append_event(conn, tid, "gave_up", {"failures": kbd.DEFAULT_FAILURE_LIMIT, "error": error})
    conn.commit()


def test_a_card_blocked_by_an_old_host_storage_trip_resumes_once(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Plan the campaign", assignee="lead")
        _trip(conn, tid, f"pid 4242 exited with code 1 Worker's last output: {DISK_REPLY!r}")
        kb.recompute_ready(conn)
        task = kb.get_task(conn, tid)
        assert task.status == "ready"
        assert task.consecutive_failures == kbd.DEFAULT_FAILURE_LIMIT - 1, "one real failure still trips it"

        # Tripped again by the same text: no second automatic retry until an operator unblocks.
        _trip(conn, tid, f"pid 4243 exited with code 1 Worker's last output: {DISK_REPLY!r}")
        kb.recompute_ready(conn)
        assert kb.get_task(conn, tid).status == "blocked"


def test_a_card_blocked_by_a_real_error_stays_blocked(kanban_home):
    with kbc.connect() as conn:
        tid = kb.create_task(conn, title="Build the site", assignee="dev")
        _trip(conn, tid, "pid 4244 exited with code 1 Worker's last output: 'npm ERR! No space left on device'")
        kb.recompute_ready(conn)
        assert kb.get_task(conn, tid).status == "blocked"


def test_only_our_own_words_mark_host_storage_output():
    assert is_host_storage_output(DISK_REPLY)
    assert is_host_storage_output(f"Kanban owner refused: {HOST_STORAGE_REFUSAL}")
    assert not is_host_storage_output("No space left on device")
    assert not is_host_storage_output("")
