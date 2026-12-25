"""Publisher cards whose page in OMA's browser closed before the person came, and OMA having it opened again.

A restart of OMA's browser (an update, or too much memory) closes every page. The card behind an asked page then gets
the same second run that Approvals gives it when a person finds the page gone: the publisher opens the page, fills it
and asks again. Doing it here means the page is there when the person comes.

The person was asked once, so the question keeps the block event it was first asked with (``open_ask``): their chat
hears nothing new, and their answer to that first message still counts.
"""

from __future__ import annotations

import json
import sqlite3

from hermes_constants import get_default_hermes_root
from hermes_cli import kanban_db
from hermes_cli.oma_campaigns.admission import board_work_paused
from hermes_cli.oma_campaigns.board_team import board_team

AUTHOR = "oma-browser"
EVENT = "browser_page_reopened"
# Each one is a run of the publisher. After these the page opens again when the person comes to the card.
LIMIT = 3
_OPEN = ("blocked", "todo", "ready", "running")
_AGAIN = ("OMA's browser closed this page before the owner came to it, so the step is not done. Open the page again, "
          "fill it up to the check, and ask again with browser-step.")


def open_ask(conn: sqlite3.Connection, task_id: str) -> sqlite3.Row | None:
    """The block event a person was first asked with, while OMA only opens its page again or has asked the same again.

    None for every other card, and once anything else happened: an answer, a failed run, or another kind of question.
    """
    last = conn.execute("SELECT id, payload FROM task_events WHERE task_id = ? AND kind = ? ORDER BY id DESC LIMIT 1",
                        (task_id, EVENT)).fetchone()
    if last is None:
        return None
    since = [row["kind"] for row in conn.execute(
        "SELECT kind FROM task_events WHERE task_id = ? AND id > ? AND kind IN ('blocked', 'gave_up', 'unblocked') "
        "ORDER BY id LIMIT 2", (task_id, last["id"]))]
    if since not in ([], ["blocked"]) or (since and not _asks_for_the_page(conn, task_id)):
        return None
    return conn.execute("SELECT id, kind, payload, created_at FROM task_events WHERE id = ?",
                        (json.loads(last["payload"])["ask"],)).fetchone()


def open_asks(conn: sqlite3.Connection) -> dict[str, sqlite3.Row]:
    """``open_ask`` of every card on the board that has one."""
    cards = conn.execute(
        f"SELECT id FROM tasks t WHERE status IN ({', '.join('?' * len(_OPEN))}) AND EXISTS "
        "(SELECT 1 FROM task_events e WHERE e.task_id = t.id AND e.kind = ?)", (*_OPEN, EVENT)).fetchall()
    return {row["id"]: ask for row in cards if (ask := open_ask(conn, row["id"])) is not None}


def current_ask(conn: sqlite3.Connection, task_id: str, event_id: int) -> int:
    """The block event that an answer to *event_id* settles now: the same question's newest one, or *event_id*."""
    ask, latest = open_ask(conn, task_id), kanban_db.latest_block_event(conn, task_id)
    return latest["id"] if ask and ask["id"] == event_id and latest["kind"] == "blocked" else event_id


def _asks_for_the_page(conn: sqlite3.Connection, task_id: str) -> bool:
    from hermes_cli.oma_campaigns import publications

    team = board_team(conn)
    return team is not None and publications.active_browser_step(
        get_default_hermes_root().resolve(), team.record["id"], task_id) is not None


def reopen(conn: sqlite3.Connection, task_id: str) -> bool:
    """Run a blocked card again so its publisher opens the closed page. False when the card stays as it is.

    A paused campaign runs nothing: the card would leave Approvals and not come back.
    """
    if board_work_paused(conn):
        return False
    try:
        with kanban_db.write_txn(conn):
            event = kanban_db.latest_block_event(conn, task_id)
            if event is None or event["kind"] != "blocked":
                return False
            ask = (open_ask(conn, task_id) or event)["id"]
            done = conn.execute("SELECT count(*) FROM task_events WHERE task_id = ? AND kind = ? "
                                "AND json_extract(payload, '$.ask') = ?", (task_id, EVENT, ask)).fetchone()[0]
            if done >= LIMIT:
                return False
            kanban_db.add_comment(conn, task_id, AUTHOR, _AGAIN)
            if not kanban_db.unblock_task(conn, task_id, expected_block_event_id=event["id"]):
                raise ValueError("the card can't continue now")
            kanban_db._append_event(conn, task_id, EVENT, {"ask": ask})
    except ValueError:
        return False
    return True
