"""Analytics changes go through the campaign's analyst; the team lead reads results and asks for fresh numbers.

``analytics-plan-save`` validates and saves the monitoring plan. The analyst saves it in the Kanban task the team
lead assigned and writes the collectors in that task, so no card is queued; the default agent's save (naming the
campaign) queues the analyst's write-and-test collector cards. The team lead is refused and told to assign the change
on Kanban. ``analytics-refresh`` asks for a refresh the way the Console does: the orchestrator's or the default
agent's. Every other campaign role is refused both.
"""

import io
import json

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
ASSIGN = "Assign analytics changes to the campaign's analyst on Kanban; the analyst revises the plan."
PLAN_REFUSED = "Only the campaign's analyst revises its analytics plan."
REFRESH_REFUSED = "Only the campaign's orchestrator asks for an analytics refresh."


def _measure(measure_id: str, metric: str, *, headline: bool = False) -> dict:
    return {"id": measure_id, "label": measure_id.replace("-", " ").capitalize(), "question": "Is the team shipping?",
            "description": "Publications this campaign made in the period.", "source": "oma-publications",
            "metric": metric, "unit": "count", "window": "weekly", "how": "Count publications by status.",
            "headline": headline}


PLAN = {
    "summary": "Whether the campaign ships on pace.",
    "measures": [_measure("published", "published", headline=True), _measure("drafts", "drafts_created"),
                 _measure("approved", "approved_count")],
    "gaps": [{"label": "Search clicks", "reason": "Search Console isn't connected."}],
}


@pytest.fixture
def campaign(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    return home, main


def run(main, capsys, monkeypatch, *argv, stdin=""):
    monkeypatch.setattr("sys.stdin", io.StringIO(stdin))
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, (json.loads(captured.out) if code == 0 else captured.err)


def as_profile(monkeypatch, home, name):
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles" / name))


def analyst_cards():
    with connect_closing(board="campaign-demo") as conn:
        return kanban_db.list_tasks(conn, assignee="demo__analyst")


def test_the_analyst_saves_a_plan_and_writes_its_collectors_in_the_same_task(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, "demo__analyst")
    monkeypatch.setenv("HERMES_KANBAN_TASK", "t_assigned")
    code, saved = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(PLAN))
    assert code == 0, saved
    assert saved["saved"] is True and saved["task_id"] is None and "analytics-collector-test" in saved["note"]
    assert analyst_cards() == []
    code, read = run(main, capsys, monkeypatch, "analytics-plan", "demo")
    assert code == 0 and [m["id"] for m in read["measures"]] == ["published", "drafts", "approved"]

    # The analyst's own task covers this plan's collectors, so starting the campaign queues no second pair.
    from hermes_cli.oma_workspace.monitoring_plan import _plan

    monkeypatch.setenv("HERMES_HOME", str(home))
    assert _plan(home / "oma", "demo", None, False)["task_id"] is None
    assert analyst_cards() == []


def test_the_team_lead_is_told_to_assign_analytics_changes_to_the_analyst(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, "demo__orchestrator")
    code, error = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(PLAN))
    assert code == 1 and ASSIGN in error
    code, read = run(main, capsys, monkeypatch, "analytics-plan", "demo")
    assert code == 0 and read["plan"] is None
    assert analyst_cards() == []


def test_the_default_agent_saves_a_plan_and_the_analyst_gets_collector_cards(campaign, capsys, monkeypatch):
    _home, main = campaign
    code, saved = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(PLAN))
    assert code == 0 and saved["campaign_id"] == "demo", saved
    assert saved["task_id"] and saved["plan"]["task_id"] == saved["task_id"]
    cards = {card.id: card for card in analyst_cards()}
    assert saved["task_id"] in cards and "`approved`" in cards[saved["task_id"]].body

    # A revision, even one saved straight after, hands the analyst fresh cards for the new measure.
    revised = {**PLAN, "measures": [*PLAN["measures"][:2], _measure("scheduled", "scheduled_count")]}
    code, again = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(revised))
    assert code == 0 and again["task_id"] not in (None, saved["task_id"])
    assert "`scheduled`" in {card.id: card for card in analyst_cards()}[again["task_id"]].body


def test_an_invalid_plan_is_refused_and_nothing_is_saved(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, "demo__analyst")
    too_few = {**PLAN, "measures": PLAN["measures"][:2]}
    code, error = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(too_few))
    assert code == 1 and "`measures` must list 3 to" in error
    unconnected = {**PLAN, "measures": [*PLAN["measures"][:2], {**_measure("clicks", "clicks"), "source": "ga4"}]}
    code, error = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin=json.dumps(unconnected))
    assert code == 1 and "not a connected tool" in error
    code, error = run(main, capsys, monkeypatch, "analytics-plan-save", "demo", stdin="not json")
    assert code == 1 and "Supply the plan as JSON" in error
    code, read = run(main, capsys, monkeypatch, "analytics-plan", "demo")
    assert code == 0 and read["plan"] is None
    assert analyst_cards() == []


@pytest.mark.parametrize(("command", "profiles", "refusal"), [
    ("analytics-plan-save", ("demo__worker", "demo__publisher"), PLAN_REFUSED),
    ("analytics-refresh", ("demo__worker", "demo__publisher", "demo__analyst"), REFRESH_REFUSED),
])
def test_other_campaign_roles_are_refused(campaign, capsys, monkeypatch, command, profiles, refusal):
    home, main = campaign
    for profile in profiles:
        as_profile(monkeypatch, home, profile)
        code, error = run(main, capsys, monkeypatch, command, "demo", stdin=json.dumps(PLAN))
        assert code == 1 and refusal in error, (profile, error)
    assert analyst_cards() == []


def test_the_team_lead_refreshes_a_running_campaign_and_a_stopped_one_errors_cleanly(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, "demo__orchestrator")
    code, error = run(main, capsys, monkeypatch, "analytics-refresh", "demo")
    assert code == 1 and error.startswith("OMA campaigns: Start the campaign and install its analyst")

    monkeypatch.setenv("HERMES_HOME", str(home))
    assert main(["lifecycle", "demo", "resumed"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    as_profile(monkeypatch, home, "demo__orchestrator")
    code, refreshed = run(main, capsys, monkeypatch, "analytics-refresh", "demo")
    assert code == 0, refreshed
    assert refreshed["campaign_id"] == "demo" and refreshed["state"] in ("queued", "running", "idle")


def test_the_team_lead_reads_analytics_but_never_writes_them(campaign, capsys, monkeypatch):
    home, main = campaign
    as_profile(monkeypatch, home, "demo__orchestrator")
    for argv in (("analytics-status", "demo"), ("analytics-read", "demo"), ("analytics-plan", "demo"),
                 ("analytics-collectors", "demo"), ("analytics-breakdown", "demo", "oma-publications", "platform")):
        code, result = run(main, capsys, monkeypatch, *argv)
        assert code == 0, (argv, result)
    for argv in (("analytics-save", "demo"), ("analytics-collect", "demo"),
                 ("analytics-collector-save", "demo", "published")):
        code, error = run(main, capsys, monkeypatch, *argv, stdin="[]")
        assert code == 1 and "Analyst profile" in error, (argv, error)
