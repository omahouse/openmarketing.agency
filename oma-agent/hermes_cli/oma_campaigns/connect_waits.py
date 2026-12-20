"""Blocked cards that wait for a person to connect campaign tools, and OMA resuming them once those are connected.

A ``needs_input`` block on a campaign board may name the campaign tools it waits for: ``tools`` on ``kanban_block``,
or on a card ``kanban_create`` makes blocked. A tool the campaign doesn't have yet may be named only when another
campaign or OMA itself connects it: the owner adds it in Campaign → Tools, reusing that connection or connecting
another account. The block keeps each named tool's connection as it was then. A campaign
sync is what gives the roles a new connection, so after every sync OMA resumes each card whose named tools are all
connected and whose connections changed since its block. It comments which tools are connected now, so the card
leaves Approvals without a person's answer and its worker reads why it carries on.
"""

import json
from pathlib import Path
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_constants import get_default_hermes_root
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.board_team import board_team
from hermes_cli.oma_campaigns.connection_state import selected_ids
from hermes_cli.oma_campaigns.integrations import canonical_integration_id, integration_catalog

AUTHOR = "oma-connections"
MAX_TOOLS = 8


def _connected(config: dict) -> dict[str, str]:
    """Each connected tool with a fingerprint of its connection, as the activity watchers keep it."""
    from hermes_cli.oma_campaigns.watchers import connected_tools

    return connected_tools(config)


def _names(tools) -> str:
    catalog = integration_catalog()
    names = [catalog.get(tool, {}).get("name", tool) for tool in tools]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def block_tools(conn: sqlite3.Connection, value: object) -> dict[str, str | None] | None:
    """The tools a block on *conn*'s board waits for, each with its connection now (None when it has none).

    Raises ``ValueError`` for the worker when a tool is neither one of the campaign's nor connected elsewhere in the
    workspace, or when every named tool is connected already: a card can't wait for a connection the campaign has.
    """
    if value is None:
        return None
    if not (isinstance(value, list) and 1 <= len(value) <= MAX_TOOLS
            and all(isinstance(item, str) and item.strip() for item in value)):
        raise ValueError(f"tools must be a list of 1-{MAX_TOOLS} tool ids from the campaign's tools")
    team = board_team(conn)
    if team is None:
        raise ValueError("tools name a campaign's own tools, so only a card on a campaign board can wait for them")
    selected = selected_ids(team.record)
    named = list(dict.fromkeys(canonical_integration_id(item.strip().lower()) for item in value))
    unknown = [tool for tool in named if tool not in selected]
    if unknown:
        from hermes_cli.oma_campaigns.workspace_tools import connected_elsewhere

        unknown = [tool for tool in unknown if tool not in connected_elsewhere(
            get_default_hermes_root().resolve(), team.record["id"])]
    if unknown:
        raise ValueError(f"{', '.join(unknown)}: not among this campaign's tools ({', '.join(selected) or 'none'}) "
                         "and not connected in another campaign; a missing connection is never a blocker")
    connected = _connected(team.record)
    if all(tool in connected for tool in named):
        raise ValueError(
            f"{', '.join(named)} {'is' if len(named) == 1 else 'are'} connected to the campaign already, so the card "
            "can't wait for that. Leave tools out, and say in reason what fails when you use it.")
    return {tool: connected.get(tool) for tool in named}


def waited_tools(payload: object) -> dict[str, str | None]:
    """The tools an open block's event payload waits for, with their connections when it blocked."""
    tools = payload.get("tools") if isinstance(payload, dict) else None
    if not isinstance(tools, dict):
        return {}
    return {tool: value for tool, value in tools.items()
            if isinstance(tool, str) and (value is None or isinstance(value, str))}


def _open_wait(conn: sqlite3.Connection, task_id: str) -> tuple[int, dict[str, str | None]] | None:
    event = kanban_db.latest_block_event(conn, task_id)
    if event is None or event["kind"] != "blocked":
        return None
    try:
        payload = json.loads(event["payload"] or "{}")
    except ValueError:
        return None
    waited = waited_tools(payload)
    return (event["id"], waited) if waited else None


def resume_connected(home: Path, board: str | None, config: dict) -> list[str]:
    """Resume the campaign's blocked cards whose named tools are all connected now and changed since the block.

    Each card gets OMA's comment and its unblock in one transaction, so a card that can't continue (its campaign
    holds publishing, for example) keeps its block and gets no comment. Returns the resumed card ids.
    """
    if not board:
        return []
    connected = _connected(config)
    resumed = []
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        for task in kanban_db.list_tasks(conn, status="blocked"):
            wait = _open_wait(conn, task.id)
            if wait is None:
                continue
            event_id, waited = wait
            now = {tool: connected.get(tool) for tool in waited}
            if None in now.values() or now == waited:
                continue
            text = (f"{_names(waited)} {'is' if len(waited) == 1 else 'are'} connected to the campaign now. "
                    "Carry on with the step this card waited for.")
            try:
                with kanban_db.write_txn(conn):
                    kanban_db.add_comment(conn, task.id, AUTHOR, text)
                    if not kanban_db.unblock_task(conn, task.id, expected_block_event_id=event_id):
                        raise _Kept
            except _Kept:
                continue
            resumed.append(task.id)
    return resumed


class _Kept(Exception):
    """Rolls back OMA's comment when the card can't be unblocked."""
