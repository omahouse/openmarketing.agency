"""Automatic bounded re-runs for scheduled fires that never reached the model.

Inspired by Claude Cowork (desktop changelog v1.46388.1, 2026-09-04): "automatic re-runs
(after 5, 15, and 30 minutes) for a scheduled task that could not reach the model at all,
for example right after the computer wakes behind a VPN."

The class is deliberately narrow: the run must have FAILED with a transient network /
DNS error (``cron.scheduler_preflight._is_transient_provider_resolve_error``) AND the
agent must have completed zero API calls. Nothing was executed and nothing was spent, so
re-running cannot double a side effect — unlike a generic failure retry (see PR #16512),
which has to answer for one-shot dispatch accounting and mid-run side effects. Recurring
jobs only: finite one-shots are pre-claimed by ``claim_dispatch`` (at-most-times, #38758)
and must not regain a consumed dispatch here.

While a retry is pending the failure notice is suppressed (Cowork re-runs silently); a
run that reaches the model — success or not — resets the ladder. Disable with
``cron.retry_unreachable: false`` in config.yaml.

A second class shares the same parked instant: a run the provider refused for credit
(``failure_reason`` ``billing``: a 402, spent credits, a spend cap). The wall ends when the
owner tops up, and no signal reports that, so a recurring job re-runs on
``CREDIT_WAIT_SECONDS`` until a run gets through or its own next occurrence comes first.
A refused call costs nothing. The state carries ``"reason": "credits"`` so views can say
the job waits for credits. Recurring jobs only, for the same at-most-times reason.
"""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any, Dict, Optional

from cron.constants import is_recurring
from hermes_time import now as _hermes_now

logger = logging.getLogger("cron.scheduler")

# Cowork's ladder: re-run after 5, 15, then 30 minutes; then give up until the
# schedule's own next occurrence.
RETRY_DELAYS_SECONDS: tuple[int, ...] = (300, 900, 1800)

# Persisted on the job while a retry cycle is active: {"attempt": <1-based count of
# retries already scheduled>, "at": <ISO instant of the pending retry>, "expr": <the cron
# expression it was planned under>}. Cleared by any run
# that reached the model.
STATE_KEY = "unreachable_retry"

# Credit wall: every 10 minutes for the first hour, then every 30 minutes (the last wait
# repeats). No cap: the wall ends only when the owner tops up, and the schedule's own next
# occurrence still wins when it comes first.
CREDIT_WAIT_SECONDS: tuple[int, ...] = (600,) * 6 + (1800,)
# Turn ``failure_reason`` values that mean "the account has no credit left" (agent/error_classifier.py).
CREDIT_WALL_REASONS = frozenset({"billing"})
_CREDITS = "credits"


def retry_enabled(cfg: Optional[dict] = None) -> bool:
    """``cron.retry_unreachable`` — default ON (spend-neutral: only fires when zero
    model calls were made)."""
    if cfg is None:
        try:
            from hermes_cli.config import load_config

            cfg = load_config() or {}
        except Exception:  # config unreadable — keep the reliability default
            return True
    cron_cfg = (cfg or {}).get("cron")
    if not isinstance(cron_cfg, dict):
        return True
    return cron_cfg.get("retry_unreachable") is not False


def is_model_unreachable_failure(exc: BaseException, agent: Any = None) -> bool:
    """True when *exc* is a transient network/DNS failure and *agent* (may be ``None``)
    never completed a model call — the run consumed nothing and executed nothing."""
    if int(getattr(agent, "session_api_calls", 0) or 0) > 0:
        return False
    from cron.scheduler_preflight import _is_transient_provider_resolve_error

    return _is_transient_provider_resolve_error(exc)


def is_credit_wall_result(result: Any) -> bool:
    """True when a turn result failed because the provider refused the account for credit."""
    return (isinstance(result, dict) and result.get("failed") is True
            and result.get("failure_reason") in CREDIT_WALL_REASONS)


def waiting_for_credits(job: dict[str, Any]) -> bool:
    """True while the job's next run is a credit-wall re-run."""
    return (job.get(STATE_KEY) or {}).get("reason") == _CREDITS


def credit_wait_notice(job: dict[str, Any]) -> str:
    """Line appended to a credit-wall failure alert when the job will re-run by itself, else ""."""
    if not job.get("_credit_wall") or not is_recurring(job) or job.get("state") == "paused":
        return ""
    return ("\nThis job tries again by itself every few minutes and runs as soon as the "
            "account has credit again.")


def _ladder_applies(job: dict[str, Any]) -> bool:
    """The ladder's applicability gate: recurring, not paused, and enabled in config."""
    return is_recurring(job) and job.get("state") != "paused" and retry_enabled()


def _attempt(job: dict[str, Any], credits: bool) -> int:
    """Re-runs already planned in this cycle; a cycle of the other class starts again at 0."""
    state = job.get(STATE_KEY) or {}
    if (state.get("reason") == _CREDITS) != credits:
        return 0
    return int(state.get("attempt") or 0)


def _credit_wait(attempt: int) -> int:
    return CREDIT_WAIT_SECONDS[min(attempt, len(CREDIT_WAIT_SECONDS) - 1)]


def _ladder_instant(job: dict[str, Any], natural_next: Optional[datetime],
                    now: datetime, *, credits: bool = False) -> Optional[datetime]:
    """The ladder instant ``plan_retry`` parks for this flagged failure, or None when it
    parks nothing: not recurring, paused, disabled, ladder exhausted, or the schedule's
    own *natural_next* fires at or before the rung. The single source of that decision
    for ``plan_retry`` and ``will_retry``. *credits*: a credit-wall failure, which waits
    on ``CREDIT_WAIT_SECONDS`` and has no last rung."""
    if credits:
        if not is_recurring(job) or job.get("state") == "paused":
            return None
        delay = _credit_wait(_attempt(job, credits=True))
    else:
        attempt = _attempt(job, credits=False)
        if attempt >= len(RETRY_DELAYS_SECONDS) or not _ladder_applies(job):
            return None
        delay = RETRY_DELAYS_SECONDS[attempt]
    # late: jobs imports this module's helpers
    from cron.jobs import _instant_at_or_before, _seconds_after

    retry_dt = _seconds_after(now, delay)
    if natural_next is not None and _instant_at_or_before(natural_next, retry_dt):
        return None  # the natural occurrence IS the retry
    return retry_dt


def will_retry(job: dict[str, Any]) -> bool:
    """True iff ``plan_retry`` will park a re-run for this flagged failure, so the scheduler
    may hold the interim notice. Called before ``mark_job_run``."""
    repeat = job.get("repeat") or {}
    times = repeat.get("times")
    counted = 0 if is_retry_run(job) else 1  # a ladder re-run does not count (``ladder_rung``)
    if times is not None and times > 0 and int(repeat.get("completed") or 0) + counted >= times:
        return False  # _advance_after_run completes the job; plan_retry never runs
    from cron.jobs import _parse_aware, compute_next_run

    now = _hermes_now()
    natural_next = _parse_aware(compute_next_run(
        job.get("schedule") or {}, now.isoformat(), timezone=job.get("timezone")))
    if natural_next is None:
        # The natural occurrence is uncomputable (e.g. croniter missing): _advance_after_run
        # leaves the record state=error — terminal — so plan_retry never runs either.
        return False
    return _ladder_instant(job, natural_next, now) is not None


def clear_state(job: dict[str, Any]) -> None:
    """A run reached the model (any outcome): the ladder resets."""
    job.pop(STATE_KEY, None)


def is_retry_fire(job: dict[str, Any], next_run: str) -> bool:
    """True for the exact ladder instant parked by ``plan_retry`` (off the cron lattice).

    The expression fingerprint keeps a direct ``jobs.json`` schedule edit from inheriting the
    exception, as in ``cron.quota_hold.is_recovery_fire``.
    """
    state = job.get(STATE_KEY) or {}
    return state.get("at") == next_run and state.get("expr") == (job.get("schedule") or {}).get("expr")


def is_retry_run(job: dict[str, Any]) -> bool:
    """True when this dispatch snapshot fired the ladder instant parked by ``plan_retry``: a
    re-run of an occurrence that already counted toward ``repeat``, so it must not count again.
    Manual runs carry no ``_scheduled_instant`` and always count."""
    from cron.occurrences import scheduled_instant

    instant = job.get("_scheduled_instant")
    return instant is not None and scheduled_instant((job.get(STATE_KEY) or {}).get("at")) == instant


def plan_retry(job: dict[str, Any], *, credits: bool = False) -> bool:
    """Called under the jobs lock AFTER ``_advance_after_run`` computed the schedule's
    natural ``next_run_at`` for a failed, flagged run. Pulls ``next_run_at`` earlier to
    the ladder instant when that is sooner than the natural occurrence; exhausted or
    inapplicable cycles clear state and leave the schedule untouched. Returns True when
    a retry was scheduled. *credits*: the run hit a credit wall (``CREDIT_WAIT_SECONDS``,
    no last rung)."""
    from cron.jobs import _parse_aware  # late: jobs imports this module's helpers

    retry_dt = _ladder_instant(
        job, _parse_aware(job.get("next_run_at")), _hermes_now(), credits=credits)
    attempt = _attempt(job, credits)
    if retry_dt is None:
        if not credits and attempt >= len(RETRY_DELAYS_SECONDS) and _ladder_applies(job):
            # Ladder exhausted: fall back to the natural schedule and reset so the NEXT
            # occurrence gets a fresh ladder if the network is still down.
            logger.warning(
                "Job '%s': model unreachable after %d automatic re-runs — waiting for the "
                "scheduled occurrence at %s",
                job.get("name", job.get("id", "?")), attempt, job.get("next_run_at"))
        clear_state(job)
        return False
    retry_at = retry_dt.isoformat()
    job[STATE_KEY] = {"attempt": attempt + 1, "at": retry_at, "expr": job["schedule"].get("expr"),
                      **({"reason": _CREDITS} if credits else {})}
    job["next_run_at"] = retry_at
    if job.get("state") != "paused":
        job["state"] = "scheduled"
    if credits:
        logger.info(
            "Job '%s': the provider refused the account for credit — re-run %d in %ds (at %s)",
            job.get("name", job.get("id", "?")), attempt + 1, _credit_wait(attempt), retry_at)
        return True
    delay = RETRY_DELAYS_SECONDS[attempt]
    logger.info(
        "Job '%s': model unreachable with zero API calls — automatic re-run %d/%d in %ds "
        "(at %s)",
        job.get("name", job.get("id", "?")), attempt + 1, len(RETRY_DELAYS_SECONDS),
        delay, retry_at)
    return True
