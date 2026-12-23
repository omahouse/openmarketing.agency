"""The default agent and campaign team leads read what other campaigns are doing and know; no other profile can."""

import json

import pytest

from tests import oma_campaign_fixtures
from tests.oma_campaign_fixtures import DEMO_FLOW

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def campaigns(bundle, capsys):
    home, source, main = bundle
    assert main(["install", "demo"]) == 0
    other = source / "campaigns" / "other"
    other.mkdir()
    (other / "config.yaml").write_text(
        "id: other\nname: Other\ndescription: Second team.\norchestrator: other__orchestrator\n"
        "agents: [other__orchestrator, other__publisher]\ngoals: [Grow the newsletter]\nplans: [Send weekly]\n"
        f"{DEMO_FLOW}", encoding="utf-8")
    for role in ("orchestrator", "publisher"):
        agent = source / "agents" / f"other__{role}"
        agent.mkdir(parents=True)
        (agent / "config.yaml").write_text(
            f"id: other__{role}\nname: {role.title()}\ndescription: Test role.\ncampaign_id: other\noma_skills: []\n"
            "agent: {enabled_toolsets: [file, kanban]}\njobs: []\n", encoding="utf-8")
        (agent / "SOUL.md").write_text(f"I am the {role}.\n", encoding="utf-8")
    assert main(["install", "other"]) == 0, capsys.readouterr().err
    draft = source / "campaigns" / "draft"
    draft.mkdir()
    (draft / "config.yaml").write_text(
        "id: draft\nname: Draft\ndescription: Not installed.\norchestrator: draft__orchestrator\n"
        "agents: [draft__orchestrator]\ngoals: []\nplans: []\n", encoding="utf-8")
    # A state file an older OMA had the team lead keep: nothing reads it any more.
    (other / "state.yaml").write_text("done: [\n", encoding="utf-8")
    (other / "learnings.md").write_text("## Audience\n- Founders open Tuesday sends most (Listmonk, 8 sends).\n",
                                        encoding="utf-8")
    capsys.readouterr()
    return home, source, main


def run(main, capsys, *argv):
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def as_profile(monkeypatch, home, name):
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / name))


def test_default_agent_lists_installed_campaigns_and_reads_their_state_and_learnings(campaigns, capsys):
    _, _, main = campaigns
    code, listed = run(main, capsys, "campaigns")
    assert code == 0 and listed["you"] is None
    by_id = {item["id"]: item for item in listed["campaigns"]}
    assert set(by_id) == {"demo", "other"}  # The draft is not installed.
    assert by_id["other"]["goals"] == ["Grow the newsletter"] and by_id["other"]["lifecycle_state"] == "paused"
    assert "state_updated_at" not in by_id["other"]

    code, state = run(main, capsys, "campaign-state", "other")
    assert code == 0 and state["plans"] == ["Send weekly"] and state["mode"] == "approve"
    # Read live: the leftover state.yaml (not even valid YAML) changes nothing and breaks nothing.
    assert {key: state["state"][key] for key in ("done", "doing", "next", "awaiting_approval")} == {
        "done": [], "doing": [], "next": [], "awaiting_approval": 0}
    assert state["state"]["as_of"] and "state_error" not in state and "state_path" not in state
    code, learned = run(main, capsys, "campaign-learnings", "other")
    assert code == 0 and "Tuesday sends" in learned["learnings"]


def test_a_team_lead_reads_other_campaigns_and_its_own_state_in_plan_tools(campaigns, capsys, monkeypatch):
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing

    home, _, main = campaigns
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.create_task(conn, title="Write the comparison pages", assignee="demo__worker", created_by="test")
    as_profile(monkeypatch, home, "demo__orchestrator")
    code, listed = run(main, capsys, "campaigns")
    assert code == 0 and listed["you"] == "demo"
    code, state = run(main, capsys, "campaign-state", "other")
    assert code == 0 and state["state"]["doing"] == []
    code, own = run(main, capsys, "campaign-state", "demo")
    assert code == 0 and [item["summary"] for item in own["state"]["doing"]] == ["Write the comparison pages"]
    code, read = run(main, capsys, "plan-tools")
    assert code == 0 and read["state"]["doing"] == own["state"]["doing"] and "state_path" not in read


@pytest.mark.parametrize("command", ["state-status", "state-save"])
def test_nobody_writes_a_campaign_state_any_more(campaigns, capsys, monkeypatch, command):
    home, _, main = campaigns
    for profile in (None, "demo__orchestrator"):
        if profile:
            as_profile(monkeypatch, home, profile)
        with pytest.raises(SystemExit):
            main([command])
        assert "invalid choice" in capsys.readouterr().err


@pytest.mark.parametrize("profile", ["demo__worker", "demo__publisher", "maintenance"])
def test_other_profiles_are_refused(campaigns, capsys, monkeypatch, profile):
    home, _, main = campaigns
    as_profile(monkeypatch, home, profile)
    for argv in (["campaigns"], ["campaign-state", "other"], ["campaign-learnings", "other"]):
        code, error = run(main, capsys, *argv)
        assert code == 1 and "default agent and campaign team leads" in error


@pytest.mark.parametrize("campaign_id", ["draft", "missing", "../demo"])
def test_drafts_unknown_and_malformed_ids_are_refused(campaigns, capsys, campaign_id):
    _, _, main = campaigns
    code, error = run(main, capsys, "campaign-state", campaign_id)
    assert code == 1 and error.startswith("OMA campaigns:")


LEAD_SKILLS = ("oma-campaign-comms", "oma-campaign-learning", "oma-activity-watchers", "oma-campaign-analytics",
               "oma-campaign-planning")


def _view(monkeypatch, home, profile, name):
    from tools import skills_tool

    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / profile))
    skills_tool._SKILLS_CACHE.clear()
    return json.loads(skills_tool.skill_view(name, preprocess=False))


def test_install_gives_only_the_team_lead_the_learning_and_comms_skills(campaigns, monkeypatch):
    from hermes_cli.oma_campaigns.source import read_mapping

    home, source, _ = campaigns
    agents = source / "agents"
    assert set(LEAD_SKILLS) <= set(read_mapping(agents / "demo__orchestrator/config.yaml")["oma_skills"])
    for role in ("demo__worker", "demo__publisher"):
        assert not set(LEAD_SKILLS) & set(read_mapping(agents / role / "config.yaml")["oma_skills"])

    assert "Learn and Adapt" in _view(monkeypatch, home, "demo__orchestrator", "oma-campaign-learning")["content"]
    assert not _view(monkeypatch, home, "demo__orchestrator", "oma-campaign-state")["success"]  # Retired.
    assert "campaign-state" in _view(monkeypatch, home, "demo__orchestrator", "oma-campaign-comms")["content"]
    # Watchers and analytics are the team lead's to tune whenever it decides to.
    assert "activity-watcher-save" in _view(monkeypatch, home, "demo__orchestrator", "oma-activity-watchers")["content"]
    assert "analytics-refresh" in _view(monkeypatch, home, "demo__orchestrator", "oma-campaign-analytics")["content"]
    assert "planned-posts-add" in _view(monkeypatch, home, "demo__orchestrator", "oma-campaign-planning")["content"]
    for profile in ("demo__worker", "demo__publisher", "maintenance"):
        for name in LEAD_SKILLS:
            assert not _view(monkeypatch, home, profile, name)["success"]
    # The default agent talks to campaigns too, but only a team lead learns.
    from agent.skill_selection import OMA_DEFAULT_STARTER_SKILLS, profile_excluded_skills

    assert "oma-campaign-comms" in OMA_DEFAULT_STARTER_SKILLS
    assert {"oma-campaign-state", "oma-campaign-learning", "oma-activity-watchers", "oma-campaign-analytics"} <= \
        profile_excluded_skills(home)  # oma-campaign-state is retired for everyone.
    assert "oma-campaign-comms" not in profile_excluded_skills(home)


def test_sync_backfills_the_lead_skills_for_team_leads_installed_before_them(campaigns):
    from hermes_cli.config import atomic_config_replace
    from hermes_cli.oma_campaigns.source import read_mapping
    from hermes_cli.oma_campaigns.sync import sync_campaign

    home, source, _ = campaigns
    record = source / "agents/demo__orchestrator/config.yaml"
    saved = read_mapping(record)
    atomic_config_replace(record, {**saved, "oma_skills": [n for n in saved["oma_skills"] if n not in LEAD_SKILLS]})
    sync_campaign(home, "demo")
    assert all(read_mapping(record)["oma_skills"].count(name) == 1 for name in LEAD_SKILLS)
    assert not set(LEAD_SKILLS) & set(read_mapping(source / "agents/demo__worker/config.yaml")["oma_skills"])


def test_sync_drops_the_retired_state_skill_from_team_leads_installed_with_it(campaigns):
    from hermes_cli.config import atomic_config_replace
    from hermes_cli.oma_campaigns.source import read_mapping
    from hermes_cli.oma_campaigns.sync import sync_campaign

    home, source, _ = campaigns
    record = source / "agents/demo__orchestrator/config.yaml"
    saved = read_mapping(record)
    atomic_config_replace(record, {**saved, "oma_skills": [*saved["oma_skills"], "oma-campaign-state"]})
    sync_campaign(home, "demo")  # The package no longer ships; the sync must not fail on the old name.
    assert "oma-campaign-state" not in read_mapping(record)["oma_skills"]
    assert all(read_mapping(record)["oma_skills"].count(name) == 1 for name in LEAD_SKILLS)


def _send(main, capsys, monkeypatch, *argv, text="Are you posting on X @acme at 9:00 UTC?"):
    import io

    monkeypatch.setattr("sys.stdin", io.StringIO(text))
    return run(main, capsys, *argv)


def _cards(board):
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_campaigns.comms import AUTHOR

    with connect_closing(board=board) as conn:
        return [task for task in kanban_db.list_tasks(conn) if task.created_by == AUTHOR]


def test_a_question_reaches_the_other_team_lead_and_its_reply_comes_back(campaigns, capsys, monkeypatch):
    home, _, main = campaigns
    as_profile(monkeypatch, home, "demo__orchestrator")
    code, sent = _send(main, capsys, monkeypatch, "message", "other", "--kind", "ask", "--title", "X slots")
    assert code == 0
    [log] = _cards("management")
    assert log.status == "done" and log.assignee == "other__orchestrator"  # A log entry: never dispatched.
    [card] = _cards("campaign-other")
    assert card.assignee == "other__orchestrator" and card.status == "ready"
    assert "@acme at 9:00" in card.body and f"message-reply {sent['message_id']}" in card.body

    code, error = _send(main, capsys, monkeypatch, "message", "other", "--kind", "ask", "--title", "Again")
    assert code == 1 and "still open" in error  # One open question per pair.

    code, error = _send(main, capsys, monkeypatch, "message-reply", sent["message_id"], text="Yes, 9:00 and 16:00.")
    assert code == 1 and "No message" in error  # Only the team lead it was sent to answers.
    as_profile(monkeypatch, home, "other__orchestrator")
    code, replied = _send(main, capsys, monkeypatch, "message-reply", sent["message_id"], text="Yes, 9:00 and 16:00.")
    assert code == 0 and replied["delivered_card"]
    [back] = _cards("campaign-demo")
    assert back.assignee == "demo__orchestrator" and "9:00 and 16:00" in back.body
    code, error = _send(main, capsys, monkeypatch, "message-reply", sent["message_id"], text="Again.")
    assert code == 1 and "already answered" in error

    as_profile(monkeypatch, home, "demo__orchestrator")
    code, listed = run(main, capsys, "messages")
    assert code == 0 and listed["messages"][0]["status"] == "answered"
    assert listed["messages"][0]["reply"] == "Yes, 9:00 and 16:00."


def test_a_team_lead_messages_from_its_card(campaigns, capsys, monkeypatch):
    """A team lead works only in cards: a card's terminal pins its own board and refuses writes to every other one."""
    from agent.delegation_context import DELEGATED_CHILD_ENV_MARKER
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing

    home, _, main = campaigns
    boards = {name: str(kanban_db.kanban_db_path(f"campaign-{name}")) for name in ("demo", "other")}

    def in_card_of(name):
        as_profile(monkeypatch, home, f"{name}__orchestrator")
        monkeypatch.setenv("HERMES_KANBAN_DB", boards[name])
        monkeypatch.setenv("HERMES_KANBAN_BOARD", f"campaign-{name}")
        monkeypatch.setenv(DELEGATED_CHILD_ENV_MARKER, str(home))

    def cards(name):
        with monkeypatch.context() as owner:
            for key in ("HERMES_KANBAN_DB", "HERMES_KANBAN_BOARD", DELEGATED_CHILD_ENV_MARKER):
                owner.delenv(key)
            return [task.title for task in _cards(name)]

    in_card_of("demo")
    code, sent = _send(main, capsys, monkeypatch, "message", "other", "--kind", "ask", "--title", "X slots")
    assert code == 0, sent
    assert cards("campaign-other") == ["The Demo team lead asks: X slots"] and cards("campaign-demo") == []
    in_card_of("other")
    code, waiting = run(main, capsys, "messages", "--open")
    assert code == 0 and [message["id"] for message in waiting["messages"]] == [sent["message_id"]]
    code, replied = _send(main, capsys, monkeypatch, "message-reply", sent["message_id"], text="Yes, 9:00.")
    assert code == 0, replied
    assert cards("campaign-demo") == ["The Other team lead replied: X slots"]

    # Every other write from the card's terminal stays refused.
    with connect_closing(board="campaign-other") as conn, pytest.raises(PermissionError):
        kanban_db.create_task(conn, title="Do my work", assignee="other__orchestrator")


def test_the_default_agent_shares_and_reads_replies_without_a_board(campaigns, capsys, monkeypatch):
    _, _, main = campaigns
    code, shared = _send(main, capsys, monkeypatch, "message", "demo", "--kind", "share", "--title", "Launch moved",
                         text="The launch moved to Jan 6.")
    assert code == 0
    code, listed = run(main, capsys, "messages")
    assert code == 0 and listed["you"] is None and listed["messages"][0]["status"] == "shared"
    code, error = _send(main, capsys, monkeypatch, "message-reply", shared["message_id"], text="Thanks.")
    assert code == 1 and "team lead a question was sent to" in error


def test_messages_are_refused_to_other_roles_unknown_campaigns_and_past_the_daily_cap(campaigns, capsys, monkeypatch):
    from hermes_cli.oma_campaigns import comms

    home, _, main = campaigns
    as_profile(monkeypatch, home, "demo__worker")
    code, error = _send(main, capsys, monkeypatch, "message", "other", "--kind", "share", "--title", "Hi")
    assert code == 1 and "team leads" in error
    as_profile(monkeypatch, home, "demo__orchestrator")
    for argv in (["message", "demo", "--kind", "share", "--title", "Me"],
                 ["message", "draft", "--kind", "share", "--title", "Draft"]):
        assert _send(main, capsys, monkeypatch, *argv)[0] == 1
    assert _send(main, capsys, monkeypatch, "message", "other", "--kind", "share", "--title", "Long",
                 text="x" * (comms.MAX_BODY + 1))[0] == 1
    monkeypatch.setattr(comms, "DAILY_LIMIT", 2)
    for _ in range(2):
        assert _send(main, capsys, monkeypatch, "message", "other", "--kind", "share", "--title", "News")[0] == 0
    code, error = _send(main, capsys, monkeypatch, "message", "other", "--kind", "share", "--title", "More")
    assert code == 1 and "today" in error
