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


INSTANCE, DEPLOYMENT = "inst_0123456789ab", "55555555-5555-4555-8555-555555555555"
RUNNING = {"instance_id": INSTANCE, "app_id": "listmonk", "deployment_id": DEPLOYMENT, "state": "running",
           "url": "http://listmonk.localhost"}
TUNNELED = {**RUNNING, "url": "https://first.trycloudflare.com"}
BOUND = {"listmonk": {"source": "oma-managed", "instance_id": INSTANCE, "app_id": "listmonk", "deployment_id": DEPLOYMENT}}


@pytest.fixture
def host(monkeypatch):
    """A host app manager with no Listmonk until an install succeeds."""
    host = {"row": None, "installs": [], "outcome": "succeeded", "connected": []}

    def install(app_id):
        host["installs"].append(app_id)
        if host["outcome"] == "succeeded":
            host["row"] = RUNNING
        return {"operation_id": "a" * 32, "status": "queued"}

    def tunnel(app_id):
        host["row"] = TUNNELED
        return {"operation_id": "b" * 32, "status": "queued"}

    monkeypatch.setattr(app_installs, "_POLL_SECONDS", 0)
    monkeypatch.setattr(app_installs, "_deployment", lambda app_id: ({"app_id": app_id, "installable": True}, host["row"]))
    monkeypatch.setattr(app_installs.bindings, "request_install", install)
    monkeypatch.setattr(app_installs.bindings, "request_tunnel", tunnel)
    monkeypatch.setattr(app_installs.bindings, "install_status", lambda op: {"status": host["outcome"]})
    monkeypatch.setattr(app_installs, "connect", lambda root, campaign, row, lock: host["connected"].append((campaign, row)))
    return host


def test_a_missing_app_is_installed_once_for_the_first_campaign_and_connected_to_it_only(root, host):
    _campaign(root, "a-news")
    _campaign(root, "b-news")
    assert app_installs.sweep(root, Lock(), Event()) == ["a-news"]
    assert host["installs"] == ["listmonk"]
    assert host["connected"] == [("a-news", TUNNELED)], "the public address comes before the first connection"
    saved = json.loads((root / app_installs.STATE).read_text())
    assert saved["listmonk"]["campaign"] == "a-news"
    assert saved["listmonk"]["connected_url"] == saved["listmonk"]["address"] == TUNNELED["url"]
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


def test_an_app_whose_address_cannot_be_given_yet_is_still_connected(root, host, monkeypatch):
    _campaign(root, "news")

    def no_host(app_id):
        raise ConnectionError

    monkeypatch.setattr(app_installs.bindings, "request_tunnel", no_host)
    assert app_installs.sweep(root, Lock(), Event()) == ["news"]
    assert host["connected"] == [("news", RUNNING)]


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
    assert connect["binding"] == BOUND["listmonk"]
    assert sync == ("sync", "news", {"revision": "r2", **({"live": True} if live else {})})


@pytest.fixture
def addressing(root, monkeypatch):
    """A Listmonk OMA installed for a campaign and connected to it, and a host that may give it a Quick Tunnel."""
    _campaign(root, "news", connections=BOUND)
    app_installs._write_state(root, {"listmonk": {"campaign": "news", "at": 1, "connected_url": RUNNING["url"]}})
    host = {"row": {**RUNNING}, "tunnels": [], "outcome": "succeeded", "answers": True, "checks": 0, "lasting": False,
            "connected": []}

    def tunnel(app_id):
        host["tunnels"].append(app_id)
        if host["lasting"]:
            return None
        if host["outcome"] == "succeeded":
            host["row"] = {**host["row"], "url": f"https://new-{len(host['tunnels'])}.trycloudflare.com"}
        return {"operation_id": "b" * 32, "status": "queued"}

    def answers(url):
        host["checks"] += 1
        return host["answers"]

    monkeypatch.setattr(app_installs, "_POLL_SECONDS", 0)
    monkeypatch.setattr(app_installs, "_deployment", lambda app_id: ({"app_id": app_id}, host["row"]))
    monkeypatch.setattr(app_installs.bindings, "request_tunnel", tunnel)
    monkeypatch.setattr(app_installs.bindings, "install_status", lambda op: {"status": host["outcome"]})
    monkeypatch.setattr(app_installs, "_answers", answers)
    monkeypatch.setattr(app_installs, "connect", lambda root, campaign, row, lock: host["connected"].append((campaign, row["url"])))
    return host


def _saved(root):
    return json.loads((root / app_installs.STATE).read_text())["listmonk"]


def test_an_app_on_a_local_address_gets_a_quick_tunnel_and_a_lasting_address_is_kept_as_it_is(root, addressing):
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"]
    assert _saved(root)["address"] == "https://new-1.trycloudflare.com"
    assert _saved(root)["campaign"] == "news"
    # A name from oma tunnel setup replaces it: nothing more is asked of the host.
    addressing["row"] = {**addressing["row"], "url": "https://news.example.test"}
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"] and _saved(root)["address"] == "https://news.example.test"


def test_a_quick_tunnel_is_checked_every_ten_minutes_and_replaced_once_a_restart_ended_it(root, addressing, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(app_installs.time, "time", lambda: clock[0])
    monkeypatch.setattr(app_installs, "_STARTED", 0.0)
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"] and addressing["checks"] == 0
    clock[0] += 60
    app_installs.addresses(root, Lock(), Event())
    assert addressing["checks"] == 0, "a fresh tunnel is not checked on every sweep"
    clock[0] += app_installs._ADDRESS_CHECK_SECONDS
    app_installs.addresses(root, Lock(), Event())
    assert addressing["checks"] == 1 and addressing["tunnels"] == ["listmonk"]
    addressing["answers"] = False
    clock[0] += app_installs._ADDRESS_CHECK_SECONDS
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk", "listmonk"]
    assert _saved(root)["address"] == "https://new-2.trycloudflare.com"


def test_after_oma_restarts_the_tunnel_is_checked_at_once(root, addressing, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(app_installs.time, "time", lambda: clock[0])
    monkeypatch.setattr(app_installs, "_STARTED", 0.0)
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"]
    # Workspace starts again a minute later; the restart ended the tunnel.
    clock[0] += 60
    monkeypatch.setattr(app_installs, "_STARTED", clock[0])
    addressing["answers"] = False
    app_installs.addresses(root, Lock(), Event())
    assert addressing["checks"] == 1 and addressing["tunnels"] == ["listmonk", "listmonk"]


def test_a_failed_tunnel_waits_before_the_next_try_and_a_host_refusal_for_a_lasting_address_is_no_failure(root, addressing):
    addressing["outcome"] = "failed"
    app_installs.addresses(root, Lock(), Event())
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"]
    assert "tunnel_failed_at" in _saved(root)
    app_installs._write_state(root, {"listmonk": {"campaign": "news", "at": 1, "connected_url": RUNNING["url"]}})
    addressing["lasting"] = True
    app_installs.addresses(root, Lock(), Event())
    assert "tunnel_failed_at" not in _saved(root)


def test_each_new_address_connects_the_campaign_again_so_the_owner_never_reconnects(root, addressing, monkeypatch):
    clock = [1_000_000.0]
    monkeypatch.setattr(app_installs.time, "time", lambda: clock[0])
    monkeypatch.setattr(app_installs, "_STARTED", 0.0)
    app_installs.addresses(root, Lock(), Event())
    assert addressing["connected"] == [("news", "https://new-1.trycloudflare.com")]
    app_installs.addresses(root, Lock(), Event())
    assert len(addressing["connected"]) == 1, "the same address is not connected again"
    # A restart ended the tunnel: a new one, and the campaign is connected at it.
    addressing["answers"] = False
    clock[0] += app_installs._ADDRESS_CHECK_SECONDS
    app_installs.addresses(root, Lock(), Event())
    assert addressing["connected"][-1] == ("news", "https://new-2.trycloudflare.com")
    # A name from oma tunnel setup: connected once more, at the lasting address.
    addressing["row"] = {**addressing["row"], "url": "https://news.example.test"}
    app_installs.addresses(root, Lock(), Event())
    assert addressing["connected"][-1] == ("news", "https://news.example.test")
    assert _saved(root)["connected_url"] == "https://news.example.test"


def test_a_campaign_that_chose_another_source_is_not_connected_again(root, addressing):
    other = {"listmonk": {**BOUND["listmonk"], "deployment_id": "66666666-6666-4666-8666-666666666666"}}
    (root / "campaigns" / "news" / "config.yaml").unlink()
    (root / "campaigns" / "news").rmdir()
    _campaign(root, "news", connections=other)
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == ["listmonk"] and addressing["connected"] == []


def test_only_an_app_oma_installed_for_a_campaign_gets_an_address(root, addressing):
    app_installs._write_state(root, {"listmonk": {"at": 1}, "other": "not a record"})
    app_installs.addresses(root, Lock(), Event())
    app_installs._write_state(root, {"listmonk": {"campaign": "news", "at": 1, "failed_at": 2}})
    app_installs.addresses(root, Lock(), Event())
    addressing["row"] = {**addressing["row"], "state": "starting"}
    app_installs._write_state(root, {"listmonk": {"campaign": "news", "at": 1}})
    app_installs.addresses(root, Lock(), Event())
    assert addressing["tunnels"] == []


def test_the_tunnel_request_uses_the_provision_key_and_reads_a_lasting_address_refusal_as_none(monkeypatch):
    calls, replies = [], [{"operation_id": "c" * 32, "status": "queued"}, {"message": "This app has a lasting public address already."}, []]

    def bridge(method, route, key_env, **options):
        calls.append((method, route, key_env, options["provision"], options["accept"], options["body"]))
        return replies.pop(0)

    monkeypatch.setattr(app_installs.bindings, "_bridge_json", bridge)
    assert app_installs.bindings.request_tunnel("listmonk")["operation_id"] == "c" * 32
    assert app_installs.bindings.request_tunnel("listmonk") is None
    with pytest.raises(ValueError):
        app_installs.bindings.request_tunnel("listmonk")
    assert calls[0] == ("POST", "/apps/listmonk/tunnel", "OMA_APP_MANAGER_PROVISION_KEY_FILE", True, (202, 409), b"{}")


SHLINK = {"instance_id": INSTANCE, "app_id": "shlink", "deployment_id": "77777777-7777-4777-8777-777777777777",
          "state": "running", "url": "http://shlink.localhost"}
SHLINK_BOUND = {"shlink": {"source": "oma-managed", **{key: SHLINK[key] for key in ("instance_id", "app_id", "deployment_id")}}}


@pytest.fixture
def shlink_host(root, monkeypatch, tmp_path):
    """A Shlink the owner installed, its key saved at its local address, and two campaigns that use it."""
    from hermes_cli.oma_workspace import integration_bindings as bindings

    private = tmp_path / "connector-private"
    private.mkdir(mode=0o700)
    monkeypatch.setenv("OMA_CONNECTOR_PRIVATE_DIR", str(private))
    host = {"row": dict(SHLINK), "connected": []}

    def save_key(url):
        bindings.save_credentials(root.parent, SHLINK_BOUND["shlink"], url, bindings.ShlinkCredentials("k" * 64))

    def connect(root_, campaign, row, lock):
        host["connected"].append((campaign, row["url"]))
        save_key(row["url"])

    save_key(SHLINK["url"])
    _campaign(root, "posts", tools=("shlink",), connections=SHLINK_BOUND)
    _campaign(root, "videos", tools=("shlink",), connections=SHLINK_BOUND)
    monkeypatch.setattr(app_installs, "_deployment", lambda app_id: ({"app_id": app_id}, host["row"]))
    monkeypatch.setattr(app_installs, "connect", connect)
    return host


def test_every_campaign_follows_a_shlink_that_moved_to_its_own_domain_once(root, shlink_host):
    app_installs.follow_moves(root, Lock(), Event())
    assert shlink_host["connected"] == [], "an app that stayed where it was is not connected again"
    shlink_host["row"]["url"] = "https://go.example.test"
    app_installs.follow_moves(root, Lock(), Event())
    app_installs.follow_moves(root, Lock(), Event())
    assert shlink_host["connected"] == [("posts", "https://go.example.test"), ("videos", "https://go.example.test")]


def test_a_moved_shlink_connects_no_campaign_that_left_it_out_or_uses_another_copy(root, shlink_host):
    other = {"shlink": {**SHLINK_BOUND["shlink"], "deployment_id": "88888888-8888-4888-8888-888888888888"}}
    _campaign(root, "chose-another", tools=("shlink",), connections=other)
    _campaign(root, "added-only", tools=("shlink",))
    _campaign(root, "without", tools=("listmonk",))
    shlink_host["row"].update(url="https://go.example.test", state="starting")
    app_installs.follow_moves(root, Lock(), Event())
    assert shlink_host["connected"] == [], "it waits until the app runs again"
    shlink_host["row"]["state"] = "running"
    app_installs.follow_moves(root, Lock(), Event())
    assert {campaign for campaign, _ in shlink_host["connected"]} == {"posts", "videos"}


def test_an_umami_that_moved_is_connected_again_for_every_campaign_that_uses_it(root, monkeypatch, tmp_path):
    private = tmp_path / "private"
    private.mkdir(mode=0o700)
    monkeypatch.setenv("OMA_CONNECTOR_PRIVATE_DIR", str(private))
    row = {**RUNNING, "app_id": "umami", "url": "http://umami.localhost"}
    bound = {"umami": {**BOUND["listmonk"], "app_id": "umami"}}
    _campaign(root, "blog", tools=("umami",), connections=bound)
    _campaign(root, "social", tools=("umami",), connections=bound, lifecycle="paused")
    _campaign(root, "other", tools=("umami",), connections={"umami": {**bound["umami"], "deployment_id": INSTANCE}})
    current, connected = {"row": row}, []
    monkeypatch.setattr(app_installs, "_deployment", lambda app_id: ({"app_id": app_id}, current["row"]))
    monkeypatch.setattr(app_installs, "connect", lambda root, campaign, row, lock: connected.append((campaign, row["url"])))
    app_installs.follow_moves(root, Lock(), Event())
    assert connected == [], "an Umami nobody connected yet stays the owner's choice"

    app_installs.bindings.save_credentials(root.parent, row, row["url"], app_installs.bindings.UmamiCredentials("umami_" + "k" * 32))
    app_installs.follow_moves(root, Lock(), Event())
    assert connected == [], "the address did not move"
    current["row"] = {**row, "state": "stopped", "url": "https://stats.example.com"}
    app_installs.follow_moves(root, Lock(), Event())
    assert connected == []
    current["row"] = {**row, "url": "https://stats.example.com"}
    app_installs.follow_moves(root, Lock(), Event())
    assert connected == [("blog", "https://stats.example.com"), ("social", "https://stats.example.com")]
