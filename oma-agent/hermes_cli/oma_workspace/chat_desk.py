"""Which blocked tasks reach the owner's private chat, and when.

A blocked task doesn't go to the chat by itself. The default agent gets the new ones as a group and decides for each:
solve it, ``ask`` the owner now, or ``hold`` it for the daily summary. The record is here, so code keeps the promises:
at most ``ASKS`` questions between two summaries, every held task in the summary, and a task the agent decided nothing
about goes out as a plain alert (``gateway/oma_chat_desk.py``)::

    hermes --run-module hermes_cli.oma_workspace.chat_desk ask <board>/<task>/<question id> --say "..."
    hermes --run-module hermes_cli.oma_workspace.chat_desk hold <board>/<task>/<question id> --say "..."
"""

from __future__ import annotations

import argparse
from collections.abc import Callable
from datetime import datetime
import json
import os
from pathlib import Path
import re
import sys
import time

from hermes_cli.oma_workspace.paths import managed_path
from utils import atomic_json_write

ASKS = 2
_SAY = 160
_REF = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}/[a-z0-9][a-z0-9_-]{0,63}/\d{1,18}")


def ref_of(key: tuple) -> str:
    return "/".join(str(part) for part in key)


def _path(home: Path) -> Path:
    return managed_path(home, "oma", "chat-desk.json")


def load(home: Path) -> dict:
    try:
        data = json.loads(_path(home).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        data = {}
    data = data if isinstance(data, dict) else {}
    return {name: value if isinstance(value := data.get(name), dict) else {} for name in ("chats", "tasks")}


def change(home: Path, edit: Callable[[dict], None]) -> None:
    """Change the record; the alert loop and the agent's commands are different processes."""
    from tools.skill_usage import skill_file_lock

    path = _path(home)
    path.parent.mkdir(parents=True, exist_ok=True)
    with skill_file_lock(path.with_suffix(".lock")):
        data = load(home)
        edit(data)
        atomic_json_write(path, data, mode=0o600)


def decide(home: Path, what: str, ref: str, say: str, *, chat: str = "") -> dict:
    from hermes_cli.oma_workspace.attention import _chat_text

    said = _chat_text(say, _SAY)
    if not _REF.fullmatch(ref):
        raise ValueError("Name the task as <board>/<task>/<question id>.")
    if not said:
        raise ValueError("Say in plain words what the owner has to do or decide.")

    def edit(data: dict) -> None:
        task = data["tasks"].setdefault(ref, {"chat": chat})
        if not task["chat"]:
            raise ValueError("This task isn't in a chat yet.")
        if what == "ask" and task.get("state") != "ask" and sum(
                other.get("state") == "ask" and other.get("chat") == task["chat"] and not other.get("summed")
                for other in data["tasks"].values()) >= ASKS:
            raise ValueError(f"{ASKS} questions already wait in this chat. Hold this one for the summary.")
        task.update(state=what, say=said, at=time.time())
        task.pop("summed", None)

    change(home, edit)
    return {"task": ref, "state": what, "say": said}


def lead_still_checks(key: tuple) -> bool:
    """Whether the campaign's team lead still has to look at this block (``block_triage``)."""
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_campaigns.block_triage import triage_open

    board, task_id, _event = key
    if not kanban_db.board_exists(board):
        return False
    with connect_closing(board=board) as conn:
        return triage_open(conn, task_id)


def question(key: tuple) -> dict:
    """What a blocked task asks, for the agent: its title, reason and options."""
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_campaigns.browser_reopens import open_ask
    from hermes_cli.oma_workspace.attention import _block_reason, _chat_text
    from hermes_cli.oma_workspace.blocked_tasks import block_options

    board, task_id, _event = key
    with connect_closing(board=board) as conn:
        task = kanban_db.get_task(conn, task_id)
        event = open_ask(conn, task_id) or kanban_db.latest_block_event(conn, task_id)
        if task is None:
            return {}
        return {"title": _chat_text(task.title, 120), "reason": _chat_text(_block_reason(event, task), 500),
                "options": [_chat_text(option, 80) for option in block_options(event) or []]}


def summary_due(chat: dict, oldest_held: float, now: float, local: datetime | None, quiet: dict | None) -> bool:
    """Once a day, in the two hours after the owner's quiet hours end (from 09:00 without any), when something is held.
    A day whose window was missed, or an owner without a saved time zone, gets it once a task has waited long enough."""
    if now - chat.get("summary_at", 0) < 20 * 3600:
        return False
    if local is not None:
        hour, minute = map(int, (quiet["to"] if quiet else "09:00").split(":"))
        since = (local.hour * 60 + local.minute - hour * 60 - minute) % (24 * 60)
        if since < 120:
            return True
    return now - oldest_held >= (26 if local is not None else 20) * 3600


def main(argv=None) -> int:
    from hermes_cli.oma_campaigns.install import default_home
    from hermes_constants import get_default_hermes_root, get_hermes_home

    parser = argparse.ArgumentParser(prog="chat_desk", description="What happens with a blocked task in the owner's chat.")
    commands = parser.add_subparsers(dest="command", required=True)
    for name, text in (("ask", "You ask the owner now, in your reply"), ("hold", "Keep it for the daily summary")):
        command = commands.add_parser(name, help=text)
        command.add_argument("ref", metavar="board/task/question")
        command.add_argument("--say", required=True, help="What the owner has to do or decide, in plain words")
    args = parser.parse_args(argv)
    try:
        profile = get_hermes_home().resolve()
        if (profile != get_default_hermes_root(home=profile).resolve() or os.environ.get("HERMES_KANBAN_TASK")
                or os.environ.get("HERMES_CRON_SESSION")):
            raise ValueError("Only the default agent decides this, in the owner's chat.")
        platform, chat_id = (os.environ.get(f"HERMES_SESSION_{name}", "") for name in ("PLATFORM", "CHAT_ID"))
        print(json.dumps(decide(default_home(), args.command, args.ref, args.say,
                                chat=f"{platform}:{chat_id}" if platform and chat_id else ""), ensure_ascii=False))
        return 0
    except (ValueError, OSError) as exc:
        print(f"OMA chat desk: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
