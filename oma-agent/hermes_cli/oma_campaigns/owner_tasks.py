"""The owner takes a task off their list from the chat, as the Console's task buttons do: ``dismiss`` (not now, or not
at all), ``done`` (they did it) and ``stop`` (park the work until they say how to go on)."""

from __future__ import annotations

import argparse
from pathlib import Path

from .owner_posts import owner_chat_actor

_ACTIONS = {"dismiss": "archive", "done": "complete", "stop": "stop"}


def add_command(commands: argparse._SubParsersAction) -> None:
    command = commands.add_parser("task", help="Default agent: take one task off the owner's list when they ask in this "
                                  "chat: dismiss it, mark it done, or stop its work")
    command.add_argument("action", choices=tuple(_ACTIONS))
    command.add_argument("id", metavar="campaign")
    command.add_argument("task_id")


def run_command(home: Path, args: argparse.Namespace) -> dict:
    from hermes_cli.oma_workspace.errors import WorkspaceError
    from hermes_cli.oma_workspace.server import update_workspace_task

    from .install import _campaign_config_path, _campaigns_dir, installed
    from .source import read_mapping

    actor = owner_chat_actor()
    if args.id not in {item["id"] for item in installed(home)}:
        raise ValueError(f"No installed campaign {args.id!r}.")
    board = read_mapping(_campaign_config_path(_campaigns_dir(home), args.id)).get("kanban_board")
    if not board:
        raise ValueError("This campaign has no board.")
    try:
        done = update_workspace_task(board, args.task_id, {"action": _ACTIONS[args.action], "author": actor})
    except WorkspaceError as error:
        raise ValueError(str(error)) from None
    return {"campaign": args.id, "task": args.task_id, "done": args.action, **done}
