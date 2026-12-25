"""A campaign's monitoring plan picks what its owner needs from the sources it can read, and reaches the analyst."""

import json
import re
from pathlib import Path
import subprocess
import sys

import pytest

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import monitoring
from hermes_cli.oma_campaigns.analytics_cron import PROMPT, _PREVIOUS_PROMPT, is_managed_job
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import monitoring_plan
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_yaml import safe_dump

CONFIG = {
    "id": "news", "name": "Weekly digest", "description": "A weekly issue for blog readers.",
    "orchestrator": "news__orchestrator", "agents": ["news__orchestrator", "news__publisher", "news__analyst"],
    "integrations": ["listmonk", "google-analytics", "linkedin"],
    "goals": ["Readers build a weekly habit; measure open and click rates and unsubscribes."],
    "plans": ["Send one issue a week to opted-in readers."],
    "integration_connections": {
        "listmonk": {"instance_id": "inst_0123456789ab", "app_id": "listmonk",
                     "deployment_id": "c50182ea-3944-48ed-86ba-37fd57f3cafc", "source": "oma-managed"},
        "composio": {"source": "composio", "integrations": ["google-analytics"]},
    },
}


def _measure(**changes):
    return {"id": "open-rate", "label": "Open rate", "question": "Are readers opening each issue?",
            "description": "Share of each issue's recipients who opened it.",
            "source": "listmonk", "metric": "open_rate", "unit": "ratio", "window": "per-send",
            "how": "views ÷ sent per campaign from GET /api/campaigns", "headline": True, **changes}


PLAN = {
    "summary": "Whether readers open and click each weekly issue, and whether the list is healthy.",
    "measures": [
        _measure(),
        _measure(id="click-rate", label="Click rate", metric="click_rate", question="Do readers click an item?"),
        _measure(id="unsubscribes", label="Unsubscribes", metric="unsubscribes", unit="count", headline=False,
                 question="Is the list shrinking?"),
        _measure(id="issues-sent", label="Issues published", source="oma-publications", metric="published",
                 unit="count", window="weekly", headline=False, question="Did this week's issue go out?"),
    ],
    "gaps": [{"label": "LinkedIn followers from the issue", "reason": "LinkedIn isn't connected."}],
}


@pytest.fixture
def home(tmp_path: Path) -> Path:
    campaign = tmp_path / "oma/campaigns/news"
    campaign.mkdir(parents=True)
    (campaign / "config.yaml").write_text(safe_dump(CONFIG), encoding="utf-8")
    for agent, name in (("news__orchestrator", "Orchestrator"), ("news__publisher", "Publisher")):
        record = tmp_path / "oma/agents" / agent
        record.mkdir(parents=True)
        (record / "config.yaml").write_text(safe_dump({"id": agent, "name": name, "description": f"{name} role."}))
    return tmp_path


def test_planner_sees_goals_connected_tools_and_team(home):
    ctx = monitoring.context(home, "news")
    assert ctx["campaign"]["goals"] == CONFIG["goals"] and ctx["campaign"]["plans"] == CONFIG["plans"]
    assert [(tool["id"], tool["connected"], tool["via"]) for tool in ctx["tools"]] == [
        ("listmonk", True, "oma-managed"), ("google-analytics", True, "composio"), ("linkedin", False, None)]
    assert "views (opens)" in ctx["tools"][0]["reports"]
    assert [agent["name"] for agent in ctx["team"]] == ["Orchestrator", "Publisher", "news__analyst"]
    assert monitoring.context_digest(ctx) == monitoring.context_digest(monitoring.context(home, "news"))


def test_plan_keeps_only_measures_a_connected_source_can_supply(home):
    ctx = monitoring.context(home, "news")
    plan = monitoring.validate(PLAN, ctx)
    assert [measure["id"] for measure in plan["measures"]] == ["open-rate", "click-rate", "unsubscribes", "issues-sent"]
    assert plan["gaps"] == PLAN["gaps"]
    for broken, problem in (
        ({**PLAN, "measures": [*PLAN["measures"][:3], _measure(id="followers", source="linkedin", headline=False)]},
         "not a connected tool"),
        ({**PLAN, "measures": PLAN["measures"][:2]}, "3 to 10"),
        ({**PLAN, "measures": [_measure(id=f"m{i}") for i in range(5)]}, "1 to 4"),
        ({**PLAN, "measures": [*PLAN["measures"][:3], _measure(headline=False)]}, "unique"),
        ({**PLAN, "measures": [*PLAN["measures"][:3], _measure(id="x", window="hourly", headline=False)]}, "window"),
        ({**PLAN, "summary": " "}, "summary"),
    ):
        with pytest.raises(monitoring.MonitoringError, match=problem):
            monitoring.validate(broken, ctx)
    assert monitoring.parse_reply("```json\n" + json.dumps(PLAN) + "\n```") == PLAN
    with pytest.raises(monitoring.MonitoringError, match="JSON"):
        monitoring.parse_reply("Here is the plan: {")


def test_plan_may_measure_publications_beyond_omas_own_counts(home):
    """OMA saves only `published` and `drafts_created`; any other publication metric gets an analyst's collector."""
    cadence = _measure(id="cadence", label="Posts per week", source="oma-publications", metric="published_per_week",
                       unit="count", window="weekly", headline=False)
    plan = monitoring.validate({**PLAN, "measures": [*PLAN["measures"], cadence]}, monitoring.context(home, "news"))
    assert plan["measures"][-1]["metric"] == "published_per_week"
    body = monitoring._task_body(plan, "news")
    assert "`cadence`" in body and "ctx.publications()" in body and "`issues-sent`" not in body


def test_start_writes_the_plan_once_and_hands_it_to_the_analyst(home, monkeypatch):
    replies = iter(["not json", json.dumps(PLAN), json.dumps(PLAN)])
    prompts, queued = [], []

    def complete(system, message):
        prompts.append((system, message))
        return next(replies)

    monkeypatch.setattr(monitoring, "queue_task", lambda home, campaign_id, plan: queued.append(plan) or "task-1")
    root = home / "oma"
    first = monitoring_plan._plan(root, "news", complete, replace=False)
    assert first["task_id"] == "task-1" and first["plan"]["task_id"] == "task-1"
    assert [plan["measures"] for plan in queued] == [first["plan"]["measures"]]
    assert prompts[0][0] == monitoring.SYSTEM_PROMPT and "Weekly digest" in prompts[0][1]
    assert "previous plan was rejected" in prompts[1][1]
    saved = monitoring.read_plan(home, "news")
    assert saved["measures"][0]["metric"] == "open_rate" and saved["context"] == monitoring.context_digest(
        monitoring.context(home, "news"))

    # Starting again with the same goals, tools and team keeps the plan and queues nothing.
    assert monitoring_plan._plan(root, "news", complete, replace=False) == {"plan": saved, "task_id": None}
    assert len(prompts) == 2 and len(queued) == 1
    # Asking for a new plan writes and queues one.
    monitoring_plan._plan(root, "news", complete, replace=True)
    assert len(prompts) == 3 and len(queued) == 2


def test_plan_that_stays_invalid_is_reported_not_saved(home):
    with pytest.raises(WorkspaceError, match="valid monitoring plan"):
        monitoring_plan._plan(home / "oma", "news", lambda system, message: "{}", replace=False)
    assert monitoring.read_plan(home, "news") is None
    assert monitoring_plan.read_campaign_plan(home / "oma", "news") == {"plan": None, "planning": False}
    with pytest.raises(WorkspaceError) as missing:
        monitoring_plan.read_campaign_plan(home / "oma", "other")
    assert missing.value.status == 404


def test_analyst_task_names_each_measure_and_how_to_save_it(home):
    plan = monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    body = monitoring._task_body(plan, "news")
    assert "**Open rate** (headline)" in body and "metric `open_rate` in `ratio`" in body
    assert "hermes --run-module hermes_cli.oma_campaigns analytics-collector-save news" in body
    assert "LinkedIn followers from the issue: LinkedIn isn't connected." in body
    assert "analytics-plan news" in body


def test_automatic_monitoring_cards_store_user_facing_summaries(home, monkeypatch):
    board = "campaign-news"
    monkeypatch.setattr(monitoring, "_analyst_board", lambda home, campaign_id: ("news__analyst", board))
    plan = monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    with bind_profile_scope(home, hydrate_secrets=False):
        kb.create_board(board)
        write = monitoring.queue_task(home, "news", plan)
        assert monitoring.queue_task(home, "news", plan) == write
        repair = monitoring.queue_repair(home, "news", [{"measure": "open-rate", "error": "No collector"}])
        with connect_closing(board=board) as conn:
            tasks = {task.id: task for task in kb.list_tasks(conn)}
            test_ids = kb.child_ids(conn, write)
            assert set(tasks) == {write, repair, *test_ids}
            [test] = test_ids
            assert tasks[write].user_summary == "Set up automatic data collection for the campaign's planned metrics."
            assert tasks[test].user_summary == "Check the collected numbers against their sources and save the first results."
            assert tasks[repair].user_summary == "Fix the missing or failing data collectors so campaign metrics update again."


def test_recurring_collection_follows_the_plan_and_keeps_older_jobs_managed(tmp_path, monkeypatch):
    assert "analytics-plan" in PROMPT and "analytics-plan" not in _PREVIOUS_PROMPT
    monkeypatch.setattr("hermes_cli.oma_campaigns.analytics_cron.analyst_profile", lambda path: True)
    job = {"id": "oma-campaign-analytics", "no_agent": False, "deliver": "local"}
    profile = tmp_path / "profiles/news__analyst"
    assert is_managed_job(profile, {**job, "prompt": PROMPT})
    assert is_managed_job(profile, {**job, "prompt": _PREVIOUS_PROMPT})
    assert not is_managed_job(profile, {**job, "prompt": "Do something else."})


def test_the_analytics_job_keeps_the_analysts_other_jobs(tmp_path):
    from cron.jobs import create_job, load_jobs, use_cron_store
    from hermes_cli.oma_campaigns.analytics_cron import JOB_ID, ensure_job

    profile = tmp_path / "profiles/news__analyst"
    profile.mkdir(parents=True)
    with use_cron_store(profile):
        weekly = create_job(prompt="Write the weekly report.", schedule="0 9 * * 1", name="weekly-report")
    ensure_job(profile)
    with use_cron_store(profile):
        assert {job["id"] for job in load_jobs()} == {weekly["id"], JOB_ID}


def test_dashboard_request_carries_the_plan_for_the_owner(home, monkeypatch):
    from hermes_cli.oma_workspace import server

    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    sent = {}
    monkeypatch.setattr(server, "default_agent_completion",
                        lambda root, system, message, **kwargs: sent.update(message=message) or "root = Dashboard([])")
    context = {"campaign_id": "news", "observations": [], "measurement_fields": []}
    server.generate_analytics(home / "oma", {"scope": "campaigns", "targetId": "news", "campaignIds": ["news"],
                                             "prompt": "Design it.", "observationContext": context})
    assert "Monitoring plan: what this campaign's owner needs" in sent["message"]
    brief = json.loads(sent["message"].split("\n\n")[-2])
    assert brief["measures"][0] == {key: PLAN["measures"][0][key] for key in
                                    ("label", "question", "source", "metric", "unit", "window", "headline")}


def test_starting_a_campaign_plans_its_monitoring(home, monkeypatch):
    from hermes_cli.oma_workspace import server

    started = []
    monkeypatch.setattr(server, "run_campaign_command",
                        lambda root, command, env, stdout, returncodes: stdout.write(b'{"id": "news", "state": "resumed"}'))
    monkeypatch.setattr(server, "plan_in_background", lambda root, campaign_id, complete: started.append(campaign_id))
    assert server.change_campaign_lifecycle(home / "oma", "news", {"state": "resumed"})["state"] == "resumed"
    assert started == ["news"]
    monkeypatch.setattr(server, "run_campaign_command",
                        lambda root, command, env, stdout, returncodes: stdout.write(b'{"id": "news", "state": "paused"}'))
    server.change_campaign_lifecycle(home / "oma", "news", {"state": "paused"})
    assert started == ["news"]


def test_a_plan_written_before_the_analyst_exists_reaches_it_on_start(home, monkeypatch):
    """Deploy plans at once so the dashboard is ready; the analyst's cards follow once it can take them."""
    installed, queued = [], []

    def queue(home, campaign_id, plan):
        if not installed:
            raise monitoring.MonitoringError("Install the campaign's analyst before queuing its monitoring work.")
        queued.append(plan)
        return "task-1"

    monkeypatch.setattr(monitoring, "queue_task", queue)
    def complete(system, message):
        return json.dumps(PLAN)

    root = home / "oma"
    first = monitoring_plan._plan(root, "news", complete, replace=False)
    assert first["task_id"] is None and "task_id" not in first["plan"]
    installed.append(True)
    started = monitoring_plan._plan(root, "news", complete, replace=False)
    assert started["task_id"] == "task-1" and started["plan"]["created_at"] == first["plan"]["created_at"]
    assert monitoring_plan._plan(root, "news", complete, replace=False)["task_id"] is None and len(queued) == 1


def test_deploying_a_campaign_plans_its_monitoring(home, monkeypatch):
    from hashlib import sha256

    from hermes_cli.oma_workspace import server

    record = home / "oma/campaigns/news/config.yaml"
    record.write_text(safe_dump({**CONFIG, "lifecycle_state": "paused"}), encoding="utf-8")
    started = []
    monkeypatch.setattr(server, "ensure_bundled_campaign_routing", lambda *args, **kwargs: True)
    monkeypatch.setattr(server, "run_campaign_command", lambda *args, **kwargs: None)
    monkeypatch.setattr(server, "plan_in_background", lambda root, campaign_id, complete: started.append(campaign_id))
    request = {"revision": sha256(record.read_bytes()).hexdigest(), "env": {}}
    server.sync_campaign_configuration(home / "oma", "news", request)
    assert started == []
    server.sync_campaign_configuration(home / "oma", "news", request, deploy=True)
    assert started == ["news"]


def test_a_measure_its_source_cant_give_moves_to_gaps_and_stops_being_missing(home):
    from hermes_cli.oma_campaigns import collectors

    saved = monitoring.mark_queued(home, "news", monitoring.save_plan(
        home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc"), "t_1")
    assert "unsubscribes" in collectors.missing(home, "news")

    result = monitoring.move_to_gap(home, "news", "unsubscribes", "Listmonk keeps no unsubscribe dates; "
                                    "a webhook on unsubscribe would make it measurable.")

    plan = monitoring.read_plan(home, "news")
    assert result["moved"] == "unsubscribes"
    assert [measure["id"] for measure in plan["measures"]] == ["open-rate", "click-rate", "issues-sent"]
    assert plan["gaps"][-1] == {"label": "Unsubscribes", "reason": "Listmonk keeps no unsubscribe dates; a webhook "
                                "on unsubscribe would make it measurable."}
    assert {key: plan[key] for key in ("context", "created_at", "task_id")} == {
        key: saved[key] for key in ("context", "created_at", "task_id")}
    assert "unsubscribes" not in collectors.missing(home, "news")


@pytest.mark.parametrize(("measure", "problem"), [("signups", "not a measure"), ("issues-sent", "never a gap")])
def test_only_a_planned_measure_oma_doesnt_save_itself_can_become_a_gap(home, measure, problem):
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    with pytest.raises(monitoring.MonitoringError, match=problem):
        monitoring.move_to_gap(home, "news", measure, "No source.")


def test_analyst_cards_move_unreachable_measures_to_gaps_instead_of_asking_the_owner(home):
    plan = monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    for body in (monitoring._task_body(plan, "news"), monitoring._test_body(plan, "news")):
        assert "analytics-plan-gap news <measure-id> --reason" in body
        assert "Don't open a card for it, and don't ask the owner to add tracking." in body
    assert "goes under gaps too" in monitoring.SYSTEM_PROMPT


def test_the_planner_writes_gaps_for_the_owner_in_plain_words():
    assert "Write its reason in plain words for them: what is missing, and what would add it" in monitoring.SYSTEM_PROMPT


def test_the_collector_card_explains_the_site_problem_list_to_campaigns_that_keep_one(home, monkeypatch):
    """A Technical SEO campaign's play pins site-health, which writes the list on day one; any campaign that already
    keeps a list reads it too."""
    plan = monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "abc")
    assert not monitoring.keeps_issue_list(home, "news")
    assert "ctx.issues()" not in monitoring._task_body(plan, "news")

    play = home / "oma/plays/site-play"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text(safe_dump({"id": "site-play"}), encoding="utf-8")
    (play / "functions.lock.yaml").write_text(safe_dump({"functions": {"site-health": 3}}), encoding="utf-8")
    record = home / "oma/campaigns/news/config.yaml"
    record.write_text(safe_dump({**CONFIG, "play": "site-play"}), encoding="utf-8")
    assert monitoring.keeps_issue_list(home, "news")

    board = "campaign-news"
    monkeypatch.setattr(monitoring, "_analyst_board", lambda home, campaign_id: ("news__analyst", board))
    with bind_profile_scope(home, hydrate_secrets=False):
        kb.create_board(board)
        write = monitoring.queue_task(home, "news", plan)
        with connect_closing(board=board) as conn:
            body = next(task.body for task in kb.list_tasks(conn) if task.id == write)
    assert "`ctx.issues()` returns this campaign's list of site problems" in body and "live_at" in body

    record.write_text(safe_dump(CONFIG), encoding="utf-8")
    assert not monitoring.keeps_issue_list(home, "news")
    (home / "oma/campaigns/news/site-health").mkdir()
    (home / "oma/campaigns/news/site-health/ISSUES.json").write_text('{"issues": []}', encoding="utf-8")
    assert monitoring.keeps_issue_list(home, "news")


def test_search_console_tells_the_planner_about_fixed_pages_only_when_the_campaign_keeps_a_problem_list(home):
    record = home / "oma/campaigns/news/config.yaml"
    record.write_text(safe_dump({**CONFIG, "integrations": [*CONFIG["integrations"], monitoring.SEARCH_CONSOLE]}),
                      encoding="utf-8")
    reports = lambda: {tool["id"]: tool["reports"] for tool in monitoring.context(home, "news")["tools"]}
    before = reports()
    assert monitoring.ISSUE_PAGES not in before[monitoring.SEARCH_CONSOLE]

    (home / "oma/campaigns/news/site-health").mkdir()
    (home / "oma/campaigns/news/site-health/ISSUES.json").write_text('{"issues": []}', encoding="utf-8")
    after = reports()
    assert after[monitoring.SEARCH_CONSOLE].endswith(monitoring.ISSUE_PAGES)
    assert {key: value for key, value in after.items() if key != monitoring.SEARCH_CONSOLE} == {
        key: value for key, value in before.items() if key != monitoring.SEARCH_CONSOLE}


def test_planner_reads_the_kpis_of_the_play_the_campaign_came_from(home):
    play = home / "oma/plays/digest-play"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text(safe_dump({"kpis": {
        "leading": ["Visits from tracked links (issue_visits)"], "lagging": ["Signups from the issue (issue_signups)"],
        "targets": "after_baseline", "baseline_weeks": 4}}), encoding="utf-8")
    assert "kpis" not in monitoring.context(home, "news")["campaign"]
    record = home / "oma/campaigns/news/config.yaml"
    record.write_text(safe_dump({**CONFIG, "play": "digest-play"}), encoding="utf-8")
    assert monitoring.context(home, "news")["campaign"]["kpis"] == {
        "leading": ["Visits from tracked links (issue_visits)"], "lagging": ["Signups from the issue (issue_signups)"]}
    assert "exactly that name as the measure's `metric`" in monitoring.SYSTEM_PROMPT


def test_a_running_campaign_without_a_plan_gets_one_however_it_was_started(home, monkeypatch):
    """The default agent starts campaigns with `lifecycle <id> resumed`, which never passes through Workspace."""
    started = []
    monkeypatch.setattr(monitoring_plan, "_TRIED", {})
    monkeypatch.setattr(monitoring_plan, "_ERRORS", {})
    monkeypatch.setattr(monitoring_plan, "plan_in_background",
                        lambda root, campaign_id, complete: started.append(campaign_id))
    record = home / "oma/campaigns/news/config.yaml"
    root = home / "oma"

    def config(**changes):
        record.write_text(safe_dump({**CONFIG, "installation_state": "installed", **changes}), encoding="utf-8")

    config(lifecycle_state="paused")
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and started == []
    config(lifecycle_state="resumed")
    assert monitoring_plan.plan_missing(root, lambda root: None) == ["news"]
    # A plan that failed waits an hour; one that is saved is never asked for again.
    monitoring_plan._ERRORS["news"] = "The default agent's model request failed."
    assert monitoring_plan.plan_missing(root, lambda root: None) == []
    monitoring_plan._TRIED["news"] -= monitoring_plan._RETRY_SECONDS
    assert monitoring_plan.plan_missing(root, lambda root: None) == ["news"]
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "digest")
    monitoring_plan._ERRORS.clear()
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and started == ["news", "news"]


def test_a_running_campaign_gets_a_new_plan_once_when_its_play_adds_numbers(home, monkeypatch):
    started = []
    monkeypatch.setattr(monitoring_plan, "_TRIED", {})
    monkeypatch.setattr(monitoring_plan, "_ERRORS", {})
    monkeypatch.setattr(monitoring_plan, "plan_in_background",
                        lambda root, campaign_id, complete: started.append(campaign_id))
    record, root = home / "oma/campaigns/news/config.yaml", home / "oma"
    record.write_text(safe_dump({**CONFIG, "installation_state": "installed"}), encoding="utf-8")
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "digest")
    assert monitoring.read_plan(home, "news")["play_numbers"] == []
    assert monitoring_plan.plan_missing(root, lambda root: None) == []
    _with_play_numbers(home)
    record.write_text(safe_dump({**CONFIG, "play": "answers-play", "installation_state": "installed"}), encoding="utf-8")
    assert monitoring_plan.plan_missing(root, lambda root: None) == ["news"]
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "digest")
    assert monitoring.read_plan(home, "news")["play_numbers"] == ["answers_asked", "answers_recommending"]
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and started == ["news"]


def test_a_running_campaign_plans_again_once_when_its_play_gets_a_new_version(home, monkeypatch):
    started = []
    monkeypatch.setattr(monitoring_plan, "_TRIED", {})
    monkeypatch.setattr(monitoring_plan, "_ERRORS", {})
    monkeypatch.setattr(monitoring_plan, "plan_in_background",
                        lambda root, campaign_id, complete: started.append(campaign_id))
    _with_play_numbers(home)
    play, record, root = home / "oma/plays/answers-play/play.yaml", home / "oma/campaigns/news/config.yaml", home / "oma"
    record.write_text(safe_dump({**CONFIG, "play": "answers-play", "installation_state": "installed"}), encoding="utf-8")
    play.write_text(safe_dump({"version": 2, "kpis": {"from_play": NUMBERS}}), encoding="utf-8")
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "digest")
    assert monitoring.read_plan(home, "news")["play_version"] == 2
    assert monitoring_plan.plan_missing(root, lambda root: None) == []
    play.write_text(safe_dump({"version": 3, "kpis": {"from_play": NUMBERS}}), encoding="utf-8")
    assert monitoring_plan.plan_missing(root, lambda root: None) == ["news"]
    monitoring.save_plan(home, "news", monitoring.validate(PLAN, monitoring.context(home, "news")), "digest")
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and started == ["news"]


def test_a_plan_measures_each_number_once(home):
    ctx = monitoring.context(home, "news")
    twice = {**PLAN["measures"][0], "id": "again", "label": "Again", "headline": False}
    with pytest.raises(monitoring.MonitoringError, match="both measure .* keep one"):
        monitoring.validate({**PLAN, "measures": [*PLAN["measures"], twice]}, ctx)
    other_window = {**twice, "window": "28d" if PLAN["measures"][0]["window"] != "28d" else "daily"}
    assert len(monitoring.validate({**PLAN, "measures": [*PLAN["measures"], other_window]}, ctx)["measures"]) == 5
    assert "never two measures with the same source, metric and window" in monitoring.SYSTEM_PROMPT
    assert "URL Inspection" in monitoring.SOURCE_READS["google-search-console"]


def test_founder_posts_kpis_define_each_metric_its_weekly_review_reads():
    """build_week.py reads these metrics by name and shape; the planner only sees the play's KPI lines."""
    bundle = Path(__file__).resolve().parents[2]
    kpis = monitoring._play_kpis(bundle, {"id": "founder-posts", "play": "founder-posts"})
    lines = [*kpis["leading"], *kpis["lagging"]]
    script = (bundle / "oma-bundle/skills/functions/weekly-review/scripts/build_week.py").read_text(encoding="utf-8")
    for metric in ("post_result", "post_visits", "post_signups", "post_clicks", "form_answers_posts"):
        assert metric in script
        assert any(f"({metric}):" in line for line in lines), metric
    result = next(line for line in lines if "(post_result):" in line)
    assert "never a ratio" in result and "per-send" in result and "issue" in result and " X " in result
    for metric in ("post_visits", "post_signups", "post_clicks"):
        assert "daily" in next(line for line in lines if f"({metric}):" in line)


def _review(tmp_path: Path, posts: list[dict], observations: list[dict]) -> tuple[dict, str]:
    """The weekly review of 2027-01-11, run as the team lead runs it."""
    scripts = Path(__file__).resolve().parents[2] / "oma-bundle/skills/functions/weekly-review/scripts"
    for name, data in (("observations", observations), ("posts", posts), ("desk_log", [])):
        (tmp_path / f"{name}.json").write_text(json.dumps(data), encoding="utf-8")
    for command in (["build_week.py", "2027-01-11", "observations.json", "posts.json", "desk_log.json", "week.json"],
                    ["review.py", "week.json", "out"]):
        subprocess.run([sys.executable, "-I", str(scripts / command[0]), *command[1:]], cwd=tmp_path, check=True,
                       capture_output=True)
    return (json.loads((tmp_path / "out/review.json").read_text(encoding="utf-8")),
            (tmp_path / "out/review.md").read_text(encoding="utf-8"))


def _saved(metric: str, value: int, **dimensions) -> dict:
    return {"metric": metric, "value": value, "dimensions": dimensions, "source": "test",
            "period_start": "2027-01-13T00:00:00+00:00", "period_end": "2027-01-14T00:00:00+00:00"}


def test_the_weekly_review_finds_a_post_by_the_name_of_its_link(tmp_path):
    post = {"platform": "x", "job": "launch", "angle": "a", "published_at": "2027-01-12T09:00:00Z", "first_line": "One"}
    posts = [{**post, "id": "pub-1", "link": "https://go.brand.test/pricing-x"}, {**post, "id": "pub-2"},
             {**post, "id": "pub-3", "link": "https://brand.test/setup?lang=en&ref=setup-x"}]
    review, table = _review(tmp_path, posts, [
        _saved("post_clicks", 9, short_link="pricing-x"),
        _saved("post_visits", 7, link="pricing-x"), _saved("post_signups", 2, link="pricing-x"),
        _saved("post_visits", 5, link="setup-x"), _saved("post_signups", 1, link="x"),
        # A row that was saved while links still carried the post's own ID.
        _saved("post_visits", 4, utm_source="x", utm_content="pub-2")])
    numbers = {row["id"]: (row["clicks"], row["visits"], row["signups"]) for row in review["posts"]}
    assert numbers == {"pub-1": (9, 7, 2), "pub-2": (0, 4, 0), "pub-3": (0, 5, 0)}
    assert (review["this_week"]["signups_from_posts"], review["this_week"]["signups_from_profile"]) == (2, 1)
    assert "| Clicks |" in table


def test_the_weekly_review_shows_clicks_without_web_analytics_and_nothing_about_them_without_shlink(tmp_path):
    posts = [{"id": "pub-1", "platform": "x", "job": "launch", "angle": "a", "published_at": "2027-01-12T09:00:00Z",
              "first_line": "One", "link": "pricing-x"}]
    with_clicks, _ = _review(tmp_path, posts, [_saved("post_clicks", 9, short_link="pricing-x")])
    assert "9 clicks on your links" in with_clicks["message"][0]
    without, table = _review(tmp_path, posts, [])
    assert "click" not in " ".join([*without["message"], *without["gaps"]]).lower() and "Clicks" not in table


@pytest.mark.parametrize("each, verdict", [
    ({"comment": [1, 1, 2], "post": [6, 5, 7]}, "post"),
    ({"comment": [6, 5, 7], "post": [1, 1, 2]}, "comment"),
    ({"comment": [5, 5, 5], "post": [6, 5, 6]}, "no clear difference"),
    ({"comment": [0, 0, 0], "post": [1, 0, 1]}, "no clear difference"),
    ({"comment": [0, 0], "post": [9, 9, 9]}, "too early"),
])
def test_the_weekly_review_compares_the_two_places_of_a_linkedin_link(tmp_path, each, verdict):
    posts, saved = [], []
    for place, visits in each.items():
        for number, value in enumerate(visits):
            name = f"{place}-{number}-li"
            posts.append({"id": name, "platform": "linkedin", "job": "how-to", "angle": "a", "first_line": name,
                          "published_at": "2027-01-06T09:00:00Z", "link": f"https://brand.test/?ref={name}",
                          "link_place": place})
            saved.append(_saved("post_visits", value, link=name))
    # A post of this week has not had its week yet, so it counts for neither place.
    posts.append({**posts[0], "id": "new", "link": "new-li", "published_at": "2027-01-14T09:00:00Z"})
    review, table = _review(tmp_path, posts, saved)
    assert review["link_places"]["verdict"] == verdict and f"Verdict: {verdict}." in table
    assert [row["posts"] for row in review["link_places"]["places"]] == [len(each["comment"]), len(each["post"])]


def test_the_weekly_review_says_nothing_of_a_links_place_before_there_is_one(tmp_path):
    post = {"id": "p", "platform": "linkedin", "job": "story", "angle": "a", "published_at": "2027-01-12T09:00:00Z",
            "first_line": "One"}
    review, table = _review(tmp_path, [post], [])
    assert review["link_places"]["verdict"] == "not measured" and "Where the link goes" not in table


def test_every_play_that_counts_clicks_reads_them_in_its_weekly_review():
    plays = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/plays"
    for path in plays.glob("*/play.yaml"):
        play = read_mapping(path)
        if any(need["channel"] == "short_links" for need in play["requires"]):
            [metric] = re.findall(r"\((\w+_clicks)\)", " ".join(play["kpis"]["leading"]))
            [review] = [job for job in play["jobs"] if job["id"] == "weekly-review"]
            assert metric in " ".join(review["checks"]), f"{path.parent.name} saves {metric} and nobody reads it"


def test_a_play_offers_short_links_as_an_option_and_never_needs_them():
    """Shlink is the owner's choice: a play that can use it says so, and no play makes it a core channel."""
    plays = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/plays"
    offers = {}
    for path in plays.glob("*/play.yaml"):
        for need in read_mapping(path)["requires"]:
            if need["channel"] == "short_links":
                offers[path.parent.name] = need.get("optional")
    assert {"founder-posts", "product-social", "tutorials"} <= offers.keys() and set(offers.values()) == {True}


NUMBERS = [{"metric": "answers_recommending", "label": "Answers that recommend us", "unit": "count",
            "window": "weekly"},
           {"metric": "answers_asked", "label": "Answers asked", "unit": "count", "window": "weekly"}]


def _with_play_numbers(home: Path, numbers=NUMBERS) -> None:
    play = home / "oma/plays/answers-play"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text(safe_dump({"kpis": {"leading": ["Answers that recommend us"],
                                                        "from_play": numbers}}), encoding="utf-8")
    (home / "oma/campaigns/news/config.yaml").write_text(safe_dump({**CONFIG, "play": "answers-play"}),
                                                         encoding="utf-8")


def _row(**changes):
    return {"source": "oma-play", "account": "news", "metric": "answers_recommending",
            "period_start": "2026-12-14", "period_end": "2026-12-21", "value": 64, "unit": "count",
            "dimensions": {"engine": "all"}, **changes}


def test_planner_offers_the_numbers_a_play_saves_itself_only_when_it_declares_them(home):
    recommended = _measure(id="recommended", label="Answers that recommend us", source="oma-play",
                           metric="answers_recommending", unit="count", window="weekly", headline=False)
    with pytest.raises(monitoring.MonitoringError, match="not a connected tool"):
        monitoring.validate({**PLAN, "measures": [*PLAN["measures"], recommended]}, monitoring.context(home, "news"))
    _with_play_numbers(home)
    ctx = monitoring.context(home, "news")
    source = next(item for item in ctx["builtin_sources"] if item["id"] == "oma-play")
    assert [number["metric"] for number in source["metrics"]] == ["answers_recommending", "answers_asked"]
    assert "`answers_recommending` (count, weekly)" in source["reports"]
    plan = monitoring.validate({**PLAN, "measures": [*PLAN["measures"], recommended]}, ctx)
    assert plan["measures"][-1]["source"] == "oma-play"
    for broken, problem in ((recommended | {"metric": "answers_named"}, "not a number this campaign's play saves"),
                            (recommended | {"window": "28d"}, "saved in count, weekly")):
        with pytest.raises(monitoring.MonitoringError, match=problem):
            monitoring.validate({**PLAN, "measures": [*PLAN["measures"], broken]}, ctx)


def test_a_play_number_needs_no_collector_and_is_never_a_gap(home):
    _with_play_numbers(home)
    recommended = _measure(id="recommended", label="Answers that recommend us", source="oma-play",
                           metric="answers_recommending", unit="count", window="weekly", headline=False)
    plan = monitoring.save_plan(home, "news", monitoring.validate(
        {**PLAN, "measures": [*PLAN["measures"], recommended]}, monitoring.context(home, "news")), "abc")
    assert monitoring.collected_by_oma(recommended)
    body = monitoring._task_body(plan, "news")
    assert "`recommended`" not in body and "`oma-play` numbers itself" in body
    # A campaign whose plan has no play numbers keeps its analyst task as it was.
    assert "oma-play" not in monitoring._task_body(monitoring.validate(PLAN, monitoring.context(home, "news")), "news")
    with pytest.raises(monitoring.MonitoringError, match="never a gap"):
        monitoring.move_to_gap(home, "news", "recommended", "No source.")


def test_a_campaign_agent_saves_its_play_numbers_for_the_dashboard(home):
    from hermes_cli.oma_campaigns.analytics import list_analytics

    with pytest.raises(monitoring.MonitoringError, match="declares no numbers"):
        monitoring.save_play_numbers(home, "news", "news__publisher", [_row()])
    _with_play_numbers(home)
    saved = monitoring.save_play_numbers(home, "news", "news__publisher",
                                         [_row(), _row(metric="answers_asked", value=234)])
    assert saved == {"campaign_id": "news", "saved": 2}
    rows = list_analytics(home, "news", source="oma-play", metric="answers_recommending")
    assert [row["value"] for row in rows["observations"]] == [64]
    for agent, rows, problem in (
        ("other__writer", [_row()], "Only an agent of this campaign"),
        ("news__publisher", [_row(metric="answers_named")], "one of the play's metrics"),
        ("news__publisher", [_row(source="getanyapi")], "use source `oma-play`"),
        ("news__publisher", [_row(unit="ratio")], "saved in count"),
        ("news__publisher", [_row(account="other")], "as account"),
        ("news__publisher", [_row(value="64")], "finite number"),
        ("news__publisher", [], "1–100 rows"),
    ):
        with pytest.raises(monitoring.MonitoringError, match=problem):
            monitoring.save_play_numbers(home, "news", agent, rows)


def test_the_analyst_does_not_write_a_plays_own_numbers(home, monkeypatch):
    import io

    from hermes_cli.oma_campaigns.__main__ import _save_analytics

    monkeypatch.setattr("sys.stdin", io.StringIO(json.dumps([_row()])))
    with pytest.raises(ValueError, match="play-numbers-save"):
        _save_analytics(home, "news")


def test_a_plan_review_comes_before_the_monitoring_plan(home, monkeypatch):
    """The old plan's measures are checked again once the team lead's review for changed tools is finished."""
    from hermes_cli.oma_campaigns import plan_hold

    started, review = [], [True]
    monkeypatch.setattr(monitoring_plan, "_TRIED", {})
    monkeypatch.setattr(monitoring_plan, "_ERRORS", {})
    monkeypatch.setattr(monitoring_plan, "plan_in_background",
                        lambda root, campaign_id, complete: started.append(campaign_id))
    monkeypatch.setattr(plan_hold, "review_open", lambda home, config: review[0])
    record, root = home / "oma/campaigns/news/config.yaml", home / "oma"
    record.write_text(safe_dump({**CONFIG, "installation_state": "installed", "lifecycle_state": "resumed"}))
    digest = monitoring.context_digest(monitoring.context(home, "news"))
    monitoring.mark_queued(home, "news", monitoring.save_plan(home, "news", PLAN, digest), "t_old")
    monitoring.plan_again_after_review(home, "news")

    def never(system, message):
        raise AssertionError("The planner ran before the review finished.")

    assert monitoring_plan._plan(root, "news", never, replace=False)["task_id"] is None
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and started == []
    review[0] = False
    assert monitoring_plan.plan_missing(root, lambda root: None) == ["news"]
    # A plan that still fits is kept, and its cards are queued again, once.
    queued = []
    monkeypatch.setattr(monitoring, "queue_task", lambda *args: queued.append(args) or "t_new")
    assert monitoring_plan._plan(root, "news", never, replace=False)["task_id"] == "t_new"
    assert monitoring_plan.plan_missing(root, lambda root: None) == [] and len(queued) == 1
