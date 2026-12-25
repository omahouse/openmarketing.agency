"""A blocked card can wait for the person to connect campaign tools; the sync that brings the connection to the roles
resumes it, with a comment that says so, and it leaves Approvals without anyone answering it."""

from hashlib import sha256
import json
from threading import Lock

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli.config import atomic_config_replace
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.connect_waits import AUTHOR
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.sync import sync_campaign
from hermes_cli.oma_workspace import server
from hermes_cli.oma_workspace.blocked_tasks import blocker
from plugins.kanban.dashboard.plugin_api import _compact_task_detail
from tests import oma_campaign_fixtures
import tools.kanban_tools  # registers the kanban tools
from tools.registry import registry

bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"
PUBLISHER = "demo__publisher"
REASON = "Connect YouTube in Campaign -> Tools so the approved film can go to the channel."


@pytest.fixture
def campaign(bundle, monkeypatch):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_replace(home / "config.yaml", {"mcp_servers": {"composio": {
        "url": "https://backend.composio.dev/tool_router/v3/router/mcp", "headers": {"x-api-key": "${COMPOSIO_API_KEY}"}}}})
    (home / ".env").write_text("COMPOSIO_API_KEY=ak_fixture\n")
    atomic_config_replace(path, {**read_mapping(path), "integrations": ["youtube", "github", "linkedin"],
                                 "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    monkeypatch.setattr(server, "query_campaign_composio", lambda _root, slugs, **_: (True, dict.fromkeys(slugs, True), None))
    monkeypatch.setattr(server, "check_tools", lambda *args, **kwargs: None)
    monkeypatch.setenv("HERMES_PROFILE", PUBLISHER)
    monkeypatch.setenv("HERMES_KANBAN_BOARD", BOARD)

    def connect(tool):
        server.update_campaign_integration_connection(source, "demo", {
            "revision": sha256(path.read_bytes()).hexdigest(), "integration_id": tool, "binding": {"source": "composio"},
        }, Lock())
        sync_campaign(home, "demo")

    return connect


def _claimed(monkeypatch, title="Publish the approved film"):
    with connect_closing(board=BOARD) as conn:
        task_id = kb.create_task(conn, title=title, assignee=PUBLISHER)
        claim = kb.claim_task(conn, task_id, expect_assignee=PUBLISHER)
    monkeypatch.setenv("HERMES_KANBAN_TASK", task_id)
    monkeypatch.setenv("HERMES_KANBAN_RUN_ID", str(claim.current_run_id))
    return task_id


def _block(**extra):
    return json.loads(registry.dispatch("kanban_block", {
        "reason": REASON, "user_summary": "Connect YouTube to publish the film.", "kind": "needs_input", **extra}))


def _card(task_id):
    with connect_closing(board=BOARD) as conn:
        task = kb.get_task(conn, task_id)
        detail = _compact_task_detail(conn, task)
        return task, blocker(detail["task"], detail)["block"], kb.list_comments(conn, task_id)


def test_the_sync_that_connects_the_tools_a_card_waits_for_resumes_it(campaign, monkeypatch):
    task_id = _claimed(monkeypatch)
    blocked = _block(tools=["youtube", "github"])
    assert blocked["status"] == "blocked" and blocked["waits_for_tools"] == ["github", "youtube"]
    _, block, _ = _card(task_id)
    assert block["tools"] == [{"id": "youtube", "name": "YouTube"}, {"id": "github", "name": "GitHub"}]

    campaign("linkedin")  # A tool the card doesn't wait for.
    campaign("github")  # One of two.
    task, _, comments = _card(task_id)
    assert task.status == "blocked" and not any(comment.author == AUTHOR for comment in comments)

    campaign("youtube")
    task, block, comments = _card(task_id)
    assert task.status == "ready" and block is None
    assert comments[-1].author == AUTHOR
    assert comments[-1].body.startswith("YouTube and GitHub are connected to the campaign now.")
    with connect_closing(board=BOARD) as conn:
        assert "YouTube and GitHub are connected" in kb.build_worker_context(conn, task_id)


def test_a_card_made_blocked_for_a_connection_resumes_the_same_way(campaign, monkeypatch):
    monkeypatch.delenv("HERMES_KANBAN_TASK", raising=False)
    made = json.loads(registry.dispatch("kanban_create", {
        "title": "Connect the YouTube channel", "assignee": PUBLISHER, "initial_status": "blocked",
        "block_reason": REASON, "user_summary": "Connect YouTube to publish the films.", "tools": ["youtube"]}))
    assert made["waits_for_tools"] == ["youtube"]
    assert _card(made["task_id"])[1]["tools"] == [{"id": "youtube", "name": "YouTube"}]

    campaign("youtube")
    task, _, comments = _card(made["task_id"])
    assert task.status == "ready"
    assert comments[-1].body.startswith("YouTube is connected to the campaign now.")


def test_a_card_that_already_resumed_is_left_alone_by_later_syncs(campaign, monkeypatch):
    task_id = _claimed(monkeypatch)
    _block(tools=["youtube"])
    with connect_closing(board=BOARD) as conn:
        kb.add_comment(conn, task_id, "me@x.com", "Skip YouTube, post the guide only.")
        assert kb.unblock_task(conn, task_id)
    campaign("youtube")
    task, _, comments = _card(task_id)
    assert task.status == "ready" and not any(comment.author == AUTHOR for comment in comments)


@pytest.mark.parametrize(("extra", "problem"), [
    ({"tools": ["youtube"], "kind": "dependency"}, "only for kind='needs_input'"),
    ({"tools": ["tiktok"]}, "not among this campaign's tools"),
    ({"tools": []}, "list of 1-8"),
    ({"tools": "youtube"}, "list of 1-8"),
])
def test_tools_are_refused_unless_a_needs_input_card_names_the_campaigns_own(campaign, monkeypatch, extra, problem):
    task_id = _claimed(monkeypatch)
    assert problem in _block(**extra)["error"]
    assert _card(task_id)[0].status == "running"


def test_a_card_cannot_wait_for_a_tool_the_campaign_has_connected(campaign, monkeypatch):
    campaign("youtube")
    task_id = _claimed(monkeypatch)
    assert "connected to the campaign already" in _block(tools=["youtube"])["error"]
    assert _card(task_id)[0].status == "running"
    # One tool still missing is enough to wait for: the connected one changes nothing.
    assert _block(tools=["youtube", "github"])["waits_for_tools"] == ["github", "youtube"]
    campaign("github")
    assert _card(task_id)[0].status == "ready"


def test_tools_need_a_campaign_board_and_a_blocked_create(campaign, monkeypatch):
    monkeypatch.delenv("HERMES_KANBAN_TASK", raising=False)
    made = json.loads(registry.dispatch("kanban_create", {
        "title": "Publish", "assignee": PUBLISHER, "user_summary": "Publish the film.", "tools": ["youtube"]}))
    assert "only for initial_status='blocked'" in made["error"]
    monkeypatch.setenv("HERMES_KANBAN_BOARD", "default")
    elsewhere = json.loads(registry.dispatch("kanban_create", {
        "title": "Connect YouTube", "assignee": PUBLISHER, "user_summary": "Connect YouTube.", "initial_status": "blocked",
        "block_reason": REASON, "tools": ["youtube"], "board": "default"}))
    assert "only a card on a campaign board" in elsewhere["error"]


def _other_campaign(source, tools, connections):
    other = source / "campaigns/content"
    other.mkdir()
    (other / "config.yaml").write_text(json.dumps({
        "id": "content", "name": "Search Content", "description": "Test.", "orchestrator": "content__orchestrator",
        "agents": ["content__orchestrator"], "goals": ["Grow"], "plans": ["Write"], "integrations": tools,
        "integration_connections": connections}), encoding="utf-8")


def test_a_card_can_wait_for_a_tool_another_campaign_connects_until_the_owner_adds_it(bundle, campaign, monkeypatch):
    _home, source, _main = bundle
    _other_campaign(source, ["notion"], {"composio": {"source": "composio", "integrations": ["notion"]}})
    task_id = _claimed(monkeypatch)
    assert _block(tools=["notion"])["waits_for_tools"] == ["notion"]
    assert _card(task_id)[1]["tools"] == [{"id": "notion", "name": "Notion"}]

    # The owner adds Notion in Campaign -> Tools and reuses the same connection; the sync resumes the card.
    path = source / "campaigns/demo/config.yaml"
    server.update_campaign_integrations(source, "demo", {
        "revision": sha256(path.read_bytes()).hexdigest(), "integration_id": "notion", "action": "add"}, Lock())
    campaign("notion")
    task, _, comments = _card(task_id)
    assert task.status == "ready"
    assert comments[-1].body.startswith("Notion is connected to the campaign now.")


def test_a_tool_nothing_connects_is_still_no_blocker(bundle, campaign, monkeypatch):
    _home, source, _main = bundle
    # Declared but without a source elsewhere: nothing to reuse.
    _other_campaign(source, ["notion"], {})
    task_id = _claimed(monkeypatch)
    error = _block(tools=["notion"])["error"]
    assert "not among this campaign's tools" in error and "a missing connection is never a blocker" in error
    assert _card(task_id)[0].status == "running"


def test_a_campaign_agent_reads_the_workspace_tools_of_its_own_campaign_only(bundle, campaign, capsys, monkeypatch):
    home, source, main = bundle
    _other_campaign(source, ["notion"], {"composio": {"source": "composio", "integrations": ["notion"]}})
    monkeypatch.setattr(server, "composio_accounts", lambda _root, slugs: {"notion": [
        {"id": "notion_blue-fox", "name": "Acme workspace", "default": True, "person": "acme"}]})
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / PUBLISHER))
    assert main(["workspace-tools"]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result["campaign_id"] == "demo"
    assert result["tools"] == [{"id": "notion", "name": "Notion", "this_campaign": "not added", "elsewhere": [
        {"source": "composio", "account": "Acme workspace", "used_in": ["Search Content"], "works": True}]}]
    assert main(["workspace-tools", "content"]) == 1
    assert "their own campaign only" in capsys.readouterr().err
