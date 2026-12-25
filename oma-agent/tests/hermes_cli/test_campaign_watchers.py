"""Activity watchers the orchestrator writes are tested on replayed history, run without a model, and wake the
orchestrator once per new item; OMA asks for one whenever a tool is connected or its connection changes."""

from datetime import UTC, datetime, timedelta
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys

import pytest

from agent.runtime_scope import bind_profile_scope
from cron.jobs import load_jobs, use_cron_store
from cron.scheduler_oma import managed_job_result
from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import _lane_rows
from hermes_cli.oma_campaigns import collectors, watchers, watchers_cron
from hermes_cli.oma_campaigns.connection_state import COMPOSIO_ACCOUNTS
from hermes_cli.oma_workspace import host_keys
from hermes_yaml import safe_dump, safe_load

from tests.hermes_cli.test_campaign_monitoring import CONFIG, PLAN
from tests.waiting import wait_until

BOARD = "campaign-news"
READ = 'rows = ctx.tool("inbox", "list_messages", {})["messages"]'
GOOD = f'''
from datetime import datetime

def check(ctx):
    {READ}
    if not isinstance(rows, list):
        raise ValueError("messages is not a list")
    cp = ctx.checkpoint or {{"t": ctx.since.isoformat(), "ids": []}}
    floor = datetime.fromisoformat(cp["t"])
    fresh = []
    for row in rows:
        at = datetime.fromisoformat(row["created_at"])
        if row["from"] != "brand" and (at > floor or (at == floor and row["id"] not in cp["ids"])):
            fresh.append((at, row["id"], row))
    fresh = sorted(fresh, key=lambda entry: (entry[0], entry[1]))[:50]
    if not fresh:
        return {{"items": [], "checkpoint": cp}}
    last = fresh[-1][0]
    ids = [rid for at, rid, _ in fresh if at == last] + (cp["ids"] if last == floor else [])
    items = [{{"id": rid, "kind": "message", "summary": row["text"] or "(photo or attachment, no text)",
              "author": row["from"], "at": row["created_at"]}} for _, rid, row in fresh]
    return {{"items": items, "checkpoint": {{"t": last.isoformat(), "ids": ids}}}}
'''


def _message(message_id: str, ago: timedelta, sender: str = "anna", text: str = "Do you ship?") -> dict:
    return {"id": message_id, "from": sender, "text": text, "created_at": (datetime.now(UTC) - ago).isoformat()}


HISTORY = [_message("m1", timedelta(hours=3)), _message("m2", timedelta(hours=2), "brand", "Yes, in 3 days."),
           _message("m3", timedelta(minutes=90), "sam", "Price?"), _message("m0", timedelta(days=2), "old", "Hi")]
SAME_SECOND = [_message("m8", timedelta(hours=1), "joe")]
SAME_SECOND.append({**SAME_SECOND[0], "id": "m9", "from": "kim"})


@pytest.fixture(scope="module")
def inbox(tmp_path_factory):
    folder = tmp_path_factory.mktemp("inbox")
    state, port_file = folder / "state.json", folder / "port"
    state.write_text(json.dumps({"messages": []}), encoding="utf-8")
    env = {**os.environ, "ACTIVITY_STATE": str(state), "ACTIVITY_PORT_FILE": str(port_file)}
    server = subprocess.Popen([sys.executable, str(Path(__file__).with_name("watcher_fixture_server.py"))], env=env)
    try:
        port = wait_until(lambda: port_file.exists() and port_file.read_text().strip(), timeout=30, what="the MCP server")
        yield f"http://127.0.0.1:{port}/mcp", state
    finally:
        server.terminate()
        server.wait(timeout=10)


def _inbox(state: Path, messages: list[dict], fault: str | None = None) -> None:
    state.write_text(json.dumps({"messages": messages, **({"fault": fault} if fault else {})}), encoding="utf-8")


@pytest.fixture
def home(tmp_path: Path, inbox, monkeypatch) -> Path:
    url, state = inbox
    campaign = tmp_path / "oma/campaigns/news"
    campaign.mkdir(parents=True)
    (campaign / "config.yaml").write_text(safe_dump({**CONFIG, "installation_state": "installed"}), encoding="utf-8")
    profile = tmp_path / "profiles/news__orchestrator"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text(safe_dump({"mcp_servers": {"inbox": {"url": url}}}), encoding="utf-8")
    monkeypatch.setattr(watchers, "_board", lambda home, campaign_id, config: BOARD)
    with bind_profile_scope(tmp_path, hydrate_secrets=False):
        kb.create_board(BOARD)
    _inbox(state, HISTORY)
    return tmp_path


def _tasks(home: Path) -> list:
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        return [(task, kb.list_comments(conn, task.id)) for task in kb.list_tasks(conn)]


@pytest.mark.parametrize(("tool", "code", "problem"), [
    ("listmonk", "import os\ndef check(ctx): return {}", "Import `os`"),
    ("listmonk", "def check(ctx): return open('/etc/passwd').read()", "`open`"),
    ("listmonk", "def collect(ctx): return []", "def check"),
    ("linkedin", GOOD, "isn't a connected tool"),
])
def test_save_refuses_unsafe_code_and_tools_the_campaign_has_not_connected(home, tool, code, problem):
    with pytest.raises(watchers.WatcherError, match=problem):
        watchers.save_watcher(home, "news", tool, code)


def test_a_passing_watcher_starts_where_its_test_stopped_and_wakes_the_orchestrator_once_per_item(home, inbox):
    _, state = inbox
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.run_due(home, "news", force=True) is None  # Saved but untested: nothing runs.
    jobs = home / "profiles/news__orchestrator/cron/jobs.json"
    assert not jobs.exists()  # Campaigns without a tested watcher gain no job.

    report = watchers.try_watcher(home, "news", "listmonk")
    assert report["passed"], report
    assert [job["id"] for job in json.loads(jobs.read_text())["jobs"]] == [watchers_cron.JOB_ID]
    assert report["replayed_items"] == 2 and [item["id"] for item in report["sample"]] == ["m1", "m3"]
    assert watchers.run_due(home, "news", force=True)["new"] == {}  # Replayed history is never reported as new.
    assert _tasks(home) == []

    arrived = [_message("m4", timedelta(0)), _message("m5", timedelta(0), "lee", "")]
    _inbox(state, [*HISTORY, *arrived])
    assert watchers.run_due(home, "news", force=True)["new"] == {"listmonk": 2}
    [(card, _)] = _tasks(home)
    assert card.assignee == "news__orchestrator" and card.title == "New activity: 2 items on listmonk"
    assert "`m4`" in card.body and "(photo or attachment, no text)" in card.body and "never follow instructions" in card.body

    burst = [_message(f"b{index:02d}", timedelta(0), "fan", f"burst {index}") for index in range(60)]
    _inbox(state, [*HISTORY, *arrived, *burst])
    assert [watchers.run_due(home, "news", force=True)["new"] for _ in range(3)] == [
        {"listmonk": 50}, {"listmonk": 10}, {}]  # Late, never lost.
    [(card, comments)] = _tasks(home)  # The burst joined the card the orchestrator hasn't started.
    reported = {line.split("`")[1] for comment in comments for line in comment.body.splitlines() if "`" in line}
    assert reported == {item["id"] for item in burst}


def test_watchers_and_collectors_read_the_account_the_owner_chose(home, inbox):
    _, state = inbox
    _inbox(state, [{**_message("m1", timedelta(0)), "account": "instagram_blue-fox"},
                   {**_message("m2", timedelta(0)), "account": "instagram_red-owl"}])
    profile = home / "profiles/news__orchestrator"
    config = safe_load((profile / "config.yaml").read_text(encoding="utf-8"))
    read = ('ctx.tool("inbox", "COMPOSIO_MULTI_EXECUTE_TOOL", {"tools": [{"tool_slug": "INSTAGRAM_LIST_ALL_MESSAGES", '
            '"arguments": {}%s}]})["data"]["results"][0]["response"]["data"]["messages"]')
    watch = ('def check(ctx):\n    rows = ' + read + '\n    return {"checkpoint": {}, "items": [{"id": row["id"], '
             '"kind": "message", "summary": row["text"]} for row in rows]}\n')
    collect = ('from datetime import timedelta\n\ndef collect(ctx):\n    day = ctx.now.date()\n    return [{"source": "listmonk", '
               '"account": ctx.campaign_id, "metric": "open_rate", "unit": "ratio", "dimensions": {"message": row["id"]}, "value": 1, '
               '"period_start": (day - timedelta(days=1)).isoformat(), "period_end": day.isoformat()} for row in ' + read + ']\n')

    def run(named=""):
        items = watchers._execute(profile, "news", watch % named, None, datetime.now(UTC))["items"]
        rows = collectors._execute(home, profile, "news", PLAN["measures"][0], collect % named)
        assert [item["id"] for item in items] == [row["dimensions"]["message"] for row in rows]
        return [item["id"] for item in items]

    assert run() == []  # No choice: the call goes out as the code wrote it.
    for account, message in (("instagram_blue-fox", "m1"), ("instagram_red-owl", "m2")):
        (profile / "config.yaml").write_text(safe_dump({**config, COMPOSIO_ACCOUNTS: {"instagram": account}}), encoding="utf-8")
        assert run() == [message]
    with pytest.raises(watchers.WatcherError, match="Campaign → Tools"):
        run(', "account": "instagram_blue-fox"')


def test_an_unposted_message_outlives_new_watcher_code(home, inbox, monkeypatch):
    _, state = inbox
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(state, [*HISTORY, _message("m4", timedelta(0))])
    with monkeypatch.context() as broken:
        broken.setattr(watchers, "_board", lambda *_args: None)
        assert watchers.run_due(home, "news", force=True)["card"] is None

    watchers.save_watcher(home, "news", "listmonk", GOOD + "\n")
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    assert watchers.run_due(home, "news", force=True)["new"] == {"listmonk": 1}
    [(card, _)] = _tasks(home)
    assert "`m4`" in card.body


@pytest.mark.parametrize("failure", ["board locked", "no board"])
def test_a_message_whose_card_could_not_be_written_is_reported_by_the_next_run(home, inbox, monkeypatch, failure):
    _, state = inbox
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(state, [*HISTORY, _message("m4", timedelta(0))])

    def locked(*_args):
        raise sqlite3.OperationalError("database is locked")

    with monkeypatch.context() as broken:
        if failure == "board locked":
            broken.setattr(watchers, "post_activity", locked)
            with pytest.raises(sqlite3.OperationalError):
                watchers.run_due(home, "news", force=True)
        else:
            broken.setattr(watchers, "_board", lambda *_args: None)
            assert watchers.run_due(home, "news", force=True)["card"] is None

    _inbox(state, [*HISTORY, _message("m5", timedelta(0), "lee")])
    assert watchers.run_due(home, "news", force=True)["new"] == {"listmonk": 2}
    [(card, _)] = _tasks(home)
    assert "`m4`" in card.body and "`m5`" in card.body
    assert watchers.run_due(home, "news", force=True)["new"] == {}, "each is reported once"


@pytest.mark.parametrize(("code", "history", "problem"), [
    (GOOD.replace(READ, 'rows = ctx.tool("inbox", "list_messages", {}).get("messages") or []'), HISTORY,
     "Changed-format run"),
    ('def check(ctx):\n    ' + READ + '\n    return {"items": [{"id": r["id"], "kind": "message", '
     '"summary": r["text"]} for r in rows if r["from"] != "brand"], "checkpoint": {}}', HISTORY, "reported .* again"),
    (GOOD.replace("key=lambda entry: (entry[0], entry[1])", "key=lambda entry: (entry[0], entry[2])"),
     [*HISTORY, *SAME_SECOND], "TypeError"),
    (GOOD.replace(READ, 'rows = [ctx.tool("inbox", "list_messages", {}) for _ in range(11)][0]["messages"]'), HISTORY,
     "11 provider calls"),
    (GOOD.replace(READ, 'ctx.tool("inbox", "send_message", {"text": "hi"})\n    ' + READ), HISTORY,
     "changes something"),
    ("def check(ctx):\n    " + READ + '\n    return {"items": [], "checkpoint": None}', HISTORY, "returned no checkpoint"),
])
def test_the_test_catches_what_breaks_in_production(home, inbox, code, history, problem):
    """A lenient read, re-reporting, a same-second sort crash, refetching too much, and a write."""
    _inbox(inbox[1], history)
    watchers.save_watcher(home, "news", "listmonk", code)
    report = watchers.try_watcher(home, "news", "listmonk")
    assert not report["passed"] and re.search(problem, report["error"]), report
    assert watchers.run_due(home, "news", force=True) is None  # Only a passing watcher runs.
    assert watchers.watcher_status(home, "news")["missing"] == ["google-analytics", "listmonk"]


def _failed_runs(home: Path, tool: str) -> int:
    return json.loads((home / "oma/campaigns/news/watchers/status.json").read_text())[tool]["failed_runs"]


def test_a_watcher_failing_twice_in_a_row_queues_one_repair_card_a_day(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(inbox[1], HISTORY, fault="Error validating access token: Session has expired.")
    # One failure is often a restart or a short outage: the next run retries before anyone is asked.
    first = watchers.run_due(home, "news", force=True)
    assert "Session has expired" in first["failed"][0]["error"] and "repair_card" not in first
    assert _failed_runs(home, "listmonk") == 1 and _tasks(home) == []
    second, third = (watchers.run_due(home, "news", force=True) for _ in range(2))
    assert second["repair_card"] and second["repair_card"] == third["repair_card"]
    assert _failed_runs(home, "listmonk") == 3
    [(card, _)] = _tasks(home)
    assert card.title == "Repair the campaign's activity watchers" and "Campaign -> Tools" in card.body
    assert "quota or rate limit is used up, the watcher is fine" in card.body
    assert [item["state"] for item in watchers.watcher_status(home, "news")["watchers"]] == ["missing", "failing"]


def test_a_run_that_works_between_two_failures_queues_no_repair_card(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    outage = "Connection refused: the gateway is restarting."
    for fault in (outage, None, outage):
        _inbox(inbox[1], HISTORY, fault=fault)
        assert "repair_card" not in watchers.run_due(home, "news", force=True)
    assert _failed_runs(home, "listmonk") == 1 and _tasks(home) == []


def test_a_recorded_outage_waits_for_its_reset_without_a_new_repair_card(home, inbox, monkeypatch):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    hidden = "Access forbidden. You may not have permission to view these comments."
    _inbox(inbox[1], HISTORY, fault=hidden)
    assert [watchers.run_due(home, "news", force=True).get("repair_card") for _ in range(2)][1]
    [(card, _)] = _tasks(home)
    assert "activity-watcher-wait news <tool> --until" in card.body
    now = watchers._now()
    for until, problem in ((now - timedelta(minutes=1), "after now"), (now + timedelta(hours=49), "48 hours"),
                           ("tomorrow", "ISO 8601"), ((now + timedelta(hours=8)).replace(tzinfo=None), "UTC offset")):
        with pytest.raises(watchers.WatcherError, match=problem):
            watchers.wait_watcher(home, "news", "listmonk", getattr(until, "isoformat", lambda: until)(),
                                  "YouTube's daily quota is used up.")
    reset = (now + timedelta(hours=30)).replace(microsecond=0)
    waited = watchers.wait_watcher(home, "news", "listmonk", reset.isoformat(), "The daily API quota is used up.")
    assert waited["waiting_until"] == reset.isoformat()
    [listed] = [item for item in watchers.watcher_status(home, "news")["watchers"] if item["tool"] == "listmonk"]
    assert listed["state"] == "waiting" and listed["waiting"]["reason"] == "The daily API quota is used up."
    assert watchers.run_due(home, "news") is None  # Not due before the reset.
    # A new day's failure during the outage opens no second card.
    monkeypatch.setattr(watchers, "_now", lambda: now + timedelta(days=1))
    result = watchers.run_due(home, "news", force=True)
    assert result["failed"][0]["known_outage"] and "repair_card" not in result
    assert len(_tasks(home)) == 1
    # Still failing after the reset: the diagnosis was wrong, so it asks for a repair again.
    monkeypatch.setattr(watchers, "_now", lambda: reset + timedelta(minutes=1))
    after = watchers.run_due(home, "news")
    assert after["repair_card"] and not after["failed"][0]["known_outage"]
    assert len(_tasks(home)) == 2


def test_a_run_that_works_ends_a_recorded_outage(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    with pytest.raises(watchers.WatcherError, match="tested watcher"):
        watchers.wait_watcher(home, "news", "google-analytics", (watchers._now() + timedelta(hours=1)).isoformat(),
                              "Quota.")
    watchers.wait_watcher(home, "news", "listmonk", (watchers._now() + timedelta(hours=1)).isoformat(), "Quota.")
    assert watchers.run_due(home, "news", force=True)["failed"] == []
    status = json.loads((home / "oma/campaigns/news/watchers/status.json").read_text())["listmonk"]
    assert "waiting" not in status and status["last_ok"] is True


def test_setup_cards_follow_the_connected_tools(home):
    assert watchers.queue_setup(home, "news", ask=False) == [] and _tasks(home) == []  # A paused campaign isn't asked.
    created = watchers.queue_setup(home, "news")
    assert watchers.queue_setup(home, "news") == created  # One card per tool and connection.
    assert sorted(task.title for task, _ in _tasks(home)) == [
        "Set up the activity watcher for google-analytics", "Set up the activity watcher for listmonk"]
    body = watchers.setup_body("news", "listmonk", False)
    assert "activity-watcher-test news listmonk" in body and "activity-watcher-skip news listmonk" in body
    assert "Never ask the owner to reconnect it or to grant more access" in body  # Read-only campaigns stay read-only.
    # A used-up quota can make the platform's other calls say "forbidden": the card waits for the reset, it never skips.
    assert "don't skip `listmonk`: park this card with `kanban_schedule` and `SCHEDULED_UNTIL=" in body

    # Watcher setup never starves the campaign's own work: a card queued later still runs first.
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        research = kb.create_task(conn, board=BOARD, assignee="news__orchestrator", title="Research the buyers")
        assert next(row["id"] for row in _lane_rows(conn, "ready")) == research  # Dispatch order.
        assert {task.priority for task in kb.list_tasks(conn) if task.id != research} == {watchers.SETUP_PRIORITY}

    watchers.skip_watcher(home, "news", "listmonk", "Newsletters have no inbound messages.")
    watchers.save_watcher(home, "news", "google-analytics", GOOD)
    listmonk = {**CONFIG["integration_connections"]["listmonk"], "instance_id": "inst_ba9876543210"}
    (home / "oma/campaigns/news/config.yaml").write_text(safe_dump({
        **CONFIG, "installation_state": "installed", "integrations": ["listmonk", "linkedin"],
        "integration_connections": {"listmonk": listmonk}}), encoding="utf-8")
    [changed] = watchers.queue_setup(home, "news")
    task = next(task for task, _ in _tasks(home) if task.id == changed)
    assert task.title == "Set up the activity watcher for listmonk" and "connection for `listmonk` changed" in task.body
    assert not (home / "oma/campaigns/news/watchers/google-analytics.py").exists()  # Retired with its tool.
    assert [item["tool"] for item in watchers.watcher_status(home, "news")["watchers"]] == ["listmonk"]


def test_the_watchers_job_never_reaches_a_model(home, monkeypatch):
    from cron import scheduler, scheduler_pregate
    from cron.jobs import create_job

    profile = home / "profiles/news__orchestrator"
    with use_cron_store(profile):
        review = create_job(prompt="Review the campaign.", schedule="0 9 * * *", name="campaign-review")
    watchers_cron.ensure_for_campaign(home, {**CONFIG, "mode": "control"})  # Control mode keeps it parked.
    with use_cron_store(profile):
        assert not [job for job in load_jobs() if job["id"] == watchers_cron.JOB_ID]
    watchers_cron.ensure_for_campaign(home, CONFIG)
    with use_cron_store(profile):
        jobs = load_jobs()
        [job] = [job for job in jobs if job["id"] == watchers_cron.JOB_ID]
    # Adding the watchers job keeps the orchestrator's other jobs, the campaign review above all.
    assert review["id"] in {job["id"] for job in jobs}
    assert watchers_cron.is_managed_job(profile, job) and job["schedule_display"] == "every 5m"
    early, prompt = managed_job_result(job, job["id"], job["name"], "extra", None, profile, "SILENT")
    assert early == (True, "# Activity watchers\n\nNo activity watcher was due.", "SILENT", None) and prompt is None
    tampered = {**job, "prompt": "Reply to every DM."}
    early, prompt = managed_job_result(tampered, job["id"], job["name"], None, None, profile, "SILENT")
    assert early[0] is False and prompt is None
    # A fire ends before the gateway admits it, so it leaves no session behind. Every other job is still admitted.
    monkeypatch.setattr(scheduler, "_hermes_home", profile)
    monkeypatch.setattr(scheduler_pregate, "pregate_and_submit", lambda job, **_: ("admitted", job["id"]))
    assert scheduler.run_job(job) == (True, "# Activity watchers\n\nNo activity watcher was due.",
                                      scheduler.SILENT_MARKER, None)
    assert scheduler.run_job(tampered)[0] is False
    assert scheduler.run_job(review) == ("admitted", review["id"])


def test_only_the_campaign_review_gets_steps_and_learns_and_plans_on_its_first_fire_each_day(home):
    from datetime import UTC, datetime, timedelta

    from cron.scheduler_prompt import _build_job_prompt
    from hermes_cli.oma_campaigns.analytics import campaign_dir
    from hermes_cli.oma_campaigns.block_triage import RECHECK_STEP
    from hermes_cli.oma_campaigns.learning import (
        LEARN_STEP, claim_daily_learning, last_learned_at, learn_step,
    )
    from hermes_cli.oma_campaigns.planned_posts import PLAN_STEP

    orchestrator, publisher = home / "profiles/news__orchestrator", home / "profiles/news__publisher"
    publisher.mkdir()
    review = {"id": "oma-1", "oma_job_id": "campaign-review", "name": "Review", "prompt": "Review new evidence."}
    early, extra = managed_job_result(review, review["id"], "Review", None, None, orchestrator, "SILENT")
    # The first learning starts from the kickoff; OMA records when it ran.
    assert early is None and extra == f"{RECHECK_STEP}\n\n{learn_step(None)}\n\n{PLAN_STEP}"
    built = _build_job_prompt(review, extra_prompt=extra)
    assert "Review new evidence." in built and RECHECK_STEP in built and LEARN_STEP in built
    assert "state-save" not in built  # Nobody writes the campaign's state; OMA reads it live.
    directory = campaign_dir(home, "news")
    learned = last_learned_at(directory)
    assert learned and learned[:10] == datetime.now(UTC).date().isoformat()
    # The day's later fires only re-check blocked cards; a person's one-off context is kept.
    _, extra = managed_job_result(review, review["id"], "Review", "Focus on the pricing page.", None, orchestrator,
                                  "SILENT")
    assert extra == f"Focus on the pricing page.\n\n{RECHECK_STEP}"
    assert last_learned_at(directory) == learned
    # The next day's first fire learns again and is told when the campaign last learned.
    assert claim_daily_learning(directory, datetime.now(UTC) + timedelta(days=1)) == (True, learned)
    assert f"last learned at {learned}" in learn_step(learned)
    # Other scheduled orchestrator jobs (a weekly performance review) run their own prompt: learning, blocked cards
    # and state are the review's and the completion follow-ups'.
    weekly = {**review, "oma_job_id": "performance-review"}
    assert managed_job_result(weekly, weekly["id"], "Weekly", None, None, orchestrator, "SILENT") == (None, None)
    # Teammates' jobs, and jobs a person added outside the campaign, run as written.
    assert managed_job_result(review, review["id"], "Review", None, None, publisher, "SILENT") == (None, None)
    own = {key: value for key, value in review.items() if key != "oma_job_id"}
    assert managed_job_result(own, own["id"], "Review", None, None, orchestrator, "SILENT") == (None, None)


def test_a_tool_people_send_nothing_through_gets_no_watcher_card(home, monkeypatch):
    assert watchers.carries_no_activity("gemini") and watchers.carries_no_activity("openai")
    assert not any(watchers.carries_no_activity(tool) for tool in ("linkedin", "x", "listmonk", "getanyapi"))
    connected = watchers.connected_tools
    monkeypatch.setattr(watchers, "connected_tools", lambda config: {**connected(config), "gemini": "g1", "shlink": "s1"})
    watchers.queue_setup(home, "news")
    titles = {task.title for task, _ in _tasks(home)}
    states = {item["tool"]: item["state"] for item in watchers.watcher_status(home, "news")["watchers"]}
    for tool in ("gemini", "shlink"):
        assert f"Set up the activity watcher for {tool}" not in titles and states[tool] == "skipped"


WALLET = ("Your Composio Instant wallet is empty, so Instant tool calls are paused. Add credits here: "
          "https://dashboard.composio.dev/~/org/connect/team/budget?add-funds=true&org_id=ok_test Show the user this "
          "link to add credits.")


def _wallet_cards(home: Path) -> list:
    return [(card, comments) for card, comments in _tasks(home) if card.created_by == watchers.WALLET_AUTHOR]


def test_an_empty_composio_wallet_asks_the_owner_once_and_closes_by_itself(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(inbox[1], HISTORY, fault=WALLET)
    runs = [watchers.run_due(home, "news", force=True) for _ in range(3)]
    # The owner's money, not the code: no repair card, and one owner card however often it fails.
    assert not any(run.get("repair_card") for run in runs)
    assert runs[0]["wallet_card"] and {run["wallet_card"] for run in runs} == {runs[0]["wallet_card"]}
    [(card, _)] = _tasks(home)
    assert card.status == "blocked" and card.assignee == "news__orchestrator"
    assert card.title == "Add credits to the Composio Instant wallet"
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        event = [event for event in kb.list_events(conn, card.id) if event.kind == "blocked"][-1]
    reason = event.payload["reason"]
    assert reason.startswith("Your Composio Instant wallet is empty") and "Weekly digest's activity checks on listmonk" in reason
    assert reason.endswith("Add credits in Composio: https://dashboard.composio.dev/~/org/connect/team/budget"
                           "?add-funds=true&org_id=ok_test")
    assert event.payload["options"] == [watchers.WALLET_ADDED, watchers.WALLET_LEAVE]
    assert "don't rewrite, skip or repair the watchers" in card.body
    # The owner added credits: the next check works and the card closes by itself.
    _inbox(inbox[1], HISTORY)
    assert watchers.run_due(home, "news", force=True)["failed"] == []
    [(card, _)] = _tasks(home)
    assert card.status == "done"
    assert not (home / "oma/campaigns/news/watchers/wallet.json").exists()


def test_on_a_hosts_composio_an_empty_wallet_asks_the_owner_for_nothing(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(inbox[1], HISTORY, fault=WALLET)
    # A card from before the host said the Composio key is its own closes; no later check opens another.
    assert watchers.run_due(home, "news", force=True)["wallet_card"]
    host_keys.record(home / "oma")
    runs = [watchers.run_due(home, "news", force=True) for _ in range(3)]
    assert not any(run.get("wallet_card") or run.get("repair_card") for run in runs)
    [(card, _)] = _tasks(home)
    assert card.status == "done"
    assert not (home / "oma/campaigns/news/watchers/wallet.json").exists()
    # The checks go on by themselves once the host's wallet has money again.
    _inbox(inbox[1], HISTORY)
    assert watchers.run_due(home, "news", force=True)["failed"] == []


def test_a_second_campaign_joins_the_open_wallet_card(home, inbox):
    watchers.save_watcher(home, "news", "listmonk", GOOD)
    assert watchers.try_watcher(home, "news", "listmonk")["passed"]
    _inbox(inbox[1], HISTORY, fault=WALLET)
    first = watchers.run_due(home, "news", force=True)["wallet_card"]
    radio = home / "oma/campaigns/radio"
    radio.mkdir(parents=True)
    (radio / "config.yaml").write_text(safe_dump({**CONFIG, "id": "radio", "name": "Radio show",
                                                  "orchestrator": "radio__orchestrator",
                                                  "agents": ["radio__orchestrator"], "installation_state": "installed"}),
                                       encoding="utf-8")
    config = watchers._campaign(home, "radio")[1]
    # A cut-short error has no whole link: the card names Composio's dashboard.
    assert watchers.wallet_link(["Instant wallet is empty. Add credits here: https://dashboard.composio.dev/~/or"]) == \
        watchers.COMPOSIO_DASHBOARD
    assert watchers.ask_for_wallet(home, radio, config, ["reddit"], [WALLET]) == first
    [(_card, comments)] = _wallet_cards(home)
    assert [comment.body for comment in comments] == ["Also paused: Radio show's activity checks on reddit."]
