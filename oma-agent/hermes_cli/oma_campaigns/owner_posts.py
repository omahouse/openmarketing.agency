"""The owner's posts, from their chat with the default agent.

What can be taken back happens at once: move, cancel, put back, edit a draft, undo an approval. What sends a post out
(``ask`` approve, now or retry) never happens here: OMA only asks for a card, the alert loop shows the post with one
button in the same chat, and the owner's tap acts, on exactly the revision and release time the card was made for.
"""

from __future__ import annotations

import argparse
from datetime import UTC, datetime
import json
import os
from pathlib import Path
import sys
import time
from uuid import uuid4
from zoneinfo import ZoneInfo

from hermes_cli.oma_workspace.paths import managed_path
from utils import atomic_json_write

from . import publications as pub
from .launch_film import YES_SENDS
from .owner_timezone import saved_timezone
from .storage import connect_campaign_data

ASKS = ("approve", "now", "retry")
CARD_LIFE = 15 * 60  # seconds a requested card waits for the alert loop
_OPEN = ("pending_approval", "approved", "publishing")
_STOPPED_SHOWN = 10


def owner_chat_actor() -> str:
    """Who speaks, as ``Name (channel)``. Only a chat with the default agent has the owner in it: a campaign role's
    work, a card's run and a schedule are refused."""
    from hermes_constants import get_default_hermes_root, get_hermes_home

    profile = get_hermes_home().resolve()
    if (profile != get_default_hermes_root(home=profile).resolve() or os.environ.get("HERMES_KANBAN_TASK")
            or os.environ.get("HERMES_CRON_SESSION")):
        raise ValueError("Only the default agent does this, in its chat with the owner.")
    if os.environ.get("HERMES_SESSION_AUTOMATIC"):
        raise ValueError("OMA started this turn, not the owner. Do this only when they ask for it in the chat.")
    platform = os.environ.get("HERMES_SESSION_PLATFORM") or "console"
    name = os.environ.get("HERMES_SESSION_ACTOR_NAME") or os.environ.get("HERMES_SESSION_USER_NAME") or "Owner"
    return f"{' '.join(name.split())[:80]} ({'console' if platform == 'api_server' else platform})"


# ----------------------------------------------------------------------------- reading

def _local(home: Path, at: str | None) -> str | None:
    """A saved time as the owner reads it, in their own zone when it is saved."""
    if not at:
        return None
    zone = saved_timezone(home)
    moment = datetime.fromisoformat(at).astimezone(ZoneInfo(zone) if zone else UTC)
    return f"{moment:%a %d %b %Y %H:%M} ({zone or 'UTC'})"


def _brief(home: Path, campaign_id: str, item: dict) -> dict:
    from hermes_cli.oma_workspace.links import approval_path, link

    content, result = item.get("content") or {}, item.get("result")
    words = " ".join(str(content.get("title") or content.get("text") or "").split())
    problem = result.get("error") if isinstance(result, dict) else None
    # The launch film has no time of its own: it waits for the owner to say they like it.
    asks = item.get("launch_film") and item["status"] == "pending_approval" and not item.get("wait_reason")
    return {"campaign": campaign_id, "id": item["id"], "platform": item.get("platform"), "kind": item.get("kind"),
            "starts": words[:100], "status": item["status"],
            "goes_out": "when the owner says they like this film" if asks else _local(home, item.get("scheduled_at")),
            **({"problem": str(problem)[:300]} if problem else {}),
            "link": link(approval_path(campaign_id, item["id"]), home)}


def _named(home: Path, campaign_id: str, wanted: str) -> str:
    """The id of a post: *wanted* itself, or the one open post that says it."""
    if pub._ID.fullmatch(wanted):
        return wanted
    words = " ".join(wanted.split()).casefold()
    found = [item["id"] for item in pub.list_publications(home, campaign_id, limit=50)["publications"]
             if words and item["status"] in _OPEN and words in " ".join(
                 f"{(item.get('content') or {}).get('title') or ''} {(item.get('content') or {}).get('text') or ''}"
                 .split()).casefold()]
    if len(found) != 1:
        raise ValueError(f"{len(found)} open posts in {campaign_id} say {wanted[:120]!r}. `posts {campaign_id}` lists "
                         "them; one that was cancelled can be put back with `restore`.")
    return found[0]


def _post(home: Path, campaign_id: str, publication_id: str) -> dict:
    found = pub.list_publications(home, campaign_id, id=publication_id)["publications"]
    if not found:
        raise ValueError(f"No post {publication_id!r} in {campaign_id}. `posts {campaign_id}` lists them; one that "
                         "was cancelled can be put back with `restore`.")
    return found[0]


def posts(home: Path, campaign_id: str | None = None) -> dict:
    """What is open in one campaign or in all of them, and what was stopped lately."""
    from .install import installed

    ids = [campaign_id] if campaign_id else [record["id"] for record in installed(home)]
    open_posts, stopped, unreadable = [], [], []
    for current in ids:
        try:
            directory, _config = pub._campaign(home, current)
            open_posts += [_brief(home, current, item) for item in
                           pub.list_publications(home, current, limit=50)["publications"] if item["status"] in _OPEN]
            with connect_campaign_data(directory) as conn:
                rows = conn.execute("SELECT id, draft, stopped_at, stopped_by, reason FROM stopped_publications "
                                    "WHERE restored_at IS NULL ORDER BY seq DESC LIMIT ?",
                                    (_STOPPED_SHOWN,)).fetchall() if conn else []
        except (pub.PublicationError, OSError, ValueError):
            if campaign_id:
                raise
            unreadable.append(current)
            continue
        for row in rows:
            content = json.loads(row["draft"]).get("content") or {}
            stopped.append({"campaign": current, "id": row["id"], "by": row["stopped_by"], "why": row["reason"],
                            "at": _local(home, row["stopped_at"]),
                            "starts": " ".join(str(content.get("title") or content.get("text") or "").split())[:100]})
    return {"open": open_posts, "stopped": stopped, **({"unreadable": unreadable} if unreadable else {})}


# ----------------------------------------------------------------------------- changes that can be taken back

def _release_time(home: Path, value: str) -> str:
    """An ISO time; without an offset it is the owner's own clock."""
    try:
        at = datetime.fromisoformat(value.strip())
    except ValueError:
        raise ValueError("Give the time as 2035-01-31T09:00, on the owner's clock.") from None
    if at.tzinfo is None:
        if not (zone := saved_timezone(home)):
            raise ValueError("Save the owner's time zone first (owner_timezone), or give the time with its UTC offset.")
        at = at.replace(tzinfo=ZoneInfo(zone))
    return at.isoformat(timespec="seconds")


def _changed(home: Path, campaign_id: str, publication_id: str, done: str) -> dict:
    """What the change left. A draft that waits again gets a new card: the old one was made for the old version."""
    found = pub.list_publications(home, campaign_id, id=publication_id)["publications"]
    if not found:  # A put-back draft that its writer still has to finish shows nowhere yet.
        return {"done": done, "id": publication_id, "note": "Its writer still has to finish it before it can go out."}
    [item] = found
    answer = {"done": done, "post": _brief(home, campaign_id, item)}
    if item["status"] == "pending_approval":
        answer |= _ask(home, campaign_id, item, "approve")
    return answer


def move(home: Path, campaign_id: str, publication_id: str, to: str) -> dict:
    item = _post(home, campaign_id, publication_id)
    pub.change_publication_schedule(home, campaign_id, publication_id, item["revision"], item["schedule_version"],
                                    item["status"], _release_time(home, to))
    return _changed(home, campaign_id, publication_id, "moved")


def cancel(home: Path, campaign_id: str, publication_id: str, actor: str, reason: str | None, remake: bool) -> dict:
    item = _post(home, campaign_id, publication_id)
    waits = item["status"] == "pending_approval"
    if remake and not waits:
        raise ValueError("Only a draft that waits for the owner's OK can be made again.")
    # A draft is skipped, as in the Console, so the team learns why; anything else is stopped before it goes out.
    skip = {"remake": remake, **({"note": reason} if reason else {})} if waits else None
    pub.delete_publication(home, campaign_id, publication_id, item["revision"], actor,
                           reason=None if waits else reason, skip=skip)
    return {"done": "cancelled", "id": publication_id, "was": _brief(home, campaign_id, item),
            "undo": f"restore {campaign_id} {publication_id}"}


def restore(home: Path, campaign_id: str, publication_id: str, actor: str) -> dict:
    pub.restore_publication(home, campaign_id, publication_id, actor)
    return _changed(home, campaign_id, publication_id, "put back")


def show(home: Path, campaign_id: str, publication_id: str) -> dict:
    """The whole post as its writer saved it, to answer about it or to change its words."""
    item = _post(home, campaign_id, publication_id)
    content = item.get("content") or {}
    return {**_brief(home, campaign_id, item), "title": content.get("title"), "text": content.get("text", "")}


def _reworded(text: str, source: str) -> str:
    """*text* with the ``{"<exact old text>": "<new text>"}`` of *source*, so a small change needs no whole new text."""
    try:
        swaps = json.loads(source)
    except (ValueError, RecursionError):
        swaps = None
    if not isinstance(swaps, dict) or not swaps or not all(old and isinstance(new, str) for old, new in swaps.items()):
        raise ValueError('Supply {"<exact old text>": "<new text>"} as JSON after --replace or on stdin.')
    for old, new in swaps.items():
        if old not in text:
            raise ValueError(f"The post doesn't say {old[:120]!r}. It says: {text[:4000]}")
        text = text.replace(old, new)
    return text


def edit(home: Path, campaign_id: str, publication_id: str, actor: str, text: str, title: str | None,
         replace: bool = False, to: str | None = None) -> dict:
    """New words for a draft, and with *to* a new release time in the same call."""
    item = _post(home, campaign_id, publication_id)
    at = _release_time(home, to) if to else None  # Refused before the words are saved.
    if replace:
        text = _reworded((item.get("content") or {}).get("text", ""), text)
    saved = pub.edit_publication(home, campaign_id, publication_id, item["revision"], actor, text, title)
    if at:
        item = _post(home, campaign_id, publication_id)
        pub.change_publication_schedule(home, campaign_id, publication_id, item["revision"], item["schedule_version"],
                                        item["status"], at)
    return {**_changed(home, campaign_id, publication_id, "edited"),
            **({"warnings": saved["warnings"]} if saved.get("warnings") else {})}


def undo_approval(home: Path, campaign_id: str, publication_id: str, actor: str) -> dict:
    item = _post(home, campaign_id, publication_id)
    pub.unapprove_publication(home, campaign_id, publication_id, item["revision"], item["schedule_version"], actor)
    return _changed(home, campaign_id, publication_id, "approval undone")


# ----------------------------------------------------------------------------- cards with the owner's button

def _cards(home: Path) -> Path:
    return managed_path(home, "oma", "post-cards")


def _digest(item: dict) -> str:
    return pub.result_digest(item["result"]) if item.get("result") else ""


def _fits(item: dict, what: str) -> bool:
    """Whether the button makes sense for the post as it stands; the tap itself checks again, under the lock."""
    stopped = isinstance(item.get("result"), dict) and "error" in item["result"]
    return {"approve": item["status"] == "pending_approval",
            "now": item["status"] == "pending_approval" or (item["status"] == "approved" and not stopped),
            "retry": item["status"] == "approved" and stopped}[what]


def _ask(home: Path, campaign_id: str, item: dict, what: str) -> dict:
    from hermes_cli.oma_workspace.links import approval_path, link

    page = link(approval_path(campaign_id, item["id"]), home)
    platform, chat_id = os.environ.get("HERMES_SESSION_PLATFORM", ""), os.environ.get("HERMES_SESSION_CHAT_ID", "")
    if platform in ("", "api_server", "console", "cli") or not chat_id:
        return {"card": f"No card in this chat. The owner does it here: {page}"}
    folder = _cards(home)
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("*.json"):
        if old.stat().st_mtime < time.time() - CARD_LIFE:
            old.unlink(missing_ok=True)
    request = uuid4().hex[:12]
    atomic_json_write(folder / f"{request}.json", {
        "request": request, "campaign": campaign_id, "id": item["id"], "what": what, "revision": item["revision"],
        "schedule_version": item["schedule_version"], "result": _digest(item), "platform": platform,
        "chat_id": chat_id, "at": time.time()}, mode=0o600)
    return {"card": "OMA shows the post with its button in this chat within a minute. Only the owner's tap sends it. "
                    f"If no card comes, they can do it here: {page}"}


def ask(home: Path, campaign_id: str, publication_id: str, what: str) -> dict:
    item = _post(home, campaign_id, publication_id)
    if not _fits(item, what):
        raise ValueError({"approve": "This post doesn't wait for approval.",
                          "now": "This post can't be sent now: it already goes out, went out, or its last try stopped.",
                          "retry": "This post has no stopped try to repeat."}[what] + f" Its status is {item['status']}.")
    return {"post": _brief(home, campaign_id, item), **_ask(home, campaign_id, item, what)}


def requested_cards(home: Path) -> list[tuple[dict, dict]]:
    """Every requested card that is still true, with its post: a post that changed since then gets none."""
    folder, found = _cards(home), []
    for path in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        try:
            card = json.loads(path.read_text(encoding="utf-8"))
            if card["what"] not in ASKS or not 0 <= time.time() - card["at"] < CARD_LIFE:
                continue
            item = _post(home, card["campaign"], card["id"])
            if (_fits(item, card["what"]) and _digest(item) == card["result"]
                    and (item["revision"], item["schedule_version"]) == (card["revision"], card["schedule_version"])):
                found.append((card, item))
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return found


def tapped(home: Path, key: list, schedule_version: int, actor: str) -> str:
    """The owner's tap on a card: act on exactly what the card showed, and say what happens now."""
    campaign_id, publication_id, revision, what, _request, digest = key
    if what == "retry":
        from .publication_retry import retry_blocked_publication

        retry_blocked_publication(home, campaign_id, publication_id, revision, actor, digest)
        return "OMA tries it again now."
    if what == "now":
        status = _post(home, campaign_id, publication_id)["status"]
        pub.post_publication_now(home, campaign_id, publication_id, revision, schedule_version, status, actor)
        return "It goes out now."
    result = pub.approve_publication(home, campaign_id, publication_id, revision, actor,
                                     schedule_version=schedule_version, require_pending=True)
    if result.get("launch_film"):
        return YES_SENDS
    when = _local(home, result.get("scheduled_at"))
    return f"It goes out {when}." if when else "It is queued for publishing."


# ----------------------------------------------------------------------------- command

def add_command(commands: argparse._SubParsersAction) -> None:
    listing = commands.add_parser("posts", help="Default agent: the posts that are open or were stopped lately, with "
                                  "their ids, in one campaign or all")
    listing.add_argument("id", nargs="?")
    post = commands.add_parser("post", help="Default agent: do what the owner asks in this chat with one written post")
    actions = post.add_subparsers(dest="action", required=True)
    for name, text in (("show", "Read the whole post"), ("move", "Give it another release time"), ("cancel", "Stop it before it goes out"),
                       ("restore", "Put back one that was cancelled"), ("undo-approval", "Take the owner's OK back"),
                       ("edit", "Replace a draft's text, from stdin; it waits for approval again"),
                       ("ask", "Show the owner the post with a button: approve it, post it now, or try it again")):
        action = actions.add_parser(name, help=text)
        action.add_argument("id", metavar="campaign", help="Its id or its name")
        action.add_argument("publication_id", metavar="post", help="Its id, or words that only this open post has")
        if name == "move":
            action.add_argument("--to", required=True, help="Such as 2035-01-31T09:00, on the owner's clock")
        elif name == "cancel":
            action.add_argument("--reason", help="Why, in the owner's words")
            action.add_argument("--remake", action="store_true", help="The owner wants a better one instead")
        elif name == "edit":
            action.add_argument("--title")
            action.add_argument("--replace", nargs="?", const="", metavar="JSON",
                                help='Change only these words: {"<exact old text>": "<new text>"}, here or on stdin')
            action.add_argument("--to", help="Also give it another release time")
        elif name == "ask":
            action.add_argument("what", choices=ASKS)


def run_command(home: Path, args: argparse.Namespace) -> dict:
    actor = owner_chat_actor()
    from .owner_edits import named_campaign

    if args.id:
        args.id = named_campaign(home, args.id)
    if args.command == "posts":
        return posts(home, args.id)
    where = (home, args.id,
             args.publication_id if args.action == "restore" else _named(home, args.id, args.publication_id))
    if args.action == "show":
        return show(*where)
    if args.action == "move":
        return move(*where, args.to)
    if args.action == "cancel":
        return cancel(*where, actor, args.reason, args.remake)
    if args.action == "edit":
        return edit(*where, actor, args.replace or sys.stdin.read(256 * 1024), args.title, args.replace is not None, args.to)
    if args.action == "ask":
        return ask(*where, args.what)
    return {"restore": restore, "undo-approval": undo_approval}[args.action](*where, actor)
