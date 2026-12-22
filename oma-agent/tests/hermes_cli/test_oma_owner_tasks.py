"""The owner takes a task off their list from the chat."""

import pytest

from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications
from tests import oma_campaign_fixtures
from tests.hermes_cli.test_oma_blocked_publications import _approved, _card, clock
from tests.hermes_cli.test_oma_social_publishing import _campaign

__all__ = ["clock"]
bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"


def _task(blocked=True) -> str:
    with connect_closing(board=BOARD) as conn:
        task = kanban_db.create_task(conn, title="Comment on today's launches", assignee="demo__orchestrator")
        if blocked:
            assert kanban_db.block_task(conn, task, kind="needs_input", reason="Post five comments.")
    return task


@pytest.mark.parametrize(("action", "blocked", "status"), [
    ("dismiss", True, "archived"), ("done", True, "done"), ("stop", False, "blocked")])
def test_the_owner_clears_a_task(bundle, clock, action, blocked, status):
    _campaign(bundle)
    task = _task(blocked)
    assert bundle[2](["task", action, "demo", task]) == 0
    assert _card(task).status == status


def test_a_task_that_sends_an_approved_post_is_not_dismissed(bundle, clock, capsys):
    home = _campaign(bundle)
    item = _approved(home)
    assert bundle[2](["task", "dismiss", "demo", item["task_id"]]) == 1
    assert _card(item["task_id"]).status == "ready"
    assert publications.list_publications(home, "demo", id=item["id"])["publications"][0]["status"] == "approved"


@pytest.mark.parametrize("name", ["HERMES_KANBAN_TASK", "HERMES_CRON_SESSION"])
def test_only_the_owners_chat_clears_a_task(bundle, clock, monkeypatch, capsys, name):
    _campaign(bundle)
    task = _task()
    monkeypatch.setenv(name, "1")
    assert bundle[2](["task", "dismiss", "demo", task]) == 1 and "Only the default agent" in capsys.readouterr().err
    assert _card(task).status == "blocked"
