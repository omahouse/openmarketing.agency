"""A tool sync reaches a running campaign without stopping the cards its roles run; the owner's pause still stops them."""

from hashlib import sha256
from pathlib import Path

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write, read_user_config_raw
from hermes_cli.kanban_db_connect import _dispatch_tick_lock, connect_closing
from hermes_cli.oma_campaigns import sync as campaign_sync
from hermes_cli.oma_campaigns.plan_review import AUTHOR as PLAN_REVIEW
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import server
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"


def start_with_a_running_card(bundle, capsys):
    """Start the demo campaign and give its worker a card that runs now."""
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    atomic_config_write(home / "config.yaml", {"mcp_servers": {
        "composio": {"url": "https://backend.composio.dev/tool_router/v3/fixture/mcp"},
    }})
    assert main(["install", "demo"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    capsys.readouterr()
    with connect_closing(board=BOARD) as conn:
        task_id = kanban_db.create_task(conn, title="Write the first article", assignee="demo__worker")
        assert kanban_db.claim_task(conn, task_id) is not None
    return path, task_id


def connect_a_tool(path):
    """What the Tools tab saves when the owner connects GitHub through Composio."""
    atomic_config_write(path, {**read_mapping(path), "integrations": ["github"],
                               "integration_connections": {"github": {"source": "composio"}}})


def card(task_id):
    with connect_closing(board=BOARD) as conn:
        return kanban_db.get_task(conn, task_id)


def toolsets(home, role="demo__worker"):
    return set(read_user_config_raw(home / "profiles" / role / "config.yaml")["agent"]["enabled_toolsets"])


def plan_reviews():
    with connect_closing(board=BOARD) as conn:
        return [task for task in kanban_db.list_tasks(conn, assignee="demo__orchestrator") if task.created_by == PLAN_REVIEW]


def test_a_tool_sync_keeps_the_running_card_and_an_owner_pause_still_stops_it(bundle, capsys, monkeypatch):
    home, source, main = bundle
    path, task_id = start_with_a_running_card(bundle, capsys)
    claim = card(task_id).claim_lock
    connect_a_tool(path)
    monkeypatch.setenv("PYTHONPATH", str(Path(server.__file__).resolve().parents[2]))
    request = {"revision": sha256(path.read_bytes()).hexdigest()}
    # Without "live", a sync still needs a stopped campaign.
    with pytest.raises(server.WorkspaceError, match="Stop the campaign"):
        server.sync_campaign_configuration(source, "demo", request)

    server.sync_campaign_configuration(source, "demo", {**request, "live": True})
    assert read_mapping(path)["lifecycle_state"] == "resumed"
    task = card(task_id)
    assert (task.status, task.claim_lock) == ("running", claim)
    # The next card the worker starts has the new tool, and the team lead reviews the plan for it.
    assert "mcp-composio" in toolsets(home)
    assert len(plan_reviews()) == 1

    assert main(["lifecycle", "demo", "paused"]) == 0
    assert card(task_id).status == "ready"


def test_a_live_sync_waits_for_the_dispatcher_and_writes_nothing_while_it_starts_cards(bundle, capsys, monkeypatch):
    home, _, _ = bundle
    path, task_id = start_with_a_running_card(bundle, capsys)
    connect_a_tool(path)
    monkeypatch.setattr(campaign_sync, "_NO_NEW_RUNS_WAIT", 0.3)
    with _dispatch_tick_lock(kanban_db.kanban_db_path(board=BOARD)) as held:
        assert held
        with pytest.raises(ValueError, match="stayed busy"):
            campaign_sync.sync_campaign(home, "demo", live=True)
    assert "mcp-composio" not in toolsets(home)
    assert plan_reviews() == []

    campaign_sync.sync_campaign(home, "demo", live=True)
    assert "mcp-composio" in toolsets(home)
    assert card(task_id).status == "running"
