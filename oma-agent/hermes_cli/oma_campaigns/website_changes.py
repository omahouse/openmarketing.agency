"""A change to the brand's website, in words its owner understands.

OMA makes such a change as a pull request (kind ``pull-request``). Most owners don't know what that is, so its writer
also saves an ``outcome``: what gets better once the change is live, such as "Make 9 old docs links work again". That
line is the heading wherever the owner reads about the change, in Approvals first and then on the card that asks them
to merge it. What to do on GitHub comes after it, always in the same words.
"""

from __future__ import annotations

import logging
from pathlib import Path
import re
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.publication_tasks import MERGED, NOT_MERGING, _merge_body

_LOG = logging.getLogger(__name__)

# The heading of a change saved before OMA asked for an outcome.
UNNAMED_CHANGE = "A change to your website is ready"

# GitHub's own words, which tell the owner nothing. "Merge" and "GitHub" can be the brand's own subject ("Make the PDF
# merge page load faster"), so only a line that starts by telling the owner to merge is refused.
_GITHUB_WORDS = re.compile(r"\bpull[- ]requests?\b|\bPRs?\b|#\d|^\s*[Mm]erge\b")
_ASK = ("`outcome`: what gets better once this change is live, in one short line a child could read, such as \"Make 9 "
        "old docs links work again\". It is the heading the owner reads.")


def outcome_problem(draft: dict) -> str | None:
    """What the writer still has to fix in the line the owner reads as this change's heading, or None."""
    from hermes_cli.oma_campaigns.publications import PULL_REQUEST_KIND

    if draft.get("kind") != PULL_REQUEST_KIND:
        return None
    outcome = str(draft.get("outcome") or "").strip()
    if not outcome:
        return f"Add {_ASK}"
    if _GITHUB_WORDS.search(outcome):
        return f"Say the result, not the GitHub step, in {_ASK} Leave out \"pull request\", \"merge\" and numbers like #8."
    return None


def owner_title(draft: dict) -> str:
    """The title the owner knows a publication by: a website change's outcome, else its own title."""
    return str(draft.get("outcome") or (draft.get("content") or {}).get("title") or "").strip()


def _ask(home: Path, config: dict, view: dict) -> None:
    from hermes_cli.oma_campaigns.publications import MERGE_AUTHOR, PULL_REQUEST_KIND, _publisher

    result = view.get("result") or {}
    url = result.get("url")
    if view.get("kind") != PULL_REQUEST_KIND or view.get("status") != "published" or not url:
        return
    publisher, board = _publisher(home, config)
    number, repository = result["provider_id"], view["account"]["id"]
    outcome = str(view.get("outcome") or "").strip()
    called = "" if outcome else f"On GitHub it is called \"{view['content']['title']}\". "
    reason = (f"This change is ready on [GitHub]({url}). {called}Open it, check it and press \"Merge pull request\". "
              f"Then pick \"{MERGED}\" here. OMA does not merge it.")
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        task_id = kanban_db.create_task(
            conn, board=board, assignee=publisher, created_by=MERGE_AUTHOR,
            title=outcome or UNNAMED_CHANGE, body=_merge_body(number, repository, url),
            user_summary="This change is ready on GitHub. Check it and press \"Merge pull request\" there. OMA does "
                         "not merge it.",
            idempotency_key=f"oma-pull-request-merge:{view['id']}", initial_status="blocked", workspace_kind="scratch",
        )
        # Give the parked card its question, so the blocker alert and the Overview show the link. Not as a comment:
        # a pull request link in a comment holds the card back from the publisher (the dispatcher's active_pr guard).
        # Only while it is parked: a receipt recorded twice finds the first card, which the person may have answered.
        if kanban_db.get_task(conn, task_id).status == "blocked":
            kanban_db.block_task(conn, task_id, kind="needs_input", reason=reason, options=[MERGED, NOT_MERGING])


def ask_to_merge(home: Path, config: dict, view: dict) -> None:
    """Tell the person that their change is ready and waits for them to check and merge it on GitHub."""
    from hermes_cli.oma_campaigns.publications import PublicationError

    try:
        _ask(home, config, view)
    except (PublicationError, OSError, sqlite3.Error, ValueError):
        # The receipt is recorded; the merge question is a notification on top of it.
        _LOG.warning("Could not ask for a merge decision on publication %s.", view.get("id"))
