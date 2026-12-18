"""The team lead learns from what happens and revises the campaign's goals and plan itself, with no schedule.

Covers ``plan-save`` revising goals with a stated reason and keeping what it replaced, the learnings it reads back,
the workspace projection the Console shows, and how a run finds results saved since it last learned from them.
"""

import io
import json
import os

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.analytics import save_observations
from hermes_cli.oma_campaigns.block_triage import queue_block_triage
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import server
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def campaign(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0
    capsys.readouterr()
    return home, path, main


def run(main, capsys, *argv, stdin=None, monkeypatch=None):
    if stdin is not None:
        monkeypatch.setattr("sys.stdin", io.StringIO(stdin))
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def orchestrator_cards(author=None):
    with connect_closing(board="campaign-demo") as conn:
        return [task for task in kanban_db.list_tasks(conn, assignee="demo__orchestrator")
                if author is None or task.created_by == author]


def observation(day: str, source: str = "search_console", value: int = 10) -> dict:
    return {"source": source, "account": "example.com", "metric": "clicks", "period_start": day,
            "period_end": f"{day[:8]}{int(day[8:]) + 1:02d}", "dimensions": {}, "value": value, "unit": "count"}


def test_the_team_lead_revises_goals_with_a_reason_and_keeps_what_they_replaced(campaign, capsys, monkeypatch):
    home, path, main = campaign
    code, read = run(main, capsys, "plan-tools", "demo")
    assert code == 0 and read["learnings"] == "" and read["recent_changes"] == []
    args = ("plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"])
    revised = json.dumps({"goals": ["Reach 40 trial sign-ups a month from search"], "plans": ["Write comparison pages"]})

    code, error = run(main, capsys, *args, stdin=revised, monkeypatch=monkeypatch)
    assert code == 1 and "--reason" in error and read_mapping(path)["goals"] == ["Measure demand"]

    # A person's goal edit after plan-tools is never overwritten.
    atomic_config_write(path, {**read_mapping(path), "goals": ["Edited in the Console"]})
    code, error = run(main, capsys, *args, "--reason", "r", stdin=revised, monkeypatch=monkeypatch)
    assert code == 1 and "plan changed" in error
    atomic_config_write(path, {**read_mapping(path), "goals": ["Measure demand"]})

    reason = "Comparison pages bring 3 of 4 trial sign-ups (GA4, last 30 days)."
    code, saved = run(main, capsys, *args, "--reason", reason, stdin=revised, monkeypatch=monkeypatch)
    assert code == 0 and saved["goals_saved"] and saved["plans_saved"] and saved["flow_cleared"]
    record = read_mapping(path)
    assert record["goals"] == ["Reach 40 trial sign-ups a month from search"]
    assert record["plans"] == ["Write comparison pages"] and "flow" not in record

    code, read = run(main, capsys, "plan-tools", "demo")
    assert [change["reason"] for change in read["recent_changes"]] == [reason]
    (path.parent / "learnings.md").write_text("- 2026-12-11 · Comparison pages convert best.\n", encoding="utf-8")
    # A state file an older OMA had the team lead keep is ignored; the state is read live from the campaign's records.
    (path.parent / "state.yaml").write_text("done: [Notion page went live.]\ndoing: []\nnext: []\n", encoding="utf-8")
    code, read = run(main, capsys, "plan-tools", "demo")
    assert "Comparison pages convert best" in read["learnings"] and read["learnings_path"].endswith("learnings.md")

    # The Console sees the reason and what the revision replaced, to restore it on request.
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        projected = server.project("campaigns", path.read_bytes(), directory, "demo", home=home)
    finally:
        os.close(directory)
    [change] = projected["planChanges"]
    assert change["reason"] == reason
    assert change["goals"] == ["Measure demand"] and change["plans"] == ["Review evidence"]
    assert "Comparison pages convert best" in projected["learnings"]
    assert {key: projected["state"][key] for key in ("done", "doing", "next")} == {"done": [], "doing": [], "next": []}
    assert projected["state"]["asOf"] and projected["state"]["awaitingApproval"] == 0
    assert read["state"]["as_of"] and "state_path" not in read


def test_plan_save_names_only_the_items_a_revision_edited(campaign, capsys, monkeypatch):
    _, path, main = campaign
    atomic_config_write(path, {**read_mapping(path), "plans": [
        "Review evidence", "Save the post — Writer saves each post for the connected account."]})
    code, read = run(main, capsys, "plan-tools", "demo")
    revised = {"plans": ["Save the post — Writer saves each post for the connected account; "
                         "with no verified account, block the card.", "Measure weekly — Compare saves by format."]}
    code, saved = run(main, capsys, "plan-save", "demo", "--reviewed", read["tools_digest"], "--revision",
                      read["plans_revision"], "--reason", "Block instead of saving unrouted posts.",
                      stdin=json.dumps(revised), monkeypatch=monkeypatch)
    assert code == 0
    assert saved["changed_items"] == {"plans": {"edited": ["Save the post"], "added": ["Measure weekly"],
                                                "removed": ["Review evidence"]}}
    # An unchanged item copied verbatim is not reported.
    code, read = run(main, capsys, "plan-tools", "demo")
    kept = {"plans": [*revised["plans"], "Keep other channels out"]}
    code, saved = run(main, capsys, "plan-save", "demo", "--reviewed", read["tools_digest"], "--revision",
                      read["plans_revision"], "--reason", "Add the channel limit.",
                      stdin=json.dumps(kept), monkeypatch=monkeypatch)
    assert saved["changed_items"] == {"plans": {"edited": [], "added": ["Keep other channels out"], "removed": []}}


def test_a_flow_only_save_needs_no_reason_and_logs_nothing(campaign, capsys, monkeypatch):
    _, path, main = campaign
    code, read = run(main, capsys, "plan-tools", "demo")
    flow = {"flow": read["flow"]}
    code, saved = run(main, capsys, "plan-save", "demo", "--reviewed", read["tools_digest"], "--revision",
                      read["plans_revision"], stdin=json.dumps(flow), monkeypatch=monkeypatch)
    assert code == 0 and saved["flow_saved"] and not saved["goals_saved"]
    assert not (path.parent / "plan_changes.json").exists()


@pytest.mark.parametrize("damage", [b'[{"at": "2026-12', b"\xff\xfe not text"])
def test_an_unreadable_history_or_learnings_file_does_not_stop_the_team_lead(campaign, capsys, monkeypatch, damage):
    _, path, main = campaign
    (path.parent / "plan_changes.json").write_bytes(damage)
    (path.parent / "learnings.md").write_bytes(b"- 2026-12-11 \xff Reels beat stills.\n")
    code, read = run(main, capsys, "plan-tools", "demo")
    assert code == 0 and read["recent_changes"] == [] and "Reels beat stills." in read["learnings"]

    reason = "Reels bring twice the saves of stills (Instagram, last 30 days)."
    code, saved = run(main, capsys, "plan-save", "demo", "--reviewed", read["tools_digest"], "--revision",
                      read["plans_revision"], "--reason", reason,
                      stdin=json.dumps({"plans": ["Post two Reels a week"]}), monkeypatch=monkeypatch)
    assert code == 0 and saved["plans_saved"]
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["plans"] == ["Post two Reels a week"] and [c["reason"] for c in read["recent_changes"]] == [reason]


def test_saved_results_queue_no_card_and_each_run_reads_only_newer_ones(campaign, capsys, monkeypatch):
    home, path, main = campaign
    assert main(["lifecycle", "demo", "resumed"]) == 0
    capsys.readouterr()
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["results_through"] is None and read["results_learned_through"] is None

    # Saving results wakes nobody, and OMA's own publication counts are not results.
    save_observations(home, "demo", [observation("2026-12-01")])
    save_observations(home, "demo", [observation("2026-12-05", source="oma-publications")])
    assert orchestrator_cards("oma-new-results") == []
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["results_through"] == "2026-12-02" and read["results_learned_through"] is None

    args = ("plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"])
    # Nothing can be learned from a day no results cover, and a refused save changes nothing.
    code, error = run(main, capsys, *args, "--results-through", "2026-12-03", stdin="{}", monkeypatch=monkeypatch)
    assert code == 1 and "results_through" in error
    code, error = run(main, capsys, *args, "--results-through", "soon", stdin="{}", monkeypatch=monkeypatch)
    assert code == 1 and "YYYY-MM-DD" in error
    code, saved = run(main, capsys, *args, "--results-through", "2026-12-02", stdin="{}", monkeypatch=monkeypatch)
    assert code == 0 and saved["results_learned_through"] == "2026-12-02"
    assert not (path.parent / "plan_changes.json").exists()

    # Read up to date: the next run skips analytics-read until a newer day is saved; the mark never moves back.
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["results_through"] == read["results_learned_through"] == "2026-12-02"
    save_observations(home, "demo", [observation("2026-12-02")])
    code, read = run(main, capsys, "plan-tools", "demo")
    assert read["results_through"] == "2026-12-03" and read["results_learned_through"] == "2026-12-02"
    args = ("plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"])
    code, saved = run(main, capsys, *args, "--results-through", "2026-12-01", stdin="{}", monkeypatch=monkeypatch)
    assert code == 0 and saved["results_learned_through"] == "2026-12-02"
    assert orchestrator_cards("oma-new-results") == []


def test_no_card_carries_learning_and_no_soul_asks_to_write_the_state(campaign, capsys):
    home, _, main = campaign
    assert main(["lifecycle", "demo", "resumed"]) == 0
    with connect_closing(board="campaign-demo") as conn:
        done = kanban_db.create_task(conn, title="Draft", assignee="demo__worker", created_by="test")
        blocked = kanban_db.create_task(conn, title="Post", assignee="demo__worker", created_by="test")
        kanban_db.complete_task(conn, done, result="Drafted.")  # queues the completion follow-up
        conn.execute("UPDATE tasks SET status = 'blocked' WHERE id = ?", (blocked,))
        queue_block_triage(conn, blocked)
    cards = {card.created_by: card.body or "" for card in orchestrator_cards()
             if (card.created_by or "").startswith(("oma-completion", "oma-block"))}
    assert set(cards) >= {"oma-completion-follow-up", "oma-block-triage"}
    assert not any("oma-campaign-learning" in body for body in cards.values())
    # The rules live in the team lead's code-managed SOUL section, which sync rewrites for every campaign. Nothing
    # tells it to write the campaign's state: OMA reads that live.
    lead = (home / "profiles/demo__orchestrator/SOUL.md").read_text(encoding="utf-8")
    assert "## Other campaigns, activity and analytics" in lead
    assert all(name in lead for name in ("oma-campaign-comms", "oma-activity-watchers", "oma-campaign-analytics"))
    assert not any(name in lead for name in ("state-status", "state-save", "oma-campaign-state", "state.yaml"))
    # The team lead hands analytics changes to the analyst, which saves the plan and its collectors.
    assert "assign a Kanban task to the campaign's analyst (`demo__analyst`)" in lead
    assert "analytics-plan-save" not in lead
    assert "analytics-plan-save demo" in (home / "profiles/demo__analyst/SOUL.md").read_text(encoding="utf-8")
    worker = (home / "profiles/demo__worker/SOUL.md").read_text(encoding="utf-8")
    assert "## Other campaigns, activity and analytics" not in worker
    for role in ("worker", "publisher", "analyst"):
        soul = (home / f"profiles/demo__{role}/SOUL.md").read_text(encoding="utf-8")
        assert "oma-activity-watchers" not in soul and "oma-campaign-analytics" not in soul
