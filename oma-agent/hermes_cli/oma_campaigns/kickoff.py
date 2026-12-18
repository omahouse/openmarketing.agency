"""Queue the first tasks of a campaign made from a play, once, at its first start.

A play lists its ``kickoff`` tasks; the campaign record carries them (adapted) in ``kickoff``. The first resume puts
them on the campaign board in their order, each waiting for the one before it unless it names the earlier tasks it
waits for in ``after`` (their numbers, counting from 1; empty means it starts at once), and records
``kickoff_queued_at`` so a later resume or restart never queues them again. Keys make a retry after a crash reuse the
cards already created.
"""

from datetime import UTC, datetime
from functools import lru_cache
import re
from pathlib import Path

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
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
    """Queue the kickoff tasks and return the campaign record with the marker the caller saves."""
    if not pending(campaign):
        return campaign
    campaign_id = campaign["id"]
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        created: list[str] = []
        for number, item in enumerate(campaign["kickoff"], 1):
            created.append(kanban_db.create_task(
                conn, board=board, assignee=kickoff_owner(campaign_id, item["owner"]), created_by=AUTHOR,
                title=_title(item), body=item["task"].strip(), workspace_kind="scratch",
                parents=_parents(item, number, created),
                idempotency_key=f"{AUTHOR}:{campaign_id}:{number}"))
    return {**campaign, "kickoff_queued_at": datetime.now(UTC).isoformat()}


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
def _notice(path: Path, _modified: int) -> str:
    from hermes_cli.oma_campaigns.source import read_mapping

    notice = read_mapping(path).get("notice")
    return " ".join(notice.split()) if isinstance(notice, str) else ""


def play_notice(home: Path, config: dict) -> str:
    """What the owner must know before they start this campaign: its play's ``notice``, or an empty string.
    A play that can't be read has no notice, so it never hides the campaign itself."""
    play_id = campaign_play(home, config)
    folder = play_dir(home, play_id) if play_id else None
    if folder is None:
        return ""
    try:
        return _notice(folder / "play.yaml", (folder / "play.yaml").stat().st_mtime_ns)
    except (OSError, ValueError):
        return ""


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
