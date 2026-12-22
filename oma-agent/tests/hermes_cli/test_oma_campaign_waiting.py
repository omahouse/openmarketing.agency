"""The chat answers "does the team need anything from me?" from one command, not by reading the campaign's files."""

import io
from pathlib import Path

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications, waiting
from hermes_cli.oma_campaigns.history import campaign_history
from hermes_yaml import safe_dump
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

BOARD = "campaign-posts"


def test_waiting_lists_drafts_to_approve_and_questions_for_the_owner(tmp_path: Path, monkeypatch):
    config = tmp_path / "oma/campaigns/posts/config.yaml"
    config.parent.mkdir(parents=True)
    config.write_text(safe_dump({"id": "posts", "kanban_board": BOARD}))
    monkeypatch.setattr(waiting, "installed", lambda _home: [{"id": "posts"}])
    monkeypatch.setattr(publications, "list_publications", lambda _home, _id, **_: {"publications": [
        {"id": "a" * 32, "status": "pending_approval", "platform": "linkedin", "scheduled_at": "2026-12-17T09:00:00+05:45",
         "content": {"text": "Self-host it in five minutes."}},
        {"id": "b" * 32, "status": "published", "platform": "x", "content": {"text": "Old post"}},
    ]})

    with bind_profile_scope(tmp_path, hydrate_secrets=False):
        kb.create_board(BOARD)
        with connect_closing(board=BOARD) as conn:
            intake = kb.create_task(conn, title="Founder intake: week of 21 Dec", assignee="posts__orchestrator")
            assert kb.block_task(conn, intake, reason="What shipped this week?", kind="needs_input")
            kb.create_task(conn, title="Write the posts", assignee="posts__writer")
        result = waiting.waiting(tmp_path, "posts")

    [draft] = result["approvals"]
    assert draft["id"] == "a" * 32 and draft["channel"] == "linkedin"
    assert draft["text"] == "Self-host it in five minutes." and draft["url"].endswith("a" * 32)
    [question] = result["questions"]
    assert question["id"] == intake and question["question"] == "What shipped this week?"
    assert question["title"] == "Founder intake: week of 21 Dec"
    assert waiting.waiting(tmp_path, "other") == {"error": "No installed campaign 'other'."}


def test_a_step_the_owner_does_by_hand_says_when_it_is_late(tmp_path: Path, monkeypatch):
    from datetime import UTC, datetime

    monkeypatch.setattr(publications, "list_publications", lambda _home, _id, **_: {"publications": [
        {"id": "c" * 32, "status": "approved", "platform": "x", "kind": "profile-update", "delivery": "person",
         "scheduled_at": "2035-01-01T09:00:00+00:00", "approval": {"at": "2035-01-01T10:00:00+00:00"},
         "content": {"text": "Add this tracked link to your X profile."}},
        {"id": "d" * 32, "status": "approved", "platform": "reddit", "kind": "reply", "delivery": "person",
         "post_by": "2035-01-06T18:00:00+00:00", "scheduled_at": "2035-01-05T09:00:00+00:00",
         "content": {"text": "Here is what worked for us."}},
        {"id": "e" * 32, "status": "approved", "platform": "linkedin", "kind": "post", "delivery": "oma",
         "scheduled_at": "2035-01-01T09:00:00+00:00", "content": {"text": "OMA posts this one."}},
        {"id": "f" * 32, "status": "published", "platform": "x", "kind": "profile-update", "delivery": "person",
         "scheduled_at": "2035-01-01T09:00:00+00:00", "content": {"text": "Done already."}},
    ]})

    late, soon = waiting.your_steps(tmp_path, "posts", now=datetime(2035, 1, 5, 12, tzinfo=UTC))
    assert (late["id"], late["what"], late["late"]) == ("c" * 32, "profile change", True)
    assert late["due"] == "2035-01-02T10:00:00+00:00", "a day after it was approved"
    assert late["note"] == "Late: it was due 3 days ago. Do it now, or skip it."
    assert late["url"].endswith("c" * 32)
    assert (soon["id"], soon["late"], soon["note"]) == ("d" * 32, False, "Do it by 6 Jan, 18:00 UTC.")


def _ask(conn, task: str, reason: str, **kwargs) -> int:
    assert kb.block_task(conn, task, reason=reason, kind="needs_input", **kwargs)
    return kb.latest_block_event(conn, task)["id"]


def test_an_answer_in_the_chat_closes_the_question_and_continues_the_task(bundle, monkeypatch, capsys):
    home, _, main = bundle
    assert main(["install", "demo"]) == 0
    board = "campaign-demo"
    with connect_closing(board=board) as conn:
        task = kb.create_task(conn, title="Link the store", assignee="demo__worker")
        old = _ask(conn, task, "Which store?")
        assert kb.unblock_task(conn, task)
        _ask(conn, task, "Oslo or Bergen?", options=["Oslo", "Bergen"])
    [question] = waiting.waiting(home, "demo")["questions"]
    assert question["options"] == ["Oslo", "Bergen"] and question["question_id"] != old

    def answer(question_id: int, text: str) -> int:
        monkeypatch.setattr("sys.stdin", io.StringIO(text))
        return main(["answer", "demo", task, str(question_id)])

    monkeypatch.setenv("HERMES_SESSION_PLATFORM", "telegram")
    monkeypatch.setenv("HERMES_SESSION_ACTOR_NAME", "Ana")
    capsys.readouterr()
    # An older question, an empty answer and a card's own run record nothing.
    assert answer(old, "Bergen") == 1 and "waiting demo" in capsys.readouterr().err
    assert answer(question["question_id"], " ") == 1
    monkeypatch.setenv("HERMES_KANBAN_TASK", task)
    assert answer(question["question_id"], "Bergen") == 1
    monkeypatch.delenv("HERMES_KANBAN_TASK")
    with connect_closing(board=board) as conn:
        assert kb.list_comments(conn, task) == [] and kb.get_task(conn, task).status == "blocked"

    assert answer(question["question_id"], "Bergen: link the Bergen store.\n") == 0
    with connect_closing(board=board) as conn:
        assert [(c.author, c.body) for c in kb.list_comments(conn, task)] == [
            ("Ana (telegram)", "Bergen: link the Bergen store.")]
        assert kb.get_task(conn, task).status == "ready"
    assert waiting.waiting(home, "demo")["questions"] == []
    # It counts as a person's answer wherever OMA looks for one.
    assert publications._card_answer_author(home, board, task) == "Ana (telegram)"
    [event] = [item for item in campaign_history(home)["items"] if item["event"] == "answered"]
    assert event["by"] == "Ana (telegram)" and event["task"]["id"] == task
