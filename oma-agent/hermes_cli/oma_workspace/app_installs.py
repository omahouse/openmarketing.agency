"""OMA installs an app a campaign needs when this host has none yet, and connects it to that campaign.

Only an app whose integration entry says ``"self_install": true`` (Listmonk), and only for an installed campaign
that lists it as a tool with no source saved. When the host has no copy of the app, Workspace asks the host app
manager to install it with no settings, waits until it runs, saves it as the campaign's source and syncs the roles,
so the agents get its tools without the owner. A copy the host has already may serve other campaigns, so the owner
picks it in Campaign → Tools: the host app manager refuses to install a second one, and Workspace connects only the
copy it installed for that campaign. What only the owner may enter, such as an SMTP password, they type in the app's
settings form; an agent shows that form in a card (an ``app_settings`` question).
"""

import json
import logging
import os
import time
from hashlib import sha256
from pathlib import Path
from threading import Event, Thread

from hermes_cli.oma_campaigns import connection_state
from hermes_cli.oma_campaigns.integrations import integration_catalog

from . import integration_bindings as bindings
from .errors import WorkspaceError

_LOG = logging.getLogger(__name__)
_SWEEP_SECONDS = 60
_POLL_SECONDS = 5
# Pulling the images of a new app can take a while on a slow line.
_INSTALL_SECONDS = 20 * 60
# After a failed install, wait before trying again, so a broken install never loops.
_RETRY_SECONDS = 30 * 60
STATE = "app-installs.json"


def self_install_apps() -> set[str]:
    return {key for key, row in integration_catalog().items() if isinstance(row, dict) and row.get("self_install") is True}


def wanted(root: Path) -> list[tuple[str, str]]:
    """Each (campaign, app) where an installed campaign lists an app OMA installs itself and has no source for it."""
    from hermes_cli.oma_campaigns.install import _campaigns_dir
    from hermes_cli.oma_campaigns.source import _member, read_mapping

    apps = self_install_apps()
    try:
        folders = sorted(_campaigns_dir(root.parent).iterdir())
    except FileNotFoundError:
        return []
    found = []
    for folder in folders:
        try:
            if folder.is_symlink() or not folder.is_dir() or folder.name.startswith("."):
                continue
            config = read_mapping(_member(folder, "config.yaml"))
            if (config.get("installation_state") != "installed"
                    or config.get("lifecycle_state", "resumed") not in ("resumed", "paused")):
                continue
            saved = connection_state.saved_bindings(config)
            found += [(folder.name, app) for app in connection_state.selected_ids(config) if app in apps and app not in saved]
        except (OSError, ValueError):
            continue
    return found


def _read_state(root: Path) -> dict:
    try:
        data = json.loads((root / STATE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _write_state(root: Path, state: dict) -> None:
    path = root / STATE
    temporary = path.with_name(f".{STATE}.{os.getpid()}")
    temporary.write_text(json.dumps(state, sort_keys=True), encoding="utf-8")
    os.chmod(temporary, 0o600)
    os.replace(temporary, path)


def _deployment(app_id: str) -> tuple[dict | None, dict | None]:
    """The app's inventory entry and its running deployment row, if any."""
    inventory = bindings.load_inventory()
    if not inventory["initialized"]:
        return None, None
    app = next((item for item in inventory["apps"] if item["app_id"] == app_id), None)
    return app, (bindings.deployment_row(inventory["instance_id"], app) if app else None)


def _install(app_id: str, stop: Event) -> bool:
    """Ask the host app manager to install the app, and wait until it ends; True once it succeeded."""
    operation = bindings.request_install(app_id)
    deadline = time.monotonic() + _INSTALL_SECONDS
    while not stop.wait(_POLL_SECONDS):
        status = bindings.install_status(operation["operation_id"])["status"]
        if status in ("succeeded", "failed"):
            return status == "succeeded"
        if time.monotonic() > deadline:
            return False
    return False


def connect(root: Path, campaign_id: str, row: dict, edit_lock) -> None:
    """Save the deployment as the campaign's source of the app, then sync it into the roles."""
    from . import server

    binding = {"source": "oma-managed", **{key: row[key] for key in ("instance_id", "app_id", "deployment_id")}}
    with server.editable_record(root, "campaigns", campaign_id) as (_, source, _):
        revision = sha256(source).hexdigest()
    revision = server.update_campaign_integration_connection(
        root, campaign_id, {"revision": revision, "integration_id": row["app_id"], "binding": binding}, edit_lock)["revision"]
    with server.editable_record(root, "campaigns", campaign_id) as (_, source, _):
        running = server.parse_record(source, campaign_id).get("lifecycle_state", "resumed") == "resumed"
    with edit_lock:
        server.sync_campaign_configuration(root, campaign_id, {"revision": revision, **({"live": True} if running else {})})


def sweep(root: Path, edit_lock, stop: Event) -> list[str]:
    """Install and connect each app a campaign waits for; returns the campaigns connected now."""
    connected = []
    for campaign_id, app_id in wanted(root):
        if stop.is_set():
            break
        state = _read_state(root)
        mine = state.get(app_id) if isinstance(state.get(app_id), dict) else {}
        try:
            app, row = _deployment(app_id)
            if app is None:
                continue
            if row is None:
                if app.get("installable") is not True or (
                        mine.get("failed_at") and time.time() - mine["failed_at"] < _RETRY_SECONDS):
                    continue
                state[app_id] = {"campaign": campaign_id, "at": int(time.time())}
                _write_state(root, state)
                _LOG.info("Installing %s for campaign %s", app_id, campaign_id)
                if not _install(app_id, stop):
                    if not stop.is_set():
                        state[app_id] = {**state[app_id], "failed_at": int(time.time())}
                        _write_state(root, state)
                        _LOG.warning("Installing %s for campaign %s failed; OMA tries again later.", app_id, campaign_id)
                    continue
                app, row = _deployment(app_id)
            elif mine.get("campaign") != campaign_id:
                continue  # Another copy: the owner chooses it in Campaign → Tools.
            if row is None or row["state"] != "running" or not row["url"]:
                continue  # Not up yet: the next sweep connects it.
            connect(root, campaign_id, row, edit_lock)
            connected.append(campaign_id)
            _LOG.info("Connected the new %s to campaign %s", app_id, campaign_id)
        except ConnectionError:
            # No host app manager here (or it is restarting): nothing to install with.
            _LOG.debug("No host app manager to install %s for campaign %s.", app_id, campaign_id)
        except (ValueError, OSError, KeyError, TypeError):
            _LOG.warning("Could not install or connect %s for campaign %s yet.", app_id, campaign_id)
        except WorkspaceError as error:
            _LOG.warning("Could not connect %s to campaign %s yet: %s", app_id, campaign_id, error)
    return connected


class AppInstallWorker:
    """Sweeps for campaigns that wait for an app OMA installs itself: at Workspace start, then every minute."""

    def __init__(self, root: Path, *, edit_lock):
        self._stop = Event()
        self._thread = Thread(target=self._loop, args=(root, edit_lock), name="oma-app-installs", daemon=True)
        self._thread.start()

    def _loop(self, root: Path, edit_lock) -> None:
        while not self._stop.is_set():
            try:
                sweep(root, edit_lock, self._stop)
            except Exception:  # A sweep must never take Workspace down.
                _LOG.exception("App install sweep failed")
            self._stop.wait(_SWEEP_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        self._thread.join()
