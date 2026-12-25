"""A resume after the campaign's tools change asks its orchestrator to review the plan, once."""

import io
import json

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_replace, atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.plan_review import AUTHOR
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def campaign(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "integrations": ["gmail"]})
    assert main(["install", "demo"]) == 0
    capsys.readouterr()
    return home, path, main


def run(main, capsys, *argv, stdin=None, monkeypatch=None):
    if stdin is not None:
        monkeypatch.setattr("sys.stdin", io.StringIO(stdin))
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def review_cards():
    with connect_closing(board="campaign-demo") as conn:
        return [task for task in kanban_db.list_tasks(conn, assignee="demo__orchestrator") if task.created_by == AUTHOR]


def set_tools(path, tools):
    atomic_config_write(path, {**read_mapping(path), "integrations": tools})


def restart(main):
    assert main(["lifecycle", "demo", "paused"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0


def test_install_records_the_tools_the_plan_was_written_for(campaign, capsys):
    _, path, main = campaign
    assert read_mapping(path)["plan_tools_reviewed"] == {"gmail": None}
    assert main(["lifecycle", "demo", "resumed"]) == 0
    restart(main)
    assert review_cards() == []


def test_changed_tools_queue_one_review_card_for_the_orchestrator(campaign, capsys):
    _, path, main = campaign
    set_tools(path, ["slack"])
    assert main(["lifecycle", "demo", "resumed"]) == 0
    [card] = review_cards()
    assert card.assignee == "demo__orchestrator"
    assert "Added: Slack" in card.body and "Removed: Gmail" in card.body and "plan-save" in card.body

    # More edits and resumes while the card is open reuse it; it reads the current tools when it runs.
    set_tools(path, ["slack", "reddit"])
    restart(main)
    restart(main)
    assert len(review_cards()) == 1


def test_tools_changed_and_changed_back_need_no_review(campaign, capsys):
    _, path, main = campaign
    set_tools(path, ["gmail", "slack"])
    set_tools(path, ["gmail"])
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert review_cards() == []


def test_a_campaign_without_a_review_record_is_baselined_without_a_card(campaign, capsys):
    _, path, main = campaign
    record = read_mapping(path)
    del record["plan_tools_reviewed"], record["plan_tools_reviewed_at"]
    atomic_config_replace(path, {**record, "integrations": ["slack"]})
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert review_cards() == []
    assert read_mapping(path)["plan_tools_reviewed"] == {"slack": None}


def test_plan_save_marks_the_review_and_refuses_stale_reads(campaign, capsys, monkeypatch):
    _, path, main = campaign
    set_tools(path, ["slack"])
    code, read = run(main, capsys, "plan-tools", "demo")
    assert code == 0
    assert read["changes"] == {"added": ["slack"], "removed": ["gmail"], "source_changed": []}
    assert read["plans"] == ["Review evidence"]
    args = ("plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"])

    set_tools(path, ["slack", "reddit"])
    code, error = run(main, capsys, *args, stdin="{}", monkeypatch=monkeypatch)
    assert code == 1 and "tools changed" in error
    set_tools(path, ["slack"])
    atomic_config_write(path, {**read_mapping(path), "plans": ["Edited in the Console"]})
    code, error = run(main, capsys, *args, stdin="{}", monkeypatch=monkeypatch)
    assert code == 1 and "plan changed" in error
    atomic_config_write(path, {**read_mapping(path), "plans": ["Review evidence"]})
    code, error = run(main, capsys, *args, stdin='{"plans": ["  "]}', monkeypatch=monkeypatch)
    assert code == 1 and "non-empty" in error

    code, saved = run(main, capsys, *args, stdin='{"plans": ["Post updates in Slack"]}', monkeypatch=monkeypatch)
    assert code == 1 and "--reason" in saved
    code, saved = run(main, capsys, *args, "--reason", "Gmail was replaced by Slack.",
                      stdin='{"plans": ["Post updates in Slack"]}', monkeypatch=monkeypatch)
    assert code == 0 and saved["plans_saved"]
    record = read_mapping(path)
    assert record["plans"] == ["Post updates in Slack"] and record["plan_tools_reviewed"] == {"slack": None}
    assert record["goals"] == ["Measure demand"]
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert review_cards() == []


def test_only_the_orchestrator_profile_reviews_its_plan(campaign, capsys, monkeypatch):
    home, _, main = campaign
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / "demo__worker"))
    code, error = run(main, capsys, "plan-tools")
    assert code == 1 and "orchestrator" in error
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / "demo__orchestrator"))
    code, read = run(main, capsys, "plan-tools")
    assert code == 0 and read["campaign_id"] == "demo"
    code, error = run(main, capsys, "plan-tools", "other")
    assert code == 1 and "orchestrator" in error


KICKOFF = [
    {"owner": "orchestrator", "title": "Collect the facts", "task": "Collect the facts.", "after": []},
    {"owner": "worker", "title": "Suggest the X bio", "task": "Suggest the X bio.", "after": [1]},
    {"owner": "orchestrator", "title": "Look at X", "task": "Look at X and reserve the first posts.", "after": [1, 2]},
]


@pytest.fixture
def x_campaign(bundle, capsys):
    """Installed with a play's first tasks for X; the owner then swapped X for Instagram and YouTube."""
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "integrations": ["twitter"],
                               "kickoff": KICKOFF})
    assert main(["install", "demo"]) == 0
    set_tools(path, ["instagram", "youtube"])
    capsys.readouterr()
    return home, path, main


def cards():
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.recompute_ready(conn)
        return {task.title: task for task in kanban_db.list_tasks(conn)}


def add_card(title, **fields):
    with connect_closing(board="campaign-demo") as conn:
        return kanban_db.create_task(conn, board="campaign-demo", title=title, assignee="demo__worker", **fields)


def finish(task_id):
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.archive_task(conn, task_id)


def test_nothing_starts_before_the_plan_fits_the_changed_tools(x_campaign, capsys):
    home, _, main = x_campaign
    waiting, approved = add_card("Earlier work"), add_card("Approved post", created_by="oma-publications")
    collectors = add_card("Write the campaign's data collectors", created_by="oma-monitoring",
                          idempotency_key="oma-monitoring:demo:old")
    assert main(["lifecycle", "demo", "resumed"]) == 0

    [review] = review_cards()
    board = cards()
    assert {title for title, task in board.items() if task.status == "ready"} == {review.title, "Approved post"}
    assert board["Earlier work"].id == waiting and board["Approved post"].id == approved
    # The collectors measured the old plan.
    assert collectors not in {task.id for task in board.values()}
    # Watchers and collectors asked for while the review is open wait for it too.
    from hermes_cli.oma_campaigns.plan_hold import review_open
    assert review_open(home, read_mapping(home / "oma/campaigns/demo/config.yaml"))

    restart(main)
    assert [task.title for task in cards().values() if task.status == "ready"].count("Earlier work") == 0
    finish(review.id)
    board = cards()
    assert board["Collect the facts"].status == board["Earlier work"].status == "ready"
    assert board["Suggest the X bio"].status == board["Look at X"].status == "todo"


def test_the_review_rewrites_the_first_tasks_before_they_run(x_campaign, capsys, monkeypatch):
    _, path, main = x_campaign
    assert main(["lifecycle", "demo", "resumed"]) == 0
    [review] = review_cards()
    assert "`kickoff`" in review.body
    capsys.readouterr()
    code, read = run(main, capsys, "plan-tools", "demo")
    assert code == 0 and read["kickoff"] == KICKOFF
    args = ("plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"])

    unknown = json.dumps({"kickoff": [{"owner": "nobody", "task": "Look around."}]})
    code, error = run(main, capsys, *args, stdin=unknown, monkeypatch=monkeypatch)
    assert code == 1 and "nobody" in error and "Look at X" in cards()

    revised = [KICKOFF[0], {"owner": "orchestrator", "title": "Look at Instagram and YouTube",
                            "task": "Look at Instagram and YouTube and reserve the first posts.", "after": [1]}]
    code, saved = run(main, capsys, *args, stdin=json.dumps({"kickoff": revised}), monkeypatch=monkeypatch)
    assert code == 0 and saved["kickoff_saved"] and read_mapping(path)["kickoff"] == revised
    board = cards()
    assert not any("X" in title for title in board)
    assert board["Collect the facts"].status == board["Look at Instagram and YouTube"].status == "todo"
    finish(review.id)
    board = cards()
    assert board["Collect the facts"].status == "ready" and board["Look at Instagram and YouTube"].status == "todo"

    # Once they can run, the plan no longer rewrites them, and a restart queues nothing twice.
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["kickoff"] is None
    code, error = run(main, capsys, *args, stdin=json.dumps({"kickoff": KICKOFF}), monkeypatch=monkeypatch)
    assert code == 1 and "already started" in error
    restart(main)
    assert len(cards()) == len(board)


def test_unchanged_tools_start_the_first_tasks_at_once(x_campaign, capsys):
    _, path, main = x_campaign
    set_tools(path, ["twitter"])
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert review_cards() == [] and cards()["Collect the facts"].status == "ready"


def test_a_review_that_waits_for_another_card_never_blocks_the_start(x_campaign, capsys):
    _, _, main = x_campaign
    assert main(["lifecycle", "demo", "resumed"]) == 0
    [review] = review_cards()
    needed = add_card("Find the Instagram account")
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.link_tasks(conn, needed, review.id)
    restart(main)
    assert cards()["Find the Instagram account"].status == "ready"
