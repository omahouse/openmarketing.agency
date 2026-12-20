"""The search property check reads, through the workspace's Composio router, which connected Search Console and Bing
Webmaster properties cover the brand's hosts, and says plainly when it could not check."""

import contextlib
from datetime import date
import json
from types import SimpleNamespace

import pytest

from hermes_cli.oma_campaigns import search_properties
from hermes_cli.oma_workspace.custom_mcp import COMPOSIO_CONNECTIONS

KEY = "sk-fixture-secret"
BING_CODES = ("BING-META-CODE-123", "DNS-TXT-CODE-456")
HOSTS = ["https://www.example.com/pricing", "docs.example.com", "blog.example.net", "help.example.org"]


@pytest.mark.parametrize("url, host, scope", [
    ("sc-domain:example.com", "example.com", "host"),
    ("sc-domain:example.com", "docs.example.com", "host"),
    ("sc-domain:example.com", "notexample.com", None),
    ("sc-domain:docs.example.com", "www.example.com", None),
    ("sc-domain:example.com", "example.com.au", None),
    ("https://www.example.com/", "www.example.com", "host"),
    ("https://www.example.com/", "example.com", None),
    ("https://www.example.com/blog/", "www.example.com", "part"),
    ("http://www.example.com/", "www.example.com", "part"),
])
def test_domain_property_covers_subdomains_and_url_prefix_covers_its_prefix(url, host, scope):
    assert search_properties.coverage(url, host) == scope


def _reply(body):
    return SimpleNamespace(is_error=False, structured_content=None, content=[SimpleNamespace(text=json.dumps(body))])


def _executed(slug, data=None, error=None):
    response = {"successful": error is None, "data": data or {}, **({"error": error} if error else {})}
    return _reply({"successful": True, "data": {"results": [{"tool_slug": slug, "index": 0, "response": response}]}})


def _router(monkeypatch, connections, answers):
    """A Composio router: the connection list, then each tool's answer by slug (a callable gets the arguments)."""
    calls = []

    class Session:
        async def call_tool(self, name, arguments):
            calls.append((name, arguments))
            if name == COMPOSIO_CONNECTIONS:
                return _reply({"successful": True, "data": {"results": connections}})
            tool = arguments["tools"][0]
            answer = answers[tool["tool_slug"]]
            return answer(tool) if callable(answer) else answer

    @contextlib.asynccontextmanager
    async def session(url, headers):
        assert headers == {"x-api-key": KEY}
        yield Session()

    monkeypatch.setattr(search_properties, "composio_credentials", lambda _root: (
        {"url": "https://router.example.test/mcp", "header": "x-api-key", "hasKey": True}, KEY))
    monkeypatch.setattr(search_properties, "_router_session", session)
    return calls


def _account(toolkit, account_id):
    return {"toolkit": toolkit, "accounts": [{"id": account_id, "status": "ACTIVE"}]}


def _saved(home):
    brand = home / "oma" / "brand" / "research" / "search"
    return (json.loads((brand / "properties.json").read_text()), json.loads((brand / "queries.json").read_text()))


def test_connected_properties_cover_hosts_and_their_queries_are_saved_without_secrets(tmp_path, monkeypatch):
    sites = [{"siteUrl": "sc-domain:example.com", "permissionLevel": "siteOwner"},
             {"siteUrl": "https://blog.example.net/", "permissionLevel": "siteFullUser"},
             {"siteUrl": "https://help.example.org/", "permissionLevel": "siteUnverifiedUser"},
             {"siteUrl": "sc-domain:client.example", "permissionLevel": "siteOwner"}]
    bing = [{"url": "https://www.example.com/", "is_verified": True,
             "authentication_code": BING_CODES[0], "dns_verification_code": BING_CODES[1]}]

    def gsc_rows(tool):
        rows = [{"keys": ["example pricing"], "clicks": 40, "impressions": 900, "ctr": 0.044, "position": 3.2}]
        return _executed(tool["tool_slug"], {"rows": rows})

    calls = _router(monkeypatch, {
        "google_search_console": _account("google_search_console", "gsc_main"),
        "bing_webmaster_tools": _account("bing_webmaster_tools", "bing_main"),
    }, {
        "GOOGLE_SEARCH_CONSOLE_LIST_SITES": _executed("GOOGLE_SEARCH_CONSOLE_LIST_SITES", {"siteEntry": sites}),
        "BING_WEBMASTER_TOOLS_LIST_SITES": _executed("BING_WEBMASTER_TOOLS_LIST_SITES", {"sites": bing}),
        "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY": gsc_rows,
        "BING_WEBMASTER_TOOLS_GET_SEARCH_PERFORMANCE": _executed(
            "BING_WEBMASTER_TOOLS_GET_SEARCH_PERFORMANCE",
            {"rows": [{"query": "example app", "clicks": 3, "impressions": 70, "avg_impression_position": 5.1}]}),
    })

    result = search_properties.check(tmp_path, HOSTS, today=date(2026, 12, 20))

    hosts = {row["host"]: row for row in result["hosts"]}
    assert result["composio"] == "checked"
    assert hosts["www.example.com"]["search_console"] == "verified"
    assert hosts["www.example.com"]["search_console_properties"] == ["sc-domain:example.com"]
    assert hosts["www.example.com"]["bing"] == "verified"
    assert hosts["docs.example.com"]["search_console"] == "verified" and hosts["docs.example.com"]["bing"] == "not_covered"
    assert hosts["blog.example.net"]["search_console_properties"] == ["https://blog.example.net/"]
    assert hosts["help.example.org"]["search_console"] == "not_covered"
    assert "not verified" in hosts["help.example.org"]["notes"][0]
    assert result["search_console"]["other_properties"] == ["sc-domain:client.example"]

    # Only read actions, each on the account that holds the property; the unverified one and other sites aren't read.
    assert calls[0] == (COMPOSIO_CONNECTIONS, {"toolkits": [{"name": "google_search_console", "action": "list"},
                                                            {"name": "bing_webmaster_tools", "action": "list"}]})
    tools = [arguments["tools"][0] for _name, arguments in calls[1:]]
    assert [(tool["tool_slug"], tool.get("account")) for tool in tools] == [
        ("GOOGLE_SEARCH_CONSOLE_LIST_SITES", "gsc_main"),
        ("GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY", "gsc_main"),
        ("GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY", "gsc_main"),
        ("BING_WEBMASTER_TOOLS_LIST_SITES", "bing_main"),
        ("BING_WEBMASTER_TOOLS_GET_SEARCH_PERFORMANCE", "bing_main"),
    ]
    assert [tool["arguments"]["site_url"] for tool in tools[1:3]] == ["sc-domain:example.com", "https://blog.example.net/"]
    assert tools[1]["arguments"]["start_date"] == "2026-09-19" and tools[1]["arguments"]["end_date"] == "2026-12-17"

    check, queries = _saved(tmp_path)
    assert check == result
    assert [(entry["property"], entry["rows"]) for entry in result["queries"]] == [
        ("sc-domain:example.com", 1), ("https://blog.example.net/", 1), ("https://www.example.com/", 1)]
    assert queries["properties"][0]["rows"] == [
        {"query": "example pricing", "clicks": 40, "impressions": 900, "ctr": 0.044, "position": 3.2}]
    assert queries["properties"][2]["rows"][0]["position"] == 5.1
    saved = json.dumps([result, check, queries])
    assert KEY not in saved and not any(code in saved for code in BING_CODES)


def test_a_connected_tool_that_does_not_answer_is_unknown_and_an_unconnected_one_is_not_connected(tmp_path, monkeypatch):
    _router(monkeypatch, {
        "google_search_console": _account("google_search_console", "gsc_main"),
        "bing_webmaster_tools": {"toolkit": "bing_webmaster_tools", "accounts": []},
    }, {"GOOGLE_SEARCH_CONSOLE_LIST_SITES": _executed("GOOGLE_SEARCH_CONSOLE_LIST_SITES", error="403 Forbidden")})

    result = search_properties.check(tmp_path, ["www.example.com"])

    assert result["hosts"] == [{"host": "www.example.com", "search_console": "unknown", "bing": "not_connected"}]
    assert "did not list its sites" in result["search_console"]["note"]


def test_missing_composio_is_could_not_check_never_not_connected(tmp_path, monkeypatch):
    monkeypatch.setattr(search_properties, "composio_credentials", lambda _root: (None, ""))

    result = search_properties.check(tmp_path, ["www.example.com", "docs.example.com"])

    assert result["composio"] == "not_configured" and "not set up" in result["note"]
    assert {(row["search_console"], row["bing"]) for row in result["hosts"]} == {("unknown", "unknown")}
    assert _saved(tmp_path)[0] == result


def test_unreachable_composio_is_could_not_check_and_keeps_the_key_out(tmp_path, monkeypatch):
    @contextlib.asynccontextmanager
    async def refused(url, headers):
        raise ConnectionError(f"refused {url} with {headers}")
        yield

    monkeypatch.setattr(search_properties, "composio_credentials", lambda _root: (
        {"url": "https://router.example.test/mcp", "header": "x-api-key", "hasKey": True}, KEY))
    monkeypatch.setattr(search_properties, "_router_session", refused)

    result = search_properties.check(tmp_path, ["www.example.com"])

    assert result["composio"] == "unreachable" and "did not answer" in result["note"]
    assert result["hosts"] == [{"host": "www.example.com", "search_console": "unknown", "bing": "unknown"}]
    assert KEY not in json.dumps(_saved(tmp_path))


@pytest.mark.parametrize("value", ["not a host", "localhost", "https://"])
def test_a_value_that_is_not_a_host_is_refused(value):
    with pytest.raises(ValueError, match="not a host name"):
        search_properties.parse_hosts([value])
