"""Cards that wait for the test account OMA signs in with to the brand's own product, and OMA carrying on with them.

A worker that finds no account blocks with ``kanban_block(app_login=true)``. OMA writes the question, not the agent, so
the person reads one plain sentence with the form that saves the account under it, never steps to another page. The
save (``app_logins.save``) then resumes the card: nobody has to answer it.
"""

from __future__ import annotations

import json
import re
import sqlite3
from urllib.parse import urlsplit

from hermes_constants import get_default_hermes_root
from hermes_cli import kanban_db
from hermes_cli.oma_campaigns import app_logins
from hermes_cli.oma_campaigns.board_team import board_team

_ASKS = re.compile(r"\b(?:test account|app sign-in)\b", re.IGNORECASE)
_OTHER_ASKS = ("options", "questions", "tools", "mail")


def waits_for_account(payload: object) -> bool:
    """Whether an open block's event payload asks the owner for the account.

    ``app_login`` says so. A worker that left it out says so in its words, and gets the same form, unless its card also
    offers answers of its own: saving an account doesn't settle those.
    """
    if not isinstance(payload, dict):
        return False
    if payload.get("app_login") is True:
        return True
    return (payload.get("kind") in {None, "needs_input"} and not any(payload.get(key) for key in _OTHER_ASKS)
            and _ASKS.search(str(payload.get("reason") or "")) is not None)


def ask_for_account(conn: sqlite3.Connection, task_id: str) -> dict:
    """What a card on *conn*'s board asks the owner (``reason``), or the sign-in check it waits for (``behind``) when
    that one already asks for another account: two cards never show the same form.

    Raises ``ValueError`` for the worker when there is no account to ask for.
    """
    home, team = get_default_hermes_root().resolve(), board_team(conn)
    wanted = app_logins.product(team.record) if team else None
    if team is None or wanted is None:
        raise ValueError("this campaign's record names no product to sign in to (app_login), so the card can't show the "
                         "form for its account: leave app_login out and say in reason what you need")
    host, login = urlsplit(wanted["origin"]).netloc, app_logins.status(home, team.record)
    if login is None:
        raise ValueError(f"the owner said {host} opens without a sign-in: carry on without an account")
    if login["state"] not in {"missing", "failed"}:
        raise ValueError(f"an account for {host} is saved already: sign in with it. If the site refuses it, first save "
                         f"that with `{app_logins.CLI} app-login checked {wanted['origin']} failed --note \"<what the "
                         "page showed>\"`")
    if login["state"] == "missing":
        return {"reason": f"OMA needs a test account for {host}.\n\nUse one with sample data, not your own.",
                "behind": None}
    check = next((task.id for task in kanban_db.list_tasks(conn)
                  if task.created_by == app_logins.AUTHOR and task.id != task_id
                  and task.status not in {"done", "archived"}), None)
    return {"reason": f"OMA couldn't sign in to {host}. {login.get('note', '')}".strip()
                      + "\n\nSave another test account.", "behind": check}


def resume(conn: sqlite3.Connection, text: str, *, after: str | None = None) -> list[str]:
    """Carry on with each card that waits for the account, once card *after* is done when one is given.

    OMA's comment, the link and the unblock share one transaction, so a card that can't continue keeps its question.
    Returns the resumed card ids.
    """
    resumed = []
    for task in kanban_db.list_tasks(conn, status="blocked"):
        event = kanban_db.latest_block_event(conn, task.id)
        if task.created_by == app_logins.AUTHOR or event is None or event["kind"] != "blocked":
            continue
        try:
            if not waits_for_account(json.loads(event["payload"] or "{}")):
                continue
            with kanban_db.write_txn(conn):
                kanban_db.add_comment(conn, task.id, app_logins.AUTHOR, text)
                if after:
                    kanban_db.link_tasks(conn, after, task.id, inherit_notifications=False)
                if not kanban_db.unblock_task(conn, task.id, expected_block_event_id=event["id"]):
                    raise ValueError("the card can't continue now")
        except ValueError:
            continue
        resumed.append(task.id)
    return resumed
