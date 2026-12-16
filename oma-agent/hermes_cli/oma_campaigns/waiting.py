"""What one campaign waits for from its owner: drafts to approve and cards that ask the owner something.

The chat reads this to answer "does the team need anything from me?" without opening the campaign's files.
"""
from __future__ import annotations

import json
from pathlib import Path

from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, installed
from hermes_cli.oma_campaigns.source import read_mapping

_PAGE = 50


def _approvals(home: Path, campaign_id: str) -> list[dict]:
    from hermes_cli.oma_campaigns.publications import list_publications
    from hermes_cli.oma_workspace.links import approval_path, link

    items = list_publications(home, campaign_id, limit=_PAGE)["publications"]
    return [{"id": item["id"], "channel": item.get("channel") or item.get("platform"),
             "go_live": item.get("scheduled_at"), "text": str((item.get("content") or {}).get("text") or "")[:280],
             "url": link(approval_path(campaign_id, item["id"]), home)}
            for item in items if item.get("status") == "pending_approval"]


def _questions(home: Path, board: str) -> list[dict]:
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_workspace.links import blocked_task_path, link

    out = []
    with connect_closing(board=board) as conn:
        for task in kanban_db.list_tasks(conn, status="blocked"):
            event = kanban_db.latest_block_event(conn, task.id)
            payload = json.loads(event["payload"] or "{}") if event and event["kind"] == "blocked" else {}
            if (payload.get("kind") or task.block_kind) == "dependency":
                continue  # waits on another card, not on the owner
            out.append({"id": task.id, "title": task.title, "question": payload.get("reason") or "",
                        "url": link(blocked_task_path(board, task.id), home)})
    return out


def app_login(home: Path, campaign: dict) -> dict | None:
    """The test account the owner still has to add or correct, with the page that takes it."""
    from hermes_cli.oma_campaigns.app_logins import status
    from hermes_cli.oma_workspace.links import campaign_path, link

    login = status(home, campaign)
    if login is None or login["state"] not in {"missing", "failed"}:
        return None
    return {**login, "form": link(campaign_path(campaign["id"], "settings") + "#app-sign-in", home)}


def waiting(home: Path, campaign_id: str) -> dict:
    if campaign_id not in {item["id"] for item in installed(home)}:
        return {"error": f"No installed campaign {campaign_id!r}."}
    campaign = read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id))
    board, login = campaign.get("kanban_board"), app_login(home, campaign)
    return {"campaign_id": campaign_id, "approvals": _approvals(home, campaign_id),
            "questions": _questions(home, board) if board else [], **({"app_login": login} if login else {})}
