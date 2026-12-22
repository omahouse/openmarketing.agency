"""OMA's managed campaign jobs, intercepted before a cron fire reaches a model.

- The campaign analytics job (analyst profile): refreshes OMA's own publication counts, then runs the tested
  collectors instead of a model turn; until there are any, the analyst's managed turn collects by hand.
- The activity watchers job (orchestrator profile): runs the tested activity watchers and never reaches a model.
- The orchestrator's own scheduled jobs: only the campaign review (at least daily) gets steps. Every fire re-checks
  blocked cards whose blocker may have gone; the first fire of each UTC day also learns (``LEARN_STEP``) and plans the
  posts of the next days (``PLAN_STEP``), so a review that runs many times a day still does both
  once. Added per fire, so stored jobs and authored prompts never change.
"""

from datetime import UTC, datetime
import logging
from pathlib import Path
import sqlite3
from typing import Optional

logger = logging.getLogger(__name__)

_RunResult = tuple[bool, str, str, Optional[str]]
_REVIEW_JOB = "campaign-review"


def _todays_learn_step(home: Path) -> str | None:
    """The learn step for the day's first review fire (with when the campaign last learned), else None."""
    from hermes_cli.oma_campaigns.analytics import campaign_dir
    from hermes_cli.oma_campaigns.learning import claim_daily_learning, learn_step

    try:
        directory = campaign_dir(home.parent.parent, home.name.partition("__")[0])
        learns, previous = claim_daily_learning(directory, datetime.now(UTC))
    except (OSError, ValueError, sqlite3.Error):
        # The review still runs; the next fire claims the day.
        logger.warning("Could not record today's learning for %s", home.name, exc_info=True)
        return None
    return learn_step(previous, directory) if learns else None


def _with_review_steps(job: dict, home: Path, extra_prompt: Optional[str]) -> Optional[str]:
    from hermes_cli.oma_campaigns.block_triage import RECHECK_STEP
    from hermes_cli.oma_campaigns.planned_posts import PLAN_STEP
    from hermes_cli.oma_campaigns.watchers_cron import orchestrator_profile

    if job.get("oma_job_id") != _REVIEW_JOB or not orchestrator_profile(home):
        return extra_prompt
    learn = _todays_learn_step(home)
    steps = "\n\n".join([RECHECK_STEP, *([learn, PLAN_STEP] if learn else [])])
    return f"{extra_prompt}\n\n{steps}" if extra_prompt else steps


def result_before_admission(job: dict, home: Path, silent: str) -> Optional[_RunResult]:
    """The activity watchers' result, or None for a job the gateway has to run.

    The watchers never reach a model and run every few minutes. Admitted to the gateway, each run would leave a
    session row, a receipt and a route behind."""
    from hermes_cli.oma_campaigns.watchers_cron import JOB_ID, run_scheduled

    if job["id"] != JOB_ID:
        return None
    return run_scheduled(home, job, str(job.get("name") or JOB_ID), silent)


def managed_job_result(job: dict, job_id: str, job_name: str, extra_prompt: Optional[str], cancel_event, home: Path,
                       silent: str) -> tuple[Optional[_RunResult], Optional[str]]:
    """``(early_result, extra_prompt)``: a result ends the fire here; otherwise the prompt continues."""
    from hermes_cli.oma_campaigns.analytics_cron import JOB_ID, refresh_collectors, refresh_publications
    from hermes_cli.oma_campaigns.watchers_cron import JOB_ID as WATCHERS_JOB_ID, run_scheduled

    if job_id == WATCHERS_JOB_ID:
        # Tested activity watchers are plain code: this job never reaches a model, whatever its fields say.
        return run_scheduled(home, job, job_name, silent), None
    if job_id != JOB_ID:
        return None, _with_review_steps(job, home, extra_prompt)
    from hermes_cli.oma_campaigns.analytics import AnalyticsError

    try:
        refresh_publications(home, job, cancel_event)
    except AnalyticsError as exc:
        return (False, f"# {job_name}\n\n{exc}", silent, str(exc)), None
    except (OSError, ValueError):
        return (False, f"# {job_name}\n\nCould not refresh local publication counts.", silent,
                "Could not refresh local publication counts."), None
    if job.get("no_agent"):
        error = "Sync the campaign to upgrade its Analyst job."
        return (False, f"# {job_name}\n\n{error}", silent, error), None
    # Tested collectors replace the model turn; until there are any, the analyst collects by hand.
    collected = refresh_collectors(home, job)
    if collected is not None:
        return (True, f"# {job_name}\n\n{collected}", silent, None), None
    # Refresh always starts the same managed turn, not an editable per-fire task.
    return None, None
