"""The chat answers "does the team need anything from me?" from one command, not by reading the campaign's files."""

from pathlib import Path

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications, waiting
from hermes_yaml import safe_dump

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
