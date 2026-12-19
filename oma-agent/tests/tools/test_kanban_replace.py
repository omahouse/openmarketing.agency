"""kanban_create(replaces=...): a run replaces its own cards that wait for a person.

A dispatcher worker may mutate only its own task. ``replaces`` is the one narrow exception: the card that
corrects or joins a run's owner cards closes them in the same call, so the person sees one card. Only cards that
are blocked, on this board, and assigned to the calling profile, like the new card, qualify; else nothing changes.
"""
from __future__ import annotations

import json

import pytest

LEAD = "lead"


@pytest.fixture
def lead_worker(monkeypatch, tmp_path):
    """A team lead run the dispatcher spawned for one of its cards, so its task scope is that card alone."""
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_PROFILE", LEAD)
    monkeypatch.delenv("HERMES_SESSION_ID", raising=False)
    from pathlib import Path as _Path
    monkeypatch.setattr(_Path, "home", lambda: tmp_path)

    from hermes_cli import kanban_db as kb
    from hermes_cli import kanban_db_connect as kbc
    kb._INITIALIZED_PATHS.clear()
    kb.init_db()
    with kbc.connect_closing() as conn:
        tid = kb.create_task(conn, title="Daily review", assignee=LEAD)
        kb.claim_task(conn, tid)
        run_id = kb._current_run_id(conn, tid)
    monkeypatch.setenv("HERMES_KANBAN_TASK", tid)
    monkeypatch.setenv("HERMES_KANBAN_RUN_ID", str(run_id))
    return tid


def _create(**args) -> dict:
    from tools import kanban_tools as kt

    return json.loads(kt._handle_create({"user_summary": "Change the setting.", "assignee": LEAD, **args}))


def _owner_card(title: str, **args) -> str:
    created = _create(title=title, initial_status="blocked", block_reason=f"{title}: do these steps.",
                      options=["Done"], **args)
    assert created["ok"] is True and created["status"] == "blocked", created
    return created["task_id"]


def _snapshot(conn) -> tuple:
    return (conn.execute("SELECT id, status FROM tasks ORDER BY id").fetchall(),
            conn.execute("SELECT COUNT(*) FROM task_comments").fetchone()[0])


def test_scoped_lead_replaces_its_own_waiting_cards(lead_worker):
    from hermes_cli import kanban_db as kb
    from hermes_cli import kanban_db_connect as kbc

    first, second = _owner_card("Set the canonical host"), _owner_card("Redirect the old host")
    with kbc.connect_closing() as conn:
        waiting = kb.create_task(conn, title="Check the redirect", assignee="auditor", parents=[second])

    joined = _create(title="Fix both hosts in Hostinger", initial_status="blocked",
                     block_reason="Two settings in Hostinger: steps on the card.", options=["Done"],
                     replaces=[first, second])

    assert joined["ok"] is True and joined["status"] == "blocked", joined
    assert joined["replaced"] == [first, second]
    new = joined["task_id"]
    with kbc.connect_closing() as conn:
        assert [t.id for t in kb.list_tasks(conn, status="blocked")] == [new]
        for old in (first, second):
            card = kb.get_task(conn, old)
            assert card.status == "archived" and new in card.result
            assert kb.list_events(conn, old)[-2].payload == {"reason": "replaced", "replaced_by": new}
            comment = kb.list_comments(conn, old)[-1]
            assert comment.author == LEAD and new in comment.body and new not in comment.user_summary
        assert [e.payload for e in kb.list_events(conn, new) if e.kind == "replaces"] == [{"tasks": [first, second]}]
        # The card that waited for an old card now waits for the new one instead of starting.
        assert kb.get_task(conn, waiting).status == "todo"
        assert new in kb.parent_ids(conn, waiting)


def _blocked_card(conn, kb, *, assignee=LEAD, created_by=None, idempotency_key=None) -> str:
    tid = kb.create_task(conn, title="Owner steps", assignee=assignee, initial_status="blocked",
                         created_by=created_by, idempotency_key=idempotency_key)
    kb.block_task(conn, tid, kind="needs_input", reason="Do these steps.")
    return tid


def _other_board_card(conn, kb):
    from hermes_cli import kanban_db_connect as kbc

    kb.create_board("other", name="Other")
    with kbc.connect_closing(board="other") as other:
        return _blocked_card(other, kb)


@pytest.mark.parametrize(("case", "reason"), [
    ("another_assignees_card", "assigned to engineer"),
    ("new_card_for_another_assignee", "only for your own cards"),
    ("not_blocked", "is ready"),
    ("own_running_card", "is running"),
    ("other_board", "not on this board"),
    ("delivery_card", "delivery card"),
    ("idempotency_key_of_old_card", "must be new"),
    # Fails after the new card's row is written: the whole call rolls back.
    ("new_card_waits_for_a_waiting_child", "cycle"),
    ("delegated_child", "not Kanban run owners"),
])
def test_replace_refuses_and_changes_nothing(lead_worker, monkeypatch, case, reason):
    from hermes_cli import kanban_db as kb
    from hermes_cli import kanban_db_connect as kbc
    from tools import kanban_tools as kt

    extra = {}
    with kbc.connect_closing() as conn:
        old = {
            "another_assignees_card": lambda: _blocked_card(conn, kb, assignee="engineer"),
            "new_card_for_another_assignee": lambda: _blocked_card(conn, kb, assignee="engineer"),
            "not_blocked": lambda: kb.create_task(conn, title="Queued", assignee=LEAD),
            "own_running_card": lambda: lead_worker,
            "other_board": lambda: _other_board_card(conn, kb),
            "delivery_card": lambda: _blocked_card(conn, kb, created_by="oma-publications"),
            "idempotency_key_of_old_card": lambda: _blocked_card(conn, kb, idempotency_key="fix-hosts"),
            "new_card_waits_for_a_waiting_child": lambda: _blocked_card(conn, kb),
            "delegated_child": lambda: _blocked_card(conn, kb),
        }[case]()
        if case == "new_card_waits_for_a_waiting_child":
            extra["parents"] = [kb.create_task(conn, title="Check it", assignee="auditor", parents=[old])]
        before = _snapshot(conn)
    if case == "new_card_for_another_assignee":
        extra["assignee"] = "engineer"
    if case == "idempotency_key_of_old_card":
        extra["idempotency_key"] = "fix-hosts"
    if case == "delegated_child":
        monkeypatch.setattr(kt, "_delegation_ctx",
                            lambda predicate, default: predicate == "is_delegated_child_process_context")

    refused = _create(title="Corrected steps", replaces=[old], **extra)

    assert reason in refused.get("error", ""), refused
    with kbc.connect_closing() as conn:
        assert _snapshot(conn) == before
