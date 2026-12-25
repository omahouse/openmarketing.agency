"""Tools already connected in Composio reach a campaign made and started from chat, and no-sign-in toolkits count as connected."""

from threading import Lock

import pytest
from hermes_yaml import safe_dump, safe_load

from hermes_cli.oma_campaigns import lifecycle, sync, tool_links
from hermes_cli.oma_workspace import host_keys, server
from hermes_cli.oma_workspace.custom_mcp import CHECK_KEY, MCPCheckError
from hermes_cli.oma_workspace.errors import WorkspaceError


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


def _router(monkeypatch, signed_in, *, key="key"):
    monkeypatch.setattr(server, "composio_credentials", lambda _root: (
        ({"url": "https://backend.composio.dev/tool_router/x", "header": "x-api-key"}, key) if key else (None, "")))
    monkeypatch.setattr(server.composio_status, "lookup",
                        lambda _url, _headers, slugs, **_: ({slug: slug in signed_in for slug in slugs}, None))


def _refused(root, tool, request=None):
    with pytest.raises(WorkspaceError) as refused:
        server.campaign_tool_sign_in(root, "test", request or {"integration_id": tool})
    return refused.value.status, refused.value.code


def test_a_sign_in_link_comes_from_omas_own_composio_key_and_only_for_a_tool_not_signed_in(tmp_path, monkeypatch):
    home, _ = _campaign(tmp_path, ["gmail", "slack", "1password", "ghost"])
    root = home / "oma"
    _router(monkeypatch, {"slack"})
    asked = []
    monkeypatch.setattr(server, "toolkit_sign_in_link",
                        lambda url, headers, slug: asked.append((url, headers, slug)) or "https://connect.composio.dev/link/lk_fixture")

    assert server.campaign_tool_sign_in(root, "test", {"integration_id": "gmail"}) == {
        "url": "https://connect.composio.dev/link/lk_fixture"}
    assert asked == [("https://backend.composio.dev/tool_router/x", {"x-api-key": "key"}, "gmail")]
    # Slack is signed in: another link would add a second account, and the campaign would keep using the first.
    assert _refused(root, "slack") == (409, "signed_in")
    # Own credentials, not a Composio tool, not in this campaign, or not a tool at all: no link.
    assert _refused(root, "1password") == (409, None)
    assert _refused(root, "ghost") == (409, None)
    assert _refused(root, "notion") == (404, None)
    assert _refused(root, "gmail", {"integration_id": "gmail", "url": "https://example.test"}) == (422, None)
    assert len(asked) == 1

    # Without OMA's Composio key there is no account to sign in to; a failed request says so without Composio's words.
    _router(monkeypatch, set(), key="")
    assert _refused(root, "gmail") == (409, None)
    _router(monkeypatch, set())

    def fail(*_):
        raise MCPCheckError("Couldn’t get a sign-in link from Composio.")

    monkeypatch.setattr(server, "toolkit_sign_in_link", fail)
    assert _refused(root, "gmail") == (502, None)


def test_on_a_hosts_composio_no_refusal_sends_the_owner_to_composio_or_a_key(tmp_path, monkeypatch):
    home, _ = _campaign(tmp_path, ["gmail", "1password"])
    root = home / "oma"

    def words(tool):
        with pytest.raises(WorkspaceError) as refused:
            server.campaign_tool_sign_in(root, "test", {"integration_id": tool})
        return str(refused.value)

    def fail(*_):
        raise MCPCheckError("Couldn’t get a sign-in link from Composio." + CHECK_KEY)

    monkeypatch.setattr(server, "toolkit_sign_in_link", fail)
    _router(monkeypatch, set())
    assert words("gmail").endswith("Check the Composio MCP URL and API key in Settings.")
    assert words("1password").endswith("Add your own credentials in Composio.")

    host_keys.record(root)
    assert words("gmail") == "Couldn’t get a sign-in link from Composio. Try again in a moment."
    assert words("1password") == "1password can’t be connected here yet."
    monkeypatch.setattr(server.composio_status, "lookup", lambda *_, **__: ({}, "Couldn’t check Composio connections." + CHECK_KEY))
    assert server.query_campaign_composio(root, ["gmail"])[2] == "Couldn’t check Composio connections. Try again in a moment."
    _router(monkeypatch, set(), key="")
    assert words("gmail") == "Gmail can’t be connected yet: your hosting service hasn’t turned on app sign-ins."


def test_the_console_asks_for_a_sign_in_link_with_a_json_post(tmp_path, monkeypatch):
    import json
    from threading import Thread
    from urllib.error import HTTPError
    from urllib.request import Request, urlopen

    home, _ = _campaign(tmp_path, ["gmail"])
    _router(monkeypatch, set())
    monkeypatch.setattr(server, "toolkit_sign_in_link", lambda *_: "https://connect.composio.dev/link/lk_fixture")
    token = "c" * 64
    with server.WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", token) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{http.server_port}/workspace/campaigns/test/tool-sign-in"
        headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
        try:
            with urlopen(Request(url, headers=headers, data=b'{"integration_id":"gmail"}'), timeout=5) as response:
                assert json.load(response) == {"url": "https://connect.composio.dev/link/lk_fixture"}
            with pytest.raises(HTTPError) as plain:
                urlopen(Request(url, headers={**headers, "Content-Type": "text/plain"}, data=b'{"integration_id":"gmail"}'),
                        timeout=5)
            assert plain.value.code == 415
        finally:
            http.shutdown()
