"""A campaign picked from the onboarding plan: installed once its own plan is written, and started only by its owner.

Until that plan is there, the apps its play always uses can already be connected.
"""

from http.client import HTTPConnection
import json
from subprocess import TimeoutExpired
from threading import Event, Lock, Thread

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns.kickoff import play_tools
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import campaign_installs, onboarding, process, server
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
KEY = "a" * 64


@pytest.fixture
def picked(bundle, monkeypatch):
    """A campaign whose play posts to Product Hunt and YouTube, picked, with its own plan still being written."""
    home, source, main = bundle
    atomic_config_write(home / "oma/plays/launch/play.yaml", {"requires": [
        {"channel": "product_hunt", "mode": "write"}, {"channel": "product_hunt", "mode": "read"},
        {"channel": "youtube", "mode": "write"}, {"channel": "blog", "mode": "write"}, {"channel": "x", "mode": "write"},
        {"channel": "github", "mode": "write", "optional": True}]})
    path = source / "campaigns/demo/config.yaml"
    config = {key: value for key, value in read_mapping(path).items() if not key.startswith("integration")}
    atomic_config_write(path, {**config, "model": "provider/test-model", "play": "launch"})
    setup, connected = {"state": "planning"}, {}
    monkeypatch.setattr(onboarding, "setup_states", lambda _home: {"demo": setup["state"]} if setup["state"] else {})
    monkeypatch.setattr(server, "query_campaign_composio",
                        lambda _root, slugs, **_: (True, {slug: connected.get(slug, False) for slug in slugs}, None))
    monkeypatch.setattr(server, "composio_credentials", lambda _root: ({"url": "https://composio.test", "header": "x-api-key"}, "key"))
    monkeypatch.setattr(server, "composio_accounts", lambda _root, _slugs: {})
    return home, path, setup, connected, main


def test_the_apps_its_play_always_uses_can_be_connected_before_its_plan_names_them(picked, monkeypatch):
    home, path, setup, connected, main = picked
    root = home / "oma"
    before = path.read_bytes()
    links = []
    monkeypatch.setattr(server, "toolkit_sign_in_link", lambda _url, _headers, slug: links.append(slug) or f"https://composio.test/{slug}")

    def tools(**options):
        return server.campaign_tool_connections(root, "demo", Lock(), **options)

    early = tools()
    assert early["early"] is True
    assert [row["id"] for row in early["integrations"]] == ["product-hunt-mcp", "youtube"], \
        "not the blog or X, which need the brand's own choice or app, nor what only some campaigns use"
    assert server.campaign_tool_sign_in(root, "demo", {"integration_id": "youtube"}) == {"url": "https://composio.test/youtube"}
    with pytest.raises(WorkspaceError, match="isn’t part of the campaign"):
        server.campaign_tool_sign_in(root, "demo", {"integration_id": "github"})

    connected["youtube"] = True
    assert tools(fresh=True)["connections"] == {"product_hunt_mcp": False, "youtube": True}
    with pytest.raises(WorkspaceError, match="already signed in"):
        server.campaign_tool_sign_in(root, "demo", {"integration_id": "youtube"})
    setup["state"] = "installing"
    assert tools()["early"] is True and path.read_bytes() == before, "the draft its plan is about to replace stays as it is"

    # Its own plan names its tools now, and the account that is already signed in is linked by itself.
    setup["state"] = "installed"
    atomic_config_write(path, {**read_mapping(path), "integrations": ["youtube", "github"]})
    assert main(["install", "demo"]) == 0
    result = tools()
    assert "early" not in result and [row["id"] for row in result["integrations"]] == ["youtube", "github"]
    assert read_mapping(path)["integration_connections"]["composio"]["integrations"] == ["youtube"]
    assert read_mapping(path)["lifecycle_state"] == "paused", "everything connected or not, only the owner starts it"


def test_a_campaign_without_a_play_or_outside_the_plan_offers_nothing_early(picked):
    home, path, setup, _, _ = picked
    config = read_mapping(path)
    assert play_tools(home, {**config, "play": "gone"}) == []
    setup["state"] = None
    result = server.campaign_tool_connections(home / "oma", "demo", Lock())
    assert "early" not in result and result["integrations"] == []


def test_the_worker_installs_a_planned_campaign_at_once(tmp_path, monkeypatch):
    states, installed = ["planning", "installing", "installed"], Event()
    monkeypatch.setattr(campaign_installs, "_SECONDS", 0.01)
    monkeypatch.setattr(onboarding, "onboarding_progress",
                        lambda _home: {"setup": [{"campaignId": "seo", "card": "campaign-1", "state": states[0]}]})

    def install(home):
        assert home == tmp_path and states[0] == "installing"
        states.pop(0)
        installed.set()

    monkeypatch.setattr(onboarding, "install_planned", install)
    worker = campaign_installs.CampaignInstallWorker(tmp_path)
    try:
        assert not installed.wait(0.1), "its plan is not done yet"
        states.pop(0)
        assert installed.wait(5)
    finally:
        worker.stop()


def test_trying_again_ends_the_wait_after_an_installation_that_failed(tmp_path, monkeypatch):
    tried = Event()
    monkeypatch.setattr(campaign_installs, "_SECONDS", 0.01)
    monkeypatch.setattr(onboarding, "onboarding_progress",
                        lambda _home: {"setup": [{"campaignId": "seo", "card": "campaign-1", "state": "installing"}]})

    def install(_home):
        tried.set()
        raise WorkspaceError(502, "Cut off.")

    monkeypatch.setattr(onboarding, "install_planned", install)
    worker = campaign_installs.CampaignInstallWorker(tmp_path)
    try:
        assert tried.wait(5)
        tried.clear()
        campaign_installs.look_again()
        assert not tried.wait(0.1), "looking at the campaign's tools is not asking for another try"
        campaign_installs.look_again(picked=True)
        assert tried.wait(5)
    finally:
        worker.stop()


def test_an_installation_gets_more_time_than_a_request(tmp_path, monkeypatch):
    """After a minute it was cut off halfway, though its agents' browser alone may take four."""
    script = tmp_path / "skills/oma/oma-onboarding/scripts/board.py"
    script.parent.mkdir(parents=True)
    script.touch()
    limits = []
    monkeypatch.setattr(onboarding, "run_campaign_command", lambda *_args, timeout: limits.append(timeout))
    monkeypatch.setattr(onboarding, "onboarding_progress", lambda _home: {})
    onboarding.install_planned(tmp_path)
    assert limits == [onboarding.INSTALL_SECONDS] and onboarding.INSTALL_SECONDS >= 15 * 60

    process.run_campaign_command(tmp_path, ["sleep", "0.1"], {}, timeout=30)
    with pytest.raises(TimeoutExpired):
        process.run_campaign_command(tmp_path, ["sleep", "30"], {}, timeout=0.1)


def test_the_console_reads_what_oma_thinks(tmp_path, monkeypatch):
    asked = []
    monkeypatch.setattr(server, "onboarding_thinking", lambda _home, cid, cursor: asked.append((cid, cursor)) or {"steps": []})
    (tmp_path / "oma").mkdir()
    with WorkspaceHTTPServer(("127.0.0.1", 0), tmp_path / "oma", KEY) as workspace:
        thread = Thread(target=workspace.serve_forever)
        thread.start()
        try:
            for path, status in (("seo", 200), ("seo?after=3:9", 200), ("seo?after=3", 404), ("seo/x", 404)):
                conn = HTTPConnection(*workspace.server_address, timeout=10)
                conn.request("GET", f"/workspace/onboarding/thinking/{path}", headers={"Authorization": f"Bearer {KEY}"})
                assert conn.getresponse().status == status, path
                conn.close()
        finally:
            workspace.shutdown()
            thread.join()
    assert asked == [("seo", ""), ("seo", "3:9")]


def test_picking_a_campaign_wakes_the_worker(tmp_path, monkeypatch):
    """The suggested campaign's plan is often written before anyone picks it, so its installation starts with the pick."""
    setups, installed, looked = [], Event(), Event()
    monkeypatch.setattr(onboarding, "onboarding_progress", lambda _home: looked.set() or {"setup": list(setups)})
    monkeypatch.setattr(onboarding, "install_planned", lambda _home: installed.set())
    monkeypatch.setattr(server, "setup_campaign", lambda _home, cid: setups.append(
        {"campaignId": cid, "card": "campaign-1", "state": "installing"}) or {"setup": setups})
    (tmp_path / "oma").mkdir()
    worker = campaign_installs.CampaignInstallWorker(tmp_path)
    try:
        assert looked.wait(5) and not installed.wait(0.1), "nothing to install, so the next round is minutes away"
        with WorkspaceHTTPServer(("127.0.0.1", 0), tmp_path / "oma", KEY) as workspace:
            thread = Thread(target=workspace.serve_forever)
            thread.start()
            conn = HTTPConnection(*workspace.server_address, timeout=10)
            try:
                conn.request("POST", "/workspace/onboarding/setup", json.dumps({"campaignId": "seo"}),
                             {"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
                assert conn.getresponse().status == 200
            finally:
                conn.close()
                workspace.shutdown()
                thread.join()
        assert installed.wait(5)
    finally:
        worker.stop()
