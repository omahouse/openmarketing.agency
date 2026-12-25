"""Apply a campaign's durable pause/resume intent without stopping the host gateway."""

from datetime import UTC, datetime
import json
from pathlib import Path

from agent.runtime_scope import bind_profile_scope
from cron.executions import latest_executions
from cron.extra_fire import RESTORE_KEY, queued
from cron.jobs import (_jobs_lock, _parse_aware, cancel_job_run, compute_next_run, is_job_runnable, list_jobs,
                       load_jobs, pause_job, resume_job, save_jobs, trigger_job, update_job, use_cron_store)
from cron.quota_hold import hold_active
from gateway.control_socket import rescan_gateway_profiles
from gateway.status import resolve_gateway_liveness
from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write, read_user_config_raw
from hermes_cli.config_backend import require_file_tooling
from hermes_cli.kanban_db_connect import _dispatch_tick_lock, connect_closing
from hermes_cli.oma_campaigns import product_analytics
from hermes_cli.oma_campaigns.kickoff import pending as kickoff_pending
from hermes_cli.oma_campaigns.kickoff import queue_kickoff
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _install_lock, _status, ensure_analyst
from hermes_cli.oma_campaigns.instructions import queue_if_pending as queue_instructions
from hermes_cli.oma_campaigns.plan_flow_card import ask_for_flow
from hermes_cli.oma_campaigns.plan_hold import hold_work
from hermes_cli.oma_campaigns.plan_review import on_resume as review_plan_on_resume
from hermes_cli.oma_campaigns.role_jobs import AWAITING_ACTIVATION
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import DEFAULT_CAMPAIGN_MODE, _member, campaign_role_id, read_mapping
from utils.files import atomic_json_write

# Marks the jobs a campaign pause stopped, so its resume restarts them and leaves jobs paused for other reasons alone.
CAMPAIGN_PAUSED = "Paused with its campaign."


def _set_jobs_paused(profiles: list[Path], *, paused: bool) -> None:
    for profile in profiles:
        if not _member(_member(profile, "cron"), "jobs.json").is_file():
            continue
        with bind_profile_scope(profile), use_cron_store(profile):
            for job in list_jobs(include_disabled=True):
                if paused and is_job_runnable(job):
                    pause_job(job["id"], reason=CAMPAIGN_PAUSED)
                elif not paused and job.get("paused_reason") == CAMPAIGN_PAUSED:
                    # Keep the stored slot: a missed one stays due and _prepare_recurring_jobs decides what runs.
                    update_job(job["id"], {"enabled": True, "state": "scheduled", "paused_at": None,
                                           "paused_reason": None, "next_run_at": job.get("next_run_at")
                                           or compute_next_run(job["schedule"], timezone=job.get("timezone"))})


def _stop_work(home: Path, board: str, profiles: list[Path]) -> bool:
    # A dispatcher that passed the latch before we wrote it must settle before reclaim.
    db_path = kanban_db.kanban_db_path(board=board)
    with _dispatch_tick_lock(db_path) as held:
        if not held:
            return False
        with connect_closing(board=board) as conn:
            for task in kanban_db.list_tasks(conn, status="running"):
                kanban_db.reclaim_task(conn, task.id, reason="OMA campaign paused", require_stopped=True)
            pending = bool(kanban_db.list_tasks(conn, status="running"))
    for profile in profiles:
        with bind_profile_scope(profile), use_cron_store(profile):
            for job in list_jobs(include_disabled=True):
                if cancel_job_run(job["id"], reason="OMA campaign paused")["cancelled"]:
                    pending = True
    # Native reconciliation retires only profiles filtered out by the campaign latch, interrupting
    # their turns and leaving the launch profile and other campaigns alone.
    states = [resolve_gateway_liveness(profile_dir=profile, use_cache=False) for profile in profiles]
    if any(state.running for state in states):
        rescan_gateway_profiles(home)
        states = [resolve_gateway_liveness(profile_dir=profile, use_cache=False) for profile in profiles]
    return not pending and not any(state.running or state.probe_error for state in states)


def _prepare_recurring_jobs(profiles: list[Path], *, first_runs: bool = True) -> None:
    now = datetime.now(UTC)
    for profile in profiles:
        if not _member(_member(profile, "cron"), "jobs.json").is_file():
            continue
        with bind_profile_scope(profile), use_cron_store(profile), _jobs_lock():
            _prepare_profile_schedule(now, first_runs=first_runs)


def _prepare_profile_schedule(now: datetime, *, first_runs: bool = True) -> None:
    jobs = [job for job in list_jobs() if is_job_runnable(job)
            and job["schedule"].get("kind") in {"cron", "interval"}]
    # An interrupted attempt may have started without stamping jobs.json.
    started = latest_executions([job["id"] for job in jobs if not job.get("last_run_at")], started_only=True)
    for job in jobs:
        if hold_active(job, now):
            continue
        last_run = job.get("last_run_at") or started.get(job["id"], {}).get("started_at")
        if not last_run and (first_runs or not job.get("oma_job_id")):
            if not queued(job):
                # First work starts on resume, even after a schedule edit; the schedule takes over after it.
                # A play's kickoff cards are the first work instead: role jobs then wait for their own slot.
                trigger_job(job["id"])
            continue
        due = _parse_aware(job.get("next_run_at"))
        if due is None or due > now:
            continue
        schedule, zone = job["schedule"], job.get("timezone")
        if schedule["kind"] == "interval" and last_run:
            next_after_last = _parse_aware(compute_next_run(schedule, last_run, timezone=zone))
            if next_after_last is not None and next_after_last <= now:
                # Reuse run-now admission to collapse all missed slots into one run.
                if not queued(job):
                    trigger_job(job["id"])
                continue
        next_run = compute_next_run(schedule, now.isoformat(), timezone=zone)
        if next_run:
            update_job(job["id"], {"next_run_at": next_run, "manual_run_at": None})


def _control_cron(profiles: list[Path], *, park: bool, discard_queued: bool = False) -> None:
    from hermes_cli.oma_campaigns.analytics_cron import is_managed_job

    for profile in profiles:
        cron = _member(profile, "cron")
        jobs_file = _member(cron, "jobs.json")
        snapshot = _member(cron, "oma-control-jobs.json")
        if not (snapshot.exists() or jobs_file.exists()):
            continue
        with use_cron_store(profile), _jobs_lock():
            parked = json.loads(snapshot.read_text(encoding="utf-8-sig")) if snapshot.exists() else []
            jobs = load_jobs()
            if park:
                # Older runtimes could park the collector itself. Recover it without restoring ordinary jobs.
                by_id = {job["id"]: job for job in [*parked, *jobs]}
                retained = [dict(job) for job in by_id.values() if is_managed_job(profile, job)]
                for job in retained:
                    if discard_queued and queued(job):
                        # Discard a run-now queued before entering control, not its normal slot.
                        job["next_run_at"] = job.pop(RESTORE_KEY)
                        job.pop("manual_run_at", None)
                        job.pop("manual_run_prompt", None)
                parked_by_id = {job["id"]: job for job in parked}
                retained_ids = {job["id"] for job in retained}
                for job in jobs:
                    if job["id"] not in retained_ids:
                        parked_by_id[job["id"]] = job
                if list(parked_by_id.values()) != parked:
                    atomic_json_write(snapshot, list(parked_by_id.values()), mode=0o600, fsync_dir=True)
                if jobs != retained:
                    save_jobs(retained, replace=True)
                if retained_ids & parked_by_id.keys():
                    remaining = [job for job_id, job in parked_by_id.items() if job_id not in retained_ids]
                    if remaining:
                        atomic_json_write(snapshot, remaining, mode=0o600, fsync_dir=True)
                    else:
                        snapshot.unlink()
            elif not park and snapshot.exists():
                # Keep the live copy on retry if a previous restore was interrupted.
                by_id = {job["id"]: job for job in [*parked, *jobs]}
                save_jobs(list(by_id.values()), replace=True)
                snapshot.unlink()


def set_mode(home: Path, campaign_id: str, mode: str, publishing: dict | None = None) -> dict:
    """Change the automation policy of a stopped campaign. The ``publishing`` settings chosen with it
    (``publications.with_publishing``) are saved in the same write, so a refused change leaves all of them as they were."""
    from hermes_cli.oma_campaigns.publications import reopen_captcha_directories, with_publishing

    require_file_tooling("OMA campaign mode")
    publishing = publishing or {}
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        config = read_mapping(path)
        updated = with_publishing({**config, "mode": mode}, publishing)
        validate_record("campaign", updated, path)
        status = _status(home, campaign_id, config)
        if status["state"] == "incomplete" or (status["state"] == "installed" and status["lifecycle_state"] != "paused"):
            raise ValueError("Stop the campaign before changing its mode.")
        profiles = [home / "profiles" / name for name in status["present_profiles"]]
        if mode == "control":
            # Block new registrations before taking the snapshot; this is retryable if parking fails.
            atomic_config_write(path, updated)
            _control_cron(profiles, park=True, discard_queued=config.get("mode") != "control")
        else:
            _control_cron(profiles, park=False)
            if status["state"] == "installed":
                # Jobs parked while the campaign ran come back active; the campaign is paused, so they are too.
                _set_jobs_paused(profiles, paused=True)
            if config.get("mode") == "control" and status["state"] == "installed":
                from hermes_cli.oma_campaigns.analytics_cron import ensure_job

                analyst = home / "profiles" / campaign_role_id(campaign_id, "analyst")
                if analyst in profiles:
                    ensure_job(analyst)
            atomic_config_write(path, updated)
    reopened = reopen_captcha_directories(home, campaign_id) if publishing.get("captcha_directories") == "ask" else {}
    return {"id": campaign_id, "mode": mode, **publishing, **reopened}


def _activate_new_jobs(profiles: list[Path]) -> None:
    for profile in profiles:
        with bind_profile_scope(profile), use_cron_store(profile):
            for job in list_jobs(include_disabled=True):
                if job.get("oma_job_id") and job.get("paused_reason") == AWAITING_ACTIVATION:
                    schedule = job["schedule"]
                    if schedule.get("kind") != "once" or compute_next_run(schedule, timezone=job.get("timezone")):
                        resume_job(job["id"])


def after_live_sync(home: Path, campaign_id: str) -> None:
    """Finish a sync that a running campaign took without a stop, as the resume after a stop would: jobs the sync
    added start with the campaign, and changed tools queue the team lead's plan review. Running cards and jobs are
    left alone. The caller holds the install lock."""
    from hermes_cli.oma_campaigns.analytics_cron import ensure_job

    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    config = read_mapping(path)
    status = _status(home, campaign_id, config)
    profiles = [home / "profiles" / name for name in status["present_profiles"]]
    mode = config.get("mode", DEFAULT_CAMPAIGN_MODE)
    _control_cron(profiles, park=mode == "control")
    analyst = home / "profiles" / campaign_role_id(campaign_id, "analyst")
    if analyst in profiles:
        ensure_job(analyst)
    if mode in ("yolo", "approve"):
        _activate_new_jobs(profiles)
    reviewed = review_plan_on_resume(home, config, status["kanban_board"])
    if reviewed != config:
        atomic_config_write(path, reviewed)


def set_lifecycle(home: Path, campaign_id: str, target: str) -> dict:
    from hermes_cli.oma_campaigns.analytics_cron import ensure_job

    require_file_tooling("OMA campaign lifecycle")
    if target not in {"paused", "resumed"}:
        raise ValueError("Campaign lifecycle state must be paused or resumed")
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        config = read_mapping(path)
        validate_record("campaign", config, path)
        status = _status(home, campaign_id, config)
        if status["state"] != "installed":
            raise ValueError("Install the campaign before changing its lifecycle")
        current = status["lifecycle_state"]
        profiles = [home / "profiles" / name for name in status["present_profiles"]]
        result = {"id": campaign_id, "state": current}
        if current == target:
            return result
        if target == "paused" or current == "pausing":
            config = {**config, "lifecycle_state": "pausing"}
            atomic_config_write(path, config)
            _set_jobs_paused(profiles, paused=True)
            if not _stop_work(home, status["kanban_board"], profiles):
                return {**result, "state": "pausing"}
            config["lifecycle_state"] = "paused"
            atomic_config_write(path, config)
            if target == "paused":
                product_analytics.capture(home, "campaign_paused", {"play": product_analytics.bundled_play(home, config)})
                return {**result, "state": "paused"}
        # Resume checks the model selection, not credentials or integration reachability.
        model = config["model"] if "model" in config else read_user_config_raw(home / "config.yaml").get("model")
        model_id = model.get("default") if isinstance(model, dict) else model
        if not isinstance(model_id, str) or not model_id.strip():
            return {**result, "state": "paused", "missing_model": True}
        analyst = home / "profiles" / campaign_role_id(campaign_id, "analyst")
        if analyst.name not in config["agents"]:
            config = ensure_analyst(home, path, config)
            profiles.append(analyst)
        from hermes_cli.oma_campaigns.sync import refresh_agent_skills, refresh_role_souls

        # Roles start again on the bundle's current skills and OMA's current soul sections, not the copies from
        # before the pause.
        refresh_agent_skills(home, config["agents"])
        refresh_role_souls(home, campaign_id)
        mode = config.get("mode", DEFAULT_CAMPAIGN_MODE)
        if mode == "control":
            _control_cron(profiles, park=True)
        else:
            _control_cron(profiles, park=False)
        if analyst in profiles:
            ensure_job(analyst)
        _set_jobs_paused(profiles, paused=False)
        # Queue a play's kickoff before any job can act on a campaign that isn't set up yet.
        # A play's kickoff cards are its first work, so its role jobs wait for their own slot on every
        # start, also a role job that has not run yet or that a plan change made again.
        has_kickoff = bool(config.get("kickoff"))
        first_start = kickoff_pending(config)
        # Tools the owner changed before this start: the team lead updates the plan first, and all else waits for it.
        config = review_plan_on_resume(home, config, status["kanban_board"])
        # A draft had no board when the owner saved its instructions, so its first start queues the team lead's card.
        # The first tasks wait for it, so it comes before them.
        queue_instructions(home, config, status["kanban_board"])
        config = queue_kickoff(home, config, status["kanban_board"])
        if first_start:
            from hermes_cli.oma_campaigns.app_logins import queue_check_at_start

            queue_check_at_start(home, config)
        ask_for_flow(home, config, status["kanban_board"])
        held = hold_work(home, config, status["kanban_board"])
        if mode != "control":
            if mode in ("yolo", "approve"):
                _activate_new_jobs(profiles)
            _prepare_recurring_jobs(profiles, first_runs=not has_kickoff and not held)
        atomic_config_write(path, {**config, "lifecycle_state": "resumed"})
        from hermes_cli.oma_campaigns.watchers_cron import start_watchers

        start_watchers(home, campaign_id, config, resumed=True)
        product_analytics.capture(home, "campaign_started", {
            "play": product_analytics.bundled_play(home, config), "first_start": first_start, "mode": mode})
    rescan_gateway_profiles(home)
    return {"id": campaign_id, "state": "resumed"}
