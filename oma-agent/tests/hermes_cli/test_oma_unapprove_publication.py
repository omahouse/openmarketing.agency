"""Undo approval: while nothing has gone out, a person's approval can be taken back. The publication waits for approval
again (same revision, copy, account and release time) and its delivery card is archived and unlinked, so no
follow-up fires; approving it again queues one fresh card."""

import pytest

from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_workspace.server import WorkspaceError, campaign_publications
from tests import oma_campaign_fixtures
from tests.hermes_cli.test_oma_blocked_publications import (
    BOARD, _approved, _blocked, _card, _cards, _listed, clock,  # clock is a fixture these tests use
)
from tests.hermes_cli.test_oma_social_publishing import AUTHOR, PUBLISHER, _campaign, _post, _running_claim

bundle = oma_campaign_fixtures.bundle


def _undo(home, item: dict, **overrides) -> dict:
    request = {"revision": item["revision"], "schedule_version": item["schedule_version"], "approver": "owner",
               **overrides}
    return campaign_publications(home / "oma", "demo", publication_id=item["id"], operation="unapprove",
                                 request=request)


def _open_publisher_cards() -> list:
    return [card for card in _cards(created_by="oma-publications") if card.status != "archived"]


@pytest.mark.parametrize("card_state", ["held", "ready", "blocked"])
def test_undo_returns_it_to_approval_and_archives_its_card_without_a_follow_up(bundle, clock, card_state):
    home = _campaign(bundle)
    if card_state == "blocked":
        item = _blocked(home)
    else:
        item = _listed(home, _approved(home, "2035-01-01T09:00:00+00:00" if card_state == "held" else None)["id"])
    assert _card(item["task_id"]).status == {"held": "scheduled"}.get(card_state, card_state)
    undone = _undo(home, item)
    assert (undone["status"], undone["revision"], undone["task_id"], undone["approval"]) == (
        "pending_approval", item["revision"], None, None)
    assert undone["content"] == item["content"] and undone["account"] == item["account"]
    assert undone["scheduled_at"] == item["scheduled_at"] and undone["result"] is None
    assert _card(item["task_id"]).status == "archived"
    assert not _cards(created_by="oma-completion-follow-up")
    assert "delivery_state" not in _listed(home, item["id"])


def test_approving_again_queues_exactly_one_new_card(bundle, clock):
    home = _campaign(bundle)
    item = _listed(home, _approved(home)["id"])
    undone = _undo(home, item)
    again = publications.approve_publication(home, "demo", item["id"], undone["revision"], "owner",
                                             schedule_version=undone["schedule_version"])
    [card] = _open_publisher_cards()
    assert again["status"] == "approved" and card.id == again["task_id"] != item["task_id"]
    assert card.status == "ready" and again["delivery_state"] == "queued"


def test_undo_is_refused_once_it_is_going_out_or_settled(bundle, clock):
    home = _campaign(bundle)
    item = _listed(home, _approved(home)["id"])
    with connect_closing(board=BOARD) as conn:
        dispatch_once(conn, board=BOARD, spawn_fn=lambda *_, **__: None)
    assert _card(item["task_id"]).status == "running"
    # Its card is running, even before the publisher claims it.
    with pytest.raises(WorkspaceError, match="already going out") as running:
        _undo(home, item)
    assert running.value.status == 409
    token = publications.claim_publication(home, "demo", PUBLISHER, item["id"], 1)["claim_token"]
    with pytest.raises(WorkspaceError, match="already going out"):
        _undo(home, item)
    publications.finish_publication(home, "demo", PUBLISHER, item["id"], 1, token, {"provider_id": "1"})
    with pytest.raises(WorkspaceError, match="already went out") as published:
        _undo(home, item)
    assert published.value.status == 409
    with connect_closing(board=BOARD) as conn:
        card = kanban_db.get_task(conn, item["task_id"])
        assert kanban_db.complete_task(conn, card.id, summary="Sent.", expected_run_id=card.current_run_id)
    other = _approved(home)
    _, token = _running_claim(home, other)
    publications.finish_publication(home, "demo", PUBLISHER, other["id"], 1, token, {"error": "Rejected."})
    with pytest.raises(WorkspaceError, match="already went out or was settled"):
        _undo(home, _listed(home, other["id"]))
    assert _listed(home, item["id"])["status"] == "published"


def test_undo_is_refused_for_a_stale_click_or_a_draft_not_approved(bundle, clock):
    home = _campaign(bundle)
    item = _listed(home, _approved(home)["id"])
    with pytest.raises(WorkspaceError, match="revision"):
        _undo(home, item, revision=item["revision"] + 1)
    with pytest.raises(WorkspaceError) as stale:
        _undo(home, item, schedule_version=item["schedule_version"] + 1)
    assert stale.value.status == 409
    assert _card(item["task_id"]).status == "ready" and _listed(home, item["id"])["status"] == "approved"
    pending = publications.save_publication(home, "demo", AUTHOR, {**_post("x", "Other words."), "account": {"id": "2"}})
    with pytest.raises(WorkspaceError, match="not approved"):
        _undo(home, pending)


def test_undo_is_refused_where_the_campaign_approves_by_itself(bundle, clock):
    home = _campaign(bundle, "yolo")
    item = _listed(home, _approved(home)["id"])
    assert item["approval"]["source"] == "automatic"
    with pytest.raises(publications.PublicationError, match="approves publications itself") as refused:
        publications.unapprove_publication(home, "demo", item["id"], 1, item["schedule_version"], "owner")
    assert refused.value.status == 409 and _card(item["task_id"]).status == "ready"
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.get_task(conn, item["task_id"]).status == "ready"
