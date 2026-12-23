"""OMA installs an app a campaign needs when this host has none yet, and connects it to that campaign.

Only an app whose integration entry says ``"self_install": true`` (Listmonk), and only for an installed campaign
that lists it as a tool with no source saved. When the host has no copy of the app, Workspace asks the host app
manager to install it with no settings, waits until it runs, saves it as the campaign's source and syncs the roles,
so the agents get its tools without the owner. A copy the host has already may serve other campaigns, so the owner
picks it in Campaign → Tools: the host app manager refuses to install a second one, and Workspace connects only the
copy it installed for that campaign. What only the owner may enter, such as an SMTP password, they type in the app's
settings form; an agent shows that form in a card (an ``app_settings`` question).

Readers open the app's pages (Listmonk's subscribe and unsubscribe links), so the app OMA installed also needs a
public address, and nobody asks the owner for it. With ``oma tunnel setup`` and a kept token, the host names and
publishes the app when it installs it. Otherwise Workspace asks the host for a temporary Cloudflare Quick Tunnel,
checks it every ten minutes and asks again when a restart has ended it; the host sets the app's own root URL.
The address comes before the first connection, so the roles start with it. The app's credential is tied to its
address, so each time the address moves Workspace connects the campaign again; nobody asks the owner to reconnect.
The same goes for a Shlink or an Umami the owner installed: each starts on a private address and gets its public one
later, often after a campaign connected it (``follow_moves``).
"""

import json
import logging
import os
import time
import urllib.error
import urllib.request
from hashlib import sha256
from pathlib import Path
from threading import Event, Thread
from urllib.parse import urlsplit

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
# A Quick Tunnel starts in seconds; it ends when cloudflared stops, so check that it still answers now and then.
_TUNNEL_SECONDS = 3 * 60
_ADDRESS_CHECK_SECONDS = 10 * 60
# A restart of OMA can end the tunnel too, so a check made before this Workspace started counts as none.
_STARTED = time.time()
STATE = "app-installs.json"
# Apps whose campaigns follow a move to another address, whoever installed them: the host issues their key itself, so
# connecting again needs nothing from the owner.
_FOLLOWS_ADDRESS = ("shlink", "umami")


def self_install_apps() -> set[str]:
    return {key for key, row in integration_catalog().items() if isinstance(row, dict) and row.get("self_install") is True}


def _installed(root: Path) -> list[tuple[str, set[str], dict]]:
    """Each installed campaign with the tools it lists and the source saved for each."""
    from hermes_cli.oma_campaigns.install import _campaigns_dir
    from hermes_cli.oma_campaigns.source import _member, read_mapping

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
            found.append((folder.name, connection_state.selected_ids(config), connection_state.saved_bindings(config)))
        except (OSError, ValueError):
            continue
    return found


def wanted(root: Path) -> list[tuple[str, str]]:
    """Each (campaign, app) where an installed campaign lists an app OMA installs itself and has no source for it."""
    apps = self_install_apps()
    return [(campaign_id, app) for campaign_id, selected, saved in _installed(root)
            for app in selected if app in apps and app not in saved]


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


def _temporary(url: str) -> bool:
    return (urlsplit(url).hostname or "").endswith(".trycloudflare.com")


def _lasting(url: str) -> bool:
    return urlsplit(url).scheme == "https" and not _temporary(url)


def _answers(url: str) -> bool:
    """True while the address still reaches the app: an ended Quick Tunnel no longer resolves or returns a 5xx."""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, method="GET"), timeout=10) as response:
            return response.status < 500
    except urllib.error.HTTPError as error:
        return error.code < 500
    except (urllib.error.URLError, OSError, ValueError):
        return False


def _tunnel(app_id: str, stop: Event) -> bool | None:
    """Ask the host for a Quick Tunnel and wait for it; None when the app has a lasting address after all."""
    operation = bindings.request_tunnel(app_id)
    if operation is None:
        return None
    deadline = time.monotonic() + _TUNNEL_SECONDS
    while not stop.wait(_POLL_SECONDS):
        status = bindings.install_status(operation["operation_id"])["status"]
        if status in ("succeeded", "failed"):
            return status == "succeeded"
        if time.monotonic() > deadline:
            return False
    return False


def ensure_address(root: Path, app_id: str, row: dict, stop: Event) -> str | None:
    """Keep a public address on an app OMA installed: a lasting one as it is, else a live Quick Tunnel."""
    url = row.get("url") or ""
    state = _read_state(root)
    mine = state.get(app_id) if isinstance(state.get(app_id), dict) else {}
    now = int(time.time())
    if _lasting(url):
        if mine.get("address") != url:
            state[app_id] = {**mine, "address": url}
            _write_state(root, state)
        return url
    checked = mine.get("address_checked", 0)
    recent = checked >= _STARTED and now - checked < _ADDRESS_CHECK_SECONDS
    if _temporary(url) and (recent or _answers(url)):
        if mine.get("address") != url or not recent:
            state[app_id] = {**mine, "address": url, "address_checked": now}
            _write_state(root, state)
        return url
    if mine.get("tunnel_failed_at") and now - mine["tunnel_failed_at"] < _RETRY_SECONDS:
        return None
    _LOG.info("Giving %s a temporary public address", app_id)
    started = _tunnel(app_id, stop)
    if stop.is_set():
        return None
    if started is False:
        state = _read_state(root)
        state[app_id] = {**(state.get(app_id) or {}), "tunnel_failed_at": int(time.time())}
        _write_state(root, state)
        _LOG.warning("Could not give %s a temporary public address; OMA tries again later.", app_id)
        return None
    _, fresh = _deployment(app_id)
    url = (fresh or {}).get("url") or ""
    state = _read_state(root)
    entry = {key: value for key, value in (state.get(app_id) or {}).items() if key != "tunnel_failed_at"}
    state[app_id] = {**entry, "address": url, "address_checked": int(time.time())}
    _write_state(root, state)
    return url or None


def addresses(root: Path, edit_lock, stop: Event) -> None:
    """Keep the address of each running app OMA installed for a campaign. The app's credential is tied to its
    address, so when the address moves (a new tunnel after a restart, a name from oma tunnel setup), OMA connects
    the campaign again and its roles keep working: the owner is never asked to reconnect it."""
    for app_id, mine in _read_state(root).items():
        if stop.is_set() or not isinstance(mine, dict) or not mine.get("campaign") or mine.get("failed_at"):
            continue
        try:
            _, row = _deployment(app_id)
            if row is None or row["state"] != "running":
                continue
            ensure_address(root, app_id, row, stop)
            _, row = _deployment(app_id)
            if (stop.is_set() or row is None or row["state"] != "running" or not row["url"]
                    or row["url"] == mine.get("connected_url") or not _bound(root, mine["campaign"], row)):
                continue
            connect(root, mine["campaign"], row, edit_lock)
            _connected_at(root, app_id, row["url"])
            _LOG.info("Connected %s to campaign %s again at its new address", app_id, mine["campaign"])
        except ConnectionError:
            _LOG.debug("No host app manager to give %s an address.", app_id)
        except (ValueError, OSError, KeyError, TypeError):
            _LOG.warning("Could not check the public address of %s yet.", app_id)
        except WorkspaceError as error:
            _LOG.warning("Could not connect %s to campaign %s again yet: %s", app_id, mine["campaign"], error)


def _moved(root: Path, row: dict) -> bool:
    """Whether the saved key of this deployment belongs to an earlier address of it."""
    try:
        bindings._read_credential_for_app(root.parent, row, row["url"])
    except bindings._MovedCredential:
        return True
    except ConnectionError:
        return False  # An unreadable key is the owner's to connect again.
    return False


def follow_moves(root: Path, edit_lock, stop: Event) -> None:
    """Connect the campaigns of an app that moved to another address again, so their roles keep its tools."""
    for app_id in _FOLLOWS_ADDRESS:
        users = [(campaign_id, saved[app_id]) for campaign_id, selected, saved in _installed(root)
                 if app_id in selected and isinstance(saved.get(app_id), dict)]
        if stop.is_set() or not users:
            continue
        try:
            _, row = _deployment(app_id)
            if row is None or row["state"] != "running" or not row["url"] or not _moved(root, row):
                continue
        except (ConnectionError, ValueError, OSError, KeyError, TypeError):
            continue
        # The campaigns share the deployment's key: the first connects it, and each one syncs its own roles.
        for campaign_id, binding in users:
            if stop.is_set() or any(binding.get(key) != row[key] for key in ("instance_id", "app_id", "deployment_id")):
                continue
            try:
                connect(root, campaign_id, row, edit_lock)
                _LOG.info("Connected %s to campaign %s again at its new address", app_id, campaign_id)
            except (WorkspaceError, ConnectionError, ValueError, OSError, KeyError, TypeError) as error:
                _LOG.warning("Could not connect %s to campaign %s again yet: %s", app_id, campaign_id, error)


def _bound(root: Path, campaign_id: str, row: dict) -> bool:
    """Whether the campaign still uses this very deployment: the owner may have chosen another source since."""
    from hermes_cli.oma_campaigns.install import _campaigns_dir
    from hermes_cli.oma_campaigns.source import _member, read_mapping

    from . import server

    if not server.valid_id(campaign_id):
        return False
    try:
        config = read_mapping(_member(_campaigns_dir(root.parent) / campaign_id, "config.yaml"))
        binding = connection_state.saved_bindings(config).get(row["app_id"])
    except (OSError, ValueError):
        return False
    return (isinstance(binding, dict) and binding.get("source") == "oma-managed"
            and all(binding.get(key) == row[key] for key in ("instance_id", "app_id", "deployment_id")))


def _connected_at(root: Path, app_id: str, url: str) -> None:
    state = _read_state(root)
    state[app_id] = {**(state.get(app_id) if isinstance(state.get(app_id), dict) else {}), "connected_url": url}
    _write_state(root, state)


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
            # The address first, so the roles start with the one readers open.
            try:
                ensure_address(root, app_id, row, stop)
                _, row = _deployment(app_id)
            except (ConnectionError, ValueError, OSError, KeyError, TypeError):
                _LOG.warning("Could not give %s a public address yet; connecting it first.", app_id)
            if stop.is_set() or row is None or row["state"] != "running" or not row["url"]:
                continue
            connect(root, campaign_id, row, edit_lock)
            _connected_at(root, app_id, row["url"])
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
                addresses(root, edit_lock, self._stop)
                follow_moves(root, edit_lock, self._stop)
            except Exception:  # A sweep must never take Workspace down.
                _LOG.exception("App install sweep failed")
            self._stop.wait(_SWEEP_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        self._thread.join()
