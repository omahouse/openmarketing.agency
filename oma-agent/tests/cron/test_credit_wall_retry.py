"""A scheduled job that hit a credit wall runs again by itself once the owner tops up.

Contract (cron/unreachable_retry.py): a run the provider refused for credit (turn
``failure_reason`` ``billing``) parks a recurring job's ``next_run_at`` at a short wait
(10 minutes for the first hour, then 30 minutes) with no last rung, until a run gets through
or the schedule's own next occurrence comes first. One-shots keep their at-most-times rule.
"""

from datetime import datetime, timedelta, UTC

import pytest

import cron.scheduler as sched
import run_agent
from cron import unreachable_retry as ur
from cron.jobs import create_job, get_due_jobs, get_job, mark_job_run
from cron.scheduler_bookkeeping import finish_completed_run

BILLING = "HTTP 402: insufficient credits"


@pytest.fixture
def tmp_cron_home(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    return home


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2026, 12, 18, 9, 0, tzinfo=UTC)]
    monkeypatch.setattr("cron.jobs._hermes_now", lambda: now[0])
    monkeypatch.setattr(ur, "_hermes_now", lambda: now[0])
    return now


def test_credit_wall_reruns_until_a_run_gets_through(tmp_cron_home, clock):
    """Every 10 minutes for the first hour, then every 30 minutes, with no last rung; a run
    that gets through clears the wait and the job returns to its own schedule."""
    job_id = create_job("daily report", "every 24h")["id"]
    expected = [600] * 6 + [1800] * 4
    for attempt, wait in enumerate(expected, start=1):
        assert mark_job_run(job_id, False, BILLING, credit_wall=True)
        job = get_job(job_id)
        assert datetime.fromisoformat(job["next_run_at"]) == clock[0] + timedelta(seconds=wait)
        assert job[ur.STATE_KEY]["attempt"] == attempt
        assert ur.waiting_for_credits(job)
        assert job["state"] == "scheduled"
        # The parked instant is due: the scheduler fires it.
        clock[0] = datetime.fromisoformat(job["next_run_at"]) + timedelta(seconds=1)
        assert job_id in {due["id"] for due in get_due_jobs()}

    assert mark_job_run(job_id, True)
    job = get_job(job_id)
    assert job.get(ur.STATE_KEY) is None and not ur.waiting_for_credits(job)
    assert datetime.fromisoformat(job["next_run_at"]) - clock[0] > timedelta(hours=23)


def test_credit_wall_rerun_of_a_cron_expression_is_due(tmp_cron_home, clock):
    """The wait lands off the cron lattice, yet it fires instead of being re-anchored."""
    job_id = create_job("weekly digest", "0 12 * * 5")["id"]
    assert mark_job_run(job_id, False, BILLING, credit_wall=True)
    retry_at = datetime.fromisoformat(get_job(job_id)["next_run_at"])
    assert retry_at == clock[0] + timedelta(seconds=ur.CREDIT_WAIT_SECONDS[0])
    clock[0] = retry_at + timedelta(seconds=1)
    assert job_id in {due["id"] for due in get_due_jobs()}


def test_credit_wall_yields_to_a_sooner_occurrence(tmp_cron_home, clock):
    job_id = create_job("fast poll", "every 5m")["id"]
    assert mark_job_run(job_id, False, BILLING, credit_wall=True)
    job = get_job(job_id)
    assert job.get(ur.STATE_KEY) is None
    assert datetime.fromisoformat(job["next_run_at"]) == clock[0] + timedelta(minutes=5)


def test_credit_wall_never_resurrects_a_one_shot(tmp_cron_home, clock):
    once = create_job("one shot", (clock[0] + timedelta(minutes=1)).isoformat())
    assert mark_job_run(once["id"], False, BILLING, credit_wall=True)
    remaining = get_job(once["id"])
    assert remaining is None or (remaining.get(ur.STATE_KEY) is None and not remaining.get("enabled"))


def test_a_paused_job_does_not_wait_for_credits(tmp_cron_home, clock):
    from cron.jobs import pause_job

    job_id = create_job("daily report", "every 24h")["id"]
    pause_job(job_id)
    assert mark_job_run(job_id, False, BILLING, credit_wall=True)
    assert get_job(job_id).get(ur.STATE_KEY) is None


def test_the_unreachable_ladder_starts_fresh_after_a_credit_wait(tmp_cron_home, clock):
    """Each class keeps its own count: a long credit wait must not exhaust the network ladder."""
    job_id = create_job("daily report", "every 24h")["id"]
    for _ in range(8):
        assert mark_job_run(job_id, False, BILLING, credit_wall=True)
    assert mark_job_run(job_id, False, "ConnectError: dns", model_unreachable=True)
    job = get_job(job_id)
    assert job[ur.STATE_KEY]["attempt"] == 1 and not ur.waiting_for_credits(job)
    assert datetime.fromisoformat(job["next_run_at"]) == clock[0] + timedelta(seconds=ur.RETRY_DELAYS_SECONDS[0])

    assert mark_job_run(job_id, False, BILLING, credit_wall=True)
    job = get_job(job_id)
    assert job[ur.STATE_KEY]["attempt"] == 1 and ur.waiting_for_credits(job)


def test_credit_wall_reruns_do_not_spend_repeat_budget(tmp_cron_home, clock, monkeypatch):
    """Drives the tick hand-off and bookkeeping tail: the occurrence counts once, its re-runs not."""
    monkeypatch.setattr(sched, "finish_execution", lambda *_a, **_kw: None)
    runs = []
    monkeypatch.setattr(sched, "run_one_job", lambda job, **_kw: runs.append(job) or True)
    job_id = create_job("digest", "every 24h", repeat=2)["id"]
    for rung in range(4):
        clock[0] = datetime.fromisoformat(get_job(job_id)["next_run_at"]) + timedelta(seconds=1)
        due = next(d for d in get_due_jobs() if d["id"] == job_id)
        assert sched._process_due_job(dict(due, execution_id=f"exec-{rung}"), None, None, False)
        run = runs[-1]
        run["_credit_wall"] = True
        assert finish_completed_run(
            sched._RunDelivery(job=run, success=False, error=BILLING), run["fire_claim"]["by"], f"exec-{rung}")
        job = get_job(job_id)
        assert job["repeat"]["completed"] == 1, "only the occurrence itself counts"
        assert ur.waiting_for_credits(job) and job["enabled"]


def test_is_credit_wall_result():
    assert ur.is_credit_wall_result({"failed": True, "failure_reason": "billing"})
    assert not ur.is_credit_wall_result({"failed": True, "failure_reason": "rate_limit"})
    assert not ur.is_credit_wall_result({"failed": False, "failure_reason": "billing"})
    assert not ur.is_credit_wall_result(None)


def test_credit_wait_notice_only_for_a_job_that_reruns():
    recurring = {"schedule": {"kind": "interval", "minutes": 1440}, "_credit_wall": True}
    assert "tries again by itself" in ur.credit_wait_notice(recurring)
    assert ur.credit_wait_notice({**recurring, "state": "paused"}) == ""
    assert ur.credit_wait_notice({"schedule": {"kind": "once"}, "_credit_wall": True}) == ""
    assert ur.credit_wait_notice({"schedule": {"kind": "interval", "minutes": 1440}}) == ""


def test_run_job_flags_a_credit_wall(tmp_cron_home, cron_owner, monkeypatch):
    """The flag is stamped on the owner's copy of the job and rides the result back to the
    firing scheduler (``gateway.session_cron.RUN_JOB_FLAGS``)."""
    class Agent:
        def __init__(self, *args, **kwargs):
            pass

        def run_conversation(self, *args, **kwargs):
            return {"final_response": "Out of credits.", "completed": False, "failed": True,
                    "error": BILLING, "failure_reason": "billing"}

    monkeypatch.setattr(run_agent, "AIAgent", Agent)
    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider",
                        lambda **kwargs: {"provider": "openai", "api_key": "fixture"})
    job = create_job(prompt="Write the report", schedule="every 24h")
    success, _doc, _final, _error = sched.run_job(job)
    assert success is False
    assert job.get("_credit_wall") is True
