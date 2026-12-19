"""The owner skips a draft that waits for their OK, with or without saying why. It leaves the campaign like a rejected
draft, History says they skipped it and why, Put back restores it, the team lead hears the reason at once, and the
day's learn step counts the reasons that repeat."""

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import history, publications, skips
from hermes_cli.oma_campaigns.learning import learn_step
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import server
from hermes_cli.oma_workspace.errors import WorkspaceError
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
LEAD = "demo__orchestrator"
ACCOUNT = {"id": "1784", "name": "Shiva", "handle": "shiva.r"}


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2035, 1, 1, tzinfo=UTC)]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())
    return now


@pytest.fixture
def campaign(bundle, clock):
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home, cli


@pytest.fixture
def home(campaign) -> Path:
    return campaign[0]


def _save(home: Path, text: str) -> dict:
    return publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "account": ACCOUNT, "content": {"text": text},
        "scheduled_at": "2035-01-09T09:00:00+00:00"})


def _skip(home: Path, draft: dict, skip: object) -> dict:
    """The Console's Skip: the reviewer's no to the draft (``delete``), with the owner's skip."""
    return server.campaign_publications(home / "oma", "demo", publication_id=draft["id"], operation="delete",
                                        request={"revision": draft["revision"], "approver": "user-1", "skip": skip})


def _notes() -> list:
    with connect_closing(board="campaign-demo") as conn:
        return [card for card in kanban_db.list_tasks(conn) if card.created_by == skips.AUTHOR]


def _comments(card_id: str) -> list[str]:
    with connect_closing(board="campaign-demo") as conn:
        return [comment.body for comment in kanban_db.list_comments(conn, card_id)]


def _tick(clock, minutes: int = 1) -> None:
    clock[0] += timedelta(minutes=minutes)


def test_a_skip_with_a_reason_is_kept_shown_and_told_to_the_team_lead(home, clock):
    draft = _save(home, "Our plan is 40% off this week only. Buy now!")
    _tick(clock)
    stopped = _skip(home, draft, {"why": ["too_salesy", "off_brand"], "note": "  Feels like\nan ad. "})
    assert stopped == {"id": draft["id"], "revision": 1, "deleted": True, "stopped": "skipped"}
    with pytest.raises(publications.PublicationError):
        publications.get_publication(home, "demo", AUTHOR, draft["id"])

    # History: "You skipped …", with the reasons in the Console's order and the owner's own words.
    [row] = history.campaign_history(home)["items"]
    assert (row["event"], row["actor"], row["by"]) == ("skipped", "person", "user-1")
    assert row["reason"] == "Off-brand · Too salesy · “Feels like an ad.”"
    assert row["publication"]["status"] == "stopped"

    # The skip log keeps why, never the post's words.
    (logged,) = skips.skipped_publications(home, "demo")
    assert (logged["why"], logged["note"], logged["by"]) == (["off_brand", "too_salesy"], "Feels like an ad.", "user-1")
    assert "40%" not in json.dumps(logged)

    # The team lead hears it at once, on its own board, with what to do and what never to do.
    [card] = _notes()
    assert card.assignee == LEAD and card.status in ("ready", "todo") and card.title == skips.TITLE
    assert "> Our plan is 40% off this week only. Buy now!" in card.body
    assert "Why: Off-brand, Too salesy." in card.body and "Their words:\n> Feels like an ad." in card.body
    assert f"{AUTHOR} wrote it." in card.body
    assert "Never skip, reject or delete a draft yourself; only the owner does." in card.body

    # A second skip before the card starts joins it: one run of the team lead for a burst of skips.
    other = _save(home, "Post at 3am for the night owls.")
    _skip(home, other, {"why": ["bad_timing"]})
    [same] = _notes()
    assert same.id == card.id
    [joined] = _comments(card.id)
    assert joined.startswith("The owner skipped another draft before this card started.")
    assert "Why: Bad timing." in joined and "> Post at 3am for the night owls." in joined


def test_a_skip_without_a_reason_takes_one_step_and_asks_nothing_of_the_team(home, clock):
    draft = _save(home, "Hello from Demo.")
    assert _skip(home, draft, {})["stopped"] == "skipped"
    [row] = history.campaign_history(home)["items"]
    assert (row["event"], row["reason"]) == ("skipped", None)
    assert _notes() == []
    (logged,) = skips.skipped_publications(home, "demo")
    assert logged["why"] == [] and "note" not in logged and "reason" not in logged
    # "Other" alone is a reason too; with the owner's words, their words say it.
    worded = _save(home, "Second hello.")
    _tick(clock)
    _skip(home, worded, {"why": ["other"], "note": "We said this last week."})
    assert history.campaign_history(home)["items"][0]["reason"] == "“We said this last week.”"
    assert len(_notes()) == 1


def test_put_back_restores_a_skipped_draft_and_it_no_longer_counts_against_it(home, clock):
    draft = _save(home, "Three facts about our widget.")
    _tick(clock)
    _skip(home, draft, {"why": ["weak_facts"]})
    _tick(clock)
    back = server.campaign_publications(home / "oma", "demo", publication_id=draft["id"], operation="restore",
                                        request={"approver": "user-1"})
    assert (back["status"], back["revision"]) == ("pending_approval", 1)
    assert publications.get_publication(home, "demo", AUTHOR, draft["id"])["content"]["text"] == \
        "Three facts about our widget."
    assert [item["event"] for item in history.campaign_history(home)["items"]] == ["restored", "skipped"]
    listed = skips.owner_skips(home / "oma/campaigns/demo")
    assert listed["count"] == 1 and listed["skips"][0]["put_back"] is True
    assert listed["reasons"] == {} and listed["without_reason"] == 0
    # Back in Approvals, it can be skipped again.
    assert _skip(home, back, {"why": ["off_brand"]})["stopped"] == "skipped"


def test_only_a_draft_that_waits_for_the_owner_is_skipped_and_only_for_known_reasons(home, clock):
    draft = _save(home, "Hello.")
    refused = [{"why": ["boring"]}, {"why": "too_salesy"}, {"note": "x" * 501}, {"note": 5}, {"because": "no"}, "no"]
    for skip in refused:
        with pytest.raises(WorkspaceError) as error:
            _skip(home, draft, skip)
        assert error.value.status == 422, skip
    with pytest.raises(WorkspaceError) as error:
        server.campaign_publications(home / "oma", "demo", publication_id=draft["id"], operation="delete",
                                     request={"revision": 1, "approver": "user-1", "reason": "Skip: no", "skip": {}})
    assert error.value.status == 422
    # Approved, it is cancelled, not skipped.
    approved = publications.approve_publication(home, "demo", draft["id"], 1, "user-1",
                                                schedule_version=draft["schedule_version"])
    with pytest.raises(WorkspaceError) as error:
        _skip(home, approved, {"why": ["off_brand"]})
    assert error.value.status == 409
    assert publications.get_publication(home, "demo", AUTHOR, draft["id"])["status"] == "approved"
    assert _notes() == [] and skips.skipped_publications(home, "demo") == []


def test_the_learn_step_counts_the_reasons_given_since_it_last_learned(campaign, clock, capsys):
    home, cli = campaign
    directory = home / "oma/campaigns/demo"
    assert learn_step(None, directory) == learn_step(None), "nothing skipped: the learn step says nothing of it"
    _skip(home, _save(home, "Old news."), {"why": ["off_brand"]})
    clock[0] += timedelta(days=1)
    learned = clock[0].isoformat(timespec="seconds")
    for text in ("One", "Two"):
        _tick(clock)
        _skip(home, _save(home, text), {"why": ["too_salesy"], "note": "Pushy."})
    _tick(clock)
    _skip(home, _save(home, "Three"), {})
    # A "you post" draft the owner chose not to post is a skip too, in its own words.
    _tick(clock)
    you_post = _save(home, "Four")
    publications.delete_publication(home, "demo", you_post["id"], 1, "user-1", reason="Skip: no time")

    listed = skips.owner_skips(directory, skips.since_time(learned))
    assert listed["count"] == 4 and listed["reasons"] == {"Too salesy": 2} and listed["without_reason"] == 1
    assert [(skip["excerpt"], skip["why"], skip["words"]) for skip in listed["skips"]] == [
        ("Four", [], "no time"), ("Three", [], None), ("Two", ["Too salesy"], "Pushy."), ("One", ["Too salesy"], "Pushy.")]

    step = learn_step(learned, directory)
    assert step.startswith(learn_step(learned))
    assert "The owner skipped 4 drafts since then (Too salesy 2, no reason 1)" in step
    assert f"skips --since {learned}`" in step
    assert "skipped 5 drafts since then (Too salesy 2, Off-brand 1, no reason 1)" in learn_step(None, directory)
    assert learn_step(clock[0].isoformat(), directory) == learn_step(clock[0].isoformat())

    # The team lead's command reads the same list.
    assert cli(["skips", "demo", "--since", learned]) == 0
    assert json.loads(capsys.readouterr().out) == listed
    assert cli(["skips", "demo", "--since", "yesterday"]) == 1
    assert "--since takes a time" in capsys.readouterr().err
