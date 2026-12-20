"""A blocked task can offer answers; a person's pick resumes it with that answer in the worker's context."""

import json
from pathlib import Path

import pytest

from hermes_cli import kanban_db as kb
from hermes_cli import kanban_db_connect as kbc
from hermes_cli.oma_workspace.blocked_tasks import blocker
from hermes_cli.oma_workspace.server import WorkspaceError, update_workspace_task
from plugins.kanban.dashboard.plugin_api import _compact_task_detail
import tools.kanban_tools  # registers the kanban tools
from tools.registry import registry

BOARD = "default"
CHOICES = ["Use the blue logo", "Use the green logo"]


@pytest.fixture
def worker(monkeypatch, tmp_path):
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setenv("HERMES_PROFILE", "test-worker")
    monkeypatch.delenv("HERMES_SESSION_ID", raising=False)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    kb._INITIALIZED_PATHS.clear()
    kb.init_db()
    with kbc.connect_closing() as conn:
        task_id = kb.create_task(conn, title="Pick a logo", assignee="test-worker")
        kb.claim_task(conn, task_id)
        run_id = kb._current_run_id(conn, task_id)
    monkeypatch.setenv("HERMES_KANBAN_TASK", task_id)
    monkeypatch.setenv("HERMES_KANBAN_RUN_ID", str(run_id))
    return task_id


def _block(**extra):
    return json.loads(registry.dispatch("kanban_block", {
        "reason": "Which logo should the launch post use?", "user_summary": "Needs a logo choice.", **extra}))


def _detail(task_id):
    with kbc.connect_closing() as conn:
        result = _compact_task_detail(conn, kb.get_task(conn, task_id))
    return result, blocker(result["task"], result)


def test_a_picked_answer_resumes_the_task_and_reaches_the_worker(worker):
    assert "error" not in _block(kind="needs_input", options=CHOICES)
    _, shown = _detail(worker)
    assert shown["block"]["options"] == CHOICES and shown["blockReason"]
    assert type(shown["block"]["at"]) is int and shown["block"]["at"] > 0, "when the task started waiting"

    picked = update_workspace_task(BOARD, worker, {
        "action": "choose", "author": "me@x.com", "option": 1, "blockEvent": shown["block"]["event"]})
    assert picked == {"status": "ready", "answer": f'Chose: "{CHOICES[1]}"'}
    with kbc.connect_closing() as conn:
        assert f'Chose: "{CHOICES[1]}"' in kb.build_worker_context(conn, worker)
    assert _detail(worker)[1]["block"] is None, "a resumed task offers no answers"


def test_own_instructions_continue_a_task_without_options(worker):
    assert "error" not in _block(kind="needs_input")
    event = _detail(worker)[1]["block"]["event"]
    instructions = "Skip the logo for now and post the text only."
    answered = update_workspace_task(BOARD, worker, {
        "action": "answer", "author": "me@x.com", "body": instructions, "blockEvent": event})
    assert answered["status"] == "ready"
    with kbc.connect_closing() as conn:
        assert instructions in kb.build_worker_context(conn, worker)


def test_a_stale_or_unknown_pick_changes_nothing(worker):
    _block(kind="needs_input", options=CHOICES)
    event = _detail(worker)[1]["block"]["event"]
    for request, status in (({"option": 0, "blockEvent": event + 1}, 409), ({"option": 2, "blockEvent": event}, 422),
                            ({"option": "0", "blockEvent": event}, 422)):
        with pytest.raises(WorkspaceError) as refused:
            update_workspace_task(BOARD, worker, {"action": "choose", "author": "me@x.com", **request})
        assert refused.value.status == status
    with pytest.raises(WorkspaceError) as empty:
        update_workspace_task(BOARD, worker, {"action": "answer", "author": "me@x.com", "body": "  ", "blockEvent": event})
    assert empty.value.status == 422
    with kbc.connect_closing() as conn:
        assert kb.get_task(conn, worker).status == "blocked"
        assert not any(comment.body.startswith("Chose:") for comment in kb.list_comments(conn, worker))


def test_a_single_complete_answer_can_be_offered(worker):
    assert "error" not in _block(kind="needs_input", options=["Keep the brand byline"])
    assert _detail(worker)[1]["block"]["options"] == ["Keep the brand byline"]


STEPS = "\n".join(f"{n}. Open **Search Console** and verify the Journal property, step {n} of 40." for n in range(1, 41))


@pytest.mark.parametrize(("reason", "shown"), [
    (STEPS, STEPS),
    ("Journal " * 700, ("Journal " * 499).rstrip() + "…"),
], ids=["whole", "cut"])
def test_step_by_step_instructions_reach_the_card_whole_and_a_cut_ends_on_a_word(worker, reason, shown):
    assert "error" not in _block(kind="needs_input", reason=reason)
    assert _detail(worker)[1]["blockReason"] == shown


@pytest.mark.parametrize("extra", [
    {"kind": "dependency", "options": CHOICES},
    {"kind": "needs_input", "options": []},
    {"kind": "needs_input", "options": [f"Choice {n}" for n in range(6)]},
    {"kind": "needs_input", "options": ["Same", "same"]},
    {"kind": "needs_input", "options": ["x" * 81, "y"]},
])
def test_options_are_refused_unless_they_are_a_short_needs_input_list(worker, extra):
    assert "error" in _block(**extra)
    with kbc.connect_closing() as conn:
        assert kb.get_task(conn, worker).status == "running"


INTAKE = [{"label": "What did you ship this week?", "hint": "A changelog link is enough"},
          {"label": "One private number, such as revenue or users", "optional": True},
          {"label": "May we publish that number?", "type": "yes_no", "optional": True}]


def test_a_blocker_can_ask_a_form_and_the_answers_reach_the_worker_as_lines(worker):
    assert "error" not in _block(kind="needs_input", questions=INTAKE)
    _, shown = _detail(worker)
    assert shown["block"]["questions"] == [
        {"label": "What did you ship this week?", "type": "text", "hint": "A changelog link is enough", "optional": False},
        {"label": "One private number, such as revenue or users", "type": "text", "hint": "", "optional": True},
        {"label": "May we publish that number?", "type": "yes_no", "hint": "", "optional": True}]
    body = "What did you ship this week?: Docker image v0.9.13\nOne private number, such as revenue or users: skipped"
    answered = update_workspace_task(BOARD, worker, {
        "action": "answer", "author": "me@x.com", "body": body, "blockEvent": shown["block"]["event"]})
    assert answered["status"] == "ready"
    with kbc.connect_closing() as conn:
        assert "Docker image v0.9.13" in kb.build_worker_context(conn, worker)


def test_a_question_may_ask_for_files(worker):
    photos = {"label": "Photos of the dresses worn?", "type": "files", "hint": "Phone photos are enough.",
              "optional": True}
    assert "error" not in _block(kind="needs_input", questions=[photos])
    _, shown = _detail(worker)
    assert shown["block"]["questions"] == [{**photos}]


def test_questions_are_checked(worker):
    assert "error" in _block(kind="needs_input", questions=[{"label": "Pick", "type": "colour"}])
    assert "error" in _block(kind="needs_input", questions=[{"label": "Same"}, {"label": "same"}])
    assert "error" in _block(kind="dependency", questions=INTAKE)


def test_a_card_created_blocked_carries_its_form(worker):
    made = json.loads(registry.dispatch("kanban_create", {
        "title": "Founder intake: week of 21 Dec", "assignee": "test-worker", "initial_status": "blocked", "user_summary": "Asks the founder this week's questions.",
        "block_reason": "Four questions for this week's posts.", "questions": INTAKE}))
    assert "error" not in made, made
    shown = _detail(made["task_id"])[1]
    assert [question["label"] for question in shown["block"]["questions"]] == [item["label"] for item in INTAKE]
    refused = json.loads(registry.dispatch("kanban_create", {
        "title": "No form here", "assignee": "test-worker", "user_summary": "No form.", "questions": INTAKE}))
    assert "error" in refused


SMTP = {"label": "Listmonk's email sending", "type": "app_settings", "app": "listmonk",
        "hint": "Paste your Resend API key as the SMTP password.",
        "values": {"SMTP_HOST": "smtp.resend.com", "SMTP_PORT": 465, "SMTP_TLS": "TLS", "SMTP_USERNAME": "resend",
                   "FROM_EMAIL": "Suraj at Presenton <suraj@presenton.ai>"}}


def test_a_question_may_show_an_apps_settings_form_with_the_known_values(worker):
    assert "error" not in _block(kind="needs_input", questions=[SMTP])
    _, shown = _detail(worker)
    assert shown["block"]["questions"] == [{
        "label": "Listmonk's email sending", "type": "app_settings", "hint": "Paste your Resend API key as the SMTP password.",
        "optional": False, "app": "listmonk",
        "values": {"SMTP_HOST": "smtp.resend.com", "SMTP_PORT": "465", "SMTP_TLS": "TLS", "SMTP_USERNAME": "resend",
                   "FROM_EMAIL": "Suraj at Presenton <suraj@presenton.ai>"}}]


@pytest.mark.parametrize("change", [
    {"values": {"SMTP_PASSWORD": "re_123"}},                      # the agent never fills in a password
    {"values": {"API_KEY": "x"}},
    {"values": {"OAUTH_TOKEN": "x"}},
    {"values": {"smtp_host": "smtp.resend.com"}},                 # setting names are the app's, in capitals
    {"values": {"SMTP_HOST": "a\nb"}},
    {"values": {"SMTP_HOST": True}},
    {"app": "Listmonk!"},
    {"app": None},
])
def test_an_app_settings_question_never_carries_a_secret_and_names_a_real_setting(worker, change):
    assert "error" in _block(kind="needs_input", questions=[{**SMTP, **change}])


def test_app_and_values_belong_to_app_settings_only_and_one_form_per_card(worker):
    assert "error" in _block(kind="needs_input", questions=[{"label": "Host?", "app": "listmonk"}])
    assert "error" in _block(kind="needs_input", questions=[SMTP, {**SMTP, "label": "Again"}])


def test_a_saved_app_settings_question_without_an_app_shows_as_text():
    from hermes_cli.oma_workspace.blocked_tasks import _questions
    assert _questions([{"label": "Sending", "type": "app_settings", "app": "../x"}]) == [
        {"label": "Sending", "type": "text", "hint": "", "optional": False}]
