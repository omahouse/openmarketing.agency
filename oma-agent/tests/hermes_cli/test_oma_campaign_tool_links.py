"""Tools already connected in Composio reach a campaign made and started from chat, and no-sign-in toolkits count as connected."""

from threading import Lock

from hermes_yaml import safe_dump, safe_load

from hermes_cli.oma_campaigns import lifecycle, sync, tool_links
from hermes_cli.oma_workspace import server


def _campaign(tmp_path, integrations, **extra):
    home = tmp_path / "hermes"
    path = home / "oma" / "campaigns" / "test" / "config.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump({"id": "test", "name": "Test", "integrations": integrations, **extra}))
    return home, path


def test_no_sign_in_toolkit_is_connected_once_composio_is_set_up(tmp_path, monkeypatch):
    home, path = _campaign(tmp_path, ["hackernews", "slack"])
    monkeypatch.setattr(server, "composio_credentials",
                        lambda _root: ({"url": "https://backend.composio.dev/tool_router/x", "header": "x-api-key"}, "key"))
    monkeypatch.setattr(server.composio_status, "lookup", lambda _url, _headers, slugs, **_: (dict.fromkeys(slugs, False), None))

    result = server.campaign_tool_connections(home / "oma", "test", Lock())
    rows = {row["id"]: row for row in result["integrations"]}
    assert result["connections"] == {"hackernews": True, "slack": False}
    assert rows["hackernews"]["binding"] == {"source": "composio"}
    assert rows["hackernews"]["composio_status"] == "connected"
    assert rows["slack"]["binding"] is None
    assert safe_load(path.read_text())["integration_connections"] == {
        "composio": {"source": "composio", "integrations": ["hackernews"]}}

    # Without a working Composio check, nothing counts as connected.
    monkeypatch.setattr(server.composio_status, "lookup", lambda *_args, **_: ({}, "Composio is unreachable."))
    assert server.query_campaign_composio(home / "oma", ["hackernews"]) == (True, {}, "Composio is unreachable.")


def test_create_links_connected_tools_and_names_only_the_ones_left(tmp_path, monkeypatch):
    home, path = _campaign(tmp_path, ["reddit", "getanyapi", "stack-exchange"])
    asked = []

    def query(_root, slugs, *, fresh=False):
        asked.append(fresh)
        return True, {slug: slug == "reddit" for slug in slugs}, None

    monkeypatch.setattr(server, "query_campaign_composio", query)

    assert tool_links.link_connected_tools(home, "test") == {
        "connected": ["Reddit", "GetAnyAPI"], "not_connected": ["Stack exchange"]}
    assert asked[0] is True
    assert safe_load(path.read_text())["integration_connections"]["composio"]["integrations"] == ["getanyapi", "reddit"]


def test_resume_syncs_new_links_into_the_roles_of_a_stopped_campaign(tmp_path, monkeypatch):
    home, path = _campaign(tmp_path, ["reddit"], lifecycle_state="paused")
    state = {"lifecycle_state": "paused"}
    calls = []
    monkeypatch.setattr(tool_links, "installed", lambda _home, _id: [{"state": "installed", **state}])
    monkeypatch.setattr(server, "query_campaign_composio", lambda _root, slugs, **_: (True, dict.fromkeys(slugs, True), None))
    monkeypatch.setattr(sync, "sync_campaign", lambda _home, campaign_id: calls.append(("sync", campaign_id)))
    monkeypatch.setattr(lifecycle, "set_lifecycle", lambda _home, campaign_id, target: calls.append((target, campaign_id)) or {})

    tool_links.resume(home, "test")
    assert calls == [("sync", "test"), ("resumed", "test")]
    assert safe_load(path.read_text())["integration_connections"] == {
        "composio": {"source": "composio", "integrations": ["reddit"]}}

    # A running campaign is left to the Console, which stops it before a sync.
    calls.clear()
    state["lifecycle_state"] = "resumed"
    tool_links.resume(home, "test")
    assert calls == [("resumed", "test")]


def test_link_tools_brings_a_tool_connected_after_the_start_to_a_running_campaign(tmp_path, monkeypatch):
    home, path = _campaign(tmp_path, ["linkedin"], lifecycle_state="resumed")
    state = {"lifecycle_state": "resumed"}
    calls = []
    busy = [False]
    monkeypatch.setattr(tool_links, "installed", lambda _home, _id: [{"state": "installed", **state}])
    monkeypatch.setattr(tool_links, "_work_running", lambda _home, _id: busy[0])
    monkeypatch.setattr(server, "query_campaign_composio", lambda _root, slugs, **_: (True, dict.fromkeys(slugs, True), None))
    monkeypatch.setattr(sync, "sync_campaign", lambda _home, campaign_id: calls.append(("sync", campaign_id)))
    monkeypatch.setattr(lifecycle, "set_lifecycle",
                        lambda _home, campaign_id, target: calls.append((target, campaign_id)) or {"state": target})

    # A role is working: nothing is stopped, and the chat is told to try again.
    busy[0] = True
    result = tool_links.link(home, "test")
    assert result["connected"] == ["LinkedIn"] and result["applied"] is False and "working" in result["reason"]
    assert calls == []
    assert safe_load(path.read_text())["integration_connections"]["composio"]["integrations"] == ["linkedin"]

    # No role is working: stop, sync, start again.
    busy[0] = False
    assert tool_links.link(home, "test")["applied"] is True
    assert calls == [("paused", "test"), ("sync", "test"), ("resumed", "test")]

    # A stopped campaign is only synced.
    calls.clear()
    state["lifecycle_state"] = "paused"
    assert tool_links.link(home, "test")["applied"] is True
    assert calls == [("sync", "test")]
