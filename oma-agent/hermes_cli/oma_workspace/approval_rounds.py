"""When the owner is asked to approve: in rounds, by default once a day, instead of one alert per draft.

A round is one of the owner's approval times (``preferences approvals``). Everything that goes live until the round
after it is made before it, so one message holds all of it. No planned post goes live within ``GAP`` after its round,
and the message waits up to ``WAIT`` for a draft still being made, so the owner always has at least an hour.

Replies, launches and the launch film don't wait for a round, nor does a post that can't: one nobody planned (the owner
asked for it, or it is urgent) that goes live before the next round. ``<home>/oma/approval-rounds.json`` keeps, for each
chat, the last round it had, the drafts it was told about, and the ones its person asked to see one by one.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
import json
from pathlib import Path
import sqlite3
import threading
from zoneinfo import ZoneInfo

from hermes_cli.oma_workspace.paths import managed_path
from hermes_cli.oma_workspace.preferences import DAYS, EACH, read as read_preferences
from utils import atomic_json_write

GAP = timedelta(hours=2)
WAIT = timedelta(hours=1)
# How long before its round a post's content is started: with daily rounds, right after the round before it. Longer when
# one round covers several days.
PREPARE = timedelta(days=1)
_MOST_DAYS_TO_PREPARE = 3
# A round this close is too late for a post that has no content yet.
_SHORTEST = timedelta(hours=3)
_MOVE_DAYS = 14
# Characters of drafts in one message, within what the platform shows with buttons. Approving all covers only what the
# message shows; the rest stays in Approvals and comes with the next round.
_ROOM = {"discord": 1500, "whatsapp_cloud": 750}
_ROOM_ELSEWHERE = 3300
_LOCK = threading.Lock()


@dataclass(frozen=True)
class Rounds:
    times: tuple[time, ...]
    days: frozenset[int]  # weekdays, Monday is 0
    zone: ZoneInfo

    def _near(self, at: datetime) -> list[datetime]:
        today = at.astimezone(self.zone).date()
        days = (today + timedelta(days=offset) for offset in range(-8, 9))
        return sorted(datetime.combine(day, clock, tzinfo=self.zone).astimezone(UTC)
                      for day in days if day.weekday() in self.days for clock in self.times)

    def last(self, at: datetime) -> datetime:
        return max(entry for entry in self._near(at) if entry <= at)

    def next(self, at: datetime) -> datetime:
        return min(entry for entry in self._near(at) if entry > at)

    def of(self, go_live: datetime) -> datetime:
        """The round that approves a post going live at *go_live*."""
        return self.last(go_live - GAP)

    def start(self, go_live: datetime) -> datetime:
        """When the content of a post going live at *go_live* is started, so its round has it."""
        due = self.of(go_live)
        covers = (self.next(due) - due) / timedelta(days=1)
        return due - PREPARE * max(1, min(_MOST_DAYS_TO_PREPARE, round(covers)))

    def earliest(self, now: datetime) -> datetime:
        """The first time a post that isn't made yet can go live and still be in a round."""
        return self.next(now + _SHORTEST) + GAP


def rounds(home: Path) -> Rounds | None:
    """The owner's approval times; None when they want each draft as it comes."""
    from hermes_cli.oma_campaigns.owner_timezone import saved_timezone

    wanted = read_preferences(home)["approvals"]
    if wanted == EACH:
        return None
    return Rounds(tuple(time.fromisoformat(at) for at in wanted["times"]),
                  frozenset(DAYS.index(day) for day in wanted.get("days", DAYS)), ZoneInfo(saved_timezone(home) or "UTC"))


def for_campaign(home: Path, config: dict) -> Rounds | None:
    """The rounds a campaign's posts are planned around; None in Yolo, where no post waits for the owner."""
    return None if config.get("mode") == "yolo" else rounds(home)


def _now() -> datetime:
    from hermes_cli.oma_campaigns import publications

    return datetime.fromisoformat(publications._now())


# ----------------------------------------------------------------------------- the drafts

def _pending(home: Path, campaign_id: str) -> dict[str, dict]:
    """The campaign's drafts that wait for the owner, with whether the team lead planned each and who chose its time."""
    from hermes_cli.oma_campaigns.planned_posts import places_taken
    from hermes_cli.oma_campaigns.publications import _campaign, _SELECT, _view
    from hermes_cli.oma_campaigns.storage import connect_campaign_data

    directory, config = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(_SELECT + " WHERE p.status = 'pending_approval'").fetchall() if conn else []
        taken = places_taken(conn)
    return {row["id"]: {**_view(row), "campaign_name": config.get("name", campaign_id), "planned": row["id"] in taken,
                        "owner_time": taken.get(row["id"], False)} for row in rows}


def _at(draft: dict) -> datetime | None:
    return datetime.fromisoformat(draft["scheduled_at"]) if draft.get("scheduled_at") else None


def _cannot_wait(draft: dict, following: datetime) -> bool:
    if draft["kind"] in ("reply", "product-launch") or draft.get("launch_film"):
        return True
    at = _at(draft)
    return (draft["kind"] == "post" and at is not None and at < following + WAIT
            and (not draft["planned"] or draft["owner_time"]))


def split(home: Path, items: list, now: datetime | None = None) -> tuple[list, list]:
    """The approval *items* that go to the owner at once, and those that wait for a round."""
    plan = rounds(home)
    if plan is None:
        return items, []
    following = plan.next(now or _now())
    drafts: dict[str, dict] = {}
    at_once, waiting = [], []
    for item in items:
        campaign_id, publication_id, _revision = item.key
        if campaign_id not in drafts:
            drafts[campaign_id] = _pending(home, campaign_id)
        draft = drafts[campaign_id].get(publication_id)
        (at_once if draft is None or _cannot_wait(draft, following) else waiting).append(item)
    return at_once, waiting


def _still_made(home: Path, plan: Rounds, due: datetime) -> bool:
    """Whether a planned post of this round is being made and has no draft yet."""
    from hermes_cli.oma_campaigns.install import installed
    from hermes_cli.oma_campaigns.planned_posts import in_the_making

    end = plan.next(due) + GAP
    return any(in_the_making(home, item["id"], due + GAP, end) for item in installed(home))


def _day_is_free(home: Path, campaign_id: str, draft: dict, day: date, zone: ZoneInfo) -> bool:
    """Whether nothing else goes out on this post's platform and account that day."""
    from hermes_cli.oma_campaigns.planned_posts import calendar_planned
    from hermes_cli.oma_campaigns.publications import calendar_publications

    start = datetime.combine(day, time(), tzinfo=zone).astimezone(UTC)
    found = calendar_publications(home, start.isoformat(), (start + timedelta(days=1)).isoformat(),
                                  campaign_id=campaign_id)["publications"]
    planned = calendar_planned(home, start.isoformat(), (start + timedelta(days=1)).isoformat(), [campaign_id])
    account = (draft.get("account") or {}).get("id")
    return not any(other["platform"] == draft["platform"] and other["id"] != draft["id"]
                   and (other.get("account") or {}).get("id") in (None, account) for other in [*found, *planned])


def move_late(home: Path, campaign_id: str, draft: dict, zone: ZoneInfo, now: datetime) -> dict | None:
    """Give a post whose time went by the same clock time on its account's next free day. None when it has none."""
    from hermes_cli.oma_campaigns.publications import change_publication_schedule

    at = _at(draft)
    if at is None:
        return None
    local, today = at.astimezone(zone), now.astimezone(zone).date()
    for offset in range(_MOVE_DAYS):
        day = today + timedelta(days=offset)
        moved = datetime.combine(day, local.time(), tzinfo=zone).astimezone(UTC)
        if moved >= now + WAIT and _day_is_free(home, campaign_id, draft, day, zone):
            return change_publication_schedule(home, campaign_id, draft["id"], draft["revision"],
                                               draft["schedule_version"], draft["status"], moved.isoformat())
    return None


def _is_late(draft: dict, limit: datetime) -> bool:
    at = _at(draft)
    return draft["kind"] == "post" and draft.get("delivery") != "person" and at is not None and at < limit


# ----------------------------------------------------------------------------- what each chat had

def _load(home: Path) -> dict:
    try:
        data = json.loads(managed_path(home, "oma", "approval-rounds.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}
    return {chat: row for chat, row in data.items() if isinstance(row, dict)} if isinstance(data, dict) else {}


def _change(home: Path, chat: str, **values: object) -> None:
    with _LOCK:
        data = _load(home)
        data[chat] = {**data.get(chat, {}), **values}
        atomic_json_write(managed_path(home, "oma", "approval-rounds.json"), data, mode=0o600)


def _ref(key: Iterable) -> str:
    return "/".join(str(part) for part in list(key)[:3])


def told(home: Path, chat: str) -> set[str]:
    return set(_load(home).get(chat, {}).get("told", []))


def is_told(item, known: set[str]) -> bool:
    return _ref(item.key) in known


@dataclass(frozen=True)
class Message:
    """One round for one chat: the alert's key (each draft as campaign, id, revision, release time version) and text."""
    key: tuple
    text: str
    refs: tuple[str, ...]


def due(home: Path, chat: str, *, quiet: bool, now: datetime | None = None) -> datetime | None:
    """The round this chat is owed now, or None. A chat's first round is the next one, never a past one."""
    plan, now = rounds(home), now or _now()
    if plan is None:
        return None
    last, had = plan.last(now), _load(home).get(chat, {}).get("round")
    if had is None:
        _change(home, chat, round=last.isoformat())
        return None
    # After a while offline the round still comes, but not in the middle of the night.
    if last <= datetime.fromisoformat(had) or (quiet and now - last >= WAIT):
        return None
    return None if now - last < WAIT and _still_made(home, plan, last) else last


def compose(home: Path, chat: str, round_at: datetime, items: list, now: datetime | None = None) -> Message | None:
    """The round's message about the approval *items*; None when the chat already knows all of them."""
    from hermes_cli.oma_campaigns.publications import PublicationError

    plan, now = rounds(home), now or _now()
    known = told(home, chat)
    if plan is None or all(is_told(item, known) for item in items):
        return None
    campaigns: dict[str, dict[str, dict]] = {}
    entries = []
    for item in items:
        campaign_id, publication_id, revision = item.key
        if campaign_id not in campaigns:
            campaigns[campaign_id] = _pending(home, campaign_id)
        draft = campaigns[campaign_id].get(publication_id)
        if draft is None or draft["revision"] != revision:
            continue
        # A time the owner chose stays until it has passed.
        if _is_late(draft, now if draft["owner_time"] else now + WAIT):
            try:
                draft = {**draft, **(move_late(home, campaign_id, draft, plan.zone, now) or {})}
            except PublicationError:
                continue  # it changed meanwhile; the next round has it
        entries.append((campaign_id, draft))
    if not entries:
        return None
    entries.sort(key=lambda entry: (_ref((entry[0], entry[1]["id"], entry[1]["revision"])) in known,
                                    entry[1]["kind"] != "post", _at(entry[1]) or now))
    room, shown = _ROOM.get(chat.split(":", 1)[0], _ROOM_ELSEWHERE), []
    lines = [f"📝 {len(entries)} thing{'s' if len(entries) != 1 else ''} for your OK"]
    for entry in entries:
        line = f"{len(shown) + 1}. {_line(entry[1], plan.zone)}"
        if shown and sum(map(len, lines)) + len(line) > room:
            break
        lines.append(line)
        shown.append(entry)
    if len(entries) > len(shown):
        lines.append(f"{len(entries) - len(shown)} more wait in Approvals.")
    key = ("approvals", chat, round_at.isoformat(),
           *((campaign_id, draft["id"], draft["revision"], draft["schedule_version"]) for campaign_id, draft in shown))
    # Those told before that didn't fit this time stay told, so they are not news again tomorrow.
    refs = {_ref((campaign_id, draft["id"], draft["revision"])) for campaign_id, draft in shown}
    return Message(key, "\n\n".join(lines), tuple(refs | {_ref(item.key) for item in items if is_told(item, known)}))


_KINDS = {"directory-listing": "listing", "pull-request": "website change", "profile-update": "profile change"}


def _line(draft: dict, zone: ZoneInfo) -> str:
    from hermes_cli.oma_campaigns.website_changes import owner_title
    from hermes_cli.oma_workspace.attention import _chat_text

    platform = _chat_text(draft.get("platform"), 64).replace("_", " ").replace("-", " ").title()
    at = _at(draft)
    when = f"{at.astimezone(zone):%a %H:%M}" if draft["kind"] == "post" and at else ""
    content = draft.get("content") or {}
    words = _chat_text(owner_title(draft) or content.get("text"), 161)
    words = words[:160].rstrip() + "…" if len(words) > 160 else words
    terms = draft.get("directory_terms_url")
    head = " · ".join(filter(None, (" ".join(filter(None, (platform, _KINDS.get(draft["kind"], "")))), when,
                                    _chat_text(draft["campaign_name"], 60))))
    return "\n".join(filter(None, (head, words, f"Approving accepts the terms at {_chat_text(terms, 300)}" if terms else "")))


def close(home: Path, chat: str, round_at: datetime, message: Message | None = None) -> None:
    """This chat had its round, or there was nothing new to ask."""
    _change(home, chat, round=round_at.isoformat(), **({"told": sorted(message.refs)} if message else {}))


# ----------------------------------------------------------------------------- the owner's taps

def approve_all(home: Path, key: list, actor: str) -> str:
    """Approve the exact drafts one message showed. One that changed since is left waiting; one whose time went by
    while it waited goes out on its account's next free day."""
    from hermes_cli.oma_campaigns.publications import PublicationError, SCHEDULE_EXPIRED, approve_publication

    plan = rounds(home)
    zone = plan.zone if plan else ZoneInfo("UTC")
    approved, moved, left = 0, [], []
    for campaign_id, publication_id, revision, version in key[3:]:
        name = f"{campaign_id} {publication_id[:8]}"
        try:
            draft = _pending(home, campaign_id).get(publication_id)
            if draft is None:
                left.append(f"{name}: no longer waits for you")
                continue
            name = _line(draft, zone).split("\n")[0]
            try:
                approve_publication(home, campaign_id, publication_id, revision, actor, schedule_version=version,
                                    require_pending=True)
            except PublicationError as error:
                if error.code != SCHEDULE_EXPIRED:
                    raise
                later = move_late(home, campaign_id, draft, zone, _now())
                if later is None:
                    raise
                approve_publication(home, campaign_id, publication_id, revision, actor,
                                    schedule_version=later["schedule_version"], require_pending=True)
                moved.append(_line({**draft, **later}, zone).split("\n")[0])
            approved += 1
        except (PublicationError, ValueError, OSError, sqlite3.Error) as error:
            left.append(f"{name}: {error if isinstance(error, PublicationError) else 'OMA could not approve it'}")
    lines = [f"✅ {approved} approved by {actor}."] if approved else []
    if moved:
        lines.append("Their time had passed, so they go out later:\n" + "\n".join(f"• {line}" for line in moved))
    if left:
        lines.append("Still waiting for you:\n" + "\n".join(f"• {line}" for line in left))
    return "\n\n".join(lines)


def show_each(home: Path, key: list) -> None:
    """The person wants the drafts of this message one by one, each with its own button."""
    _change(home, key[1], each=sorted({*_load(home).get(key[1], {}).get("each", []), *map(_ref, key[3:])}))


def asked_for(home: Path, chat: str, items: list) -> list:
    wanted = set(_load(home).get(chat, {}).get("each", []))
    return [item for item in items if _ref(item.key) in wanted] if wanted else []
