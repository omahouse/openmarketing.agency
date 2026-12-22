"""Ask the campaign orchestrator, once, why a teammate's card is blocked.

A block queues one orchestrator card instead of every board review re-reading every blocked card. The
triage either clears the blocker and unblocks the card, or leaves it blocked with the one step a person
must take. After that, only the orchestrator's scheduled campaign review looks again (``RECHECK_STEP``), and only at
blockers its tools can verify. Each covered card carries a ``block_triage_queued`` event
naming its triage card, which is also what lets that card's dispatched run unblock it.
"""

import json
import sqlite3

from hermes_cli import kanban_db
from hermes_cli.oma_campaigns.board_team import board_team

TRIAGE_AUTHOR = "oma-block-triage"
QUEUED_EVENT = "block_triage_queued"
# Every scheduled campaign review ends with this, so a card whose blocker has since gone (a pull request merged,
# a tool connected, the person's step done) doesn't wait for someone to notice. Bounded, and never a retry.
RECHECK_STEP = (
    "Re-check blocked cards: list this board's blocked cards with `kanban_list` (status `blocked`). Take at most "
    "five, oldest first, whose block reason names something your connected tools can verify now: a pull request "
    "merged or closed, a tool or account now connected, a page now live, or a step the person has visibly done. "
    "Check it. If the reason no longer holds, say what you found with `kanban_comment` on the card and "
    "`kanban_unblock` it. Leave a card blocked when it waits on a person's decision or a secret, or on something "
    "you can't verify, and never unblock one to retry an unchanged condition."
)


def queue_block_triage(conn: sqlite3.Connection, task_id: str) -> None:
    """Queue triage for a card its own worker just blocked; the caller holds the block's transaction."""
    task = kanban_db.get_task(conn, task_id)
    if task is None or task.status != "blocked" or task.created_by == TRIAGE_AUTHOR:
        return
    # A same-kind re-block after an unblock means the triage's fix did not hold: it waits for a person.
    if int(task.block_recurrences or 0) > 1:
        return
    team = board_team(conn)
    if team is None or task.assignee == team.orchestrator or task.assignee not in team.roster:
        return
    triage_id = _join_waiting_triage(conn, task_id, team.orchestrator) or _create_triage(
        conn, task_id, task.assignee, team.orchestrator)
    kanban_db._append_event(conn, task_id, QUEUED_EVENT, {"triage": triage_id})


def runs_block_triage(conn: sqlite3.Connection, triage_id: str) -> bool:
    row = conn.execute("SELECT created_by FROM tasks WHERE id = ?", (triage_id,)).fetchone()
    return row is not None and row["created_by"] == TRIAGE_AUTHOR


def triage_covers(conn: sqlite3.Connection, triage_id: str, task_id: str) -> bool:
    """Whether the running triage card *triage_id* was queued for *task_id*'s current block."""
    triage = conn.execute("SELECT created_by, status FROM tasks WHERE id = ?", (triage_id,)).fetchone()
    if triage is None or triage["created_by"] != TRIAGE_AUTHOR or triage["status"] != "running":
        return False
    latest = conn.execute(
        "SELECT kind, payload FROM task_events WHERE task_id = ? AND kind IN ('blocked', ?) "
        "ORDER BY id DESC LIMIT 1", (task_id, QUEUED_EVENT),
    ).fetchone()
    if latest is None or latest["kind"] != QUEUED_EVENT:
        return False
    return json.loads(latest["payload"] or "{}").get("triage") == triage_id


def _join_waiting_triage(conn: sqlite3.Connection, task_id: str, orchestrator: str) -> str | None:
    """Add the card to a triage the orchestrator has not started, so a burst of blocks is one run."""
    waiting = conn.execute(
        "SELECT id FROM tasks WHERE assignee = ? AND created_by = ? AND status IN ('todo', 'ready') "
        "ORDER BY created_at, id LIMIT 1", (orchestrator, TRIAGE_AUTHOR),
    ).fetchone()
    if waiting is None:
        return None
    kanban_db.add_comment(
        conn, waiting["id"], TRIAGE_AUTHOR,
        f"{task_id} was also blocked before this check started. Check it the same way.",
    )
    return waiting["id"]


def _create_triage(conn: sqlite3.Connection, task_id: str, assignee: str, orchestrator: str) -> str:
    return kanban_db.create_task(
        conn, title=f"Check why {task_id} is blocked",
        user_summary="Clear the blocker if the team can, or confirm the one step a person must take.",
        body=(f"{assignee} blocked {task_id}. Check it, and every other card named in this card's comments, "
              "exactly once. Read each card's latest block reason, comments, handoffs and dependencies with "
              "`kanban_show`.\n\n"
              "1. If the team can move it ahead, fix it now with your existing authority: recheck the "
              "prerequisite, research the fact, supply the missing context, fix an internal dependency, use a "
              "connected tool, or route the action through OMA's Approvals. If a teammate with the right access "
              "must act, create that card with `kanban_create` and make it the blocked card's parent with "
              "`kanban_link` so the blocked card resumes after it. Record the fix on the blocked card with "
              "`kanban_comment`, then `kanban_unblock` it. Also unblock a card blocked only on a missing tool "
              "connection (Campaign -> Tools already shows it to the person; the worker runs the fallback), "
              "unless another campaign connects that tool (`workspace-tools` lists it): then the card asks the "
              "person to add it and resumes by itself once it is connected, so leave it blocked; or "
              "only on a person authorizing or confirming work the plan or OMA's Approvals already covers, or "
              "only because a post's media is AI-made (it posts like any other media, disclosed as the channel "
              "rules say), and say on it what to do instead. When a missing destination is confirmed, update the existing "
              "publication draft rather than creating a duplicate. If a delivery attempt has an uncertain "
              "outcome, have the publisher reconcile it before any retry. A publisher's delivery card (Publish, "
              "Submit or Launch) that OMA blocked with its publication's error belongs to the owner: leave it "
              "blocked, and never unblock, replace or redraft it, even to keep a plan's cadence; the owner tries it "
              "again or drops it in Approvals.\n"
              "2. Otherwise leave it blocked. Make sure the card states the one specific access or decision a "
              "person must give, as a to-do with the finished content, adding a `kanban_comment` if it doesn't. "
              "Never ask for secrets. It then waits for the person; scheduled reviews re-check it only when its "
              "reason can be verified with the team's tools.\n\n"
              "Never unblock just to retry unchanged conditions, and don't block this card for a card's "
              "blocker. Complete this card with one line per checked card: what you did and why."),
        assignee=orchestrator, created_by=TRIAGE_AUTHOR, workspace_kind="scratch",
    )


def triage_open(conn: sqlite3.Connection, task_id: str) -> bool:
    """Whether the triage of *task_id*'s current block has still to finish."""
    latest = conn.execute(
        "SELECT kind, payload FROM task_events WHERE task_id = ? AND kind IN ('blocked', 'gave_up', ?) "
        "ORDER BY id DESC LIMIT 1", (task_id, QUEUED_EVENT),
    ).fetchone()
    if latest is None or latest["kind"] != QUEUED_EVENT:
        return False
    triage = conn.execute("SELECT status FROM tasks WHERE id = ?",
                          (json.loads(latest["payload"] or "{}").get("triage"),)).fetchone()
    return triage is not None and triage["status"] in ("todo", "ready", "running")
