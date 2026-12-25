"""A campaign's plan flow: saved with the plan, checked against the format, dropped once the plan outgrows it,
and asked of the team lead whenever the plan has none."""

from hashlib import sha256
import copy
import io
import json

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_replace, atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.plan_flow_card import AUTHOR
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import server
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

FLOW = {
    "steps": [
        {"title": "Evidence", "text": "Collects dated proof of demand from public sources.", "agent": "worker",
         "glyph": "baseline", "when": "First", "handoff": "Evidence", "from": [1]},
        {"title": "Gmail", "text": "Asks five buyers what they would pay.", "agent": "publisher", "tool": "gmail",
         "when": "Weekly", "handoff": "Replies"},
        {"title": "Go or no-go", "text": "You decide whether to build it.", "agent": "you", "glyph": "go-no-go"},
    ],
    "loop": "Next week",
    "goal": "Know whether people want Demo.",
}


@pytest.fixture
def campaign(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    # Start from a plan without a flow, as campaigns made before plan flows are.
    config = {key: value for key, value in read_mapping(path).items() if key != "flow"}
    atomic_config_replace(path, {**config, "model": "provider/test-model", "integrations": ["gmail"]})
    assert main(["install", "demo"]) == 0
    capsys.readouterr()
    return home, source, path, main


def save(main, capsys, monkeypatch, payload):
    capsys.readouterr()
    assert main(["plan-tools", "demo"]) == 0
    read = json.loads(capsys.readouterr().out)
    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps(payload)))
    code = main(["plan-save", "demo", "--reviewed", read["tools_digest"], "--revision", read["plans_revision"],
                 "--reason", "Test revision."])
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def console_record(home, path):
    return server.project("campaigns", path.read_bytes(), None, "demo", home=home)


def test_the_flow_saves_with_the_plan_and_reaches_the_console(campaign, capsys, monkeypatch):
    home, _, path, main = campaign
    assert "flow" not in console_record(home, path)
    code, saved = save(main, capsys, monkeypatch, {"plans": ["Review evidence", "Decide"], "flow": FLOW})
    assert code == 0 and saved["plans_saved"] and saved["flow_saved"]
    assert read_mapping(path)["flow"] == FLOW
    assert console_record(home, path)["flow"] == FLOW
    assert main(["plan-tools", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["flow"] == FLOW


@pytest.mark.parametrize(("change", "field"), [
    (lambda flow: flow["steps"][0].update(title="A title far too long to read at a glance"), "title"),
    # A card says what it does in one line; the plan text holds the details.
    (lambda flow: flow["steps"][0].update(text="Collects dated proof of demand from public sources, " * 3), "text"),
    (lambda flow: flow["steps"][0].pop("text"), "steps.0"),
    (lambda flow: flow["steps"][0].pop("glyph"), "steps.0"),
    (lambda flow: flow["steps"][0].update(glyph="sparkles"), "glyph"),
    (lambda flow: flow["steps"][0].update(colour="red"), "steps.0"),
    # The overview is the campaign's loop, not the plan in phases.
    (lambda flow: flow.update(phases=[{"name": "Research", "steps": flow.pop("steps")}]), "flow"),
])
def test_plan_save_refuses_a_flow_that_would_not_read_at_a_glance(campaign, capsys, monkeypatch, change, field):
    _, _, path, main = campaign
    flow = copy.deepcopy(FLOW)
    change(flow)
    code, error = save(main, capsys, monkeypatch, {"flow": flow})
    assert code == 1 and "invalid OMA campaign flow" in error and field in error
    assert "flow" not in read_mapping(path)


def test_a_flow_has_as_many_cards_as_the_team_lead_writes(campaign, capsys, monkeypatch):
    _, _, path, main = campaign
    flow = {**FLOW, "steps": FLOW["steps"] * 6}
    code, saved = save(main, capsys, monkeypatch, {"flow": flow})
    assert code == 0 and saved["flow_saved"]
    assert len(read_mapping(path)["flow"]["steps"]) == 18
    # It is saved, and the team lead hears what makes it hard to read.
    length, setup = saved["flow_notes"]
    assert "18 cards" in length and "6 or fewer" in length and "6 cards are set-up" in setup
    # So does the next review, which can fix a flow written before without touching the plan.
    capsys.readouterr()
    assert main(["plan-tools", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["flow_notes"] == [length, setup]
    assert save(main, capsys, monkeypatch, {"flow": FLOW})[1]["flow_notes"] == []
    assert save(main, capsys, monkeypatch, {})[1]["flow_notes"] == [], "a review that keeps the flow says nothing about it"


def card(title, text, agent="writer", when="Weekly"):
    return {"title": title, "text": text, "agent": agent, "glyph": "draft", "when": when}


def test_a_larger_team_has_a_card_for_each_agent_and_the_approval(tmp_path):
    from hermes_cli.oma_campaigns.plan_flow_notes import flow_notes

    team = [card(role, f"{role} does its part.", role) for role in ("lead", "a", "b", "c", "d", "e", "you")]
    assert flow_notes(tmp_path, {"id": "demo", "flow": {"goal": "x", "steps": team}}) == []
    note, = flow_notes(tmp_path, {"id": "demo", "flow": {"goal": "x", "steps": [*team, card("More", "A second card.", "a")]}})
    assert "8 cards" in note and "7 or fewer" in note
    # OMA adds the analyst to every campaign itself, so it isn't one of the team the owner gets to know.
    measured = [*team[2:], card("Numbers", "Counts the clicks.", "analyst"), card("More", "A second card.", "b")]
    note, = flow_notes(tmp_path, {"id": "demo", "flow": {"goal": "x", "steps": measured}})
    assert "7 cards" in note and "6 or fewer" in note


def test_a_campaign_hears_when_its_flow_is_its_plays_own(tmp_path, capsys, monkeypatch):
    """The owner has seen the play's short plan already; the campaign's own says what this campaign does."""
    from hermes_cli.oma_campaigns.__main__ import main
    from hermes_cli.oma_campaigns.plan_flow_notes import flow_notes

    theirs = [card("Picks", "Picks the day's directories.", "orchestrator"), card("Drafts", "Fills in each form."),
              card("You approve", "Nothing goes out until you say yes.", "you"), card("Live", "Sends what you approved.", "publisher")]
    play = tmp_path / "oma/plays/listings"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text(json.dumps({"id": "listings", "flow": {"goal": "Be listed.", "steps": theirs}}), encoding="utf-8")

    def notes(*steps):
        return flow_notes(tmp_path, {"id": "listings-2", "play": "listings", "plans": ["List it."],
                                     "flow": {"goal": "Be listed.", "steps": list(steps)}})

    note, = notes(*theirs)
    assert "4 of 4 cards" in note and "Picks, Drafts, You approve, Live" in note
    copied = {**theirs[1], "text": "Fills in  each FORM."}
    assert "2 of 4 cards" in notes(card("Niches", "Picks AI and marketing directories."), copied, theirs[2],
                                   card("Live", "Sends it to Futurepedia and others.", "publisher"))[0]
    # The words of the approval can be the play's: most of the flow is the campaign's own.
    assert notes(card("Niches", "Picks AI and marketing directories."), card("Forms", "Writes Adlume's pitch per site."), theirs[2]) == []

    # The agent that writes a new campaign hears it when it checks its definition, before anyone sees the plan.
    definition = tmp_path / "listings.yaml"
    record = {"id": "listings", "name": "Listings", "description": "x", "orchestrator": "listings__orchestrator",
              "agents": ["listings__orchestrator", "listings__publisher"], "plans": ["List it."]}
    monkeypatch.setattr("hermes_cli.oma_campaigns.__main__.get_default_hermes_root", lambda home: tmp_path)

    def checked(**fields):
        definition.write_text(json.dumps({**record, **fields}), encoding="utf-8")
        assert main(["validate", "campaign", str(definition)]) == 0
        return json.loads(capsys.readouterr().out)

    assert "4 of 4 cards" in checked(flow={"goal": "Be listed.", "steps": theirs})["flow_notes"][0]
    assert "no flow" in checked()["flow_notes"][0]
    own = [card("Niches", "Picks AI and marketing directories.", "orchestrator"), theirs[2], card("Live", "Sends it to Futurepedia.", "publisher")]
    assert checked(flow={"goal": "Be listed.", "steps": own}) == {"kind": "campaign", "valid": True}


def test_new_steps_without_a_new_flow_drop_the_old_one(campaign, capsys, monkeypatch):
    _, _, path, main = campaign
    assert save(main, capsys, monkeypatch, {"flow": FLOW})[1]["flow_saved"]
    assert read_mapping(path)["plans"] == ["Review evidence"]
    # A review that keeps the plan keeps its flow.
    code, kept = save(main, capsys, monkeypatch, {})
    assert code == 0 and not kept["flow_cleared"] and read_mapping(path)["flow"] == FLOW
    code, same = save(main, capsys, monkeypatch, {"plans": ["Review evidence"]})
    assert code == 0 and not same["flow_cleared"] and read_mapping(path)["flow"] == FLOW
    code, changed = save(main, capsys, monkeypatch, {"plans": ["Review evidence", "Post in Slack"]})
    assert code == 0 and changed["flow_cleared"]
    assert "flow" not in read_mapping(path)


def test_rewriting_goals_or_plans_in_the_console_drops_the_flow(campaign, capsys, monkeypatch):
    home, source, path, main = campaign
    save(main, capsys, monkeypatch, {"flow": FLOW})

    def edit(**changes):
        config = read_mapping(path)
        plan = {key: config[key] for key in ("name", "description", "goals", "plans")}
        request = {**plan, **changes, "revision": sha256(path.read_bytes()).hexdigest()}
        return server.update_campaign_plan(source, "demo", request)

    edit(name="Demo research")
    assert read_mapping(path)["flow"] == FLOW
    edit(goals=["Measure demand", "Find the buyers"])
    assert "flow" not in read_mapping(path)
    assert read_mapping(path)["goals"] == ["Measure demand", "Find the buyers"]
    assert "flow" not in console_record(home, path)


def flow_cards():
    with connect_closing(board="campaign-demo") as conn:
        return [task for task in kanban_db.list_tasks(conn) if task.created_by == AUTHOR]


def finish(task_id):
    with connect_closing(board="campaign-demo") as conn:
        kanban_db.complete_task(conn, task_id, summary="Done.")


def test_a_resume_asks_the_team_lead_for_a_missing_flow_once(campaign):
    *_, main = campaign
    assert flow_cards() == []
    assert main(["lifecycle", "demo", "resumed"]) == 0
    card, = flow_cards()
    assert card.assignee == "demo__orchestrator" and card.status == "ready"
    assert card.title == "Write the plan flow for the Plan tab"
    assert "references/plan-flow.md" in card.body and "plan-save" in card.body
    # Never a second card while one is open, nor again for the same plan once it's done.
    assert main(["lifecycle", "demo", "paused"]) == 0 and main(["lifecycle", "demo", "resumed"]) == 0
    assert len(flow_cards()) == 1
    finish(card.id)
    assert main(["lifecycle", "demo", "paused"]) == 0 and main(["lifecycle", "demo", "resumed"]) == 0
    assert [task.id for task in flow_cards()] == [card.id]


def test_a_campaign_with_a_flow_gets_no_card(campaign, capsys, monkeypatch):
    _, _, _, main = campaign
    save(main, capsys, monkeypatch, {"flow": FLOW})
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert flow_cards() == []


def test_a_running_campaign_is_asked_on_its_next_completed_task(campaign, capsys, monkeypatch):
    _, _, path, main = campaign
    save(main, capsys, monkeypatch, {"flow": FLOW})
    assert main(["lifecycle", "demo", "resumed"]) == 0
    # A campaign already running when this shipped has no flow and won't resume.
    atomic_config_replace(path, {key: value for key, value in read_mapping(path).items() if key != "flow"})
    with connect_closing(board="campaign-demo") as conn:
        task_id = kanban_db.create_task(conn, title="Check indexing", assignee="demo__worker", created_by="demo__orchestrator")
        claim = kanban_db.claim_task(conn, task_id, expect_assignee="demo__worker")
        assert kanban_db.complete_task(conn, task_id, summary="Indexed.", expected_run_id=claim.current_run_id)
    card, = flow_cards()
    assert card.assignee == "demo__orchestrator"


def test_new_plans_without_a_flow_ask_for_one(campaign, capsys, monkeypatch):
    _, source, path, main = campaign
    save(main, capsys, monkeypatch, {"flow": FLOW})
    assert main(["lifecycle", "demo", "resumed"]) == 0
    assert flow_cards() == []
    code, saved = save(main, capsys, monkeypatch, {"plans": ["Review evidence", "Post in Slack"]})
    assert code == 0 and saved["flow_cleared"]
    card, = flow_cards()
    finish(card.id)
    # A person rewriting the plan in the Console asks again, for the new plan.
    save(main, capsys, monkeypatch, {"flow": FLOW})
    config = read_mapping(path)
    server.update_campaign_plan(source, "demo", {
        **{key: config[key] for key in ("name", "description", "goals")}, "plans": ["Interview five buyers"],
        "revision": sha256(path.read_bytes()).hexdigest()})
    assert "flow" not in read_mapping(path)
    assert [task.status for task in flow_cards() if task.id != card.id] == ["ready"]


@pytest.mark.parametrize("older", [
    # Detailed cards in phases.
    {"scope": "Free listings only.", "goal": {"text": "Know whether people want Demo."},
     "phases": [{"name": "Research", "steps": [
         {"title": "Evidence", "text": "Collects dated evidence.", "agent": "worker", "glyph": "baseline",
          "handoff": "Evidence"}]}]},
    # Short cards in phases, which said too little about what the campaign does.
    {"goal": "Know whether people want Demo.",
     "phases": [{"name": "Research", "steps": [{"title": "Evidence", "agent": "worker", "glyph": "baseline"}]}]},
])
def test_a_campaign_saved_with_a_flow_in_an_older_format_still_loads_and_asks_for_a_new_flow(campaign, capsys,
                                                                                           monkeypatch, older):
    from hermes_cli.oma_campaigns.plan_flow_card import needs_flow

    _, _, path, main = campaign
    atomic_config_replace(path, {**read_mapping(path), "flow": older})
    capsys.readouterr()
    assert main(["plan-tools", "demo"]) == 0
    assert json.loads(capsys.readouterr().out)["flow"] is None
    assert needs_flow(read_mapping(path))
    # Saving a new plan drops the old flow; the team lead is asked for one in the current format.
    code, saved = save(main, capsys, monkeypatch, {"plans": ["Review evidence", "Decide"]})
    assert code == 0 and saved["flow_cleared"] and "flow" not in read_mapping(path)
