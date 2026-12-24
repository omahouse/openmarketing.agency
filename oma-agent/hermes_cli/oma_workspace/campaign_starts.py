"""A campaign the owner set up step by step in the Console starts by itself once everything it needs is connected.

The owner asks for it after they saw the campaign's plan and team and gave their instructions, with
``POST /workspace/campaigns/{id}/start-when-ready`` (``{"enabled": false}`` takes it back), so they never press Start or
Resume. From then on this worker looks at the campaign and starts it once it is installed, each of its tools works, and
the account and the badge choice it asks for are there: right away, or days later when the owner connects the last tool.
The request ends with the start, however the campaign started, so a campaign the owner stops later stays stopped. A
start that keeps failing shows why on the campaign and waits until the owner asks again.

The worker also installs each picked campaign of the onboarding plan as soon as its own plan is written. The onboarding
job does the same every ten minutes, but here the owner is waiting on the screen.
"""

from hashlib import sha256
import json
import logging
import os
from pathlib import Path
import re
from threading import Event, Lock, Thread
import time

from hermes_cli.oma_campaigns import app_logins, connection_state, tool_links

from . import onboarding
from .errors import WorkspaceError, reply_with

_LOG = logging.getLogger(__name__)
STATE = "campaign-starts.json"
PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/start-when-ready")
_SECONDS = 5
# Someone who left the last tool for later is not watching: look now and then, and when the Console checks a connection.
_WATCHED_SECONDS = 30 * 60
_LATER_SECONDS = 5 * 60
_TRIES = 3
_FAILED = "OMA couldn’t start this campaign. Try again."
_STATE_LOCK = Lock()
_LOOK = Event()


def look_again() -> None:
    """Something a campaign may be waiting for changed, so look now instead of at the next round."""
    _LOOK.set()


def _read(root: Path) -> dict[str, dict]:
    try:
        data = json.loads((root / STATE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {key: entry for key, entry in data.items() if isinstance(entry, dict)} if isinstance(data, dict) else {}


def _save(root: Path, campaign_id: str, entry: dict | None) -> None:
    with _STATE_LOCK:
        state = {key: value for key, value in _read(root).items() if key != campaign_id}
        if entry is not None:
            state[campaign_id] = entry
        temporary = root / f".{STATE}.{os.getpid()}"
        temporary.write_text(json.dumps(state, sort_keys=True), encoding="utf-8")
        os.chmod(temporary, 0o600)
        os.replace(temporary, root / STATE)


def describe(root: Path, campaign_id: str) -> dict:
    """The campaign's ``startWhenReady`` for the Console: ``waiting`` or ``failed`` with the reason, or nothing."""
    entry = _read(root).get(campaign_id)
    if entry is None:
        return {}
    error = entry.get("error")
    return {"startWhenReady": {"state": "failed", "error": error} if error else {"state": "waiting"}}


def _record(root: Path, campaign_id: str) -> tuple[dict, bytes]:
    from . import server

    with server.editable_record(root, "campaigns", campaign_id) as (_, source, _):
        return server.parse_record(source, campaign_id), source


def _running(data: dict) -> bool:
    return data.get("installation_state") == "installed" and data.get("lifecycle_state", "resumed") == "resumed"


def request(root: Path, campaign_id: str, body: object) -> dict:
    """Start the campaign once it is ready, or take that back. A campaign that runs already needs nothing."""
    if not isinstance(body, dict) or body.keys() - {"enabled"} or not isinstance(body.get("enabled", True), bool):
        raise WorkspaceError(422, "Choose whether the campaign starts by itself.")
    data, _ = _record(root, campaign_id)
    wanted = body.get("enabled", True) and not _running(data)
    _save(root, campaign_id, {"asked_at": int(time.time())} if wanted else None)
    look_again()
    return {"id": campaign_id, "running": _running(data), **describe(root, campaign_id)}


def waits_for(root: Path, campaign_id: str, edit_lock) -> list[str]:
    """What the campaign still needs from its owner, by name. A tool that Composio already connects is linked here."""
    from . import server

    result = server.campaign_tool_connections(root, campaign_id, edit_lock)
    missing = [row["name"] for row in result["integrations"] if not tool_links.ready(row, result)]
    data, source = _record(root, campaign_id)
    login = app_logins.status(root.parent, data)
    if login and login["state"] == "missing":
        missing.append("a test account")
    configuration = server.campaign_configuration(source)
    if configuration["asksBadges"] and not configuration["badges"]:
        missing.append("the choice for directory badges")
    return missing


def _start(root: Path, campaign_id: str, edit_lock) -> bool:
    """Start the campaign unless something is missing; true once it runs."""
    from . import server

    data, _ = _record(root, campaign_id)
    if _running(data):
        return True
    if (data.get("installation_state") != "installed" or data.get("lifecycle_state") != "paused"
            or waits_for(root, campaign_id, edit_lock)):
        return False
    with edit_lock:
        data, source = _record(root, campaign_id)
        if not connection_state.routing_applied(data):
            server.sync_campaign_configuration(root, campaign_id, {"revision": sha256(source).hexdigest()})
        result = server.change_campaign_lifecycle(root, campaign_id, {"state": "resumed"})
    if result.get("missing_model"):
        raise WorkspaceError(412, "Choose a model for this campaign, then try again.", code="missing_model")
    return result["state"] == "resumed"


def _failed(root: Path, campaign_id: str, entry: dict, message: str, *, final: bool) -> None:
    tries = int(entry.get("tries") or 0) + 1
    _LOG.warning("Campaign %s did not start (try %d): %s", campaign_id, tries, message)
    if campaign_id in _read(root):  # the owner may have taken it back meanwhile
        _save(root, campaign_id, {**entry, "tries": tries, **({"error": message} if final or tries >= _TRIES else {})})


def sweep(root: Path, edit_lock, stop: Event) -> list[str]:
    """Start every campaign that is ready; returns the ones that run now."""
    started = []
    for campaign_id, entry in _read(root).items():
        if stop.is_set():
            break
        if entry.get("error"):
            continue
        try:
            if _start(root, campaign_id, edit_lock):
                _save(root, campaign_id, None)
                started.append(campaign_id)
        except WorkspaceError as error:
            if error.status == 404:
                _save(root, campaign_id, None)
            elif error.status != 409:  # someone is changing the campaign now: look again in the next round
                _failed(root, campaign_id, entry, str(error), final=error.code == "missing_model")
        except (OSError, ValueError):
            _LOG.debug("Campaign %s could not be read to start it.", campaign_id, exc_info=True)
            _failed(root, campaign_id, entry, _FAILED, final=False)
    return started


def _watched(root: Path) -> bool:
    """Whether the owner asked for a start a short while ago, so they may be looking at it now."""
    now = time.time()
    return any(not entry.get("error") and now - (entry.get("asked_at") or 0) < _WATCHED_SECONDS for entry in _read(root).values())


class CampaignStartWorker:
    def __init__(self, root: Path, *, edit_lock):
        self._stop = Event()
        self._install_after = 0.0
        self._thread = Thread(target=self._loop, args=(root, edit_lock), name="oma-campaign-starts", daemon=True)
        self._thread.start()

    def _install_planned(self, home: Path) -> bool:
        """Install the picked campaigns whose plan is done; true while the owner waits for one."""
        setups = onboarding.onboarding_progress(home)["setup"]
        if any(entry["state"] == "installing" for entry in setups) and time.monotonic() >= self._install_after:
            try:
                onboarding.install_planned(home)
            except WorkspaceError:
                self._install_after = time.monotonic() + _LATER_SECONDS
                raise
        return any(entry["state"] in ("planning", "installing") for entry in setups)

    def _loop(self, root: Path, edit_lock) -> None:
        while not self._stop.is_set():
            _LOOK.clear()
            busy = False
            try:
                busy = self._install_planned(root.parent)
            except (OSError, ValueError, WorkspaceError):
                _LOG.warning("Could not install the planned campaigns yet.")
            try:
                sweep(root, edit_lock, self._stop)
            except Exception:  # A round must never take Workspace down.
                _LOG.exception("Could not look at the campaigns that start by themselves")
            _LOOK.wait(_SECONDS if busy or _watched(root) else _LATER_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        _LOOK.set()
        self._thread.join()


def route(path: str):
    """The handler for a start-when-ready request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, match[1])) if match else None


def serve(handler, campaign_id: str) -> None:
    def call():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        return request(handler.server.root, campaign_id, handler.read_update(1024))

    try:
        reply_with(handler, call)
    except OSError:
        handler.reply(503, {"message": "Could not save the campaign’s start."})
