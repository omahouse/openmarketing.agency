"""A card's skills: refused when made if the assignee can never load them, and never a reason to stop a run."""
import pytest


@pytest.fixture
def board(tmp_path, monkeypatch):
    for key in ("HERMES_KANBAN_TASK", "HERMES_KANBAN_DB", "HERMES_KANBAN_RUN_ID", "HERMES_KANBAN_CLAIM_LOCK",
                "HERMES_KANBAN_BOARD"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    from hermes_cli import kanban_db as kb
    from hermes_cli.kanban_db_connect import connect_closing
    kb.init_db()
    with connect_closing(kb.kanban_db_path()) as conn:
        yield kb, conn


def test_lead_only_skill_is_refused_on_a_publisher_card(board):
    kb, conn = board
    with pytest.raises(ValueError, match="can't load this skill"):
        kb.create_task(conn, title="48-hour check", assignee="demo__publisher", skills=["oma-campaign-learning"])
    assert conn.execute("SELECT COUNT(*) FROM tasks").fetchone()[0] == 0


def test_lead_skill_and_ordinary_skills_are_kept(board):
    kb, conn = board
    lead = kb.create_task(conn, title="review", assignee="demo__orchestrator", skills=["oma-campaign-learning"])
    worker = kb.create_task(conn, title="write", assignee="demo__writer", skills=["answer-write"])
    assert kb.get_task(conn, lead).skills == ["oma-campaign-learning"]
    assert kb.get_task(conn, worker).skills == ["answer-write"]


def test_a_missing_skill_runs_the_card_with_a_note(monkeypatch):
    from gateway import session_kanban
    monkeypatch.setattr("agent.skill_commands.build_preloaded_skills_prompt",
                        lambda names, **_: ("", [], list(names)))
    monkeypatch.setattr("agent.kanban_turn_recovery.recover_failed_kanban_turns", lambda *a, **k: None)
    prompts = []

    class _Agent:
        session_id = "s1"

        def run_conversation(self, message, **_kwargs):
            prompts.append(message)
            return {"final_response": "done", "completed": True}

    context = {"skills": ["oma-campaign-learning"], "context": "card context", "goal_mode": False,
               "task_id": "t_1", "run_id": 1}
    result = session_kanban._run_task_turns(_Agent(), {"text": "do the check"}, [], context)
    assert result["final_response"] == "done"
    assert len(prompts) == 1
    assert "oma-campaign-learning" in prompts[0] and "Do the card without them" in prompts[0]
    assert prompts[0].endswith("do the check")
