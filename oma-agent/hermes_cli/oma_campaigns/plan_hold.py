"""Hold a starting campaign's work until its plan fits the tools it has now.

When the tools changed since the plan was last reviewed, a start queues the team lead's plan review
(``plan_review.on_resume``). Every other card that has not started waits for that card on the board, so no agent works
from the old plan. The review may rewrite the play's first tasks before they run, and the monitoring plan is written
again after it. A review that is blocked keeps the work waiting; one that is closed lets it go on.

The play's first tasks wait the same way for the card that passes the owner's instructions on to the team
(``instructions``): that card gives the teammates who start next what the owner asked of them.
"""

from pathlib import Path
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing

REVIEW_AUTHOR = "oma-plan-tools"
INSTRUCTIONS_AUTHOR = "oma-instructions"
CLOSED = frozenset({"done", "archived"})
_NOT_STARTED = frozenset({"todo", "ready"})
# Posts the owner approved go out at their time, whatever the plan says next.
_NEVER_HELD = frozenset({"oma-publications"})
_COLLECTOR_KEY = "oma-monitoring:"


def _open_card(conn: sqlite3.Connection, orchestrator: str, author: str) -> str | None:
    return next((task.id for task in kanban_db.list_tasks(conn, assignee=orchestrator)
                 if task.created_by == author and task.status not in CLOSED), None)


def open_review(conn: sqlite3.Connection, orchestrator: str) -> str | None:
    """The plan review card that is not finished yet."""
    return _open_card(conn, orchestrator, REVIEW_AUTHOR)


def open_instructions(conn: sqlite3.Connection, orchestrator: str) -> str | None:
    """The card that applies the owner's instructions to the team, while it is not finished."""
    return _open_card(conn, orchestrator, INSTRUCTIONS_AUTHOR)


def review_open(home: Path, config: dict) -> bool:
    board = config.get("kanban_board")
    if config.get("installation_state") != "installed" or not board:
        return False
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        return open_review(conn, config["orchestrator"]) is not None


def hold_work(home: Path, config: dict, board: str) -> bool:
    """Make every card that has not started wait for the open plan review; False when there is none.

    The analyst's unstarted collector cards measure the old plan, so they are closed and planned again."""
    from hermes_cli.oma_campaigns.monitoring import plan_again_after_review

    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        review = open_review(conn, config["orchestrator"])
        if review is None:
            return False
        waiting = [task for task in kanban_db.list_tasks(conn) if task.status in _NOT_STARTED and task.id != review]
        collectors = [task for task in waiting if (task.idempotency_key or "").startswith(_COLLECTOR_KEY)]
        for task in waiting:
            if task in collectors or task.created_by in _NEVER_HELD:
                continue
            parents = kanban_db.parent_ids(conn, task.id)
            if any(parent.status not in CLOSED for key in parents if (parent := kanban_db.get_task(conn, key))):
                continue  # It already waits, for the review or for a card that does.
            try:
                kanban_db.link_tasks(conn, review, task.id, inherit_notifications=False)
            except ValueError:
                continue  # The review itself waits for this card, or it just started.
        # The campaign is still paused here, so closing a card can't start the one behind it.
        for task in collectors:
            kanban_db.archive_task(conn, task.id)
    plan_again_after_review(home, config["id"])
    return True
