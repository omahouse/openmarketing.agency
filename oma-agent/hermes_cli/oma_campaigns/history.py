"""Who did what in the campaigns, newest first: the owner's decisions and OMA's results in one list.

It reads, and never writes:

- publications: what was approved (by a person or automatically), what went out (OMA posted it, the owner posted it,
  a pull request opened), what didn't go out, and a blocked delivery the owner dropped;
- stopped publications: what a person rejected, cancelled or skipped (with why, when they said it, and the draft the
  team made again when the owner asked for a better one), and when one was put back;
- the campaign board: a person's answers to a card that waited for them, a card that closed by itself once its tool
  was connected, and the work the team finished. The steps OMA runs to keep a campaign going (follow-ups, watchers,
  plan checks, the publisher's own delivery cards) stay out: History is for what a person decides or can see.
"""

from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime
import json
from pathlib import Path
import re
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.oma_campaigns import connect_waits
from hermes_cli.oma_campaigns.install import _campaigns_dir
from hermes_cli.oma_campaigns.publications import _SELECT, PublicationError, _campaign, _view, with_listing_states
from hermes_cli.oma_campaigns.skips import stop_kind, stored_skip
from hermes_cli.oma_campaigns.source import campaign_role_id
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_cli.sqlite_safe_read import connect_tracked

DEFAULT_LIMIT = 50
MAX_LIMIT = 200
_EXCERPT = 280
_REASON = 300
# Cards a person asked for: the owner's own chat agent, or the owner on the board.
_ASKED_BY_PERSON = frozenset({"default", "owner"})
CURSOR = re.compile(r"(\d{4}-\d\d-\d\dT[0-9:.]+\+00:00)\|([a-z]:[A-Za-z0-9_:.-]{1,200})")


class HistoryError(ValueError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


@dataclass(frozen=True)
class _Cursor:
    at: datetime
    key: str


def _time(value: object) -> datetime | None:
    """A stored time as an aware UTC datetime: ISO text from campaign data, epoch seconds from the board."""
    try:
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return datetime.fromtimestamp(value, UTC)
        if isinstance(value, str) and value:
            parsed = datetime.fromisoformat(value)
            return parsed.astimezone(UTC) if parsed.tzinfo else None
    except (ValueError, OverflowError, OSError):
        return None
    return None


def _cursor(value: str | None) -> _Cursor | None:
    if value is None:
        return None
    match = CURSOR.fullmatch(value)
    at = _time(match[1]) if match else None
    if at is None:
        raise HistoryError(422, "Invalid history page.")
    return _Cursor(at, match[2])


def _publication(view: dict, status: str) -> dict:
    """What a History row says about a post: where, what, and where it stands now (for its one action)."""
    content, account, result = view.get("content") or {}, view.get("account") or {}, view.get("result") or {}
    return {
        "id": view["id"], "revision": view["revision"], "status": status, "kind": view.get("kind"),
        "platform": view.get("platform"),
        "account": {key: account[key] for key in ("id", "name", "handle") if account.get(key)} or None,
        "title": content.get("title") or None, "excerpt": (content.get("text") or "")[:_EXCERPT] or None,
        "url": result.get("url") if isinstance(result, dict) else None,
        "schedule_version": view.get("schedule_version", 0),
    }


def _post_events(view: dict, item: dict, key: str) -> list[dict]:
    """What happened to one post so far: its approval, and that it went out or didn't."""
    events = []
    result = view.get("result") if isinstance(view.get("result"), dict) else {}
    approval = view.get("approval") or {}
    if approval.get("at"):
        by = approval.get("by")
        events.append({"key": f"{key}:approved", "at": approval["at"], "event": "approved",
                       "actor": "person" if by else "oma", "by": by, "publication": item})
    if view["status"] == "published":
        at = result.get("published_at") or view["updated_at"]
        event = "opened_pull_request" if view.get("kind") == "pull-request" else "posted"
        # The owner posts some from their own account and says so ("I posted it").
        person = result.get("posted_by") == "person"
        events.append({"key": f"{key}:published", "at": at, "event": event,
                       "actor": "person" if person else "oma", "by": result.get("by") if person else None,
                       "publication": item,
                       # The publisher's sentence for the owner when it went out in another form than approved.
                       **({"note": result["note"]} if result.get("note") else {})})
    elif view["status"] == "failed":
        dropped = result.get("dropped_by")
        events.append({"key": f"{key}:failed", "at": result.get("dropped_at") or view["updated_at"],
                       "event": "dropped" if dropped else "failed", "actor": "person" if dropped else "oma",
                       "by": dropped, "publication": item, "reason": (result.get("error") or "")[:_REASON] or None})
    return events


def _publication_events(conn: sqlite3.Connection) -> list[dict]:
    events = []
    for row in conn.execute(_SELECT).fetchall():
        try:
            view = _view(row)
        except (ValueError, TypeError):
            continue
        events += _post_events(view, _publication(view, view["status"]), f"p:{view['id']}")
    return events


def _stopped_events(conn: sqlite3.Connection) -> list[dict]:
    if not conn.execute("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone():
        return []
    rows = conn.execute("SELECT * FROM stopped_publications ORDER BY seq").fetchall()
    # Only a publication's newest stop can be put back, and only while it is out of the campaign. One that is back
    # in it shows where it stands now, so its rows offer what fits (review it, cancel it again).
    live = {row[0]: row[1] for row in conn.execute("SELECT id, status FROM publications")}
    newest = {row["id"]: row["seq"] for row in rows}
    remakes = _remakes(conn, rows, live)
    events = []
    for row in rows:
        try:
            saved = json.loads(row["publication"])
            view = {**_view({**saved, "draft": row["draft"], "revision": row["revision"]}), "status": row["status"]}
            skip = stored_skip(row)
        except (ValueError, TypeError, KeyError):
            continue
        open_stop = row["restored_at"] is None and newest[row["id"]] == row["seq"] and row["id"] not in live
        item = _publication(view, "stopped" if open_stop else live.get(row["id"], "restored"))
        # What happened before the stop (an approval, a failed try) stays in History with it.
        events += _post_events(view, item, f"s:{row['seq']}")
        events.append({"key": f"s:{row['seq']}:stopped", "at": row["stopped_at"],
                       "event": stop_kind(row["status"], row["reason"], skip), "actor": "person", "by": row["stopped_by"],
                       "publication": item, "reason": row["reason"],
                       **({"remade_as": remakes[row["id"]]} if skip and skip.remake and row["id"] in remakes else {})})
        if row["restored_at"]:
            events.append({"key": f"s:{row['seq']}:restored", "at": row["restored_at"], "event": "restored",
                           "actor": "person", "by": row["restored_by"], "publication": item})
    return events


def _remakes(conn: sqlite3.Connection, stopped: list[sqlite3.Row], live: dict[str, str]) -> dict[str, dict]:
    """The draft made again from each skipped one, by the skipped one's ID: its ID and where it stands now (``stopped``
    when the owner skipped it too)."""
    remakes = {}
    if "remake_of" in {entry[1] for entry in conn.execute("PRAGMA table_info(publications)")}:
        for made, status, skipped in conn.execute(
                "SELECT id, status, remake_of FROM publications WHERE remake_of IS NOT NULL"):
            remakes[skipped] = {"id": made, "status": status}
    for row in stopped:
        try:
            skipped = json.loads(row["publication"]).get("remake_of")
        except (ValueError, AttributeError):
            continue
        if skipped and row["id"] not in live:
            remakes.setdefault(skipped, {"id": row["id"], "status": "stopped"})
    return remakes


def _board_events(home: Path, campaign_id: str, board: str, before: _Cursor | None, limit: int) -> list[dict] | None:
    """Finished team work and people's answers from the campaign board; None if the board can't be read."""
    orchestrator = campaign_role_id(campaign_id, "orchestrator")
    roles = f"{campaign_id}__"
    since = before.at.timestamp() + 1 if before else None
    try:
        with bind_profile_scope(home, hydrate_secrets=False):
            path = kanban_db.kanban_db_path(board=board).resolve()
        if not path.is_file():
            return []
        with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
            conn.row_factory = sqlite3.Row
            columns = {row[1] for row in conn.execute("PRAGMA table_info(tasks)")}
            summary = "t.user_summary" if "user_summary" in columns else "NULL"
            window = " AND t.completed_at < ?" if since is not None else ""
            # Team work: a card an agent of this campaign gave another, or anything a person asked for. Not the
            # orchestrator's own coordinating, nor cards OMA's own services opened.
            tasks = conn.execute(
                f"SELECT t.id, t.title, t.assignee, t.created_by, t.completed_at, {summary} AS summary FROM tasks t "
                f"WHERE t.status = 'done' AND t.completed_at IS NOT NULL{window} "
                "AND (t.created_by IN (?, ?) OR (substr(t.created_by, 1, ?) = ? AND t.assignee IS NOT ?)) "
                "ORDER BY t.completed_at DESC LIMIT ?",
                (*([since] if since is not None else []), *sorted(_ASKED_BY_PERSON), len(roles), roles, orchestrator,
                 limit + 1),
            ).fetchall()
            window = " AND c.created_at < ?" if since is not None else ""
            # A person's answer is written under their email; a card that closed by itself, under connect_waits.
            comments = conn.execute(
                "SELECT c.id, c.task_id, c.author, c.body, c.created_at, t.title FROM task_comments c "
                f"JOIN tasks t ON t.id = c.task_id WHERE (c.author LIKE '%@%' OR c.author = ?){window} "
                "ORDER BY c.created_at DESC LIMIT ?",
                (connect_waits.AUTHOR, *([since] if since is not None else []), limit + 1),
            ).fetchall()
    except (OSError, sqlite3.Error):
        return None
    events = []
    for row in tasks:
        role = row["assignee"][len(roles):] if (row["assignee"] or "").startswith(roles) else None
        events.append({"key": f"t:{row['id']}:done", "at": row["completed_at"], "event": "finished", "actor": "oma",
                       "by": role, "task": {"board": board, "id": row["id"], "title": row["title"],
                                            "summary": row["summary"] or None, "role": role,
                                            "asked_by_person": row["created_by"] in _ASKED_BY_PERSON}})
    for row in comments:
        person = row["author"] != connect_waits.AUTHOR
        events.append({"key": f"c:{row['id']}", "at": row["created_at"], "event": "answered" if person else "resolved",
                       "actor": "person" if person else "oma", "by": row["author"] if person else None,
                       "task": {"board": board, "id": row["task_id"], "title": row["title"], "summary": None,
                                "role": None, "asked_by_person": False},
                       "reason": row["body"][:_REASON]})
    return events


def _campaign_events(home: Path, campaign_id: str, before: _Cursor | None, limit: int) -> tuple[list[dict], bool]:
    """Every event of one campaign, and whether its board could be read."""
    directory, config = _campaign(home, campaign_id)
    events = []
    with connect_campaign_data(directory) as conn:
        if conn is not None:
            events += _publication_events(conn) + _stopped_events(conn)
    # A directory listing that went out is only sent until a check finds it live on the directory.
    with_listing_states(home, campaign_id, [event["publication"] for event in events if event.get("publication")])
    board_read = True
    if board := config.get("kanban_board"):
        found = _board_events(home, campaign_id, board, before, limit)
        board_read = found is not None
        events += found or []
    for event in events:
        event.update(campaign_id=campaign_id, campaign_name=config.get("name") or campaign_id)
    return events, board_read


def campaign_history(home: Path, *, campaign_id: str | None = None, before: str | None = None,
                     limit: int = DEFAULT_LIMIT) -> dict:
    """One page of History, newest first. ``before`` is the ``next_before`` of the page above; ``unavailable`` names
    campaigns whose records couldn't be read, so a gap is never silent."""
    if type(limit) is not int or not 0 < limit <= MAX_LIMIT:
        raise HistoryError(422, f"Ask for 1 to {MAX_LIMIT} History rows.")
    cursor = _cursor(before)
    campaigns = _campaigns_dir(home)
    ids = [campaign_id] if campaign_id is not None else sorted(
        entry.name for entry in campaigns.iterdir() if entry.is_dir() and not entry.name.startswith(".")
    ) if campaigns.is_dir() else []
    events, unavailable = [], []
    for current in ids:
        try:
            found, board_read = _campaign_events(home, current, cursor, limit)
        except PublicationError as exc:
            if campaign_id is not None:
                raise HistoryError(exc.status, str(exc)) from None
            # A folder without a campaign record is not a campaign; a broken one is reported, not hidden.
            if exc.status != 404:
                unavailable.append(current)
            continue
        except (OSError, sqlite3.Error, ValueError):
            unavailable.append(current)
            continue
        if not board_read:
            unavailable.append(current)
        events += found
    rows = []
    for event in events:
        at = _time(event["at"])
        if at is None or (cursor and (at, event["key"]) >= (cursor.at, cursor.key)):
            continue
        rows.append((at, event))
    rows.sort(key=lambda pair: (pair[0], pair[1]["key"]), reverse=True)
    page = [{**event, "at": at.isoformat()} for at, event in rows[:limit]]
    last = rows[limit - 1] if len(rows) > limit else None
    return {"items": page, "unavailable": unavailable,
            "next_before": f"{last[0].isoformat()}|{last[1]['key']}" if last else None}
