"""Queue the first tasks of a campaign made from a play, once, at its first start.

A play lists its ``kickoff`` tasks; the campaign record carries them (adapted) in ``kickoff``. The first resume puts
them on the campaign board in their order, each waiting for the one before it unless it names the earlier tasks it
waits for in ``after`` (their numbers, counting from 1; empty means it starts at once), and records
``kickoff_queued_at`` so a later resume or restart never queues them again. Keys make a retry after a crash reuse the
cards already created.
"""

from datetime import UTC, datetime
from functools import lru_cache
from hashlib import sha256
import json
import re
from pathlib import Path
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.plan_hold import open_instructions, open_review
from hermes_cli.oma_campaigns.source import kickoff_owner

AUTHOR = "oma-kickoff"
_TITLE_LENGTH = 80


def pending(campaign: dict) -> bool:
    """Whether this start must queue the campaign's kickoff tasks."""
    return bool(campaign.get("kickoff")) and not campaign.get("kickoff_queued_at")


def _title(item: dict) -> str:
    if isinstance(item.get("title"), str) and item["title"].strip():
        return item["title"].strip()
    text = " ".join(item["task"].split())
    sentence = re.split(r"(?<=[.!?])\s|[:;(]", text, maxsplit=1)[0].rstrip(" .")
    if len(sentence) <= _TITLE_LENGTH:
        return sentence
    return sentence[:_TITLE_LENGTH].rsplit(" ", 1)[0].rstrip(" ,") + "…"


def _parents(item: dict, number: int, created: list[str]) -> tuple[str, ...]:
    """The cards this kickoff task waits for: the tasks it names in ``after``, else the one before it. A task can
    only wait for earlier ones, so the kickoff never deadlocks."""
    after = item.get("after")
    if not isinstance(after, list):
        return (created[-1],) if created else ()
    return tuple(created[n - 1] for n in after if isinstance(n, int) and 1 <= n < number)


def queue_kickoff(home: Path, campaign: dict, board: str) -> dict:
    """Queue the kickoff tasks and return the campaign record with the marker the caller saves. The caller queues the
    owner's instructions first, since the tasks wait only for a card that is already on the board."""
    if not pending(campaign):
        return campaign
    campaign_id = campaign["id"]
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        instructions = open_instructions(conn, campaign["orchestrator"])
        _create(conn, campaign, board, key=f"{AUTHOR}:{campaign_id}", first=(instructions,) if instructions else ())
    return {**campaign, "kickoff_queued_at": datetime.now(UTC).isoformat()}


def _create(conn: sqlite3.Connection, campaign: dict, board: str, *, key: str, first: tuple[str, ...] = ()) -> None:
    """Put the kickoff on the board; tasks that wait for no other task wait for *first*."""
    created: list[str] = []
    for number, item in enumerate(campaign["kickoff"], 1):
        created.append(kanban_db.create_task(
            conn, board=board, assignee=kickoff_owner(campaign["id"], item["owner"]), created_by=AUTHOR,
            title=_title(item), body=item["task"].strip(), workspace_kind="scratch",
            parents=_parents(item, number, created) or first,
            idempotency_key=f"{key}:{number}"))


def _held(conn: sqlite3.Connection, campaign: dict) -> tuple[str, list[str]] | None:
    """The open plan review and the kickoff cards that wait for it, or None once any of them started."""
    review = open_review(conn, campaign["orchestrator"])
    cards = [task for task in kanban_db.list_tasks(conn) if task.created_by == AUTHOR]
    if review is None or not cards or any(task.status != "todo" for task in cards):
        return None
    return review, [task.id for task in cards]


def waiting(home: Path, campaign: dict) -> list[dict] | None:
    """The kickoff tasks the open plan review may still rewrite."""
    board = campaign.get("kanban_board")
    if not board or not campaign.get("kickoff") or campaign.get("installation_state") != "installed":
        return None
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        return campaign["kickoff"] if _held(conn, campaign) else None


def replace_waiting(home: Path, campaign: dict) -> None:
    """Put the campaign's rewritten kickoff on the board in place of the cards that still wait for the review."""
    board = campaign["kanban_board"]
    edition = sha256(json.dumps(campaign["kickoff"], sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        held = _held(conn, campaign)
        if held is None:
            raise ValueError("The first tasks already started. Change their cards on the board instead.")
        review, old = held
        # Archiving a card lets go the ones that wait for it, so each one waits for the review first.
        for task_id in old:
            kanban_db.link_tasks(conn, review, task_id, inherit_notifications=False)
        for task_id in old:
            kanban_db.archive_task(conn, task_id)
        instructions = open_instructions(conn, campaign["orchestrator"])
        _create(conn, campaign, board, key=f"{AUTHOR}:{campaign['id']}:{edition}",
                first=(review, instructions) if instructions else (review,))


def play_dir(home: Path, play_id: str) -> Path | None:
    """The folder of the play with this id: the owner's own play first, then the bundled one."""
    if not play_id or "/" in play_id or play_id.startswith("."):
        return None
    for path in (home / "oma" / "plays" / play_id,
                 home / "oma-bundle" / "skills" / "oma" / "oma-campaigns" / "plays" / play_id):
        if (path / "play.yaml").is_file():
            return path
    return None


def campaign_play(home: Path, config: dict) -> str | None:
    """The play a campaign was made from: its ``play`` field, else a play whose id is the campaign's id,
    with or without a trailing number (``buying-intent-listening-3`` came from ``buying-intent-listening``)."""
    import re

    named = str(config.get("play") or "")
    if named:
        return named if play_dir(home, named) else None
    campaign_id = str(config.get("id") or "")
    for candidate in (campaign_id, re.sub(r"-\d+$", "", campaign_id)):
        if play_dir(home, candidate):
            return candidate
    return None


@lru_cache(maxsize=64)
def _read_play(path: Path, _modified: int) -> dict:
    from hermes_cli.oma_campaigns.source import read_mapping

    return read_mapping(path)


def _play(home: Path, config: dict) -> dict:
    """The play this campaign was made from. One that can't be read is empty, so it never hides the campaign itself."""
    play_id = campaign_play(home, config)
    folder = play_dir(home, play_id) if play_id else None
    if folder is None:
        return {}
    try:
        return _read_play(folder / "play.yaml", (folder / "play.yaml").stat().st_mtime_ns)
    except (OSError, ValueError):
        return {}


def play_notice(home: Path, config: dict) -> str:
    """What the owner must know before they start this campaign: its play's ``notice``, or an empty string."""
    notice = _play(home, config).get("notice")
    return " ".join(notice.split()) if isinstance(notice, str) else ""


def play_flow(home: Path, config: dict) -> dict | None:
    """The short plan of the campaign's play, which stands in for the campaign's own until that is written."""
    flow = _play(home, config).get("flow")
    return flow if isinstance(flow, dict) else None


# Channels whose app has another name in the tool catalog.
_CHANNEL_APPS = {"inbox": "gmail", "product_hunt": "product-hunt-mcp", "search_console": "google-search-console"}


def play_tools(home: Path, config: dict) -> list[str]:
    """The apps every campaign of this play signs in to, so the owner can connect them before the campaign's own plan
    names all its tools. A channel the brand has an app of its choice for, such as its blog, waits for that plan."""
    from hermes_cli.oma_campaigns.integrations import connectable, integration_catalog

    requires = _play(home, config).get("requires")
    core = [item.get("channel") for item in (requires if isinstance(requires, list) else [])
            if isinstance(item, dict) and not item.get("optional")]
    catalog = integration_catalog()
    apps = dict.fromkeys(_CHANNEL_APPS.get(channel, channel) for channel in core if isinstance(channel, str))
    return [app for app in apps if (row := catalog.get(app)) and row.get("composio") and connectable(row)]


def play_kickoff(home: Path, play_id: str) -> list[dict]:
    """The ``kickoff`` list of the play with this id: the owner's own play first, then the bundled one."""
    from hermes_cli.oma_campaigns.source import read_mapping

    for path in (home / "oma" / "plays" / play_id / "play.yaml",
                 home / "oma-bundle" / "skills" / "oma" / "oma-campaigns" / "plays" / play_id / "play.yaml"):
        if path.is_file():
            items = read_mapping(path).get("kickoff")
            return [dict(item) for item in items if isinstance(item, dict) and item.get("owner") and item.get("task")] \
                if isinstance(items, list) else []
    return []
