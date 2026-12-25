"""A campaign's pull request goes through the same approval as a publication before the publisher opens it."""

from datetime import UTC, datetime
import json
from pathlib import Path

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace.attention import read_attention
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"


def _pull_request(**changes) -> dict:
    return {"kind": "pull-request", "platform": "github", "account": {"id": "acme/site"},
            "target": {"id": "main", "url": "https://github.com/acme/site"},
            "content": {"title": "Server-render the pricing table",
                        "text": "Render the table on the server so crawlers see it.\n\n```diff\n- 'use client'\n```"},
            "outcome": "Let Google read your prices",
            "scheduled_at": publications._now(), **changes}


def _opened(home: Path, saved: dict) -> dict:
    """Approve a saved change and record the pull request its publisher opened."""
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    with connect_closing(board="campaign-demo") as conn:
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda *_, **__: None)
    claim = publications.claim_publication(home, "demo", PUBLISHER, saved["id"], 1)
    return publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 1, claim["claim_token"],
                                           {"provider_id": "42", "url": "https://github.com/acme/site/pull/42"})


def _merge_card():
    with connect_closing(board="campaign-demo") as conn:
        [card] = [task for task in kanban_db.list_tasks(conn) if task.created_by == publications.MERGE_AUTHOR]
        event = kanban_db.latest_block_event(conn, card.id)
        assert event is not None
        return card, json.loads(event["payload"])


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 1, tzinfo=UTC).isoformat())


def _campaign(bundle, mode: str) -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": mode})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


@pytest.mark.parametrize("mode", ["approve", "control"])
def test_a_pull_request_waits_for_a_person_before_the_publisher_opens_it(bundle, clock, mode):
    home = _campaign(bundle, mode)
    saved = publications.save_publication(home, "demo", AUTHOR, _pull_request())
    assert saved["status"] == "pending_approval" and saved["task_id"] is None
    with pytest.raises(publications.PublicationError):
        publications.claim_publication(home, "demo", PUBLISHER, saved["id"], 1)

    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    assert approved["approval"]["source"] == "human" and approved["task_id"]
    with connect_closing(board="campaign-demo") as conn:
        card = kanban_db.get_task(conn, approved["task_id"])
        assert card is not None and card.body
        assert card.assignee == PUBLISHER and card.title == f"Open pull request {saved['id']}"
        assert "never merge" in card.body and "Never push to the base branch" in card.body
        spawned = []
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda task, *_, **__: spawned.append(task.id))
        assert spawned == [approved["task_id"]]
    claim = publications.claim_publication(home, "demo", PUBLISHER, saved["id"], 1)
    receipt = {"provider_id": "42", "url": "https://github.com/acme/site/pull/42"}
    opened = publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 1, claim["claim_token"], receipt)
    assert opened["status"] == "published" and opened["result"]["url"].endswith("/pull/42")

    # The person is asked to merge it on GitHub, once, even when the receipt is replayed. OMA never offers to merge.
    publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 1, claim["claim_token"], receipt)
    with connect_closing(board="campaign-demo") as conn:
        merges = [task for task in kanban_db.list_tasks(conn) if task.created_by == publications.MERGE_AUTHOR]
        assert len(merges) == 1
        [merge] = merges
        assert merge.status == "blocked" and merge.block_kind == "needs_input" and merge.assignee == PUBLISHER
        # The heading is what the change does for them; what to do on GitHub comes after it.
        assert merge.title == "Let Google read your prices" and merge.body and "Only the person merges" in merge.body
        event = kanban_db.latest_block_event(conn, merge.id)
        assert event is not None and "https://github.com/acme/site/pull/42" in event["payload"]
        assert json.loads(event["payload"])["options"] == ["Done", "I don't want this"]
    [alert] = [item for item in read_attention(home, "blocker")[0] if item.key[1] == merge.id]
    assert "https://github.com/acme/site/pull/42" in alert.reason and alert.needs_input

    # The person's own "merge it" hands the card to the publisher once it has finished opening the pull request, in
    # control mode too: only a person unblocks it.
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.complete_task(conn, approved["task_id"], result="Opened pull request 42.")
        kanban_db.add_comment(conn, merge.id, "operator", "merge it yourself")
        assert kanban_db.unblock_task(conn, merge.id)
        spawned = []
        for _ in range(3):  # Completing the delivery card also queues the orchestrator's follow-up.
            dispatch_once(conn, board="campaign-demo", spawn_fn=lambda task, *_, **__: spawned.append(task.id))
        assert merge.id in spawned

    # Replayed once more, the receipt leaves the answered card at work.
    publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 1, claim["claim_token"], receipt)
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.get_task(conn, merge.id).status == "running"


def test_a_pull_request_approved_hours_after_it_was_written_opens_at_once(bundle, clock, monkeypatch):
    home = _campaign(bundle, "approve")
    saved = publications.save_publication(home, "demo", AUTHOR, _pull_request())
    # The owner reviews it the next day: a pull request has no release time to miss, so Approve is not refused.
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 2, tzinfo=UTC).isoformat())
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    assert approved["status"] == "approved" and approved["task_id"]
    with connect_closing(board="campaign-demo") as conn:
        card = kanban_db.get_task(conn, approved["task_id"])
        assert card is not None and card.status == "ready"


def test_a_yolo_campaign_opens_its_pull_request_without_asking(bundle, clock):
    home = _campaign(bundle, "yolo")
    saved = publications.save_publication(home, "demo", AUTHOR, _pull_request())
    assert saved["status"] == "approved" and saved["approval"]["source"] == "automatic" and saved["task_id"]


@pytest.mark.parametrize("changes", [
    {"platform": "gitlab"},
    {"account": {"id": "not-a-repository"}},
    {"target": {"id": "main", "url": "https://example.com/acme/site"}},
    {"content": {"text": "No title."}},
])
def test_a_pull_request_names_its_github_repository_base_branch_and_title(bundle, clock, changes):
    home = _campaign(bundle, "approve")
    with pytest.raises(ValueError):
        publications.save_publication(home, "demo", AUTHOR, _pull_request(**changes))


@pytest.mark.parametrize("outcome", [None, "   ", "Merge pull request #8", "Merge the docs fix", "Fixes the links from #6", "Open a PR for the docs"])
def test_a_website_change_needs_a_heading_that_says_its_result(bundle, clock, outcome):
    home = _campaign(bundle, "approve")
    draft = {key: value for key, value in _pull_request(outcome=outcome).items() if value is not None}
    with pytest.raises(ValueError, match="outcome"):
        publications.save_publication(home, "demo", AUTHOR, draft)


@pytest.mark.parametrize("outcome", ["Make the PDF merge page load faster", "Fix the GitHub link in your footer"])
def test_a_heading_may_name_the_brands_own_subject(bundle, clock, outcome):
    saved = publications.save_publication(_campaign(bundle, "approve"), "demo", AUTHOR, _pull_request(outcome=outcome))
    assert saved["outcome"] == outcome


def test_only_a_website_change_takes_an_outcome(bundle, clock):
    home = _campaign(bundle, "approve")
    with pytest.raises(ValueError):
        publications.save_publication(home, "demo", AUTHOR, {
            "kind": "post", "platform": "x", "account": {"id": "acme"}, "content": {"text": "Hello."},
            "outcome": "Let Google read your prices", "scheduled_at": publications._now()})


def test_the_merge_card_says_the_github_step_in_plain_words(bundle, clock):
    home = _campaign(bundle, "approve")
    _opened(home, publications.save_publication(home, "demo", AUTHOR, _pull_request()))
    card, asked = _merge_card()
    assert asked["reason"] == ("This change is ready on [GitHub](https://github.com/acme/site/pull/42). Open it, check it and press "
                               "\"Merge pull request\". Then pick \"Done\" here. OMA does not merge it.")
    # A "Done" on a pull request that is still open asks again, and says so.
    assert "not on your site yet" in card.body and "it is still open" in card.body


def test_a_change_saved_before_outcomes_still_gets_a_plain_heading(bundle, clock, monkeypatch):
    home = _campaign(bundle, "approve")
    with monkeypatch.context() as before:
        before.setattr(publications.website_changes, "outcome_problem", lambda draft: None)
        old = _pull_request()
        del old["outcome"]
        saved = publications.save_publication(home, "demo", AUTHOR, old)
    _opened(home, saved)
    card, asked = _merge_card()
    assert card.title == "A change to your website is ready"
    assert 'On GitHub it is called "Server-render the pricing table".' in asked["reason"]
