"""A campaign the owner set up step by step starts by itself once its tools, account and badge choice are there."""

from http.client import HTTPConnection
import json
from threading import Event, Lock, Thread

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import app_logins
from hermes_cli.oma_campaigns.lifecycle import set_lifecycle
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.sync import sync_campaign
from hermes_cli.oma_workspace import campaign_starts, onboarding, server
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer, project
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
KEY = "a" * 64


@pytest.fixture
def campaign(bundle, monkeypatch):
    """An installed, paused campaign that uses Slack, which Composio doesn't connect yet."""
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "integrations": ["slack"]})
    assert main(["install", "demo"]) == 0
    connected = {"slack": False}
    monkeypatch.setattr(server, "query_campaign_composio",
                        lambda _root, slugs, **_: (True, {slug: connected.get(slug, False) for slug in slugs}, None))

    def in_process(_root, command, _env, *, stdout=None, **_):
        """The sync and the start, which Workspace runs as commands of their own."""
        if command[2] == "hermes_cli.oma_campaigns.sync":
            sync_campaign(home, command[3])
        else:
            stdout.write(json.dumps(set_lifecycle(home, command[4], command[5])).encode())

    monkeypatch.setattr(server, "run_campaign_command", in_process)
    monkeypatch.setattr(server, "start_monitoring", lambda *_args: None)
    return home, path, connected


def shown(home, path) -> dict | None:
    return project("campaigns", path.read_bytes(), None, home=home).get("startWhenReady")


def sweep(home) -> list[str]:
    return campaign_starts.sweep(home / "oma", Lock(), Event())


def test_it_starts_when_the_last_tool_is_connected_and_never_again_after_a_stop(campaign):
    home, path, connected = campaign
    root = home / "oma"
    connected["slack"] = True
    assert sweep(home) == [] and read_mapping(path)["lifecycle_state"] == "paused", "nobody asked for it"
    connected["slack"] = False
    assert campaign_starts.request(root, "demo", {}) == {"id": "demo", "running": False, "startWhenReady": {"state": "waiting"}}
    assert campaign_starts.waits_for(root, "demo", Lock()) == ["Slack"]
    assert sweep(home) == [] and shown(home, path) == {"state": "waiting"}

    connected["slack"] = True
    assert sweep(home) == ["demo"]
    config = read_mapping(path)
    assert config["lifecycle_state"] == "resumed" and shown(home, path) is None
    assert config["integration_connections"]["composio"]["integrations"] == ["slack"], "linked, and synced into the roles"

    # The owner stops it: it stays stopped. Asking while it runs changes nothing.
    assert campaign_starts.request(root, "demo", {}) == {"id": "demo", "running": True}
    set_lifecycle(home, "demo", "paused")
    assert sweep(home) == [] and read_mapping(path)["lifecycle_state"] == "paused"


def test_it_waits_for_the_installation_the_test_account_and_the_badge_choice(campaign, monkeypatch):
    home, path, connected = campaign
    root = home / "oma"
    connected["slack"] = True
    campaign_starts.request(root, "demo", {})
    calls = []
    monkeypatch.setattr(server, "change_campaign_lifecycle", lambda *args: calls.append(args) or {"state": "resumed"})

    def save(**fields):
        atomic_config_write(path, {**read_mapping(path), **fields})

    save(play="directory-listings")
    assert campaign_starts.waits_for(root, "demo", Lock()) == ["the choice for directory badges"]
    save(badge_directories="skip")
    monkeypatch.setattr(app_logins, "status", lambda _home, _campaign: {"state": "missing"})
    assert campaign_starts.waits_for(root, "demo", Lock()) == ["a test account"]
    # An account that OMA hasn't tried yet is enough: the team tries it first.
    monkeypatch.setattr(app_logins, "status", lambda _home, _campaign: {"state": "pending"})
    save(installation_state="installing")
    assert sweep(home) == [] and calls == []
    save(installation_state="installed")
    assert sweep(home) == ["demo"] and len(calls) == 1


def test_a_start_that_keeps_failing_shows_why_and_waits_for_the_owner(campaign, monkeypatch):
    home, path, connected = campaign
    root = home / "oma"
    connected["slack"] = True
    campaign_starts.request(root, "demo", {})
    problem = WorkspaceError(503, "Could not confirm the campaign state. Reload it before retrying.")

    def fails(*_args):
        raise problem

    monkeypatch.setattr(server, "change_campaign_lifecycle", fails)
    problem.status = 409
    assert [sweep(home) for _ in range(5)] == [[]] * 5 and shown(home, path) == {"state": "waiting"}, "someone is editing it"
    problem.status = 503
    assert sweep(home) == sweep(home) == [] and shown(home, path) == {"state": "waiting"}
    assert sweep(home) == [] and shown(home, path) == {"state": "failed", "error": str(problem)}
    monkeypatch.setattr(server, "change_campaign_lifecycle", lambda *_args: {"state": "resumed"})
    assert sweep(home) == [], "it waits for the owner"
    campaign_starts.request(root, "demo", {})
    assert sweep(home) == ["demo"]

    # Only the owner can choose a model, so trying again by itself would not help.
    campaign_starts.request(root, "demo", {})
    monkeypatch.setattr(server, "change_campaign_lifecycle", lambda *_args: {"state": "paused", "missing_model": True})
    assert sweep(home) == [] and "Choose a model" in shown(home, path)["error"]


def test_the_console_asks_for_it_takes_it_back_and_a_deleted_campaign_is_forgotten(campaign):
    home, path, _ = campaign

    with WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", KEY) as workspace:
        thread = Thread(target=workspace.serve_forever)
        thread.start()
        try:
            def ask(body, campaign_id="demo"):
                conn = HTTPConnection(*workspace.server_address, timeout=10)
                try:
                    conn.request("POST", f"/workspace/campaigns/{campaign_id}/start-when-ready", json.dumps(body),
                                 {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
                    response = conn.getresponse()
                    return response.status, json.loads(response.read())
                finally:
                    conn.close()

            assert ask({}) == (200, {"id": "demo", "running": False, "startWhenReady": {"state": "waiting"}})
            assert ask({"enabled": False}) == (200, {"id": "demo", "running": False}) and shown(home, path) is None
            assert ask({"enabled": "yes"})[0] == 422 and ask({}, "ghost")[0] == 404
            assert ask({})[0] == 200
        finally:
            workspace.shutdown()
            thread.join()

    path.unlink()
    assert sweep(home) == [] and campaign_starts.describe(home / "oma", "demo") == {}


def test_the_worker_installs_a_planned_campaign_at_once(tmp_path, monkeypatch):
    states, installed = ["planning", "installing", "installed"], Event()
    monkeypatch.setattr(campaign_starts, "_SECONDS", 0.01)
    monkeypatch.setattr(onboarding, "onboarding_progress",
                        lambda _home: {"setup": [{"campaignId": "seo", "card": "campaign-1", "state": states[0]}]})

    def install(home):
        assert home == tmp_path and states[0] == "installing"
        states.pop(0)
        installed.set()

    monkeypatch.setattr(onboarding, "install_planned", install)
    (tmp_path / "oma").mkdir()
    worker = campaign_starts.CampaignStartWorker(tmp_path / "oma", edit_lock=Lock())
    try:
        assert not installed.wait(0.1), "its plan is not done yet"
        states.pop(0)
        assert installed.wait(5)
    finally:
        worker.stop()
