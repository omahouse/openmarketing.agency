"""History shows who did what, newest first: a stopped post is kept and can be put back, and from the board only
people's answers come, never OMA's own cards."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import connect_waits, history, publications
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.history import history_page
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"
ACCOUNT = {"id": "1784", "name": "Shiva", "handle": "shiva.r"}


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2035, 1, 1, tzinfo=UTC)]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())
    return now


@pytest.fixture
def home(bundle, clock) -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


def _save(home: Path, text: str) -> dict:
    return publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "account": ACCOUNT, "content": {"text": text},
        "scheduled_at": "2035-01-02T09:00:00+00:00"})


def _events(home: Path, **query) -> list[tuple]:
    return [(item["event"], item["actor"], item["by"], (item.get("publication") or item.get("task"))["id"])
            for item in history.campaign_history(home, **query)["items"]]


def _tick(clock, minutes: int = 1) -> None:
    clock[0] += timedelta(minutes=minutes)


def test_a_rejected_post_is_kept_out_of_the_campaign_and_can_be_put_back(home, clock):
    draft = _save(home, "Lime clogs are back.")
    _tick(clock)
    stopped = publications.delete_publication(home, "demo", draft["id"], 1, "user-1", reason="Not our voice")
    assert stopped["stopped"] == "rejected" and stopped["deleted"] is True
    # Out of every queue: the campaign no longer has it.
    with pytest.raises(publications.PublicationError):
        publications.get_publication(home, "demo", AUTHOR, draft["id"])
    [row] = history.campaign_history(home)["items"]
    assert (row["event"], row["actor"], row["by"], row["reason"]) == ("rejected", "person", "user-1", "Not our voice")
    assert row["publication"]["status"] == "stopped"
    assert row["publication"]["excerpt"] == "Lime clogs are back." and row["campaign_name"]

    _tick(clock)
    back = publications.restore_publication(home, "demo", draft["id"], "user-1")
    assert (back["status"], back["revision"], back["approval"]) == ("pending_approval", 1, None)
    assert back["schedule_version"] == draft["schedule_version"] + 1
    assert publications.get_publication(home, "demo", AUTHOR, draft["id"])["content"]["text"] == "Lime clogs are back."
    assert _events(home) == [("restored", "person", "user-1", draft["id"]), ("rejected", "person", "user-1", draft["id"])]
    # Back in the campaign, its rows say where it stands now: waiting for approval.
    assert {item["publication"]["status"] for item in history.campaign_history(home)["items"]} == {"pending_approval"}
    # Only a stopped post can be put back, and only once.
    with pytest.raises(publications.PublicationError) as refused:
        publications.restore_publication(home, "demo", draft["id"], "user-1")
    assert refused.value.status == 404


def test_cancelling_an_approved_post_archives_its_card_and_puts_it_back_unapproved(home, clock):
    draft = _save(home, "Sale starts Friday.")
    _tick(clock)
    approved = publications.approve_publication(home, "demo", draft["id"], 1, "user-1",
                                                schedule_version=draft["schedule_version"])
    assert approved["task_id"]
    _tick(clock)
    assert publications.delete_publication(home, "demo", draft["id"], 1, "user-1")["stopped"] == "cancelled"
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.get_task(conn, approved["task_id"]).status == "archived"
    # The approval stays in History with the cancel; putting the post back asks for approval again.
    assert _events(home) == [("cancelled", "person", "user-1", draft["id"]), ("approved", "person", "user-1", draft["id"])]
    back = publications.restore_publication(home, "demo", draft["id"], "user-1")
    assert (back["status"], back["task_id"], back["approval"]) == ("pending_approval", None, None)


def _approve(home: Path, publication: dict) -> dict:
    return publications.approve_publication(home, "demo", publication["id"], 1, "user-1",
                                            schedule_version=publication["schedule_version"])


def _status(task_id: str) -> str:
    with connect_closing(board="campaign-demo") as conn:
        return kanban_db.get_task(conn, task_id).status


def test_a_cancelled_post_put_back_and_approved_again_gets_a_card_that_runs(home, clock):
    approved = _approve(home, _save(home, "Sale starts Friday."))
    publications.delete_publication(home, "demo", approved["id"], 1, "user-1")
    again = _approve(home, publications.restore_publication(home, "demo", approved["id"], "user-1"))
    assert again["task_id"] != approved["task_id"]
    assert (_status(approved["task_id"]), _status(again["task_id"])) == ("archived", "scheduled")


def test_a_post_cancelled_by_an_older_version_and_put_back_gets_a_card_that_runs(home, clock, monkeypatch):
    approved = _approve(home, _save(home, "Sale starts Friday."))
    with monkeypatch.context() as older:
        older.setattr(kanban_db, "free_publication_key", lambda conn, task_id: None)
        publications.delete_publication(home, "demo", approved["id"], 1, "user-1")
    again = _approve(home, publications.restore_publication(home, "demo", approved["id"], "user-1"))
    assert again["task_id"] != approved["task_id"]
    assert (_status(approved["task_id"]), _status(again["task_id"])) == ("archived", "scheduled")


def test_an_approval_undone_after_its_card_was_archived_queues_a_fresh_card(home, clock):
    approved = _approve(home, _save(home, "Sale starts Friday."))
    with connect_closing(board="campaign-demo") as conn:
        assert kanban_db.archive_task(conn, approved["task_id"])
    undone = publications.unapprove_publication(home, "demo", approved["id"], 1, approved["schedule_version"], "user-1")
    again = _approve(home, undone)
    assert again["task_id"] != approved["task_id"]
    assert _status(again["task_id"]) == "scheduled"


def test_an_approval_undone_after_its_card_finished_without_sending_queues_a_fresh_card(home, clock):
    draft = _save(home, "Sale starts Friday.")
    approved = publications.approve_publication(home, "demo", draft["id"], 1, "user-1",
                                                schedule_version=draft["schedule_version"], post_now=True)
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.recompute_ready(conn)
        assert kanban_db.claim_task(conn, approved["task_id"])
        assert kanban_db.complete_task(conn, approved["task_id"], result="Reported a blocker, sent nothing")
    undone = publications.unapprove_publication(home, "demo", approved["id"], 1, approved["schedule_version"], "user-1")
    again = _approve(home, undone)
    assert again["task_id"] != approved["task_id"]
    assert _status(approved["task_id"]) == "done" and _status(again["task_id"]) in ("scheduled", "todo", "ready")


def test_a_skipped_post_the_owner_would_post_reads_as_skipped(home, clock):
    draft = _save(home, "Ask us anything.")
    assert publications.delete_publication(home, "demo", draft["id"], 1, "user-1", reason="Skip: no time")["stopped"] \
        == "skipped"


def test_approvals_and_what_went_out_are_listed_with_who_did_them(home, clock):
    draft = _save(home, "New colours.")
    _tick(clock)
    approved = publications.approve_publication(home, "demo", draft["id"], 1, "user-1",
                                                schedule_version=draft["schedule_version"])
    clock[0] = datetime(2035, 1, 2, 9, 1, tzinfo=UTC)
    with connect_closing(board="campaign-demo") as conn:
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda *_, **__: None)
    claim = publications.claim_publication(home, "demo", PUBLISHER, draft["id"], 1)
    publications.finish_publication(home, "demo", PUBLISHER, draft["id"], 1, claim["claim_token"],
                                    {"provider_id": "42", "url": "https://x.com/demo/status/42",
                                     "note": "X refused the video, so it went out as a picture."})
    rows = history.campaign_history(home)["items"]
    assert [(row["event"], row["actor"], row["by"]) for row in rows] == [("posted", "oma", None),
                                                                         ("approved", "person", "user-1")]
    assert rows[0]["publication"]["url"] == "https://x.com/demo/status/42"
    # What went out carries the publisher's note to the owner; the approval has none.
    assert rows[0]["note"] == "X refused the video, so it went out as a picture." and "note" not in rows[1]
    assert rows[0]["publication"]["status"] == "published" and approved["approval"]["by"] == "user-1"
    # Only a directory listing that went out says whether it is live yet.
    assert "listing_state" not in rows[0]["publication"]
    # A delete is refused once it went out, so nothing moves to the stopped posts.
    with pytest.raises(publications.PublicationError):
        publications.delete_publication(home, "demo", draft["id"], 1, "user-1")


def _card(conn, title: str, *, assignee: str, created_by: str, summary: str | None = None) -> str:
    task = kanban_db.create_task(conn, title=title, assignee=assignee, created_by=created_by, user_summary=summary)
    assert kanban_db.complete_task(conn, task, result="Done.", force=True)
    return task


def test_the_board_gives_only_peoples_answers_not_omas_own_cards(home, clock):
    with connect_closing(board="campaign-demo") as conn:
        _card(conn, "Write the launch guide", assignee="demo__writer", created_by="demo__orchestrator",
              summary="A guide for the launch.")
        _card(conn, "Post the three waiting videos", assignee="demo__orchestrator", created_by="default")
        _card(conn, "Publish publication abc", assignee="demo__publisher", created_by="oma-publications")
        waiting = kanban_db.create_task(conn, title="Connect YouTube", assignee="demo__analyst",
                                        created_by="demo__orchestrator")
        kanban_db.add_comment(conn, waiting, "owner@example.com", 'Chose: "Done"')
        kanban_db.add_comment(conn, waiting, connect_waits.AUTHOR, "YouTube is connected to the campaign now.")
        kanban_db.add_comment(conn, waiting, "demo__analyst", "Checked the channel.")
    [answer] = history.campaign_history(home)["items"]
    assert (answer["event"], answer["actor"], answer["task"]["id"], answer["task"]["title"]) \
        == ("answered", "person", waiting, "Connect YouTube")
    assert (answer["by"], answer["reason"]) == ("owner@example.com", 'Chose: "Done"')


def test_pages_follow_on_without_gaps_or_repeats(home, clock):
    drafts = []
    for number in range(5):
        _tick(clock)
        drafts.append(_save(home, f"Post number {number}."))
        _tick(clock)
        publications.delete_publication(home, "demo", drafts[-1]["id"], 1, "user-1")
    seen, before = [], None
    while True:
        page = history.campaign_history(home, before=before, limit=2)
        seen += [item["publication"]["id"] for item in page["items"]]
        if not (before := page["next_before"]):
            break
    assert seen == [draft["id"] for draft in reversed(drafts)]


def test_the_workspace_checks_the_history_query(home):
    root = home / "workspace"  # the workspace server's root sits in the OMA home
    assert history_page(root, "campaign=demo&limit=5") == {"items": [], "unavailable": [], "next_before": None}
    for query in ("limit=0", "limit=201", "before=yesterday", "campaign=Demo", "page=2", "limit=5&limit=6"):
        with pytest.raises(WorkspaceError) as refused:
            history_page(root, query)
        assert refused.value.status == 422, query
