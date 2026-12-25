"""How much of its play's pace a campaign has used: for each kind of work, the drafts that wait for the owner and the
ones approved lately.

A play paces a deliverable with ``pace``: the name of one of its ``limits`` that ends in ``_per_day``, ``_per_week``
or ``_per_month``, such as ``max_new_pages_per_week: 2``. Each draft names its deliverable (``deliverable`` in the
publication). Over a rolling window (the last 1, 7 or 30 days):

    used = drafts that wait for the owner + drafts approved in the window

and a new job of that kind starts only while ``used`` is below the limit. This paces what the owner is asked to
approve, not when posts go live: a post approved today for a date three weeks ahead takes its slot today.

- A publication is one item through all its revisions: a new revision, a reviewer's edit or a platform wait that sends
  it back for approval never takes a second slot.
- A draft the owner rejected, skipped or cancelled (it moved to ``stopped_publications``), a delivery they dropped, and
  a draft whose time passed while it waited take no slot. One put back counts again.
- A delivery OMA could not finish still counts: the owner approved it.
- Approvals OMA made itself (a campaign that approves its own posts) count like the owner's, so the pace holds in
  every mode.

``scripts/plays.py validate`` checks a play's ``pace`` keys by the same rules as :func:`play_paces`.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import re

from hermes_cli.oma_campaigns.skips import stop_kind, stored_skip
from hermes_cli.oma_campaigns.storage import connect_campaign_data

WINDOWS = {"day": timedelta(days=1), "week": timedelta(days=7), "month": timedelta(days=30)}
PACE_LIMIT = re.compile(r"[a-z][a-z0-9_]*_per_(day|week|month)")
# A play's cap on the drafts that wait for the owner at once, of every kind.
WAITING_LIMIT = "max_jobs_waiting_for_approval"
_LISTED = 20
_TITLE = 120
_WINDOW_WORDS = {1: "24 hours", 7: "7 days", 30: "30 days"}


@dataclass(frozen=True)
class Pace:
    """One play limit and the deliverables that count against it."""

    limit_key: str
    limit: int
    window: timedelta
    deliverables: tuple[str, ...]


@dataclass(frozen=True)
class Item:
    """One publication as the count sees it. ``state`` is ``waiting`` (for the owner), ``approved`` or ``stopped``;
    ``at`` is when it was saved, approved, or stopped (for an expired draft, when its time passed)."""

    id: str
    deliverable: str | None
    title: str
    state: str
    at: datetime | None
    how: str | None = None
    why: str | None = None


def play_paces(play: dict) -> list[Pace]:
    """The paces a play sets, one per limit its deliverables name; deliverables may share a limit. A ``pace`` that
    names no whole-number limit of that form is left out."""
    limits = play.get("limits") if isinstance(play.get("limits"), dict) else {}
    deliverables = play.get("deliverables") if isinstance(play.get("deliverables"), list) else []
    groups: dict[str, list[str]] = {}
    for item in deliverables:
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            continue
        key = item.get("pace")
        value = limits.get(key) if isinstance(key, str) else None
        if isinstance(key, str) and PACE_LIMIT.fullmatch(key) and type(value) is int and value >= 0:
            groups.setdefault(key, []).append(item["id"])
    return [Pace(key, limits[key], WINDOWS[PACE_LIMIT.fullmatch(key)[1]], tuple(ids)) for key, ids in groups.items()]


def drafted_deliverables(play: dict) -> list[str]:
    """The ids of the play's deliverables that go to the owner for approval: the ones a draft can name."""
    deliverables = play.get("deliverables") if isinstance(play.get("deliverables"), list) else []
    return [item["id"] for item in deliverables
            if isinstance(item, dict) and isinstance(item.get("id"), str) and item.get("approval") != "none"]


def _play(home: Path, config: dict) -> dict:
    from hermes_cli.oma_campaigns.monitoring import _play_file

    return _play_file(home, config)


def unnamed_deliverable(home: Path, config: dict, draft: dict) -> str | None:
    """What to fix when a draft doesn't name its deliverable in a campaign whose play paces its work, else None. The
    count goes by that name, so a draft without it would slip past the pace."""
    play = _play(home, config)
    if not play_paces(play):
        return None
    names = drafted_deliverables(play)
    if draft.get("deliverable") in names:
        return None
    listed = ", ".join(names[:-1]) + f" or {names[-1]}" if len(names) > 1 else "".join(names)
    return (f"Add deliverable: which of the play's deliverables this draft is ({listed}). OMA counts each draft "
            "against the play's pace by it.")


def _instant(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        at = datetime.fromisoformat(value)
    except ValueError:
        return None
    return (at if at.tzinfo else at.replace(tzinfo=UTC)).astimezone(UTC)


def _json(value: object) -> dict:
    try:
        parsed = json.loads(value) if isinstance(value, str) and value else {}
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _title(draft: dict) -> str:
    content = draft.get("content") if isinstance(draft.get("content"), dict) else {}
    text = " ".join(str(content.get("title") or content.get("text") or "").split())
    return text if len(text) <= _TITLE else text[:_TITLE - 1].rstrip() + "…"


def _deliverable(draft: dict) -> str | None:
    value = draft.get("deliverable")
    return value if isinstance(value, str) and value else None


def _expired_at(row, draft: dict, now: datetime) -> datetime | None:
    """When a draft that waits for the owner ran out of time, or None while it can still go as it is: a "you post"
    one at its post-by time, any other once its release time is past the grace Approvals gives. A pull request, a
    listing, a launch or the launch film has no release time to miss."""
    from hermes_cli.oma_campaigns.publications import _SCHEDULE_GRACE, has_release_time, person_delivery

    if row["status"] != "pending_approval":
        return None
    if person_delivery(draft):
        at = _instant(draft.get("post_by"))
        return at if at is not None and at < now else None
    if not has_release_time(draft):
        return None
    at = _instant(row["scheduled_at"] if "scheduled_at" in row.keys() else None)
    return at if at is not None and at < now - _SCHEDULE_GRACE else None


def _live_item(row, now: datetime) -> Item | None:
    draft = _json(row["draft"])
    base = {"id": row["id"], "deliverable": _deliverable(draft), "title": _title(draft)}
    status = row["status"]
    if status in ("draft", "pending_approval"):
        # A draft not yet in Approvals (a launch page still missing parts) reaches the owner once it is complete.
        if expired := _expired_at(row, draft, now):
            return Item(**base, state="stopped", at=expired, how="expired",
                        why="Its time passed while it waited for the owner.")
        return Item(**base, state="waiting", at=_instant(row["created_at"]))
    result = _json(row["result"])
    if status == "failed" and result.get("dropped_by"):
        return Item(**base, state="stopped", at=_instant(result.get("dropped_at")), how="dropped",
                    why=str(result.get("error") or "") or None)
    approved = _instant(row["approved_at"])
    return Item(**base, state="approved", at=approved) if approved else None


def _stopped_item(row) -> Item:
    draft, skip = _json(row["draft"]), stored_skip(row)
    return Item(id=row["id"], deliverable=_deliverable(draft), title=_title(draft), state="stopped",
                at=_instant(row["stopped_at"]), how=stop_kind(row["status"], row["reason"], skip),
                why=skip.words() if skip else row["reason"])


def campaign_items(directory: Path, now: datetime) -> list[Item]:
    """Every publication of the campaign, once each: the ones in it now and the ones the owner stopped (and did not
    put back)."""
    from hermes_cli.oma_campaigns.publications import _SELECT

    with connect_campaign_data(directory) as conn:
        if conn is None:
            return []
        live = conn.execute(_SELECT).fetchall()
        has_stopped = conn.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone()
        stopped = conn.execute("SELECT * FROM stopped_publications WHERE restored_at IS NULL ORDER BY seq DESC"
                               ).fetchall() if has_stopped else []
    items = {item.id: item for item in (_live_item(row, now) for row in live) if item is not None}
    in_campaign = {row["id"] for row in live}
    for row in stopped:  # newest first: a draft stopped, put back and stopped again is its newest stop
        if row["id"] not in in_campaign and row["id"] not in items:
            items[row["id"]] = _stopped_item(row)
    return list(items.values())


def _days(window: timedelta) -> str:
    return _WINDOW_WORDS.get(window.days, f"{window.days} days")


def _listed(item: Item) -> dict:
    return {"id": item.id, "title": item.title, "state": item.state, "at": item.at.isoformat() if item.at else None,
            **({"how": item.how} if item.how else {}), **({"why": item.why} if item.why else {})}


def count_pace(items: list[Item], pace: Pace, now: datetime) -> dict:
    """The quota of one pace at *now*: ``used`` (``pending`` + ``approved_in_window``), ``free`` slots, and
    ``next_free_at``: now while a slot is free; when every slot is used, the time enough approvals leave the window to
    free one; None when drafts waiting for the owner hold the slots, so only the owner's answer frees one."""
    since = now - pace.window
    mine = [item for item in items if item.deliverable in pace.deliverables]
    waiting = sorted((item for item in mine if item.state == "waiting"), key=lambda item: item.at or now)
    approved = sorted((item for item in mine if item.state == "approved" and item.at and item.at >= since),
                      key=lambda item: item.at)
    # An expired draft still sits in Approvals whenever its time passed, so it is listed until it leaves them.
    stopped = sorted((item for item in mine if item.state == "stopped"
                      and (item.how == "expired" or (item.at is not None and item.at >= since))),
                     key=lambda item: item.at or now, reverse=True)
    used = len(waiting) + len(approved)
    free = max(0, pace.limit - used)
    need = used - pace.limit + 1  # approvals that must leave the window before one slot is free
    if free:
        next_free = now
    elif 0 < need <= len(approved):
        next_free = approved[need - 1].at + pace.window
    else:
        next_free = None
    days = _days(pace.window)
    if pace.limit == 0:
        note = "This kind of work is off: its limit is 0."
    elif free:
        note = (f"{free} of {pace.limit} free: {len(waiting)} waiting for the owner, {len(approved)} approved in the "
                f"last {days}.")
    elif next_free:
        note = (f"No slot free: {len(waiting)} waiting for the owner, {len(approved)} approved in the last {days}. "
                f"The next slot frees at {next_free.isoformat(timespec='minutes')}.")
    else:
        note = (f"No slot free: {len(waiting)} waiting for the owner. A slot frees when the owner rejects or skips "
                f"one, or {days} after they approve it.")
    return {"deliverables": list(pace.deliverables), "limit_key": pace.limit_key, "limit": pace.limit,
            "window_days": pace.window.days, "used": used, "pending": len(waiting),
            "approved_in_window": len(approved), "free": free,
            "next_free_at": next_free.isoformat() if next_free else None, "note": note,
            "counted": [_listed(item) for item in [*waiting, *approved][:_LISTED]],
            "stopped": [_listed(item) for item in stopped[:_LISTED]]}


def campaign_quota(home: Path, campaign_id: str, *, deliverable: str | None = None,
                   now: datetime | None = None) -> dict:
    """Each pace of the campaign's play with its quota now (:func:`count_pace`), and ``can_start``: a slot is free
    and fewer drafts wait for the owner than the play's ``max_jobs_waiting_for_approval``, when it has one. With
    *deliverable*, only the pace it counts against."""
    from hermes_cli.oma_campaigns.kickoff import campaign_play
    from hermes_cli.oma_campaigns.publications import _campaign

    now = (now or datetime.now(UTC)).astimezone(UTC)
    directory, config = _campaign(home, campaign_id)
    play = _play(home, config)
    every_pace = paces = play_paces(play)
    if deliverable is not None:
        listed = play.get("deliverables") if isinstance(play.get("deliverables"), list) else []
        known = [item.get("id") for item in listed if isinstance(item, dict)]
        if deliverable not in known:
            raise ValueError(f"The campaign's play has no deliverable {deliverable!r}. "
                             f"Its deliverables: {', '.join(map(str, known)) or 'none'}.")
        paces = [pace for pace in paces if deliverable in pace.deliverables]
    items = campaign_items(directory, now)
    pending = sum(item.state == "waiting" for item in items)
    limits = play.get("limits") if isinstance(play.get("limits"), dict) else {}
    cap = limits.get(WAITING_LIMIT)
    cap = cap if type(cap) is int and cap >= 0 else None
    waiting = {"pending": pending, **({"limit_key": WAITING_LIMIT, "limit": cap, "free": max(0, cap - pending)}
                                      if cap is not None else {})}
    counted = [count_pace(items, pace, now) for pace in paces]
    for entry in counted:
        entry["can_start"] = entry["free"] > 0 and (cap is None or pending < cap)
        if entry["free"] and not entry["can_start"]:
            entry["note"] += (f" But {pending} drafts wait for the owner, the most the play allows at once: no job "
                              "starts until the owner answers one.")
    result = {"campaign_id": campaign_id, "play": campaign_play(home, config), "at": now.isoformat(),
              "waiting": waiting, "paces": counted}
    if not every_pace:
        result["note"] = "The campaign's play sets no pace, so OMA counts no quota for it."
        return result
    if deliverable is not None and not counted:
        result["note"] = f"The play sets no pace for {deliverable}."
    longest = max(pace.window for pace in every_pace)
    named = {name for pace in every_pace for name in pace.deliverables} | set(drafted_deliverables(play))
    # Saved before the play counted its drafts by deliverable: no pace counts them, so the team lead weighs them.
    unlabelled = [item for item in items if item.deliverable not in named and (
        item.state == "waiting" or (item.state == "approved" and item.at and item.at >= now - longest))]
    if unlabelled:
        result["unlabelled"] = [_listed(item) for item in unlabelled[:_LISTED]]
    return result
