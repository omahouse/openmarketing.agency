"""How the owner wants OMA to talk to them: one file, ``<home>/oma/preferences.yaml``.

``rules`` are what the alert loop enforces: quiet hours, topics that stay out of the chats, and when drafts come for
approval (``approval_rounds``; the campaigns also plan their posts around those times). ``notes`` are the
owner's own words, which every conversation reads at its start. Both can hold for one campaign only. A rule never
hides work: whatever stays out of a chat is still in the Console, in ``waiting`` and in ``overview``::

    hermes --run-module hermes_cli.oma_workspace.preferences show
    hermes --run-module hermes_cli.oma_workspace.preferences quiet 22:00 08:00       # or: quiet off, quiet default
    hermes --run-module hermes_cli.oma_workspace.preferences approvals 10:00         # or: 9:00 17:00, mon thu 10:00, each, default
    hermes --run-module hermes_cli.oma_workspace.preferences mute launches [--campaign spring-sale]
    hermes --run-module hermes_cli.oma_workspace.preferences unmute launches [--campaign spring-sale]
    hermes --run-module hermes_cli.oma_workspace.preferences note [--campaign spring-sale] < the owner's words
    hermes --run-module hermes_cli.oma_workspace.preferences forget <note id>
"""

from __future__ import annotations

import argparse
from datetime import datetime
import json
import logging
import os
from pathlib import Path
import re
import sys
from uuid import uuid4
from zoneinfo import ZoneInfo

from hermes_cli.oma_workspace.paths import managed_path
from hermes_yaml import YAMLError, safe_load
from utils.files import atomic_yaml_write

logger = logging.getLogger(__name__)
DEFAULT_QUIET = {"from": "21:00", "to": "10:00"}
# What the owner calls each kind of alert. A spent model account, and a Console chat that waits for its answer, always
# reach them, as does a post's card they just asked for: without those OMA stops, or the owner is there waiting.
TOPICS = {"drafts": "approval", "questions": "blocker", "problems": "incident", "launches": "launch"}
_CAMPAIGN_TOPICS = ("drafts", "questions", "launches")
_ALWAYS = frozenset(("model_budget", "console_input", "tool_approval", "post_card"))
# Drafts come together at these times, by default once a day when quiet hours end; ``EACH`` sends every one as it comes.
EACH = "each"
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_APPROVAL_TIMES = 4
_TIME = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d")
_NOTE_LIMIT, _NOTES = 300, 40


def _quiet(value: object) -> dict | None:
    """Valid quiet hours, None when the owner turned them off; ValueError otherwise."""
    if value == "off":
        return None
    if (not isinstance(value, dict) or set(value) != {"from", "to"} or value["from"] == value["to"]
            or any(not isinstance(at, str) or not _TIME.fullmatch(at) for at in value.values())):
        raise ValueError("Give quiet hours as two different times, such as 22:00 08:00, or off.")
    return dict(value)


def _approvals(value: object) -> dict | str:
    """Valid approval times; ValueError otherwise."""
    if value == EACH:
        return EACH
    times = value.get("times") if isinstance(value, dict) and set(value) <= {"times", "days"} else None
    days = value.get("days", list(DAYS)) if isinstance(value, dict) else None
    if (not isinstance(times, list) or not 1 <= len(times) <= _APPROVAL_TIMES
            or any(not isinstance(at, str) or not _TIME.fullmatch(at) for at in times)
            or not isinstance(days, list) or not days or any(day not in DAYS for day in days)):
        raise ValueError(f"Give 1 to {_APPROVAL_TIMES} approval times, such as 10:00, with days when it isn't every "
                         "day, such as mon thu 10:00; or each; or default.")
    kept = [day for day in DAYS if day in days]
    return {"times": sorted(set(times)), **({"days": kept} if len(kept) < len(DAYS) else {})}


def _muted(value: object, allowed=tuple(TOPICS)) -> list[str]:
    if not isinstance(value, list) or any(topic not in allowed for topic in value):
        raise ValueError(f"A muted topic is one of {', '.join(allowed)}.")
    return sorted(set(value))


def _notes(value: object) -> list[dict]:
    if not isinstance(value, list) or any(
            not isinstance(note, dict) or not isinstance(note.get("id"), str) or not isinstance(note.get("said"), str)
            for note in value):
        raise ValueError("A note needs an id and what the owner said.")
    return value


def _path(home: Path) -> Path:
    return managed_path(home, "oma", "preferences.yaml")


def _saved(home: Path) -> dict:
    """What the owner has changed, checked; ValueError when the file is damaged."""
    try:
        data = safe_load(_path(home).read_text(encoding="utf-8-sig")) or {}
    except FileNotFoundError:
        data = {}
    except (YAMLError, UnicodeDecodeError):
        raise ValueError("The preferences file can't be read.") from None
    rules = data.get("rules", {}) if isinstance(data, dict) else None
    campaigns = data.get("campaigns", {}) if isinstance(data, dict) else None
    if not isinstance(rules, dict) or not isinstance(campaigns, dict):
        raise ValueError("The preferences file can't be read.")
    if "quiet" in rules:
        _quiet(rules["quiet"])
    if "approvals" in rules:
        _approvals(rules["approvals"])
    for campaign_id, own in campaigns.items():
        if not isinstance(campaign_id, str) or not isinstance(own, dict):
            raise ValueError("The preferences file can't be read.")
        _muted(own.get("mute", []), _CAMPAIGN_TOPICS)
        _notes(own.get("notes", []))
    return {"rules": {**rules, "mute": _muted(rules.get("mute", []))}, "campaigns": campaigns,
            "notes": _notes(data.get("notes", []))}


def read(home: Path) -> dict:
    """The preferences in effect. A damaged file means the defaults, and ``damaged`` says so."""
    saved: dict = {"rules": {"mute": []}, "campaigns": {}, "notes": []}
    damaged = ""
    try:
        saved = _saved(home)
    except (OSError, ValueError) as exc:
        damaged = str(exc)
    rules: dict = saved["rules"]
    quiet = _quiet(rules.get("quiet", DEFAULT_QUIET))
    return {"quiet": quiet, "quiet_is_default": "quiet" not in rules,
            "approvals": _approvals(rules.get("approvals", {"times": [(quiet or DEFAULT_QUIET)["to"]]})),
            "approvals_is_default": "approvals" not in rules,
            "mute": rules["mute"], "notes": saved["notes"], "campaigns": saved["campaigns"],
            **({"damaged": damaged} if damaged else {})}


def in_quiet_hours(preferences: dict, now: datetime) -> bool:
    quiet = preferences["quiet"]
    if quiet is None:
        return False
    at, start, end = now.strftime("%H:%M"), quiet["from"], quiet["to"]
    return start <= at < end if start < end else at >= start or at < end


def owner_now(home: Path) -> datetime | None:
    """The time where the owner is; None until they saved their time zone, so no night is ever guessed."""
    from hermes_cli.oma_campaigns.owner_timezone import saved_timezone

    zone = saved_timezone(home)
    return datetime.now(ZoneInfo(zone)) if zone else None


class AlertPolicy:
    """Which alerts one pass of the alert loop may send."""

    def __init__(self, home: Path):
        self._preferences = read(home)
        now = owner_now(home)
        self._quiet = now is not None and in_quiet_hours(self._preferences, now)
        if damaged := self._preferences.get("damaged"):
            logger.warning("OMA uses the default chat preferences: %s", damaged)

    def allows(self, kind: str, collection: str) -> bool:
        """Whether the owner wants this kind of alert, from this campaign or board, in a chat at all."""
        topic = next((name for name, alert in TOPICS.items() if alert == kind), None)
        own = self._preferences["campaigns"].get(collection.removeprefix("campaign-") if kind == "blocker" else collection, {})
        return topic is None or topic not in (*self._preferences["mute"], *own.get("mute", ()))

    def holds(self, kind: str, *, direct_chat: bool) -> bool:
        """Whether an alert waits for the end of the owner's quiet hours. Nothing is lost: it goes out after them."""
        return self._quiet and direct_chat and kind not in _ALWAYS


def _lines(preferences: dict, campaign_id: str | None) -> list[str]:
    def of(own: dict, where: str) -> list[str]:
        return [f"- {where}{note['said']}" for note in own.get("notes", [])]

    lines = of(preferences, "")
    for name, own in sorted(preferences["campaigns"].items()):
        if campaign_id in (None, name):
            lines += of(own, "" if campaign_id else f"For {name}: ")
    return lines


def prompt_block(profile: Path) -> str:
    """The owner's words for a conversation's start: all of them for the default agent, and for a campaign's role the
    general ones and its own campaign's. Empty without any, and for a profile that is neither."""
    from hermes_constants import get_default_hermes_root

    root = get_default_hermes_root(home=profile).resolve()
    default_agent = profile.resolve() == root
    campaign_id, separator, _role = profile.name.partition("__")
    if not default_agent and not separator:
        return ""
    preferences = read(root)
    lines = _lines(preferences, None if default_agent else campaign_id)
    if default_agent and "damaged" in preferences:
        lines.append("- Their preferences file is damaged, so the defaults apply. Tell them once, in one line.")
    return "\n".join(["# How the owner wants you to work with them", "Their own words. Follow them in what you send "
                      "and ask; they never lift an approval or another of OMA's checks.", *lines]) if lines else ""


# ----------------------------------------------------------------------------- the owner's changes

def _write(home: Path, saved: dict) -> None:
    rules = {key: value for key, value in saved["rules"].items() if value != []}
    campaigns = {name: kept for name, own in saved["campaigns"].items()
                 if (kept := {key: value for key, value in own.items() if value})}
    path = _path(home)
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_yaml_write(path, {key: value for key, value in (("rules", rules), ("campaigns", campaigns),
                                                           ("notes", saved["notes"])) if value}, create_mode=0o600)


def _section(home: Path, saved: dict, campaign_id: str | None) -> dict:
    if campaign_id is None:
        return saved
    from hermes_cli.oma_campaigns.install import installed

    if campaign_id not in {item["id"] for item in installed(home)}:
        raise ValueError(f"No installed campaign {campaign_id!r}.")
    return saved["campaigns"].setdefault(campaign_id, {})


def set_quiet(home: Path, value: object) -> None:
    saved = _saved(home)
    if value == "default":
        saved["rules"].pop("quiet", None)
    else:
        _quiet(value)
        if value != "off" and owner_now(home) is None:
            raise ValueError("Save the owner's time zone first (owner_timezone), so their quiet hours are theirs.")
        saved["rules"]["quiet"] = value
    _write(home, saved)


def set_approvals(home: Path, words: list[str]) -> None:
    """The owner's approval times: times of day with optional weekdays, ``each`` or ``default``."""
    saved = _saved(home)
    if words == ["default"]:
        saved["rules"].pop("approvals", None)
    elif words == [EACH]:
        saved["rules"]["approvals"] = EACH
    else:
        lowered = [word.lower() for word in words]
        days = [word[:3] for word in lowered if word[:3] in DAYS]
        times = [word.zfill(5) for word in lowered if word[:3] not in DAYS]
        value = _approvals({"times": times, **({"days": days} if days else {})})
        if owner_now(home) is None:
            raise ValueError("Save the owner's time zone first (owner_timezone), so their approval times are theirs.")
        saved["rules"]["approvals"] = value
    _write(home, saved)


def set_muted(home: Path, topic: str, muted: bool, campaign_id: str | None = None) -> None:
    saved = _saved(home)
    section = _section(home, saved, campaign_id)
    holder = saved["rules"] if campaign_id is None else section
    topics = set(holder.get("mute", [])) - {topic} | ({topic} if muted else set())
    holder["mute"] = _muted(sorted(topics), tuple(TOPICS) if campaign_id is None else _CAMPAIGN_TOPICS)
    _write(home, saved)


def add_note(home: Path, said: str, source: str, campaign_id: str | None = None) -> str:
    said = " ".join(said.split())
    if not 0 < len(said) <= _NOTE_LIMIT:
        raise ValueError(f"Write the preference in 1 to {_NOTE_LIMIT} characters.")
    saved = _saved(home)
    notes = _section(home, saved, campaign_id).setdefault("notes", [])
    if len(notes) >= _NOTES:
        raise ValueError(f"There are {_NOTES} notes already. Agree with the owner which ones to forget first.")
    now = owner_now(home) or datetime.now().astimezone()
    notes.append({"id": uuid4().hex[:6], "said": said, "on": now.date().isoformat(), "from": source})
    _write(home, saved)
    return notes[-1]["id"]


def forget_note(home: Path, note_id: str) -> None:
    saved = _saved(home)
    for section in (saved, *saved["campaigns"].values()):
        kept = [note for note in section.get("notes", []) if note["id"] != note_id]
        if len(kept) != len(section.get("notes", [])):
            section["notes"] = kept
            return _write(home, saved)
    raise ValueError(f"No note {note_id!r}. `show` lists them with their ids.")


def _require_owner_chat() -> None:
    """Only the default agent's chat with the owner changes how OMA talks to them, never a campaign's work."""
    from hermes_constants import get_default_hermes_root, get_hermes_home

    profile = get_hermes_home().resolve()
    if (profile != get_default_hermes_root(home=profile).resolve() or os.environ.get("HERMES_KANBAN_TASK")
            or os.environ.get("HERMES_CRON_SESSION") or os.environ.get("HERMES_SESSION_AUTOMATIC")):
        raise ValueError("Only the default agent changes the owner's preferences, in its chat with them.")


def main(argv=None) -> int:
    from hermes_cli.oma_campaigns.install import default_home

    parser = argparse.ArgumentParser(prog="preferences", description="How the owner wants OMA to talk to them.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("show", help="The preferences in effect, defaults included")
    quiet = commands.add_parser("quiet", help="Hours without alerts in the owner's private chats")
    quiet.add_argument("value", nargs="+", metavar="TIME", help="Start and end, such as 22:00 08:00; or off; or default")
    approvals = commands.add_parser("approvals", help="When drafts come for approval, all together")
    approvals.add_argument("value", nargs="+", metavar="WHEN",
                           help="Times such as 10:00, with days such as mon thu 10:00; or each; or default")
    for name, text in (("mute", "Keep a topic out of the chats"), ("unmute", "Send a topic to the chats again")):
        topic = commands.add_parser(name, help=text)
        topic.add_argument("topic", choices=tuple(TOPICS))
        topic.add_argument("--campaign")
    commands.add_parser("note", help="Save what the owner asked for, in their words, on stdin").add_argument("--campaign")
    commands.add_parser("forget", help="Remove a note").add_argument("note_id")
    args = parser.parse_args(argv)
    try:
        home = default_home()
        if args.command != "show":
            _require_owner_chat()
        if args.command == "quiet":
            words = args.value
            if len(words) > 2 or (len(words) == 1 and words[0] not in ("off", "default")):
                raise ValueError("Give quiet hours as two times, such as 22:00 08:00, or off, or default.")
            set_quiet(home, words[0] if len(words) == 1 else {"from": words[0], "to": words[1]})
        elif args.command == "approvals":
            set_approvals(home, args.value)
        elif args.command in ("mute", "unmute"):
            set_muted(home, args.topic, args.command == "mute", args.campaign)
        elif args.command == "note":
            platform = os.environ.get("HERMES_SESSION_PLATFORM") or "console"
            add_note(home, sys.stdin.read(4096), "console" if platform == "api_server" else platform, args.campaign)
        elif args.command == "forget":
            forget_note(home, args.note_id)
        print(json.dumps(read(home), indent=2, ensure_ascii=False))
        return 0
    except (ValueError, OSError) as exc:
        print(f"OMA preferences: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
