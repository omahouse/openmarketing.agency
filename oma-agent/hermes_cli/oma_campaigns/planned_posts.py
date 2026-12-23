"""A campaign's planned posts: places its team lead reserves for the next days, before their content exists.

A planned post says when something goes live and where; its topic can follow. It shows on the calendar as Planning,
never waits for approval and never goes out. At ``plan_at`` OMA puts one card on the campaign's board for its team lead,
who picks the topic and assigns the content (:func:`queue_due_planning`, called by the gateway's dispatcher tick): the
day before its approval round (``approval_rounds``), or ``LEAD`` before it goes live without rounds. The
writer's ``publications save --planned <id>`` then takes the place (:func:`take`).

The row is the only schedule: moving or removing a planned post changes it and nothing else.
"""

from __future__ import annotations

import argparse
from datetime import UTC, datetime, time, timedelta
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import sys
from uuid import uuid4
from zoneinfo import ZoneInfo

from hermes_cli import kanban_db
from hermes_cli.oma_campaigns import publications as pub
from hermes_cli.oma_campaigns.admission import board_work_paused
from hermes_cli.oma_campaigns.board_team import board_team
from hermes_cli.oma_campaigns.owner_timezone import saved_timezone
from hermes_cli.oma_campaigns.publications import PublicationError
from hermes_cli.oma_campaigns.quota import unnamed_deliverable
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_cli.oma_workspace.approval_rounds import Rounds, for_campaign
from hermes_constants import get_default_hermes_root

AUTHOR = "oma-planning"
SKILL = "oma-campaign-planning"
# The team lead plans today and the next WINDOW_DAYS days, in the owner's time zone; the owner may pick any day.
WINDOW_DAYS = 3
# Content is made right after planning, so without approval rounds planning runs this long before a post goes live.
LEAD = timedelta(days=1)
OWNER_REMOVED = "The owner removed it"
KINDS = ("post", "pull-request", "profile-update")
# The day's first campaign review ends with this (cron.scheduler_oma), so the window is filled as it moves on.
PLAN_STEP = (
    f"Plan the next {WINDOW_DAYS} days: when the campaign's plan calls for posts, load `{SKILL}` with `skill_view` and "
    f"reserve the posts its cadence calls for in the next {WINDOW_DAYS} days that aren't planned, saved or published "
    "yet. Don't write or assign their content now: OMA gives you one card for all the posts of the next approval time."
)
_MAX_ADDED = 20
_MAX_INPUT = 32 * 1024
_MISSED_FOR = timedelta(days=7)
_CALENDAR_LIMIT = 500
_FIELDS = frozenset({"go_live_at", "plan_at", "platform", "kind", "account", "deliverable", "topic", "note"})
_OWNER_FIELDS = _FIELDS - {"plan_at", "deliverable"}
_PLATFORM = re.compile(r"[a-z0-9]+(?:[-_][a-z0-9]+)*")
_ID = re.compile(r"[a-f0-9]{32}")
_TEXT_LIMITS = {"deliverable": 64, "topic": 200, "note": 1000}
_TABLE = """CREATE TABLE IF NOT EXISTS planned_posts (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL DEFAULT 1,
    go_live_at TEXT NOT NULL,
    plan_at TEXT NOT NULL,
    platform TEXT NOT NULL,
    kind TEXT NOT NULL,
    account TEXT,
    deliverable TEXT,
    topic TEXT,
    note TEXT,
    owner_time INTEGER NOT NULL DEFAULT 0,
    task_id TEXT,
    publication_id TEXT,
    removed_at TEXT,
    removed_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
)"""
# Times are stored as canonical UTC ISO strings, so they compare in time order as text.
_OPEN = "removed_at IS NULL AND publication_id IS NULL"


def _now() -> datetime:
    return datetime.fromisoformat(pub._now())


def _zone(home: Path) -> ZoneInfo:
    return ZoneInfo(saved_timezone(home) or "UTC")


def _window_end(now: datetime, zone: ZoneInfo, rounds: Rounds | None) -> datetime:
    """The last second of the window's last day, on the owner's clock. It covers all the owner approves in the next
    round, also when their rounds are days apart."""
    last = now.astimezone(zone).date() + timedelta(days=WINDOW_DAYS)
    if rounds:
        last = max(last, rounds.next(rounds.of(rounds.earliest(now))).astimezone(zone).date())
    return datetime.combine(last, time(23, 59, 59), tzinfo=zone)


def _rows(conn: sqlite3.Connection | None, where: str, *params: object) -> list[sqlite3.Row]:
    if conn is None or not conn.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'planned_posts'").fetchone():
        return []
    return conn.execute(f"SELECT * FROM planned_posts WHERE {where} ORDER BY go_live_at, id", params).fetchall()


def _row(conn: sqlite3.Connection, planned_id: object) -> sqlite3.Row:
    rows = _rows(conn, "id = ?", planned_id) if isinstance(planned_id, str) and _ID.fullmatch(planned_id) else []
    if not rows:
        raise PublicationError(404, "Planned post not found.")
    return rows[0]


def _status(row: sqlite3.Row, now: datetime) -> str:
    if row["removed_at"]:
        return "removed"
    if row["publication_id"]:
        return "drafted"
    if datetime.fromisoformat(row["go_live_at"]) <= now:
        return "missed"
    return "planning" if row["task_id"] else "planned"


def _local(at: str, zone: ZoneInfo) -> str:
    return datetime.fromisoformat(at).astimezone(zone).isoformat(timespec="minutes")


def _view(row: sqlite3.Row, now: datetime, zone: ZoneInfo) -> dict:
    return {
        **{key: row[key] for key in ("id", "version", "platform", "kind", "deliverable", "topic", "note", "task_id",
                                     "publication_id")},
        "status": _status(row, now), "go_live_at": _local(row["go_live_at"], zone),
        "plan_at": _local(row["plan_at"], zone), "account": json.loads(row["account"]) if row["account"] else None,
        "owner_time": bool(row["owner_time"]),
        **({"removed_reason": row["removed_reason"]} if row["removed_at"] else {}),
    }


def _revision(rows: list[sqlite3.Row]) -> str:
    return sha256(json.dumps([[row["id"], row["version"]] for row in rows]).encode()).hexdigest()[:16]


def _listing(conn: sqlite3.Connection | None, campaign_id: str, now: datetime, zone: ZoneInfo, rounds: Rounds | None) -> dict:
    at = now.isoformat()
    first, end = rounds.earliest(now) if rounds else now, _window_end(now, zone, rounds)
    ahead = _rows(conn, f"{_OPEN} AND go_live_at > ?", at)
    groups = {
        "posts": ahead,
        "missed": _rows(conn, f"{_OPEN} AND go_live_at <= ? AND go_live_at > ?", at, (now - _MISSED_FOR).isoformat()),
        "removed": _rows(conn, "removed_at IS NOT NULL AND go_live_at > ?", at),
    }
    return {"campaign_id": campaign_id, "now": now.astimezone(zone).isoformat(timespec="minutes"), "timezone": zone.key,
            "window": {"from": first.astimezone(zone).isoformat(timespec="minutes"), "through": end.isoformat(),
                       "days": (end.date() - now.astimezone(zone).date()).days},
            **({"next_approval": rounds.next(now).astimezone(zone).isoformat(timespec="minutes")} if rounds else {}),
            "revision": _revision(ahead),
            **{name: [_view(row, now, zone) for row in rows] for name, rows in groups.items()}}


def list_planned(home: Path, campaign_id: str) -> dict:
    directory, config = pub._campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        return _listing(conn, campaign_id, _now(), _zone(home), for_campaign(home, config))


def _instant(value: object, field: str) -> datetime:
    try:
        return datetime.fromisoformat(pub._canonical_schedule(value))
    except PublicationError:
        raise PublicationError(422, f"{field} must be an ISO-8601 date and time with a UTC offset, such as "
                                    "2035-01-01T09:30:00+05:45.") from None


def _start(go_live: datetime, rounds: Rounds | None) -> datetime:
    return rounds.start(go_live) if rounds else go_live - LEAD


def _plan_time(go_live: datetime, given: object, now: datetime, rounds: Rounds | None) -> str:
    """When planning runs: early enough for its approval round, or now when that has passed. Only an earlier time can
    be asked for."""
    latest = max(_start(go_live, rounds), now)
    if given is None:
        return latest.isoformat()
    at = _instant(given, "plan_at")
    if at > latest:
        raise PublicationError(422, "plan_at is too late: the content is made after planning, and has to be ready "
                                    "when the owner approves. Leave plan_at out, or give an earlier time.")
    return max(at, now).isoformat()


def _check_future(go_live: datetime, now: datetime) -> None:
    if go_live <= now:
        raise PublicationError(422, "go_live_at is in the past. Choose a future time.")


def _check_window(go_live: datetime, now: datetime, zone: ZoneInfo, rounds: Rounds | None) -> None:
    _check_future(go_live, now)
    if rounds and go_live < (first := rounds.earliest(now)):
        raise PublicationError(422, "go_live_at is too soon: the owner approves posts together at their approval time, and "
                                    f"a new post can go live from {first.astimezone(zone):%Y-%m-%d %H:%M} ({zone.key}).")
    end = _window_end(now, zone, rounds)
    if go_live > end:
        raise PublicationError(422, f"go_live_at is too far ahead: plan only the window of planned-posts, through "
                                    f"{end:%Y-%m-%d %H:%M} ({zone.key}). Plan this post when its day is in the window.")


def _text(value: object, field: str) -> str | None:
    if value is None:
        return None
    limit = _TEXT_LIMITS[field]
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise PublicationError(422, f"{field} must be text of at most {limit} characters.")
    return value.strip()


def _account(value: object) -> str | None:
    if value is None:
        return None
    if (not isinstance(value, dict) or not {"id"} <= set(value) <= {"id", "name"}
            or not all(isinstance(entry, str) and entry.strip() and len(entry) <= 256 for entry in value.values())):
        raise PublicationError(422, "account must be {\"id\": \"...\"}, with an optional \"name\".")
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def _fields(value: object, known: frozenset[str] = _FIELDS) -> dict:
    if not isinstance(value, dict) or not value:
        raise PublicationError(422, "Give each planned post as a JSON object.")
    if unknown := sorted(set(value) - known):
        raise PublicationError(422, f"Unknown planned post fields: {', '.join(unknown)}.")
    return value


def _place(given: dict) -> dict:
    """The checked columns of the fields in *given* that say where a planned post goes and what it is about."""
    checked: dict[str, object] = {}
    if "platform" in given:
        platform = given["platform"]
        if not isinstance(platform, str) or len(platform) > 64 or not _PLATFORM.fullmatch(platform):
            raise PublicationError(422, "platform must be the platform's ID, such as linkedin or wordpress.")
        checked["platform"] = platform
    if "kind" in given:
        if given["kind"] not in KINDS:
            raise PublicationError(422, f"kind must be one of: {', '.join(KINDS)}.")
        checked["kind"] = given["kind"]
    if "account" in given:
        checked["account"] = _account(given["account"])
    return {**checked, **{name: _text(given[name], name) for name in _TEXT_LIMITS if name in given}}


def _account_id(row: sqlite3.Row | dict) -> str | None:
    return json.loads(row["account"])["id"] if row["account"] else None


def _check_clash(conn: sqlite3.Connection, row: sqlite3.Row) -> None:
    same_time = _rows(conn, f"{_OPEN} AND go_live_at = ? AND platform = ? AND id != ?",
                      row["go_live_at"], row["platform"], row["id"])
    if any(_account_id(other) == _account_id(row) for other in same_time):
        raise PublicationError(409, f"Another planned post already goes live at {row['go_live_at']} on this "
                                    f"{row['platform']} account. Choose another time.")


def _check_deliverable(home: Path, config: dict, deliverable: object) -> None:
    if problem := unnamed_deliverable(home, config, {"deliverable": deliverable}):
        raise PublicationError(422, problem)


def _new(home: Path, config: dict, given: dict, now: datetime, *, by_owner: bool) -> dict:
    """The checked row of a planned post to add. Only the team lead is held to the window."""
    if missing := [name for name in ("go_live_at", "platform") if given.get(name) is None]:
        raise PublicationError(422, f"Each planned post needs {' and '.join(missing)}.")
    go_live, rounds = _instant(given["go_live_at"], "go_live_at"), for_campaign(home, config)
    if by_owner:
        _check_future(go_live, now)
    else:
        _check_window(go_live, now, _zone(home), rounds)
    place = {"kind": "post", "account": None, "deliverable": None, "topic": None, "note": None, **_place(given)}
    _check_deliverable(home, config, place["deliverable"])
    return {"id": uuid4().hex, "go_live_at": go_live.isoformat(), "plan_at": _plan_time(go_live, given.get("plan_at"), now, rounds),
            **place, "owner_time": int(by_owner), "created_at": now.isoformat(), "updated_at": now.isoformat()}


def _insert(conn: sqlite3.Connection, record: dict) -> sqlite3.Row:
    conn.execute(f"INSERT INTO planned_posts ({', '.join(record)}) VALUES ({', '.join('?' * len(record))})",
                 tuple(record.values()))
    row = _row(conn, record["id"])
    _check_clash(conn, row)
    return row


def add_planned(home: Path, campaign_id: str, revision: str, posts: object) -> dict:
    """Reserve every post in *posts*, or none, if nothing changed since *revision* was read."""
    if not isinstance(posts, list) or not 1 <= len(posts) <= _MAX_ADDED:
        raise PublicationError(422, f"Give a JSON array of 1 to {_MAX_ADDED} planned posts.")
    directory, config = pub._campaign(home, campaign_id)
    now = _now()
    added = [_new(home, config, _fields(given), now, by_owner=False) for given in posts]
    with connect_campaign_data(directory, write=True) as conn:
        conn.execute(_TABLE)
        if revision != _revision(_rows(conn, f"{_OPEN} AND go_live_at > ?", now.isoformat())):
            raise PublicationError(409, "The planned posts changed since you read them. Read them again with "
                                        "planned-posts, then add only what is still missing.")
        for record in added:
            _insert(conn, record)
        return _listing(conn, campaign_id, now, _zone(home), for_campaign(home, config))


def _open_row(conn: sqlite3.Connection, planned_id: str, version: object) -> sqlite3.Row:
    """The planned post to change: still open, and as its reader saw it."""
    row = _row(conn, planned_id)
    if row["removed_at"]:
        raise PublicationError(409, f"This planned post was removed: {row['removed_reason']}")
    if row["publication_id"]:
        raise PublicationError(409, f"A draft took this planned post's place (publication {row['publication_id']}). "
                                    "Change the draft instead.")
    if type(version) is not int or version != row["version"]:
        raise PublicationError(409, "This planned post changed. Read it again before you change it.")
    return row


def _change(conn: sqlite3.Connection, row: sqlite3.Row, changes: dict, now: datetime) -> sqlite3.Row:
    changes = {**changes, "version": row["version"] + 1, "updated_at": now.isoformat()}
    conn.execute(f"UPDATE planned_posts SET {', '.join(f'{name} = ?' for name in changes)} WHERE id = ?",
                 (*changes.values(), row["id"]))
    changed = _row(conn, row["id"])
    if not changed["removed_at"]:
        _check_clash(conn, changed)
    return changed


def update_planned(home: Path, campaign_id: str, planned_id: str, version: int, change: object) -> dict:
    directory, config = pub._campaign(home, campaign_id)
    given, zone, now, rounds = _fields(change), _zone(home), _now(), for_campaign(home, config)
    changes = _place(given)
    if "deliverable" in given:
        _check_deliverable(home, config, changes["deliverable"])
    with connect_campaign_data(directory, write=True) as conn:
        row = _open_row(conn, planned_id, version)
        go_live = datetime.fromisoformat(row["go_live_at"])
        if "go_live_at" in given:
            go_live = _instant(given["go_live_at"], "go_live_at")
            if row["owner_time"] and go_live.isoformat() != row["go_live_at"]:
                raise PublicationError(409, "The owner chose this post's time on the calendar. Keep it, or ask them.")
            _check_window(go_live, now, zone, rounds)
            changes["go_live_at"] = go_live.isoformat()
            if _status(row, now) == "missed":
                changes["task_id"] = None  # its planning came to nothing, so OMA asks for it again
        if {"go_live_at", "plan_at"} & set(given):
            changes["plan_at"] = _plan_time(go_live, given.get("plan_at"), now, rounds)
        return _view(_change(conn, row, changes, now), now, zone)


def remove_planned(home: Path, campaign_id: str, planned_id: str, version: int, reason: str) -> dict:
    if not reason.strip() or len(reason) > 300:
        raise PublicationError(422, "Say why in at most 300 characters.")
    directory, _config = pub._campaign(home, campaign_id)
    zone, now = _zone(home), _now()
    with connect_campaign_data(directory, write=True) as conn:
        row = _open_row(conn, planned_id, version)
        return _view(_change(conn, row, {"removed_at": now.isoformat(), "removed_reason": reason.strip()}, now), now, zone)


def add_by_owner(home: Path, campaign_id: str, post: object) -> dict:
    """The owner plans a post, on any future day; the team lead keeps its time."""
    directory, config = pub._campaign(home, campaign_id)
    now = _now()
    record = _new(home, config, _fields(post, _OWNER_FIELDS), now, by_owner=True)
    with connect_campaign_data(directory, write=True) as conn:
        conn.execute(_TABLE)
        return _calendar_view(campaign_id, None, _insert(conn, record))


def _owner_row(conn: sqlite3.Connection, planned_id: str, version: object, now: datetime) -> sqlite3.Row:
    row = _open_row(conn, planned_id, version)
    if _status(row, now) == "missed":
        raise PublicationError(409, "This planned post's time has passed.")
    return row


def update_by_owner(home: Path, campaign_id: str, planned_id: str, version: object, change: object) -> dict:
    """The owner changes a planned post. A new time may be on any future day, and the team lead keeps it."""
    directory, config = pub._campaign(home, campaign_id)
    given, now = _fields(change, _OWNER_FIELDS), _now()
    changes = _place(given)
    if "go_live_at" in given:
        go_live = _instant(given["go_live_at"], "go_live_at")
        _check_future(go_live, now)
        changes |= {"go_live_at": go_live.isoformat(), "owner_time": 1,
                    "plan_at": _plan_time(go_live, None, now, for_campaign(home, config))}
    with connect_campaign_data(directory, write=True) as conn:
        row = _owner_row(conn, planned_id, version, now)
        # Its content is being made from what the card said, so another topic or place would be ignored.
        if row["task_id"] and set(given) != {"go_live_at"}:
            raise PublicationError(409, "OMA is already making this post, so only its time can change. Edit the draft "
                                        "when it is ready, or remove this post and plan another.")
        return _calendar_view(campaign_id, None, _change(conn, row, changes, now))


def remove_by_owner(home: Path, campaign_id: str, planned_id: str, version: object, reason: object) -> dict:
    """The owner takes a planned post off the calendar; the team lead reads that they did, and why."""
    if reason is not None and (not isinstance(reason, str) or len(reason) > 300):
        raise PublicationError(422, "Say why in at most 300 characters.")
    directory, _config = pub._campaign(home, campaign_id)
    why, now = (reason or "").strip(), _now()
    with connect_campaign_data(directory, write=True) as conn:
        row = _owner_row(conn, planned_id, version, now)
        return _calendar_view(campaign_id, None, _change(conn, row, {
            "removed_at": now.isoformat(), "removed_reason": f"{OWNER_REMOVED}: {why}" if why else f"{OWNER_REMOVED}."}, now))


def take(conn: sqlite3.Connection, planned_id: str, publication_id: str, draft: dict, scheduled_at: str) -> None:
    """Put a saved publication in its planned post's place, inside the save's own transaction."""
    row, now = _row(conn, planned_id), _now()
    if row["publication_id"] == publication_id:
        return
    row = _open_row(conn, planned_id, row["version"])
    if draft.get("platform") != row["platform"]:
        raise PublicationError(422, f"This planned post is for {row['platform']}, not {draft.get('platform')}.")
    if _account_id(row) not in (None, (draft.get("account") or {}).get("id")):
        raise PublicationError(422, f"This planned post is for the account {_account_id(row)}.")
    # A post whose time passed while it was made takes the new time its draft gives.
    if scheduled_at != row["go_live_at"] and datetime.fromisoformat(row["go_live_at"]) > now:
        raise PublicationError(409, f"This planned post goes live at {row['go_live_at']}. Save it again with that "
                                    "time as scheduled_at.")
    conn.execute("UPDATE planned_posts SET publication_id = ?, version = version + 1, updated_at = ? WHERE id = ?",
                 (publication_id, now.isoformat(), planned_id))


def _calendar_view(campaign_id: str, name: str | None, row: sqlite3.Row) -> dict:
    return {"campaign_id": campaign_id, **({"campaign_name": name} if name else {}),
            "account": json.loads(row["account"]) if row["account"] else None,
            **{key: row[key] for key in ("id", "version", "go_live_at", "plan_at", "platform", "kind", "topic")}}


def calendar_planned(home: Path, start: str, end: str, campaign_ids: list[str]) -> list[dict]:
    """The planned posts still without a draft that go live from now on, between two canonical UTC times. A campaign
    that can't be read is left out: the calendar already names it with its publications."""
    items = []
    for campaign_id in campaign_ids:
        try:
            directory, config = pub._campaign(home, campaign_id)
            with connect_campaign_data(directory) as conn:
                rows = _rows(conn, f"{_OPEN} AND go_live_at >= ? AND go_live_at < ? AND go_live_at > ?",
                             start, end, _now().isoformat())
        except (ValueError, OSError, sqlite3.Error):
            continue
        items += [_calendar_view(campaign_id, config.get("name", campaign_id), row) for row in rows]
    return sorted(items, key=lambda item: (item["go_live_at"], item["campaign_id"], item["id"]))[:_CALENDAR_LIMIT]


def places_taken(conn: sqlite3.Connection | None) -> dict[str, bool]:
    """The publications that took a planned post's place, and whether the owner chose that post's time."""
    return {row["publication_id"]: bool(row["owner_time"]) for row in _rows(conn, "publication_id IS NOT NULL")}


def in_the_making(home: Path, campaign_id: str, start: datetime, end: datetime) -> bool:
    """Whether the team is making a post that goes live between two times and has no draft yet."""
    try:
        directory, config = pub._campaign(home, campaign_id)
        if config.get("lifecycle_state", "resumed") != "resumed" or for_campaign(home, config) is None:
            return False
        with connect_campaign_data(directory) as conn:
            return bool(_rows(conn, f"{_OPEN} AND task_id IS NOT NULL AND go_live_at >= ? AND go_live_at < ?",
                              start.isoformat(), end.isoformat()))
    except (ValueError, OSError, sqlite3.Error):
        return False


def _due(conn: sqlite3.Connection | None, now: datetime, zone: ZoneInfo, rounds: Rounds | None) -> list[sqlite3.Row]:
    """The planned posts to plan in one go: once one is due, with the others whose planning falls on the same day.
    The owner can change their approval times after a post was planned, so an earlier start than its own counts."""
    midnight = datetime.combine(now.astimezone(zone).date() + timedelta(days=1), time(), tzinfo=zone).astimezone(UTC)
    starts = [(min(datetime.fromisoformat(row["plan_at"]), _start(datetime.fromisoformat(row["go_live_at"]), rounds)), row)
              for row in _rows(conn, f"{_OPEN} AND task_id IS NULL AND go_live_at > ?", now.isoformat())]
    return [row for at, row in starts if at < midnight] if any(at <= now for at, _ in starts) else []


def _card(rows: list[sqlite3.Row], zone: ZoneInfo, now: datetime, rounds: Rounds | None) -> tuple[str, str]:
    days = {datetime.fromisoformat(row["go_live_at"]).astimezone(zone).date() for row in rows}
    title = (f"Plan the posts for {min(days):%A, %B} {min(days).day}" if len(days) == 1
             else f"Plan the next {len(rows)} posts")
    listed = "\n".join(
        f"- {row['id']}: {_local(row['go_live_at'], zone)}, {row['platform']} {row['kind']}"
        + (f", account {_account_id(row)}" if row["account"] else "")
        + (f", deliverable {row['deliverable']}" if row["deliverable"] else "")
        + (f", topic: {row['topic']}" if row["topic"] else "") + (f" ({row['note']})" if row["note"] else "")
        for row in rows)
    ready = min(rounds.of(datetime.fromisoformat(row["go_live_at"])) for row in rows) if rounds else now
    deadline = (f"The owner approves these posts together at {_local(ready.isoformat(), zone)}. Every draft has to be "
                "saved in OMA before that, so start all of them now, side by side, and give that time as the deadline on "
                "each content task.\n\n") if ready > now else ""
    return title, (
        f"These planned posts go live soon and have no content yet:\n\n{listed}\n\n{deadline}"
        f"Load `{SKILL}` with `skill_view` and follow its steps for a planning card: read `planned-posts` first (a post "
        "may have moved or been removed since), choose each post's topic from the campaign's plan and current "
        "material, save it on the planned post, and queue its content now for the writer, with the planned post's id "
        "and exact go-live time on the task. The writer saves it with `publications save --planned <id>`.")


def queue_due_planning(board_conn: sqlite3.Connection) -> str | None:
    """On a campaign's board, queue the team lead's card for the planned posts that are due; returns its task ID.

    Nothing is queued while the campaign is paused, or in Control mode, where the board runs no such card."""
    team = board_team(board_conn)
    if team is None or team.record.get("mode") == "control" or board_work_paused(board_conn):
        return None
    home, campaign_id = get_default_hermes_root().resolve(), team.record["id"]
    directory, zone, now = home / "oma" / "campaigns" / campaign_id, _zone(home), _now()
    rounds = for_campaign(home, team.record)
    with connect_campaign_data(directory) as conn:
        if not _due(conn, now, zone, rounds):
            return None
    # The campaign lock comes before the board lock, as for every writer of both.
    with connect_campaign_data(directory, write=True) as conn:
        rows = _due(conn, now, zone, rounds)
        if not rows:
            return None
        title, body = _card(rows, zone, now, rounds)
        # The key makes a retry after a crash between the two commits reuse the card.
        task_id = kanban_db.create_task(
            board_conn, title=title, body=body, assignee=team.orchestrator, created_by=AUTHOR, board=team.board,
            user_summary="Choose the topics of the next posts and start their content.", workspace_kind="scratch",
            idempotency_key=f"{AUTHOR}:{campaign_id}:{_revision(rows)}")
        conn.executemany("UPDATE planned_posts SET task_id = ? WHERE id = ?", [(task_id, row["id"]) for row in rows])
        return task_id


def add_commands(commands) -> None:
    """The team lead's commands for the campaign's planned posts."""
    listed = commands.add_parser("planned-posts", help="Team lead: the posts planned for the next days, the ones missed "
                                 "or removed, and the window you can plan in")
    add = commands.add_parser("planned-posts-add", help=f"Team lead: plan posts of the next {WINDOW_DAYS} days from a "
                              "JSON array on stdin ([{\"go_live_at\": ..., \"platform\": ...}])")
    add.add_argument("--revision", required=True, help="revision from planned-posts")
    update = commands.add_parser("planned-posts-update", help="Team lead: change a planned post from a JSON object on "
                                 "stdin; moving it moves its planning time too")
    remove = commands.add_parser("planned-posts-remove", help="Team lead: take a planned post off the calendar and "
                                 "cancel its planning")
    remove.add_argument("--reason", required=True, help="Why, in one line")
    for changing in (update, remove):
        changing.add_argument("planned_id", help="id from planned-posts")
        changing.add_argument("--version", type=int, required=True, help="Its version from planned-posts")
    for command in (listed, add, update, remove):
        command.add_argument("--campaign", help="The campaign, when the default agent runs this")


def _stdin_json() -> object:
    payload = sys.stdin.read(_MAX_INPUT + 1)
    if len(payload) > _MAX_INPUT:
        raise ValueError("The planned posts are too large.")
    try:
        return json.loads(payload)
    except (ValueError, RecursionError):
        raise ValueError("Supply the planned posts as JSON on stdin.") from None


def run_command(home: Path, campaign_id: str, args: argparse.Namespace) -> dict:
    return {
        "planned-posts": lambda: list_planned(home, campaign_id),
        "planned-posts-add": lambda: add_planned(home, campaign_id, args.revision, _stdin_json()),
        "planned-posts-update": lambda: update_planned(home, campaign_id, args.planned_id, args.version, _stdin_json()),
        "planned-posts-remove": lambda: remove_planned(home, campaign_id, args.planned_id, args.version, args.reason),
    }[args.command]()
