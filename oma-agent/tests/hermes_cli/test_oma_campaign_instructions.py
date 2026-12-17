"""The owner's campaign instructions: saved through the Workspace API, applied by the team lead to its team's SOULs."""

import io
import json
from http.client import HTTPConnection
from threading import Lock, Thread

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import instructions
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import campaign_instructions
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"
LEAD = "demo__orchestrator"


@pytest.fixture
def draft(bundle):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    return home, main


@pytest.fixture
def campaign(draft, capsys):
    home, main = draft
    assert main(["install", "demo"]) == 0
    capsys.readouterr()
    return home, main


def run(main, capsys, *argv, stdin=None, monkeypatch=None):
    if stdin is not None:
        monkeypatch.setattr("sys.stdin", io.StringIO(stdin))
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def as_profile(monkeypatch, home, profile):
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / profile))


def save(home, text, revision=None):
    if revision is None:
        revision = campaign_instructions.read(home / "oma", "demo")["revision"]
    return campaign_instructions.update(home / "oma", "demo", {"revision": revision, "text": text}, Lock())


def cards():
    with connect_closing(board=BOARD) as conn:
        return [task for task in kanban_db.list_tasks(conn, assignee=LEAD) if task.created_by == instructions.AUTHOR]


def set_status(task_id, status):
    with connect_closing(board=BOARD) as conn:
        conn.execute("UPDATE tasks SET status = ? WHERE id = ?", (status, task_id))
        conn.commit()


def test_a_save_queues_one_short_card_for_the_team_lead(campaign):
    home, _ = campaign
    saved = save(home, "Never mention pricing.")
    [card] = cards()
    assert card.title == instructions.CARD_TITLE
    assert "oma-campaign-instructions" in card.body and "pricing" not in card.body
    assert saved["started"] and saved["pending"] and saved["card"] == {"id": card.id, "status": card.status}

    # Saving the same text again changes nothing and queues nothing.
    save(home, "Never mention pricing.")
    assert len(cards()) == 1


@pytest.mark.parametrize(("status", "queued"), [
    ("triage", False), ("todo", False), ("scheduled", False), ("ready", False),
    ("running", True), ("blocked", True), ("review", True), ("done", True),
])
def test_a_card_that_has_not_started_reads_the_newer_text_itself(campaign, status, queued):
    home, _ = campaign
    save(home, "Post twice a week.")
    [first] = cards()
    set_status(first.id, status)
    save(home, "Post twice a week, never on Sundays.")
    assert len(cards()) == (2 if queued else 1)


def apply_current(main, capsys, monkeypatch, home):
    as_profile(monkeypatch, home, LEAD)
    code, read = run(main, capsys, "instructions")
    assert code == 0
    code, _ = run(main, capsys, "instructions-applied", "--revision", read["revision"], "--summary", "Applied it.")
    assert code == 0
    for task in cards():
        set_status(task.id, "done")


def test_going_back_to_earlier_applied_text_still_asks_the_team_lead(campaign, capsys, monkeypatch):
    home, main = campaign
    save(home, "First wording.")
    apply_current(main, capsys, monkeypatch, home)
    save(home, "Second wording.")
    apply_current(main, capsys, monkeypatch, home)
    save(home, "First wording.")
    assert sum(task.status != "done" for task in cards()) == 1


def test_going_back_to_the_applied_text_needs_no_card(campaign, capsys, monkeypatch):
    home, main = campaign
    save(home, "First wording.")
    apply_current(main, capsys, monkeypatch, home)
    save(home, "Second wording.")
    [waiting] = [task for task in cards() if task.status != "done"]
    set_status(waiting.id, "running")
    save(home, "First wording.")
    assert sum(task.status != "done" for task in cards()) == 1
    assert not campaign_instructions.read(home / "oma", "demo")["pending"]


def test_a_draft_gets_the_card_when_it_first_starts(draft, capsys):
    home, main = draft
    saved = save(home, "Write in British English.")
    assert not saved["started"] and saved["card"] is None
    assert main(["install", "demo"]) == 0
    assert cards() == []
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert len(cards()) == 1
    assert main(["lifecycle", "demo", "paused"]) == 0
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert len(cards()) == 1


def test_a_campaign_without_instructions_queues_nothing_on_start(campaign):
    _, main = campaign
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert cards() == []


def test_the_team_lead_applies_the_instructions_and_records_them(campaign, capsys, monkeypatch):
    home, main = campaign
    save(home, "Never mention pricing.")
    as_profile(monkeypatch, home, LEAD)
    code, read = run(main, capsys, "instructions")
    assert code == 0 and read["instructions"] == "Never mention pricing." and read["pending"]
    worker = next(role for role in read["roster"] if role["agent_id"] == "demo__worker")
    assert worker["soul"] == "I am the worker.\n" and not worker["team_lead"]

    soul = "I am the worker.\n\n## Owner's instructions\n\n- Never mention pricing.\n"
    code, saved = run(main, capsys, "soul-save", "demo__worker", "--revision", worker["soul_revision"],
                      stdin=soul, monkeypatch=monkeypatch)
    assert code == 0 and saved["saved"] and saved["profile_updated"]
    assert (home / "oma/agents/demo__worker/SOUL.md").read_text() == soul
    profile_soul = (home / "profiles/demo__worker/SOUL.md").read_text()
    # The profile keeps OMA's managed sections after the rewritten SOUL.
    assert profile_soul.startswith(soul.rstrip())
    assert "## Your campaign context" in profile_soul and "## Campaign Kanban board" in profile_soul

    # A revision read before the save is stale now.
    code, error = run(main, capsys, "soul-save", "demo__worker", "--revision", worker["soul_revision"],
                      stdin=soul, monkeypatch=monkeypatch)
    assert code == 1 and "changed since you read it" in error

    code, _ = run(main, capsys, "instructions-applied", "--revision", read["revision"],
                        "--summary", "Worker: never mention pricing.")
    assert code == 0
    record = read_mapping(home / "oma/campaigns/demo/config.yaml")["instructions_applied"]
    assert record["revision"] == read["revision"] and record["summary"] == "Worker: never mention pricing."
    assert not campaign_instructions.read(home / "oma", "demo")["pending"]


def test_instructions_applied_refuses_text_the_owner_has_since_changed(campaign, capsys, monkeypatch):
    home, main = campaign
    save(home, "Post daily.")
    as_profile(monkeypatch, home, LEAD)
    _, read = run(main, capsys, "instructions")
    save(home, "Post weekly.")
    code, error = run(main, capsys, "instructions-applied", "--revision", read["revision"], "--summary", "Done.")
    assert code == 1 and "changed the instructions" in error
    assert "instructions_applied" not in read_mapping(home / "oma/campaigns/demo/config.yaml")
    assert campaign_instructions.read(home / "oma", "demo")["pending"]


def test_soul_save_is_limited_to_the_team_lead_and_its_own_team(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, LEAD)
    code, error = run(main, capsys, "soul-save", "other__worker", "--revision", "0" * 64,
                      stdin="I am someone else.\n", monkeypatch=monkeypatch)
    assert code == 1 and "own team" in error
    code, error = run(main, capsys, "soul-save", "demo__ghost", "--revision", "0" * 64,
                      stdin="I am nobody.\n", monkeypatch=monkeypatch)
    assert code == 1 and "not on this campaign's team" in error
    profile = (home / "profiles/demo__worker/SOUL.md").read_text()
    code, error = run(main, capsys, "soul-save", "demo__worker", "--revision", "0" * 64,
                      stdin=profile, monkeypatch=monkeypatch)
    assert code == 1 and "OMA adds the campaign sections" in error

    as_profile(monkeypatch, home, "demo__worker")
    code, error = run(main, capsys, "soul-save", "demo__worker", "--revision", "0" * 64,
                      stdin="I am the worker.\n", monkeypatch=monkeypatch)
    assert code == 1 and "team lead" in error
    code, error = run(main, capsys, "instructions")
    assert code == 1 and "team lead" in error


def test_plan_tools_shows_the_instructions(campaign, capsys, monkeypatch):
    home, main = campaign
    save(home, "Focus on Europe.")
    code, read = run(main, capsys, "plan-tools", "demo")
    assert code == 0 and read["instructions"] == "Focus on Europe."
    assert read["instructions_revision"] == instructions.revision_of("Focus on Europe.")


def test_workspace_endpoint_reads_saves_and_refuses_stale_revisions(campaign):
    home, _ = campaign
    key = "a" * 64
    with WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", key) as server:
        worker = Thread(target=server.serve_forever)
        worker.start()
        try:
            def request(method, body=None, path="/workspace/campaigns/demo/instructions"):
                conn = HTTPConnection(*server.server_address, timeout=10)
                try:
                    conn.request(method, path, None if body is None else json.dumps(body),
                                 {"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
                    response = conn.getresponse()
                    return response.status, json.loads(response.read())
                finally:
                    conn.close()

            status, empty = request("GET")
            assert status == 200 and empty["text"] == "" and not empty["pending"] and empty["card"] is None
            status, saved = request("PUT", {"revision": empty["revision"], "text": "Line one\r\nLine two"})
            assert status == 200 and saved["text"] == "Line one\nLine two" and saved["pending"]
            assert saved["card"]["status"] in {"todo", "ready"}
            status, stale = request("PUT", {"revision": empty["revision"], "text": "Something else"})
            assert status == 409 and "changed" in stale["message"]
            status, _ = request("PUT", {"revision": saved["revision"], "text": "x" * (instructions.MAX_CHARS + 1)})
            assert status == 422
            assert (home / "oma/campaigns/demo/instructions.md").read_text() == "Line one\nLine two"
            assert request("GET", path="/workspace/campaigns/missing/instructions")[0] == 404

            status, records = request("GET", path="/workspace")
            [record] = [item for item in records["campaigns"] if item["id"] == "demo"]
            assert status == 200 and record["instructions"] == {
                "revision": saved["revision"], "applied": None, "pending": True}
        finally:
            server.shutdown()
            worker.join()
