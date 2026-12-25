"""Plan a campaign's monitoring with the default agent and hand the plan to its analyst.

Starting a campaign runs this in the background: a plan that still matches the campaign's goals, plans,
tools and team is kept; otherwise the default agent writes a new one, it is validated and saved, and a
Kanban task asks the analyst to collect it. The Console can also read the plan or ask for a new one.
A campaign can also start outside Workspace (the default agent's `lifecycle <id> resumed`), so a worker plans
every running campaign that still has no plan.
"""

import json
import logging
from threading import Event, Lock, Thread
import time

from .errors import WorkspaceError

_LOG = logging.getLogger(__name__)
_RUNNING: set[str] = set()
_ERRORS: dict[str, str] = {}
_GUARD = Lock()


def _module():
    from hermes_cli.oma_campaigns import monitoring
    return monitoring


def _draft(complete, monitoring, ctx: dict) -> dict:
    message = json.dumps(ctx, ensure_ascii=False)
    for _ in range(2):
        reply = complete(monitoring.SYSTEM_PROMPT, message)
        try:
            return monitoring.validate(monitoring.parse_reply(reply), ctx)
        except monitoring.MonitoringError as error:
            last = str(error)
            message = (json.dumps(ctx, ensure_ascii=False) + "\n\nYour previous plan was rejected: " + last
                       + " Reply with a corrected, complete JSON plan.")
    raise WorkspaceError(502, "The default agent couldn't write a valid monitoring plan: " + last)


def _queue(monitoring, home, campaign_id: str, plan: dict) -> str | None:
    """Give the plan's cards to the analyst once it is installed; until then the plan waits for the next start."""
    try:
        task_id = monitoring.queue_task(home, campaign_id, plan)
    except monitoring.MonitoringError:
        return None
    monitoring.mark_queued(home, campaign_id, plan, task_id)
    return task_id


def _review_open(home, campaign_id: str) -> bool:
    from hermes_cli.oma_campaigns.plan_hold import review_open

    return review_open(home, _module()._campaign(home, campaign_id)[1])


def _plan(root, campaign_id: str, complete, replace: bool) -> dict:
    """Return {plan, task_id}; plans again when asked or when the saved plan no longer matches the campaign.

    Deploying writes the plan, so its dashboard is designed with the campaign. The analyst's cards are queued
    as soon as it is installed; a paused board holds them until the campaign starts."""
    monitoring = _module()
    home = root.parent
    try:
        if not replace and _review_open(home, campaign_id):
            # The goals and plan are about to change; the sweep plans the campaign after the review.
            return {"plan": monitoring.read_plan(home, campaign_id), "task_id": None}
        ctx = monitoring.context(home, campaign_id)
        digest = monitoring.context_digest(ctx)
        saved = monitoring.read_plan(home, campaign_id)
        if saved and saved.get("context") == digest and not replace:
            queued = None if saved.get("task_id") else _queue(monitoring, home, campaign_id, saved)
            return {"plan": monitoring.read_plan(home, campaign_id), "task_id": queued}
        plan = monitoring.save_plan(home, campaign_id, _draft(complete, monitoring, ctx), digest)
        task_id = _queue(monitoring, home, campaign_id, plan)
        return {"plan": monitoring.read_plan(home, campaign_id), "task_id": task_id}
    except monitoring.MonitoringError as error:
        raise WorkspaceError(409, str(error)) from None


def read_campaign_plan(root, campaign_id: str) -> dict:
    monitoring = _module()
    try:
        plan = monitoring.read_plan(root.parent, campaign_id)
    except ValueError as error:
        raise WorkspaceError(404 if "not found" in str(error) else 409, str(error)) from None
    with _GUARD:
        planning, error = campaign_id in _RUNNING, _ERRORS.get(campaign_id)
    return {"plan": plan, "planning": planning, **({"error": error} if error and not planning else {})}


def plan_in_background(root, campaign_id: str, complete, *, replace: bool = False) -> dict:
    """Plan without holding the request: on start, and when the Console asks. The reader polls the plan."""
    with _GUARD:
        if campaign_id in _RUNNING:
            raise WorkspaceError(409, "The monitoring plan is already being written.")
        _RUNNING.add(campaign_id)
        _ERRORS.pop(campaign_id, None)

    def run():
        problem = None
        try:
            _plan(root, campaign_id, complete, replace)
        except WorkspaceError as error:
            problem = str(error)
            _LOG.warning("Monitoring plan for campaign %s not written: %s", campaign_id, error)
        except Exception:  # A background planner must never take Workspace down.
            problem = "The monitoring plan couldn't be written. Try again."
            _LOG.exception("Monitoring plan for campaign %s failed", campaign_id)
        finally:
            with _GUARD:
                _RUNNING.discard(campaign_id)
                if problem:
                    _ERRORS[campaign_id] = problem
    Thread(target=run, name=f"monitoring-plan-{campaign_id}", daemon=True).start()
    return {"planning": True}


_SWEEP_SECONDS = 300
_RETRY_SECONDS = 3600
_TRIED: dict[str, float] = {}


def plan_missing(root, completion) -> list[str]:
    """Plan each running campaign that has no monitoring plan yet, however it was started, or whose play's own
    version or numbers changed since its plan (an update of the play), or whose goals and plan the team lead just
    updated for changed tools. A plan that failed waits an hour before the next try,
    so a missing model isn't asked again on every sweep."""
    from hermes_cli.oma_campaigns.install import _campaigns_dir
    from hermes_cli.oma_campaigns.source import _member, read_mapping

    monitoring = _module()
    home = root.parent
    try:
        folders = sorted(_campaigns_dir(home).iterdir())
    except FileNotFoundError:
        return []
    started = []
    for folder in folders:
        campaign_id = folder.name
        try:
            if folder.is_symlink() or not folder.is_dir():
                continue
            config = read_mapping(_member(folder, "config.yaml"))
            if (config.get("installation_state") != "installed"
                    or config.get("lifecycle_state", "resumed") != "resumed"
                    or ((saved := monitoring.read_plan(home, campaign_id)) is not None
                        and not saved.get(monitoring.AFTER_REVIEW)
                        and not monitoring.play_changed(home, campaign_id, saved))
                    or _review_open(home, campaign_id)):
                continue
        except (OSError, ValueError):
            continue
        now = time.monotonic()
        with _GUARD:
            failed = campaign_id in _ERRORS
        if failed and now - _TRIED.get(campaign_id, float("-inf")) < _RETRY_SECONDS:
            continue
        _TRIED[campaign_id] = now
        try:
            plan_in_background(root, campaign_id, completion(root))
        except WorkspaceError:
            continue  # Already planning.
        started.append(campaign_id)
    return started


class MonitoringPlanWorker:
    """Sweeps for running campaigns without a monitoring plan: at Workspace start, then every few minutes."""

    def __init__(self, root, completion):
        self._stop = Event()
        self._thread = Thread(target=self._loop, args=(root, completion), name="oma-monitoring-plans", daemon=True)
        self._thread.start()

    def _loop(self, root, completion) -> None:
        while not self._stop.is_set():
            try:
                plan_missing(root, completion)
            except Exception:  # A sweep must never take Workspace down.
                _LOG.exception("Monitoring plan sweep failed")
            self._stop.wait(_SWEEP_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        self._thread.join()
