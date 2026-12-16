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
