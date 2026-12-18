"""A campaign's state (done, doing, next) is read live from its board, publications and scheduled jobs."""

from datetime import UTC, datetime, timedelta

import pytest

from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.campaign_status import campaign_status
from hermes_cli.oma_campaigns.source import read_mapping
from tests.oma_campaign_fixtures import bundle

BOARD = "campaign-demo"
ACCOUNT = {"id": "x-acme", "name": "Acme", "handle": "@acme"}


@pytest.fixture
def campaign(bundle):
    from hermes_cli.config import atomic_config_write

    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home, source


def _state(home, source, **kwargs):
    return campaign_status(home, "demo", read_mapping(source / "campaigns/demo/config.yaml"), **kwargs)


def _post(home, at: datetime, text: str) -> dict:
    return publications.save_publication(home, "demo", "demo__worker", {
        "kind": "post", "platform": "x", "account": ACCOUNT, "content": {"text": text},
        "scheduled_at": at.isoformat()})


def _card(conn, title, *, created_by="test", **fields):
    task = kanban_db.create_task(conn, title=title, assignee="demo__worker", created_by=created_by, **fields)
    return task


def test_running_ready_and_blocked_cards_are_doing_and_bookkeeping_cards_are_not(campaign):
    home, source = campaign
    with connect_closing(board=BOARD) as conn:
        running = _card(conn, "Draft the launch thread", user_summary="Write the launch-day thread for X.")
        conn.execute("UPDATE tasks SET status = 'running', started_at = ? WHERE id = ?", (int(datetime.now(UTC).timestamp()), running))
        ready = _card(conn, "Research subreddits")
        blocked = _card(conn, "Post the Reddit answer")
        kanban_db.block_task(conn, blocked, reason="Needs the Reddit account's password.", kind="needs_input")
        for author in ("oma-completion-follow-up", "oma-completion-review", "oma-block-triage"):
            _card(conn, f"Bookkeeping by {author}", created_by=author)

    doing = _state(home, source)["doing"]
    by_id = {item["id"]: item for item in doing}
    assert set(by_id) >= {running, ready, blocked}
    assert doing[0]["id"] == running and by_id[running]["status"] == "running" and by_id[running]["at"]
    assert by_id[running]["summary"] == "Write the launch-day thread for X." and by_id[running]["role"] == "worker"
    assert by_id[ready]["summary"] == "Research subreddits" and by_id[ready]["status"] == "ready"
    assert by_id[blocked]["status"] == "blocked" and by_id[blocked]["reason"] == "Needs the Reddit account's password."
    assert not any(item["summary"].startswith("Bookkeeping") for item in doing)
    # Blocking queued the team lead's triage card; that is OMA's bookkeeping, not the team's work.
    with connect_closing(board=BOARD) as conn:
        assert any(task.created_by == "oma-block-triage" for task in kanban_db.list_tasks(conn))
    assert all(item["source"] == "card" for item in doing)


def test_a_completed_card_is_done_until_it_is_a_week_old(campaign):
    home, source = campaign
    with connect_closing(board=BOARD) as conn:
        finished = _card(conn, "Publish the Notion page")
        assert kanban_db.complete_task(conn, finished, result="Live.")
    state = _state(home, source)
    [done] = [item for item in state["done"] if item["id"] == finished]
    assert done["status"] == "done" and done["role"] == "worker" and done["at"]
    # Completing it queued the team lead's follow-up; that card is neither done nor doing.
    assert all(item["source"] == "card" and item["id"] == finished for item in state["done"])
    assert all(not item["summary"].startswith("Follow up") for item in state["doing"])
    later = _state(home, source, now=datetime.now(UTC) + timedelta(days=8))
    assert finished not in {item["id"] for item in later["done"]}


def test_a_held_publication_is_next_with_its_account_and_time(campaign):
    home, source = campaign
    at = (datetime.now(UTC) + timedelta(days=2)).replace(microsecond=0)
    saved = _post(home, at, "Launching Tuesday.")
    publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                     schedule_version=saved["schedule_version"])
    waiting = _post(home, at + timedelta(hours=1), "Second post.")

    state = _state(home, source)
    [item] = [entry for entry in state["next"] if entry["source"] == "publication"]
    assert item["id"] == saved["id"] and item["status"] == "held"
    assert item["platform"] == "x" and item["account"] == "@acme"
    assert item["at"] == at.isoformat() and item["summary"] == "Launching Tuesday."
    assert state["awaiting_approval"] == 1 and waiting["id"] not in {entry["id"] for entry in state["next"]}


def test_a_published_post_is_done_with_its_link(campaign, monkeypatch):
    home, source = campaign
    now = datetime.now(UTC).replace(microsecond=0)
    monkeypatch.setattr(publications, "_now", lambda: now.isoformat())
    sent = _post(home, now, "We are live on Product Hunt.")
    publications.approve_publication(home, "demo", sent["id"], 1, "operator", schedule_version=sent["schedule_version"])
    from hermes_cli.kanban_db_dispatch import dispatch_once

    with connect_closing(board=BOARD) as conn:
        dispatch_once(conn, board=BOARD, spawn_fn=lambda *_: None)
    claim = publications.claim_publication(home, "demo", "demo__publisher", sent["id"], 1)
    assert [item["id"] for item in _state(home, source)["doing"] if item["source"] == "publication"] == [sent["id"]]
    publications.finish_publication(home, "demo", "demo__publisher", sent["id"], 1, claim["claim_token"],
                                    {"provider_id": "x-1", "url": "https://x.com/acme/status/1"})

    state = _state(home, source)
    [done] = [item for item in state["done"] if item["source"] == "publication"]
    assert done["id"] == sent["id"] and done["status"] == "published" and done["url"] == "https://x.com/acme/status/1"
    # The publisher's delivery card is the publication itself, not a second item.
    assert all(item["source"] != "card" for item in state["done"] + state["doing"])


def test_scheduled_jobs_are_next_with_their_next_run(campaign):
    import json

    home, source = campaign
    at = (datetime.now(UTC) + timedelta(hours=3)).replace(microsecond=0)
    cron = home / "profiles/demo__orchestrator/cron"
    cron.mkdir(parents=True, exist_ok=True)
    (cron / "jobs.json").write_text(json.dumps({"jobs": [
        {"id": "native-1", "oma_job_id": "sample", "name": "sample", "state": "scheduled", "enabled": True,
         "next_run_at": at.isoformat()},
        {"id": "native-2", "name": "Someone else's job", "state": "scheduled", "enabled": True,
         "next_run_at": at.isoformat()},
    ]}), encoding="utf-8")
    jobs = [item for item in _state(home, source)["next"] if item["source"] == "job"]
    # Only the campaign's own declared jobs; other native jobs in the profile are not the campaign's.
    assert [(item["id"], item["role"], item["at"]) for item in jobs] == [("sample", "orchestrator", at.isoformat())]


def test_every_list_is_capped_and_a_missing_board_adds_nothing(campaign):
    home, source = campaign
    with connect_closing(board=BOARD) as conn:
        for index in range(15):
            _card(conn, f"Card {index}")
    state = _state(home, source)
    assert len(state["doing"]) == 10 and state["as_of"]
    config = {**read_mapping(source / "campaigns/demo/config.yaml"), "kanban_board": "campaign-missing"}
    assert campaign_status(home, "demo", config)["doing"] == []
