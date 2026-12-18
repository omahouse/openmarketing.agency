"""What a campaign's team did recently, is doing now and will do next, read live from the campaign's own records.

Nobody writes this state. It comes from three places, each read only:

- the campaign's Kanban board: cards with one of the ``Limits``' doing statuses are ``doing`` (running, ready or
  blocked for the agents, only running for the Console), cards with one of its queued statuses (the Console's ready
  and to-do cards) are ``next``; cards completed in the last ``DONE_DAYS`` days are ``done``. Cards OMA queues for
  its own bookkeeping (completion follow-ups and reviews, block triage, plan-flow requests, publication delivery) are
  left out;
- its publications (``data.sqlite3``): approved or held posts still to go out are ``next``, posts being sent are
  ``doing``, posts published in the last ``DONE_DAYS`` days are ``done``, and drafts waiting for approval are counted;
- its roles' scheduled jobs (each profile's ``cron/jobs.json``, read like the Console's schedules): each job's next
  run is ``next``.

Each list holds at most its ``Limits`` entry, and every read is bounded at its source: the board and publication
queries ask for that many rows and ``COUNT(*)`` gives each list's full size (``counts``). ``campaign-state``
(``liaison``) and ``plan-tools`` show the agents' compact view (``AGENT_LIMITS``); the Console's campaign Overview
shows every running card (``CONSOLE_LIMITS``), and as Next the cards waiting their turn, then the posts going out,
then the scheduled jobs. Blocked cards already wait for the person at its top.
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
from hermes_cli.oma_campaigns.publications import (
    _SELECT, PublicationError, _calendar_item, _view, with_delivery_states,
)
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_cli.oma_workspace.schedules import campaign_schedule
from hermes_cli.sqlite_safe_read import connect_tracked


@dataclass(frozen=True)
class Limits:
    """How many items each list holds (``None`` holds them all), which card statuses count as doing, and which as
    queued: queued cards come first in next, then the posts going out, then the scheduled jobs."""
    done: int | None
    doing: int | None
    next: int | None
    doing_statuses: tuple[str, ...] = ("running", "blocked", "ready")
    queued_statuses: tuple[str, ...] = ()


# Agents read several campaigns at once: the latest two done, the soonest two next, and what is in progress first.
# Blocked cards are doing for them, with the reason they wait.
AGENT_LIMITS = Limits(done=2, doing=10, next=2)
# The person sees every running card on the Overview, with the latest three done and the next three to run around
# it. A ready or to-do card hasn't started, so it is next. Blocked cards already wait for them at the top of the
# Overview.
CONSOLE_LIMITS = Limits(done=3, doing=None, next=3, doing_statuses=("running",), queued_statuses=("ready", "todo"))
DONE_DAYS = 7
_SUMMARY, _REASON = 160, 240
# Cards OMA queues for itself around the real work: they would only repeat what the work cards and publications say.
BOOKKEEPING_AUTHORS = frozenset({
    "oma-completion-follow-up", "oma-completion-review", "oma-block-triage", "oma-plan-flow", "oma-publications",
})
_PUBLISHED_AT = "COALESCE(json_extract(p.result, '$.published_at'), p.updated_at)"


def _limit(value: int | None) -> int:
    """A list's limit as SQLite's ``LIMIT``, where -1 means no limit."""
    return -1 if value is None else value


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


@dataclass(frozen=True)
class _Found:
    """What one source holds: up to each limit's items, newest or soonest first, and how many there are in all."""
    doing: list[dict] = field(default_factory=list)
    done: list[dict] = field(default_factory=list)
    next: list[dict] = field(default_factory=list)
    counts: dict = field(default_factory=lambda: {"done": 0, "doing": 0, "next": 0})
    awaiting_approval: int = 0


def _cards(home: Path, board: str, since: datetime, limits: Limits) -> _Found:
    """Doing, done and queued (next) from the board, read only and never waiting on a busy writer."""
    with bind_profile_scope(home, hydrate_secrets=False):
        path = kanban_db.kanban_db_path(board=board).resolve()
    if not path.is_file():
        return _Found()
    authors = sorted(BOOKKEEPING_AUTHORS)
    skip = f"COALESCE(created_by, '') NOT IN ({','.join('?' for _ in authors)})"
    active_where = f"status IN ({','.join('?' for _ in limits.doing_statuses)}) AND {skip}"
    done_where = f"status = 'done' AND completed_at >= ? AND {skip}"
    active_args, done_args = (*limits.doing_statuses, *authors), (int(since.timestamp()), *authors)
    queued_where = f"status IN ({','.join('?' for _ in limits.queued_statuses)}) AND {skip}"
    queued_args = (*limits.queued_statuses, *authors)
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        conn.row_factory = sqlite3.Row
        active = [kanban_db.Task.from_row(row) for row in conn.execute(
            f"SELECT * FROM tasks WHERE {active_where} ORDER BY CASE status WHEN 'running' THEN 0 "
            "WHEN 'blocked' THEN 1 ELSE 2 END, priority DESC, created_at, id LIMIT ?",
            (*active_args, _limit(limits.doing)))]
        finished = [kanban_db.Task.from_row(row) for row in conn.execute(
            f"SELECT * FROM tasks WHERE {done_where} ORDER BY completed_at DESC, id LIMIT ?",
            (*done_args, _limit(limits.done)))]
        queued = [kanban_db.Task.from_row(row) for row in conn.execute(
            f"SELECT * FROM tasks WHERE {queued_where} ORDER BY CASE status WHEN 'ready' THEN 0 ELSE 1 END, "
            "priority DESC, created_at, id LIMIT ?", (*queued_args, _limit(limits.next)),
        )] if limits.queued_statuses else []
        counts = {"doing": conn.execute(f"SELECT COUNT(*) FROM tasks WHERE {active_where}", active_args).fetchone()[0],
                  "done": conn.execute(f"SELECT COUNT(*) FROM tasks WHERE {done_where}", done_args).fetchone()[0],
                  "next": conn.execute(f"SELECT COUNT(*) FROM tasks WHERE {queued_where}", queued_args).fetchone()[0]
                  if limits.queued_statuses else 0}
        doing = []
        for task in active:
            if task.status == "blocked":
                at, reason = _blocked_since(conn, task)
                doing.append({**_card(task, at), **({"reason": reason} if reason else {})})
            else:
                doing.append(_card(task, _iso(task.started_at if task.status == "running" else task.created_at)))
    # A queued card runs once a worker takes it, so it has no time of its own.
    return _Found(doing=doing, done=[_card(task, _iso(task.completed_at)) for task in finished],
                  next=[_card(task, None) for task in queued], counts=counts)


def _publication(item: dict, status: str) -> dict:
    account = item.get("account") or {}
    summary = _text(item.get("title"), _SUMMARY) or _text(item.get("excerpt"), _SUMMARY) or str(item.get("kind") or "post")
    return {"source": "publication", "id": item["id"], "summary": summary, "status": status,
            "at": _iso(item.get("calendar_at")), "kind": item.get("kind"), "platform": item.get("platform"),
            "account": account.get("handle") or account.get("name"), **({"url": item["url"]} if item.get("url") else {})}


def _publication_queries(conn: sqlite3.Connection, now: datetime, since: datetime, limits: Limits) -> dict:
    """``{list: (where, args, order, limit)}``: one bounded query per list over the publications table."""
    columns = {entry[1] for entry in conn.execute("PRAGMA table_info(publications)")}
    scheduled = "p.scheduled_at" if "scheduled_at" in columns else "NULL"
    # Timestamps are stored as canonical UTC ISO strings, so they compare in time order as text.
    return {
        "done": (f"p.status = 'published' AND {_PUBLISHED_AT} >= ?", (since.isoformat(),),
                 f"{_PUBLISHED_AT} DESC, p.seq DESC", limits.done),
        "doing": ("p.status = 'publishing'", (), "p.seq", limits.doing),
        "next": (f"p.status = 'approved' AND ({scheduled} IS NULL OR {scheduled} >= ?)", (now.isoformat(),),
                 f"{scheduled} IS NULL, {scheduled}, p.seq", limits.next),
    }


def _publications(home: Path, campaign_id: str, config: dict, now: datetime, since: datetime,
                  limits: Limits) -> _Found:
    directory = _campaign_config_path(_campaigns_dir(home), campaign_id).parent
    rows, counts = {}, {}
    with connect_campaign_data(directory) as conn:
        if conn is None:
            return _Found()
        waiting = conn.execute("SELECT COUNT(*) FROM publications WHERE status = 'pending_approval'").fetchone()[0]
        for name, (where, args, order, limit) in _publication_queries(conn, now, since, limits).items():
            counts[name] = conn.execute(f"SELECT COUNT(*) FROM publications p WHERE {where}", args).fetchone()[0]
            rows[name] = conn.execute(f"{_SELECT} WHERE {where} ORDER BY {order} LIMIT ?",
                                      (*args, _limit(limit))).fetchall()
    views = {name: [_view(row) for row in found] for name, found in rows.items()}
    states = with_delivery_states(home, config, [view for found in views.values() for view in found]) or {}
    items = {name: [_calendar_item(campaign_id, config, view) for view in found] for name, found in views.items()}
    nexts = []
    for item in items["next"]:
        state, hold, _reason = states.get(item["task_id"], (None, False, None))
        # A held release is one the owner can still move or post now; an approved one just waits for its time.
        held = bool(item["scheduled_at"]) and hold and state == "scheduled"
        nexts.append(_publication(item, "held" if held else "approved"))
    return _Found(done=[_publication(item, "published") for item in items["done"]],
                  doing=[_publication(item, "publishing") for item in items["doing"]],
                  next=nexts, counts=counts, awaiting_approval=waiting)


def _jobs(home: Path, campaign_id: str, config: dict) -> list[dict]:
    """Each of the roles' scheduled jobs with its next run, as the Console's Agents tab reads them: only the jobs the
    campaign declares, so the read is bounded by its own definition."""
    return [{"source": "job", "id": row["jobId"], "summary": _text(row["name"], _SUMMARY), "role": _role(row["agent"]),
             "status": row["state"], "at": at}
            for row in campaign_schedule(home / "oma", campaign_id, config)["jobs"] if (at := _iso(row["nextRun"]))]


def _newest_first(items: list[dict], limit: int | None) -> list[dict]:
    return sorted(items, key=lambda item: item["at"] or "", reverse=True)[:limit]


def _soonest_first(items: list[dict], limit: int | None) -> list[dict]:
    return sorted(items, key=lambda item: (item["at"] is None, item["at"] or ""))[:limit]


def campaign_status(home: Path, campaign_id: str, config: dict, *, now: datetime | None = None,
                    limits: Limits = AGENT_LIMITS) -> dict:
    """``{done, doing, next, counts, awaiting_approval, as_of}`` for an installed campaign. Each list holds at most
    its ``limits`` entry; ``counts`` says how many there are in all (done in the last ``DONE_DAYS`` days, every card
    and post in progress, every queued card and every upcoming post and job). A source that can't be
    read now (a busy or missing board, unreadable publications) adds nothing rather than failing the read."""
    now = (now or datetime.now(UTC)).astimezone(UTC).replace(microsecond=0)
    since = now - timedelta(days=DONE_DAYS)
    cards = _Found()
    board = config.get("kanban_board")
    if isinstance(board, str) and board:
        try:
            cards = _cards(home, board, since, limits)
        except (OSError, sqlite3.Error):
            pass
    try:
        published = _publications(home, campaign_id, config, now, since, limits)
    except (OSError, sqlite3.Error, ValueError, PublicationError):
        published = _Found()
    jobs = _jobs(home, campaign_id, config)
    running = [item for item in cards.doing if item["status"] == "running"]
    # The Console fills Next by priority: cards waiting their turn, then posts going out, then the roles' scheduled
    # jobs, which run whatever else waits. The agents' view keeps posts and jobs in time order.
    upcoming = (cards.next + _soonest_first(published.next, None) + _soonest_first(jobs, None))[:limits.next] \
        if limits.queued_statuses else _soonest_first(published.next + jobs, limits.next)
    return {
        "done": _newest_first(cards.done + published.done, limits.done),
        "doing": (running + published.doing + [item for item in cards.doing if item["status"] != "running"])[
            :limits.doing],
        "next": upcoming,
        "counts": {"done": cards.counts["done"] + published.counts["done"],
                   "doing": cards.counts["doing"] + published.counts["doing"],
                   "next": cards.counts["next"] + published.counts["next"] + len(jobs)},
        "awaiting_approval": published.awaiting_approval,
        "as_of": now.isoformat(timespec="seconds"),
    }
