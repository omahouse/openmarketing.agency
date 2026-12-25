"""Link a campaign's tools that are already connected in Composio, for campaigns made and started from chat.

The Console links them when it starts a campaign or when the person chooses Check again on Campaign → Tools. A
campaign made with ``create`` and started with ``lifecycle <id> resumed`` never passes through the Console, so these
commands link the tools themselves and sync the new links into the role profiles before the roles run.
"""

from pathlib import Path
from threading import Lock

from hermes_cli.oma_campaigns.connection_state import routing_applied
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, installed
from hermes_cli.oma_campaigns.source import read_mapping


def _ready(row: dict, result: dict) -> bool:
    """Whether a tool has a saved source that works now, as Campaign → Tools counts it."""
    binding = row["binding"]
    if not binding:
        return False
    if binding["source"] == "composio":
        return bool(row["composio"] and result["configured"] and not row.get("account_missing")
                    and (result["connections"].get(row["composio"]) is True or row["composio_instant"]))
    if binding["source"] == "external-mcp":
        return any(endpoint["id"] == binding.get("endpoint_id") for endpoint in row["external_endpoints"])
    return row["local_status"] in ("ready", "running", "connected")


def link_connected_tools(home: Path, campaign_id: str) -> dict:
    """Save Composio as the source of each tool Composio already connects, and say which tools are ready.

    Never replaces a source the person chose. Returns ``connected`` and ``not_connected`` tool names, or an
    ``error`` when OMA could not check (the campaign still works; Campaign → Tools checks again).
    """
    from hermes_cli.oma_workspace import server

    try:
        result = server.campaign_tool_connections(home / "oma", campaign_id, Lock(), fresh=True)
    except server.WorkspaceError as error:
        return {"error": str(error)}
    rows = result["integrations"]
    return {"connected": [row["name"] for row in rows if _ready(row, result)],
            "not_connected": [row["name"] for row in rows if not _ready(row, result)]}


def resume(home: Path, campaign_id: str) -> dict:
    """Link connected tools and sync a stopped campaign's new links into its roles, then resume it."""
    from hermes_cli.oma_campaigns.lifecycle import set_lifecycle
    from hermes_cli.oma_campaigns.sync import sync_campaign

    status = installed(home, campaign_id)[0]
    if status["state"] == "installed" and status["lifecycle_state"] == "paused":
        link_connected_tools(home, campaign_id)
        if not routing_applied(read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id))):
            sync_campaign(home, campaign_id)
    return set_lifecycle(home, campaign_id, "resumed")


def _work_running(home: Path, campaign_id: str) -> bool:
    """Whether a role of the campaign is working now, so a stop would interrupt it."""
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing

    board = read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id)).get("kanban_board")
    if not board:
        return False
    with connect_closing(board=board) as conn:
        return bool(kanban_db.list_tasks(conn, status="running"))


def link(home: Path, campaign_id: str) -> dict:
    """The chat's Check again: link the tools Composio connects now, and bring new links to the roles.

    A stopped campaign is synced. A running campaign is stopped, synced and started again, but only while no
    role is working; otherwise nothing is stopped and ``applied`` is false, so the chat can try again later.
    """
    from hermes_cli.oma_campaigns.lifecycle import set_lifecycle
    from hermes_cli.oma_campaigns.sync import sync_campaign

    result = link_connected_tools(home, campaign_id)
    if "error" in result:
        return {**result, "applied": False}
    if routing_applied(read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id))):
        return {**result, "applied": True}
    status = installed(home, campaign_id)[0]
    if status["state"] != "installed":
        return {**result, "applied": False, "reason": "The campaign is not installed yet."}
    if status["lifecycle_state"] == "paused":
        sync_campaign(home, campaign_id)
        return {**result, "applied": True}
    if _work_running(home, campaign_id):
        return {**result, "applied": False,
                "reason": "A role is working now. Run link-tools again when its card is done."}
    if set_lifecycle(home, campaign_id, "paused").get("state") != "paused":
        set_lifecycle(home, campaign_id, "resumed")
        return {**result, "applied": False,
                "reason": "The campaign could not stop cleanly. Run link-tools again in a few minutes."}
    sync_campaign(home, campaign_id)
    set_lifecycle(home, campaign_id, "resumed")
    return {**result, "applied": True}
