"""OMA installs an app a campaign needs when the host has none, and connects only the copy it installed."""

import json
from threading import Event, Lock

import pytest

from hermes_cli.oma_workspace import app_installs


def _campaign(root, campaign_id, *, tools=("listmonk",), state="installed", lifecycle="resumed", connections=None):
    folder = root / "campaigns" / campaign_id
    folder.mkdir(parents=True)
    lines = [f"id: {campaign_id}", f"installation_state: {state}", f"lifecycle_state: {lifecycle}", "integrations:",
             *[f"  - {tool}" for tool in tools]]
    if connections:
        lines += ["integration_connections:", *[f"  {key}: {json.dumps(value)}" for key, value in connections.items()]]
    (folder / "config.yaml").write_text("\n".join(lines) + "\n")


@pytest.fixture
def root(tmp_path):
    root = tmp_path / "home" / "oma"
    root.mkdir(parents=True)
    return root


def test_only_installed_campaigns_that_list_a_self_install_app_without_a_source_wait_for_one(root):
    assert "listmonk" in app_installs.self_install_apps()
    assert "wordpress" not in app_installs.self_install_apps(), "the owner's own site is never installed for them"
    _campaign(root, "news")
    _campaign(root, "blog", tools=("wordpress", "listmonk"), lifecycle="paused")
    _campaign(root, "draft", state="installing")
    _campaign(root, "chosen", connections={"listmonk": {"source": "oma-managed", "instance_id": "i", "app_id": "listmonk",
                                                         "deployment_id": "d"}})
    assert app_installs.wanted(root) == [("blog", "listmonk"), ("news", "listmonk")]


RUNNING = {"instance_id": "inst", "app_id": "listmonk", "deployment_id": "dep", "state": "running",
           "url": "http://listmonk.localhost"}


@pytest.fixture
def host(monkeypatch):
    """A host app manager with no Listmonk until an install succeeds."""
    host = {"row": None, "installs": [], "outcome": "succeeded", "connected": []}

    def install(app_id):
        host["installs"].append(app_id)
        if host["outcome"] == "succeeded":
            host["row"] = RUNNING
        return {"operation_id": "a" * 32, "status": "queued"}

    monkeypatch.setattr(app_installs, "_POLL_SECONDS", 0)
    monkeypatch.setattr(app_installs, "_deployment", lambda app_id: ({"app_id": app_id, "installable": True}, host["row"]))
    monkeypatch.setattr(app_installs.bindings, "request_install", install)
    monkeypatch.setattr(app_installs.bindings, "install_status", lambda op: {"status": host["outcome"]})
    monkeypatch.setattr(app_installs, "connect", lambda root, campaign, row, lock: host["connected"].append((campaign, row)))
    return host


def test_a_missing_app_is_installed_once_for_the_first_campaign_and_connected_to_it_only(root, host):
    _campaign(root, "a-news")
    _campaign(root, "b-news")
    assert app_installs.sweep(root, Lock(), Event()) == ["a-news"]
    assert host["installs"] == ["listmonk"]
    assert host["connected"] == [("a-news", RUNNING)]
    saved = json.loads((root / app_installs.STATE).read_text())
    assert saved["listmonk"]["campaign"] == "a-news"
    assert (root / app_installs.STATE).stat().st_mode & 0o777 == 0o600


def test_a_copy_the_host_had_already_is_left_for_the_owner_to_choose(root, host):
    host["row"] = RUNNING
    _campaign(root, "news")
    assert app_installs.sweep(root, Lock(), Event()) == []
    assert host["installs"] == [] and host["connected"] == []


def test_a_failed_install_waits_before_trying_again_and_an_installed_copy_is_connected_on_a_later_sweep(root, host):
    _campaign(root, "news")
    host["outcome"] = "failed"
    assert app_installs.sweep(root, Lock(), Event()) == []
    assert app_installs.sweep(root, Lock(), Event()) == []
    assert host["installs"] == ["listmonk"], "no second try within the wait"
    # The copy OMA installed for this campaign comes up later: the next sweep connects it.
    host["row"] = RUNNING
    assert app_installs.sweep(root, Lock(), Event()) == ["news"]
    assert host["installs"] == ["listmonk"]


def test_an_app_that_is_not_running_yet_is_connected_once_it_runs(root, host):
    _campaign(root, "news")
    (root / app_installs.STATE).write_text(json.dumps({"listmonk": {"campaign": "news", "at": 1}}))
    host["row"] = {**RUNNING, "state": "starting"}
    assert app_installs.sweep(root, Lock(), Event()) == []
    host["row"] = RUNNING
    assert app_installs.sweep(root, Lock(), Event()) == ["news"]


@pytest.mark.parametrize("lifecycle, live", [("resumed", True), ("paused", False)])
def test_connecting_saves_the_new_copy_as_the_source_and_syncs_the_roles(root, monkeypatch, lifecycle, live):
    from hermes_cli.oma_workspace import server

    _campaign(root, "news", lifecycle=lifecycle)
    calls = []
    monkeypatch.setattr(server, "update_campaign_integration_connection",
                        lambda root_, campaign, request, lock: calls.append(("connect", campaign, request)) or {"revision": "r2"})
    monkeypatch.setattr(server, "sync_campaign_configuration",
                        lambda root_, campaign, request: calls.append(("sync", campaign, request)))
    app_installs.connect(root, "news", RUNNING, Lock())
    (_, _, connect), sync = calls
    assert connect["integration_id"] == "listmonk" and len(connect["revision"]) == 64
    assert connect["binding"] == {"source": "oma-managed", "instance_id": "inst", "app_id": "listmonk", "deployment_id": "dep"}
    assert sync == ("sync", "news", {"revision": "r2", **({"live": True} if live else {})})
