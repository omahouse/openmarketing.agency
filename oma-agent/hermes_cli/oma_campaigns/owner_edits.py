"""The owner changes the brand or a campaign from their chat with the default agent.

``show`` reads what there is to change in one call and ``change`` saves it in one: checked against the record's schema,
written at once, answered with what changed. The agent needs no skill, no file edits and no card on a campaign's board
for it. A campaign's changed goals or plan go through the same history and flow as a plan its team lead saves.
"""

from __future__ import annotations

import argparse
from copy import deepcopy
from difflib import ndiff
import json
from pathlib import Path
import sys

from hermes_cli.config import atomic_config_replace
from hermes_cli.oma_workspace.paths import managed_path, relative_path
from utils import atomic_write_text

from .install import _campaign_config_path, _campaigns_dir, _install_lock, installed
from .learning import record_plan_change
from .owner_posts import owner_chat_actor
from .plan_flow_card import ask_for_flow
from .plan_review import MAX_ITEM, MAX_ITEMS
from .schema import validate_record
from .source import read_mapping

KNOWLEDGE = "knowledge"
_LISTS = ("goals", "plans")
_CAMPAIGN_FIELDS = ("name", "description", *_LISTS)
_ACTIONS = ("set", "replace", "add", "remove")
_MAX_KNOWLEDGE = 256 * 1024
_SHOWN = 6000  # characters of what is saved now, when a change doesn't fit it
_FORMAT = ('Supply JSON (as the last argument or on stdin) with any of "set": {"<field>": <new value, or null to remove>}, '
           '"replace": {"<exact old text>": "<new text>"}, "add": {"<list>": [...]} and '
           '"remove": {"<list>": ["<item, or words only it has>"]}.')


# ----------------------------------------------------------------------------- what the owner asked for

def _request(source: str) -> dict:
    try:
        request = json.loads(source)
    except (ValueError, RecursionError):
        raise ValueError(_FORMAT) from None
    if (not isinstance(request, dict) or not request or set(request) - set(_ACTIONS)
            or not all(isinstance(part, dict) and part for part in request.values())
            or not all(old and isinstance(new, str) for old, new in request.get("replace", {}).items())
            or not all(isinstance(items, list) and items for key in ("add", "remove")
                       for items in request.get(key, {}).values())):
        raise ValueError(_FORMAT)
    return request


def _at(record: dict, field: str, *, create: bool = False) -> tuple[dict, str]:
    """The mapping that holds a dotted *field*, and its last name."""
    *parents, name = field.split(".")
    for parent in parents:
        if create:
            record.setdefault(parent, {})
        record = record.get(parent, {})
        if not isinstance(record, dict):
            raise ValueError(f"{field} is not a field: {parent} is one value or a list. Set {parent} as a whole.")
    return record, name


def _applied(record: dict, request: dict, texts: tuple[str, ...]) -> dict:
    """*record* with the request's changes. ``replace`` looks in the fields named in *texts*."""
    after = deepcopy(record)
    for field, value in request.get("set", {}).items():
        holder, name = _at(after, field, create=value is not None)
        if value is None:
            holder.pop(name, None)
        else:
            holder[name] = value
    for old, new in request.get("replace", {}).items():
        found = False
        for field in texts:
            value = after.get(field)
            if isinstance(value, str) and old in value:
                after[field], found = value.replace(old, new), True
            elif isinstance(value, list) and any(isinstance(item, str) and old in item for item in value):
                after[field] = [item.replace(old, new) if isinstance(item, str) else item for item in value]
                found = True
        if not found:
            raise ValueError(f"Nothing says {old[:120]!r}. {_now({field: record.get(field) for field in texts})}")
    for field, items in request.get("remove", {}).items():
        holder, name = _at(after, field)
        for item in items:
            holder[name] = _without(holder.get(name), item, field)
    for field, items in request.get("add", {}).items():
        holder, name = _at(after, field, create=True)
        if not isinstance(saved := holder.get(name, []), list):
            raise ValueError(f"{field} is not a list. Use set.")
        holder[name] = [*saved, *items]
    return after


def _without(saved: object, item: object, field: str) -> list:
    if not isinstance(saved, list):
        raise ValueError(f"{field} is not a list. Use set with null.")
    matches = [index for index, value in enumerate(saved) if value == item]
    if not matches and isinstance(item, str) and item.strip():
        words = item.strip().casefold()
        matches = [index for index, value in enumerate(saved) if isinstance(value, str) and words in value.casefold()]
    if len(matches) != 1:
        raise ValueError(f"{len(matches)} items in {field} say {str(item)[:120]!r}. Name exactly one. {_now({field: saved})}")
    return [value for index, value in enumerate(saved) if index != matches[0]]


def _now(saved: dict) -> str:
    """What is saved, for an answer that a change doesn't fit: the next call can be right without reading first."""
    text = json.dumps(saved, ensure_ascii=False)
    return f"Saved now: {text}" if len(text) <= _SHOWN else "`show` gives what is saved now."


def _new_lines(before: str, after: str) -> list[str]:
    return [line[2:] for line in ndiff(before.splitlines(), after.splitlines()) if line.startswith("+ ")][:20]


def _changed(before: dict, after: dict) -> list[str]:
    return [field for field in (*before, *(field for field in after if field not in before))
            if before.get(field) != after.get(field)]


# ----------------------------------------------------------------------------- brand

def _brand(home: Path) -> tuple[Path, dict, Path | None]:
    """The brand's record with its knowledge as one text, and the file that text is in (None: in the record itself)."""
    path = managed_path(home, "oma", "brand", "config.yaml")
    try:
        record = read_mapping(path)
    except FileNotFoundError:
        raise ValueError("No brand is saved yet. Load oma-onboarding to set one up.") from None
    name = record.get("knowledge_base_file")
    if name is None and record.get("knowledge_base"):
        return path, {**record, KNOWLEDGE: record["knowledge_base"]}, None
    if not (parts := relative_path(name or "knowledge-base.md")):
        raise ValueError("The brand's knowledge_base_file is not a path in its folder.")
    knowledge = managed_path(path.parent, *parts)
    text = knowledge.read_text(encoding="utf-8-sig") if knowledge.is_file() else ""
    return path, {**record, KNOWLEDGE: text}, knowledge


def show_brand(home: Path) -> dict:
    return _brand(home)[1]


def change_brand(home: Path, request: dict) -> dict:
    path, before, knowledge = _brand(home)
    after = _applied(before, request, ("name", "description", KNOWLEDGE))
    if after.get("id") != before.get("id"):
        raise ValueError("The brand's id can't change.")
    if not (changed := _changed(before, after)):
        return {"saved": False, "note": "The brand already says this."}
    text = after.pop(KNOWLEDGE, "")
    if not isinstance(text, str) or len(text.encode()) > _MAX_KNOWLEDGE:
        raise ValueError("knowledge must be text of at most 256 KiB.")
    if knowledge is None:
        after["knowledge_base"] = text
    elif KNOWLEDGE in changed:
        after["knowledge_base_file"] = knowledge.relative_to(path.parent).as_posix()
    validate_record("brand", after, path)
    if _brand(home)[1] != before:
        raise ValueError("The brand changed at the same time. Run the change again.")
    if knowledge is not None and KNOWLEDGE in changed:
        atomic_write_text(knowledge, text, preserve_mode=True, create_mode=0o644)
    if {key: value for key, value in before.items() if key != KNOWLEDGE} != after:
        atomic_config_replace(path, after)
    return {"saved": True, "changed": changed, "now": {
        field: _new_lines(before[KNOWLEDGE], text) if field == KNOWLEDGE else after.get(field) for field in changed}}


# ----------------------------------------------------------------------------- campaign

def named_campaign(home: Path, wanted: str) -> str:
    """The installed campaign with this id, or with this name as the owner says it."""
    try:
        if _campaign_config_path(_campaigns_dir(home), wanted).is_file():
            return wanted
    except ValueError:
        pass  # Not an id; a name may have spaces and capitals.
    campaigns = installed(home)
    said = " ".join(wanted.split()).casefold()
    found = [item["id"] for item in campaigns if " ".join(str(item.get("name", "")).split()).casefold() == said]
    if len(found) != 1:
        names = ", ".join(f"{item['id']} ({item.get('name')})" for item in campaigns) or "none"
        raise ValueError(f"No campaign {wanted[:120]!r}. Installed: {names}.")
    return found[0]


def _campaign(home: Path, campaign_id: str) -> tuple[Path, dict]:
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    return path, read_mapping(path)


def show_campaign(home: Path, campaign_id: str) -> dict:
    record = _campaign(home, campaign_id)[1]
    return {"id": campaign_id, **{field: record.get(field, [] if field in _LISTS else "") for field in _CAMPAIGN_FIELDS},
            "mode": record.get("mode", "approve"), "lifecycle_state": record.get("lifecycle_state")}


def _check_campaign_fields(request: dict) -> None:
    for action, allowed in (("set", _CAMPAIGN_FIELDS), ("add", _LISTS), ("remove", _LISTS)):
        if other := sorted(set(request.get(action, {})) - set(allowed)):
            raise ValueError(f"{action} takes {', '.join(allowed)}, not {', '.join(other)}. The mode, start and stop, "
                             "posts and tools have their own commands (`mode`, `lifecycle`, `post`, `link-tools`).")


def _require_plan_written(home: Path, campaign_id: str, record: dict) -> None:
    """A draft of the onboarding plan is replaced by the plan its card writes, and a change made here would go with it."""
    if record.get("installation_state") == "installed":
        return
    from hermes_cli.oma_workspace.onboarding import unwritten_plan

    state = unwritten_plan(home, campaign_id)
    if state == "planning":
        raise ValueError("This campaign's plan is still being written and would replace the change. Pass the request on with "
                         "the oma-onboarding skill instead (`board steer`, or `board revise` before the user picked a "
                         "campaign), so that the plan follows it.")
    if state == "installing":
        raise ValueError("This campaign is being installed right now. Save the change again in a minute.")


def change_campaign(home: Path, campaign_id: str, request: dict, reason: str | None = None) -> dict:
    _check_campaign_fields(request)
    path, record = _campaign(home, campaign_id)
    _require_plan_written(home, campaign_id, record)
    with _install_lock(path):
        before = read_mapping(path)
        after = _applied(before, request, _CAMPAIGN_FIELDS)
        if not (changed := _changed(before, after)):
            return {"id": campaign_id, "saved": False, "note": "The campaign already says this."}
        for field in _LISTS:
            items = after.get(field, [])
            if len(items) > MAX_ITEMS or any(isinstance(item, str) and len(item) > MAX_ITEM for item in items):
                raise ValueError(f"{field} takes at most {MAX_ITEMS} items of up to {MAX_ITEM} characters.")
        replanned = any(field in _LISTS for field in changed)
        had_flow = replanned and after.pop("flow", None) is not None  # It summarised the goals and plan just changed.
        validate_record("campaign", after, path)
        atomic_config_replace(path, after)
        if replanned:
            record_plan_change(path.parent, " ".join((reason or "The owner asked for it in the chat.").split())[:1000],
                               before)
    board = after.get("kanban_board")
    if had_flow and after.get("installation_state") == "installed" and board:
        ask_for_flow(home, after, board)
    return {"id": campaign_id, "saved": True, "changed": changed,
            "now": {field: after.get(field) for field in changed}}


# ----------------------------------------------------------------------------- commands

def add_commands(commands: argparse._SubParsersAction) -> None:
    for name, text in (("show", "Default agent: read the brand, or a campaign's name, description, goals and plan"),
                       ("change", "Default agent: save what the owner asks in this chat to change in the brand or a "
                        "campaign, at once. " + _FORMAT)):
        command = commands.add_parser(name, help=text)
        what = command.add_subparsers(dest="what", required=True)
        brand = what.add_parser("brand", help="The brand; `knowledge` is its knowledge base")
        campaign = what.add_parser("campaign", help="One campaign: name, description, goals and plans")
        campaign.add_argument("id", help="Its id or its name")
        if name == "change":
            for target in (brand, campaign):
                target.add_argument("json", nargs="?", help="The change; stdin when left out")
            campaign.add_argument("--reason", help="Why the goals or plan change, in the owner's words")


def run_command(home: Path, args: argparse.Namespace) -> dict:
    owner_chat_actor()
    if args.what == "campaign":
        args.id = named_campaign(home, args.id)
    if args.command == "show":
        return show_brand(home) if args.what == "brand" else show_campaign(home, args.id)
    request = _request(args.json or sys.stdin.read(2 * _MAX_KNOWLEDGE))
    if args.what == "brand":
        return change_brand(home, request)
    return change_campaign(home, args.id, request, args.reason)
