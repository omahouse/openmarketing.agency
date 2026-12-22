"""A campaign's state (done, doing, next) is read live from its board, publications and scheduled jobs."""

from datetime import UTC, datetime, timedelta
import json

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
        dispatch_once(conn, board=BOARD, spawn_fn=lambda *_, **__: None)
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


def _done_cards(conn, count: int, now: datetime) -> list[str]:
    """``count`` cards completed an hour apart, newest first."""
    ids = []
    for index in range(count):
        task = _card(conn, f"Finished {index}")
        assert kanban_db.complete_task(conn, task, result="Done.")
        conn.execute("UPDATE tasks SET completed_at = ? WHERE id = ?",
                     (int((now - timedelta(hours=index + 1)).timestamp()), task))
        ids.append(task)
    return ids


def _publications_as(home, rows: list[tuple[str, str, datetime]]) -> None:
    """Sets each saved publication's status and time directly: ``published`` at that time, or ``approved`` for it."""
    from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
    from hermes_cli.oma_campaigns.storage import connect_campaign_data

    with connect_campaign_data(_campaign_config_path(_campaigns_dir(home), "demo").parent, write=True) as conn:
        for publication_id, status, at in rows:
            if status == "published":
                conn.execute("UPDATE publications SET status = 'published', result = ? WHERE id = ?",
                             (json.dumps({"published_at": at.isoformat(), "url": "https://x.com/a/1"}), publication_id))
            else:
                conn.execute("UPDATE publications SET status = 'approved', scheduled_at = ?, approved_at = ? "
                             "WHERE id = ?", (at.isoformat(), at.isoformat(), publication_id))


def _upcoming(home, now: datetime, count: int) -> list[str]:
    """``count`` approved posts going out a day apart, soonest first."""
    posts = [_post(home, now + timedelta(days=index + 1), f"Upcoming {index}")["id"] for index in range(count)]
    _publications_as(home, [(post, "approved", now + timedelta(days=index + 1)) for index, post in enumerate(posts)])
    return posts


def test_the_console_overview_shows_three_done_running_doing_and_next_cards_then_posts_then_jobs(campaign):
    from hermes_cli.oma_workspace.team_state import projection

    home, source = campaign
    now = datetime.now(UTC).replace(microsecond=0)
    config = read_mapping(source / "campaigns/demo/config.yaml")
    with connect_closing(board=BOARD) as conn:
        done = _done_cards(conn, 5, now)
        doing = [_card(conn, f"In progress {index}") for index in range(12)]
        for task in doing:
            conn.execute("UPDATE tasks SET status = 'running', started_at = ? WHERE id = ?",
                         (int(now.timestamp()), task))
        # A to-do card waits on its parents; a ready card runs as soon as a worker is free, so it comes first.
        todo = _card(conn, "Waiting on research")
        conn.execute("UPDATE tasks SET status = 'todo' WHERE id = ?", (todo,))
        ready = [_card(conn, f"Ready {index}") for index in range(2)]
        # A blocked card already waits for the person at the top of the Overview, so neither list shows it.
        blocked = _card(conn, "Blocked")
        kanban_db.block_task(conn, blocked, reason="Needs a password.", kind="needs_input")
    upcoming = _upcoming(home, now, 5)

    state = projection(home, "demo", config, "installed")["state"]
    assert [item["id"] for item in state["done"]] == done[:3]
    assert sorted(item["id"] for item in state["doing"]) == sorted(doing)
    # Ready cards come before the to-do card; two created in the same second may come in either order.
    queued = [(item["id"], item["status"], item["at"]) for item in state["next"]]
    assert sorted(queued[:2]) == sorted((task, "ready", None) for task in ready) and queued[2] == (todo, "todo", None)
    assert state["counts"] == {"done": 5, "doing": 12, "next": 8}

    # With one card left, the posts going out fill Next, and a sooner scheduled job still comes last.
    cron = home / "profiles/demo__orchestrator/cron"
    cron.mkdir(parents=True, exist_ok=True)
    (cron / "jobs.json").write_text(json.dumps({"jobs": [
        {"id": "native-1", "oma_job_id": "sample", "name": "sample", "state": "scheduled", "enabled": True,
         "next_run_at": (now + timedelta(hours=1)).isoformat()}]}), encoding="utf-8")
    with connect_closing(board=BOARD) as conn:
        for task in (todo, ready[0]):
            assert kanban_db.archive_task(conn, task)
    state = projection(home, "demo", config, "installed")["state"]
    assert [item["id"] for item in state["next"]] == [ready[1], *upcoming[:2]]
    assert state["counts"]["next"] == 7

    # With no card waiting, the posts come before the job.
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.archive_task(conn, ready[1])
    state = projection(home, "demo", config, "installed")["state"]
    assert [item["id"] for item in state["next"]] == upcoming[:3] and state["counts"]["next"] == 6


def test_agents_read_a_compact_state_with_work_in_progress_first_and_full_counts(campaign):
    from hermes_cli.oma_campaigns.liaison import campaign_state

    home, source = campaign
    now = datetime.now(UTC).replace(microsecond=0)
    with connect_closing(board=BOARD) as conn:
        done = _done_cards(conn, 5, now)
        for index in range(12):
            _card(conn, f"Ready {index}")
        running = _card(conn, "Running")
        conn.execute("UPDATE tasks SET status = 'running', started_at = ? WHERE id = ?", (int(now.timestamp()), running))
        blocked = _card(conn, "Blocked")
        kanban_db.block_task(conn, blocked, reason="Needs a password.", kind="needs_input")
    upcoming = _upcoming(home, now, 5)

    state = campaign_state(home, "demo")["state"]
    assert [item["id"] for item in state["done"]] == done[:2]
    assert len(state["doing"]) == 10 and [item["id"] for item in state["doing"][:2]] == [running, blocked]
    assert [item["id"] for item in state["next"]] == upcoming[:2]
    assert state["counts"] == {"done": 5, "doing": 14, "next": 5} and state["as_of"]
    assert _state(home, source, now=now) == {**state, "as_of": now.isoformat()}
    config = {**read_mapping(source / "campaigns/demo/config.yaml"), "kanban_board": "campaign-missing"}
    assert campaign_status(home, "demo", config)["doing"] == []


def test_the_board_and_publications_are_read_only_up_to_each_limit(campaign, monkeypatch):
    from hermes_cli.oma_campaigns import campaign_status as status

    home, source = campaign
    now = datetime.now(UTC).replace(microsecond=0)
    with connect_closing(board=BOARD) as conn:
        done = _done_cards(conn, 30, now)
    sent = [_post(home, now + timedelta(days=1), f"Sent {index}")["id"] for index in range(30)]
    _publications_as(home, [(post, "published", now - timedelta(hours=index, minutes=30))
                            for index, post in enumerate(sent)])
    upcoming = _upcoming(home, now, 30)
    cards, views = [], []
    from_row, view = kanban_db.Task.from_row, status._view
    monkeypatch.setattr(kanban_db.Task, "from_row", classmethod(lambda cls, row: cards.append(row) or from_row(row)))
    monkeypatch.setattr(status, "_view", lambda row: views.append(row) or view(row))

    state = _state(home, source, now=now)
    # Two done cards and two posts each way are all that is read; the newest two of all four are shown.
    assert len(cards) == 2 and len(views) == 4
    assert [item["id"] for item in state["done"]] == [sent[0], done[0]]
    assert [item["id"] for item in state["next"]] == upcoming[:2]
    assert state["counts"] == {"done": 60, "doing": 0, "next": 30}
