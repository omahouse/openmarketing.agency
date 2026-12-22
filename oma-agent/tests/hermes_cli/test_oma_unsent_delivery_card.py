"""A delivery card can't be completed, or archived before it blocked, while the approved publication it delivers was
never claimed: nothing else would send it, so it would stay approved and unsent for good. The publisher delivers it, or
blocks its card for the owner, who cancels the post in Approvals to stop it."""

import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from agent.delegation_context import DELEGATED_CHILD_ENV_MARKER
from hermes_cli import kanban, kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs
from hermes_cli.oma_workspace.server import WorkspaceError, update_workspace_task
from tests.hermes_cli import test_oma_blocked_publications as blocked, test_oma_directory_listings as listings
from tests.hermes_cli.test_oma_blocked_publications import BOARD, _approved, _card, _listed
from tests.hermes_cli.test_oma_social_publishing import PUBLISHER, _campaign
from tests.plugins.test_kanban_dashboard_plugin import _load_plugin_router
import tools.kanban_tools  # registers the kanban tools
from tools.registry import registry

bundle, clock, directory_campaign = blocked.bundle, blocked.clock, listings.directory_campaign


def _work_on(monkeypatch, task: str) -> None:
    """The publisher's run for *task*, started by the dispatcher unless it is running."""
    with connect_closing(board=BOARD) as conn:
        if kanban_db.get_task(conn, task).status != "running":
            assert task in [card for card, *_ in dispatch_once(conn, board=BOARD, spawn_fn=lambda *_, **__: None).spawned]
    for name, value in (("HERMES_PROFILE", PUBLISHER), ("HERMES_KANBAN_BOARD", BOARD), ("HERMES_KANBAN_TASK", task),
                        ("HERMES_KANBAN_RUN_ID", str(_card(task).current_run_id))):
        monkeypatch.setenv(name, value)


def _tool(name: str, **args) -> dict:
    return json.loads(registry.dispatch(name, args))


@pytest.mark.parametrize("mode", ["approve", "yolo"])
def test_the_publisher_cannot_complete_a_card_whose_post_it_never_claimed(bundle, clock, monkeypatch, mode):
    home = _campaign(bundle, mode)
    approved = _approved(home)
    task = approved["task_id"]
    _work_on(monkeypatch, task)
    refused = _tool("kanban_complete", summary="Nothing to do here.")
    assert "isn't claimed" in refused.get("error", "") and "kanban_block" in refused["error"], refused
    assert _card(task).status == "running"
    assert (_listed(home, approved["id"])["status"], _listed(home, approved["id"])["delivery_state"]) == (
        "approved", "going_out")
    # It delivers the post after all, and closes the card.
    claim = publications.claim_publication(home, "demo", PUBLISHER, approved["id"], 1)
    publications.finish_publication(home, "demo", PUBLISHER, approved["id"], 1, claim["claim_token"], {"provider_id": "1"})
    assert "error" not in _tool("kanban_complete", summary="Published.")
    assert _card(task).status == "done" and _listed(home, approved["id"])["status"] == "published"


def test_a_publisher_that_cannot_send_it_blocks_the_card_for_the_owner(bundle, clock, monkeypatch):
    home = _campaign(bundle)
    approved = _approved(home)
    _work_on(monkeypatch, approved["task_id"])
    assert "error" in _tool("kanban_complete", summary="X is not connected.")
    assert "error" not in _tool("kanban_block", reason="X is not connected.", kind="needs_input",
                                user_summary="Connect X to publish the post.")
    shown = _listed(home, approved["id"])
    assert (shown["status"], shown["delivery_state"], shown["blocked_reason"]) == ("approved", "blocked",
                                                                                 "X is not connected.")


def test_a_post_waiting_for_its_new_time_still_completes_its_old_card(bundle, clock, monkeypatch):
    home = _campaign(bundle)
    approved = _approved(home)
    _work_on(monkeypatch, approved["task_id"])
    claim = publications.claim_publication(home, "demo", PUBLISHER, approved["id"], 1)
    publications.retry_publication(home, "demo", PUBLISHER, approved["id"], 1, claim["claim_token"],
                                   "2035-01-01T00:30:00Z", "Rate limited.")
    assert "error" not in _tool("kanban_complete", summary="Rate limited.")
    recover_publication_handoffs(home)
    held = _listed(home, approved["id"])
    assert held["delivery_state"] == "held" and held["task_id"] != approved["task_id"]


def test_a_listing_held_for_a_later_try_is_parked_not_completed(directory_campaign, monkeypatch):
    home, _ = directory_campaign
    publication_id, token = listings._claimed_browser_listing(home)
    task = publications.get_publication(home, "demo", PUBLISHER, publication_id)["task_id"]
    now = listings._frozen_clock(monkeypatch)
    with monkeypatch.context() as fenced:
        fenced.setenv(DELEGATED_CHILD_ENV_MARKER, str(kanban_db.kanban_home()))
        waiting = publications.retry_publication(home, "demo", PUBLISHER, publication_id, 1, token,
                                                 (now[0] + listings.timedelta(hours=1)).isoformat(), "The form fails")
    _work_on(monkeypatch, task)
    refused = _tool("kanban_complete", summary="Trying again in an hour.")
    assert "kanban_schedule" in refused.get("error", ""), refused
    assert "error" not in _tool("kanban_schedule", reason=waiting["park_card"]["reason"])
    assert _card(task).status == "scheduled"
    now[0] += listings.timedelta(hours=1, minutes=1)
    listings._reclaim(home, publication_id, task)


@pytest.mark.parametrize("action", ["complete", "archive"])
def test_the_owner_is_sent_to_approvals_to_stop_an_unsent_post(bundle, clock, action):
    home = _campaign(bundle)
    approved = _approved(home)
    task = approved["task_id"]
    with pytest.raises(WorkspaceError, match="hasn't gone out.*cancel it in Approvals") as refused:
        update_workspace_task(BOARD, task, {"action": action, "author": "me@x.com"})
    assert refused.value.status == 409 and _card(task).status == "ready"
    publications.delete_publication(home, "demo", approved["id"], 1, "me@x.com")
    assert _card(task).status == "archived"
    # Once it went out, the card closes as any other.
    sent = _approved(home)
    _, token = blocked._running_claim(home, sent)
    publications.finish_publication(home, "demo", PUBLISHER, sent["id"], 1, token, {"provider_id": "1"})
    assert update_workspace_task(BOARD, sent["task_id"], {"action": action, "author": "me@x.com"}) == {
        "status": {"complete": "done", "archive": "archived"}[action]}


def test_the_owner_can_still_close_a_blocked_delivery(bundle, clock):
    """In yolo mode OMA approved the post, so there is no approval to undo: closing the card is the way to give up."""
    home = _campaign(bundle, "yolo")
    task = _approved(home)["task_id"]
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.block_task(conn, task, reason="X is not connected.", kind="needs_input")
    assert update_workspace_task(BOARD, task, {"action": "archive", "author": "me@x.com"}) == {"status": "archived"}


@pytest.mark.parametrize("command", ["complete {} --result 'Nothing to do.'", "archive {}"])
def test_the_command_line_refuses_to_close_an_unsent_delivery(bundle, clock, monkeypatch, command):
    home = _campaign(bundle)
    task = _approved(home)["task_id"]
    monkeypatch.setenv("HERMES_KANBAN_BOARD", BOARD)
    assert "cancel it in Approvals" in kanban.run_slash(command.format(task))
    assert _card(task).status == "ready"


@pytest.mark.parametrize("status", ["done", "archived"])
def test_the_agents_own_dashboard_refuses_to_close_an_unsent_delivery(bundle, clock, status):
    home = _campaign(bundle)
    task = _approved(home)["task_id"]
    app = FastAPI()
    app.include_router(_load_plugin_router(), prefix="/api/plugins/kanban")
    client, query = TestClient(app), {"board": BOARD}
    refused = client.patch(f"/api/plugins/kanban/tasks/{task}", params=query, json={"status": status})
    assert refused.status_code == 400 and "cancel it in Approvals" in refused.json()["detail"]
    change = {"archive": True} if status == "archived" else {"status": status}
    [entry] = client.post("/api/plugins/kanban/tasks/bulk", params=query, json={"ids": [task], **change}).json()["results"]
    assert not entry["ok"] and "cancel it in Approvals" in entry["error"]
    assert _card(task).status == "ready"
