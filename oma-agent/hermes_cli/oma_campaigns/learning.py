"""Let a campaign's team lead learn from what happens and adapt the goals and plan.

Learning happens once a day, inside the orchestrator's scheduled ``campaign-review``: the first review fire of each
UTC day ends with ``LEARN_STEP`` (``claim_daily_learning`` records the day), and the day's other fires don't. No card
and no other scheduled job learns; the team lead's SOUL (``install.campaign_soul``) says so, so it doesn't load the
skill on other runs. The team lead loads ``oma-learning``
and explores what happened since it last learned (the campaign's history and board, its results, other campaigns,
changes in the world it works in). No code decides what counts as new; the team lead judges whether any of it teaches
something, and only then records it in ``learnings.md`` and revises the goals or plan with ``plan-save``.
``plan-save`` keeps what each revision replaced, and why, in ``plan_changes.json`` for the Console.

``state.yaml`` (done, doing, next) has no step on any card or job. The team lead's SOUL tells it to update the file
with the small ``oma-campaign-state`` skill before finishing any run that moved work or changed the plan.

Saving results queues nothing. ``plan-tools`` reports the latest saved day (``results_through``) next to the day the
team lead last learned from (``results_learned_through``), and ``plan-save --results-through`` records that it did.
"""

from datetime import UTC, date, datetime
import json
import logging
from pathlib import Path
import sqlite3

from hermes_cli.oma_campaigns.source import _member
from hermes_cli.oma_campaigns.storage import connect_campaign_data, peek_mark, read_mark, swap_mark
from utils import atomic_write_text

logger = logging.getLogger(__name__)

LEARNINGS_FILE = "learnings.md"
CHANGES_FILE = "plan_changes.json"
PUBLICATIONS_SOURCE = "oma-publications"
LEARNED_MARK = "learned"
_KEPT_CHANGES = 20
# Under the workspace's 256 KiB read limit, so the Console can always show the history.
_MAX_CHANGES_BYTES = 200 * 1024
_MAX_LEARNINGS = 64 * 1024
_WATERMARK = "CREATE TABLE IF NOT EXISTS analytics_learning (id INTEGER PRIMARY KEY CHECK (id = 1), through TEXT NOT NULL)"

LEARN_STEP = (
    "Learn from what happened since the campaign last learned: load the `oma-learning` skill with `skill_view` and "
    "follow its Learn and Adapt steps. Look wherever it matters (the campaign's history, its results, other "
    "campaigns, changes in the world it works in), and decide yourself whether any of it teaches something."
)


def learn_step(last_learned_at: str | None) -> str:
    """``LEARN_STEP`` with where this learning starts: the previous learn step, or the campaign's start."""
    since = (f"The campaign last learned at {last_learned_at} (UTC): start from there." if last_learned_at
             else "This is the campaign's first learning: start from its kickoff.")
    return f"{LEARN_STEP} {since}"


def last_learned_at(directory: Path) -> str | None:
    return read_mark(directory, LEARNED_MARK)


def learnings(directory: Path) -> str:
    # Replace undecodable bytes rather than fail: the team lead reads this before every plan-save.
    try:
        return _member(directory, LEARNINGS_FILE).read_text(encoding="utf-8-sig", errors="replace")[:_MAX_LEARNINGS]
    except FileNotFoundError:
        return ""


def plan_changes(directory: Path) -> list[dict]:
    """The team lead's revisions, newest first: when, why, and the goals and plans each one replaced."""
    path = _member(directory, CHANGES_FILE)
    try:
        changes = json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return []
    except ValueError:
        # Invalid JSON or not UTF-8. An unreadable history must not stop plan-tools and plan-save, which every
        # orchestrator card runs; the next recorded change replaces the file.
        logger.warning("Ignoring unreadable campaign plan history %s", path)
        return []
    return [change for change in changes if isinstance(change, dict)] if isinstance(changes, list) else []


def record_plan_change(directory: Path, reason: str, previous: dict) -> None:
    entry = {"at": datetime.now(UTC).isoformat(timespec="seconds"), "reason": reason,
             "goals": previous.get("goals", []), "plans": previous.get("plans", [])}
    kept = [entry, *plan_changes(directory)][:_KEPT_CHANGES]
    text = json.dumps(kept, ensure_ascii=False, indent=2) + "\n"
    while len(text.encode()) > _MAX_CHANGES_BYTES and len(kept) > 1:
        kept.pop()
        text = json.dumps(kept, ensure_ascii=False, indent=2) + "\n"
    atomic_write_text(_member(directory, CHANGES_FILE), text)


def _results_days(conn: sqlite3.Connection) -> tuple[str | None, str | None]:
    """(latest saved results day, day last learned from); OMA's own publication counts are not results."""
    tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    through = conn.execute(
        "SELECT MAX(substr(period_end, 1, 10)) FROM analytics_observations WHERE source != ?",
        (PUBLICATIONS_SOURCE,)).fetchone()[0] if "analytics_observations" in tables else None
    seen = (conn.execute("SELECT through FROM analytics_learning WHERE id = 1").fetchone()
            if "analytics_learning" in tables else None)
    return through, seen[0] if seen else None


def results_state(directory: Path) -> dict:
    with connect_campaign_data(directory) as conn:
        through, learned = _results_days(conn) if conn is not None else (None, None)
    return {"results_through": through, "results_learned_through": learned}


def checked_results_day(directory: Path, through: str) -> str:
    """*through* as a date no later than the latest saved results; nothing can be learned from a later day."""
    try:
        day = date.fromisoformat(through).isoformat()
    except ValueError:
        raise ValueError("--results-through takes the results_through date (YYYY-MM-DD) from plan-tools.") from None
    latest = results_state(directory)["results_through"]
    if latest is None or day > latest:
        raise ValueError(f"No results are saved through {day}; use the results_through from plan-tools.")
    return day


def mark_results_learned(directory: Path, through: str) -> str:
    """Record that the team lead learned from the results through *through*; the mark only moves forward.

    Returns the recorded day, which stays the later one when the mark is already past *through*.
    """
    day = checked_results_day(directory, through)
    with connect_campaign_data(directory, write=True) as conn:
        learned = _results_days(conn)[1]
        if learned is not None and learned >= day:
            return learned
        conn.execute(_WATERMARK)
        conn.execute("INSERT OR REPLACE INTO analytics_learning VALUES (1, ?)", (day,))
    return day


def claim_daily_learning(directory: Path, now: datetime) -> tuple[bool, str | None]:
    """(whether this review fire learns, when the campaign last learned before it).

    The first fire on *now*'s UTC day records *now* as the learn time and learns; the day's later fires don't. The
    check and the record are one write transaction, so two fires on the same day can't both learn.
    """
    at = now.astimezone(UTC).isoformat(timespec="seconds")
    with connect_campaign_data(directory, write=True) as conn:
        previous = peek_mark(conn, LEARNED_MARK)
        if previous is not None and previous[:10] >= at[:10]:
            return False, previous
        swap_mark(conn, LEARNED_MARK, at)
    return True, previous
