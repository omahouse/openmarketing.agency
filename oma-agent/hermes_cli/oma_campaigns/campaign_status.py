"""What a campaign's team did recently, is doing now and will do next, read live from the campaign's own records.

Nobody writes this state. It comes from three places, each read only:

- the campaign's Kanban board: cards running, ready or blocked are ``doing``; cards completed in the last
  ``DONE_DAYS`` days are ``done``. Cards OMA queues for its own bookkeeping (completion follow-ups and reviews, block
  triage, plan-flow requests, publication delivery) are left out;
- its publications (``data.sqlite3``): approved or held posts still to go out are ``next``, posts being sent are
  ``doing``, posts published in the last ``DONE_DAYS`` days are ``done``, and drafts waiting for approval are counted;
- its roles' scheduled jobs (each profile's ``cron/jobs.json``, read like the Console's schedules): each job's next
  run is ``next``.

Each list is capped at ``SHOWN`` items. ``campaign-state`` (``liaison``), ``plan-tools`` and the Console's campaign
Overview all show this one view.
"""

from contextlib import closing
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
from hermes_cli.oma_campaigns.publications import PublicationError, calendar_publications
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_cli.oma_workspace.schedules import campaign_schedule
from hermes_cli.sqlite_safe_read import connect_tracked

SHOWN = 10
DONE_DAYS = 7
# How far ahead ``next`` looks for publications; the calendar reads at most 62 days in one call.
_AHEAD_DAYS = 55
_SUMMARY, _REASON = 160, 240
# Cards OMA queues for itself around the real work: they would only repeat what the work cards and publications say.
BOOKKEEPING_AUTHORS = frozenset({
    "oma-completion-follow-up", "oma-completion-review", "oma-block-triage", "oma-plan-flow", "oma-publications",
})
_DOING = ("running", "blocked", "ready")


def _iso(value: object) -> str | None:
    """A stored time (epoch seconds or an ISO string with an offset) as UTC ISO seconds; None when unreadable."""
    try:
        if isinstance(value, int | float) and not isinstance(value, bool):
            return datetime.fromtimestamp(value, UTC).isoformat(timespec="seconds")
        if isinstance(value, str) and value:
            parsed = datetime.fromisoformat(value)
            if parsed.tzinfo is not None:
                return parsed.astimezone(UTC).isoformat(timespec="seconds")
    except (ValueError, OverflowError, OSError):
        pass
    return None


def _role(assignee: str | None) -> str | None:
    return assignee.split("__", 1)[1] if assignee and "__" in assignee else assignee


def _text(value: object, limit: int) -> str:
    return " ".join(value.split())[:limit] if isinstance(value, str) else ""


def _blocked_since(conn: sqlite3.Connection, task: kanban_db.Task) -> tuple[str | None, str]:
    event = kanban_db.latest_block_event(conn, task.id)
    payload = json.loads(event["payload"] or "{}") if event and event["kind"] != "unblocked" else {}
    reason = payload.get("reason") if isinstance(payload, dict) else None
    reason = reason if isinstance(reason, str) and reason.strip() else task.last_failure_error or ""
    return (_iso(event["created_at"]) if event and event["kind"] != "unblocked" else None), _text(reason, _REASON)


def _card(task: kanban_db.Task, at: str | None) -> dict:
    return {"source": "card", "id": task.id, "summary": _text(task.user_summary or task.title, _SUMMARY),
            "role": _role(task.assignee), "status": task.status, "at": at}


def _cards(home: Path, board: str, since: datetime) -> tuple[list[dict], list[dict]]:
    """(doing, done) from the board, read only and never waiting on a busy writer."""
    with bind_profile_scope(home, hydrate_secrets=False):
        path = kanban_db.kanban_db_path(board=board).resolve()
    if not path.is_file():
        return [], []
    authors = sorted(BOOKKEEPING_AUTHORS)
    skip = f"COALESCE(created_by, '') NOT IN ({','.join('?' for _ in authors)})"
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        conn.row_factory = sqlite3.Row
        active = [kanban_db.Task.from_row(row) for row in conn.execute(
            f"SELECT * FROM tasks WHERE status IN (?, ?, ?) AND {skip} ORDER BY CASE status WHEN 'running' THEN 0 "
            "WHEN 'blocked' THEN 1 ELSE 2 END, priority DESC, created_at, id LIMIT ?", (*_DOING, *authors, SHOWN))]
        finished = [kanban_db.Task.from_row(row) for row in conn.execute(
            f"SELECT * FROM tasks WHERE status = 'done' AND completed_at >= ? AND {skip} "
            "ORDER BY completed_at DESC, id LIMIT ?", (int(since.timestamp()), *authors, SHOWN))]
        doing = []
        for task in active:
            if task.status == "blocked":
                at, reason = _blocked_since(conn, task)
                doing.append({**_card(task, at), **({"reason": reason} if reason else {})})
            else:
                doing.append(_card(task, _iso(task.started_at if task.status == "running" else task.created_at)))
    return doing, [_card(task, _iso(task.completed_at)) for task in finished]


def _publication(item: dict, status: str, at: str | None) -> dict:
    account = item.get("account") or {}
    summary = _text(item.get("title"), _SUMMARY) or _text(item.get("excerpt"), _SUMMARY) or str(item.get("kind") or "post")
    return {"source": "publication", "id": item["id"], "summary": summary, "status": status, "at": at,
            "kind": item.get("kind"), "platform": item.get("platform"),
            "account": account.get("handle") or account.get("name"), **({"url": item["url"]} if item.get("url") else {})}


@dataclass(frozen=True)
class _Published:
    doing: list[dict] = field(default_factory=list)
    done: list[dict] = field(default_factory=list)
    next: list[dict] = field(default_factory=list)
    awaiting_approval: int = 0


def _publications(home: Path, campaign_id: str, now: datetime, since: datetime) -> _Published:
    directory = _campaign_config_path(_campaigns_dir(home), campaign_id).parent
    with connect_campaign_data(directory) as conn:
        if conn is None:
            return _Published()
        waiting = conn.execute("SELECT COUNT(*) FROM publications WHERE status = 'pending_approval'").fetchone()[0]
    found = _Published(awaiting_approval=waiting)
    calendar = calendar_publications(home, since.isoformat(), (now + timedelta(days=_AHEAD_DAYS)).isoformat(),
                                     campaign_id=campaign_id, include_drafts=False)
    for item in calendar["publications"]:
        at = _iso(item.get("calendar_at"))
        if item["status"] == "published" and at and at >= since.isoformat():
            found.done.append(_publication(item, "published", at))
        elif item["status"] == "publishing":
            found.doing.append(_publication(item, "publishing", at))
        elif item["status"] == "approved" and (at is None or at >= now.isoformat()):
            # A held release is one the owner can still move or post now; an approved one just waits for its time.
            found.next.append(_publication(item, "held" if item.get("schedule_editable") else "approved", at))
    return found


def _jobs(home: Path, campaign_id: str, config: dict) -> list[dict]:
    """Each of the roles' scheduled jobs with its next run, as the Console's Agents tab reads them."""
    return [{"source": "job", "id": row["jobId"], "summary": _text(row["name"], _SUMMARY), "role": _role(row["agent"]),
             "status": row["state"], "at": at}
            for row in campaign_schedule(home / "oma", campaign_id, config)["jobs"] if (at := _iso(row["nextRun"]))]


def _newest_first(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda item: item["at"] or "", reverse=True)[:SHOWN]


def _soonest_first(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda item: (item["at"] is None, item["at"] or ""))[:SHOWN]


def campaign_status(home: Path, campaign_id: str, config: dict, *, now: datetime | None = None) -> dict:
    """``{done, doing, next, awaiting_approval, as_of}`` for an installed campaign; a source that can't be read now
    (a busy or missing board, unreadable publications) adds nothing rather than failing the read."""
    now = (now or datetime.now(UTC)).astimezone(UTC).replace(microsecond=0)
    since = now - timedelta(days=DONE_DAYS)
    doing, done = [], []
    board = config.get("kanban_board")
    if isinstance(board, str) and board:
        try:
            doing, done = _cards(home, board, since)
        except (OSError, sqlite3.Error):
            pass
    try:
        published = _publications(home, campaign_id, now, since)
    except (OSError, sqlite3.Error, ValueError, PublicationError):
        published = _Published()
    running = [item for item in doing if item["status"] == "running"]
    return {
        "done": _newest_first(done + published.done),
        "doing": (running + published.doing + [item for item in doing if item["status"] != "running"])[:SHOWN],
        "next": _soonest_first(published.next + _jobs(home, campaign_id, config)),
        "awaiting_approval": published.awaiting_approval,
        "as_of": now.isoformat(timespec="seconds"),
    }
