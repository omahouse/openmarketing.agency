"""A campaign picked from the onboarding plan: installed once its own plan is written, and started only by its owner."""

from http.client import HTTPConnection
import json
from threading import Event, Thread

from hermes_cli.oma_workspace import campaign_installs, onboarding, server
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer

KEY = "a" * 64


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
