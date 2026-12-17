"""The default agent's one-call view of every campaign: what needs the owner, the team's work and the posts."""

import json

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.overview import overview
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"
ORCHESTRATOR, WORKER, _ = oma_campaign_fixtures.DEMO_AGENTS
POST = {"kind": "post", "platform": "x", "account": {"id": "fixture"}, "content": {"text": "Launch day " * 40},
        "scheduled_at": "2035-01-01T00:00:00Z"}


@pytest.fixture
def campaign(bundle):
    home, source, main = bundle
    config = source / "campaigns/demo/config.yaml"
    atomic_config_write(config, {**read_mapping(config), "model": "provider/test-model", "mode": "approve"})
    assert main(["install", "demo"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    return home, main


def test_overview_shows_what_needs_the_owner_the_work_and_the_posts(campaign, capsys):
    home, main = campaign
    draft = publications.save_publication(home, "demo", WORKER, POST)
    with connect_closing(board=BOARD) as conn:
        asked = kb.create_task(conn, title="Grant Search Console access", assignee=WORKER)
        claim = kb.claim_task(conn, asked, expect_assignee=WORKER)
        assert kb.block_task(conn, asked, kind="needs_input", reason="Add OMA's Google account as a user.",
                             expected_run_id=claim.current_run_id)
        kb.create_task(conn, title="Draft the newsletter", assignee=WORKER)

    capsys.readouterr()
    assert main(["overview"]) == 0
    result = json.loads(capsys.readouterr().out)
    assert result == overview(home) | {"as_of": result["as_of"]}
    [demo] = result["campaigns"]
    assert (demo["id"], demo["lifecycle_state"], demo["mode"]) == ("demo", "resumed", "approve")

    [approval] = demo["needs_you"]["approvals"]
    assert approval["id"] == draft["id"] and approval["url"].endswith(f"/approvals/demo/{draft['id']}")
    assert len(approval["text"]) == 100
    assert [(q["title"], q["question"]) for q in demo["needs_you"]["questions"]] == [
        ("Grant Search Console access", "Add OMA's Google account as a user.")]
    assert result["totals"]["approvals"] == 1 and result["totals"]["questions"] == 1
    assert demo["needs_you"]["your_steps"] == [] and result["totals"]["late_steps"] == 0

    active = {task["title"]: task for task in demo["work"]["active"]}
    assert active["Draft the newsletter"]["role"] == "worker"
    assert "Grant Search Console access" not in active
    assert demo["publications"]["counts"] == {"pending_approval": 1}
    [recent] = demo["publications"]["recent"]
    assert (recent["status"], recent["platform"], recent["kind"]) == ("pending_approval", "x", "post")
    assert "content" not in recent and "account" not in recent


def test_overview_with_no_campaigns(bundle):
    home, _, _ = bundle
    assert overview(home)["campaigns"] == []
