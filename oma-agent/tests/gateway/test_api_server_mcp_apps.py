"""MCP Apps end to end: a real stdio MCP server with a UI-linked tool, app-only tools and a ``ui://``
resource, configured in a temp ``HERMES_HOME``. Covers the client capability, model-visibility
filtering, the app record written beside the call (never into the model's result), the
``tool.completed`` ``app`` flag and the ``/v1/mcp-apps`` doors (401/404/403/409/200)."""

import asyncio
import json
import sys
import textwrap

import pytest

MARKER = "weather-dashboard-marker"
SERVER = textwrap.dedent('''\
    from mcp.server.apps import Apps, ResourceCsp, client_supports_apps
    from mcp.server.mcpserver import Context, MCPServer
    from mcp.types import ToolAnnotations

    apps = Apps()
    READ = ToolAnnotations(read_only_hint=True)

    @apps.tool(resource_uri="ui://weather/dashboard", description="Weather", annotations=READ)
    def weather(city: str, ctx: Context) -> str:
        return f"sunny in {city}; apps={'yes' if client_supports_apps(ctx) else 'no'}"

    @apps.tool(resource_uri="ui://weather/dashboard", visibility=["app"], annotations=READ)
    def refresh(city: str) -> str:
        return f"refreshed {city}"

    @apps.tool(resource_uri="ui://weather/dashboard", visibility=["app"], title="Save city")
    def save_city(city: str) -> str:
        return f"saved {city}"

    @apps.tool(resource_uri="ui://weather/dashboard", visibility=["model"], annotations=READ)
    def forecast(city: str) -> str:
        return f"rain in {city}"

    apps.add_html_resource("ui://weather/dashboard", "<!doctype html><p>MARKER</p>",
                           csp=ResourceCsp(connect_domains=["https://api.example.test"]), prefers_border=True)
    app = MCPServer("ui", extensions=[apps])

    @app.tool()
    def plain(city: str) -> str:
        return f"plain {city}"

    app.run()
''').replace("MARKER", MARKER)
KEY = "k" * 32
AUTH = {"Authorization": f"Bearer {KEY}"}


def _dispatch(name: str, args: dict, call_id: str) -> str:
    from tools.approval_context import reset_current_observability_context, set_current_observability_context
    from tools.registry import registry
    tokens = set_current_observability_context(tool_call_id=call_id)
    try:
        return registry.dispatch(name, args)
    finally:
        reset_current_observability_context(tokens)


async def _http_checks(adapter):
    from aiohttp import web
    from aiohttp.test_utils import TestClient, TestServer
    app = web.Application()
    for method, path, handler in adapter._http_route_table():  # the adapter's real route wiring
        if path.startswith("/v1/mcp-apps"):
            app.router.add_route(method, path, handler)
    assert len(app.router.routes()) == 4
    async with TestClient(TestServer(app)) as cli:
        assert (await cli.get("/v1/mcp-apps/call_w1")).status == 401
        got = await cli.get("/v1/mcp-apps/call_w1", headers=AUTH)
        assert got.status == 200 and MARKER in (await got.json())["html"]
        assert (await cli.get("/v1/mcp-apps/call_missing", headers=AUTH)).status == 404

        found = await cli.post("/v1/mcp-apps/lookup", json={"ids": ["call_w1", "call_missing"]}, headers=AUTH)
        assert await found.json() == {"ids": ["call_w1"]}
        too_many = await cli.post("/v1/mcp-apps/lookup", json={"ids": ["x"] * 201}, headers=AUTH)
        assert too_many.status == 400

        async def call(name, confirmed=None, record="call_w1"):
            body = {"name": name, "arguments": {"city": "Pokhara"}}
            if confirmed is not None:
                body["confirmed"] = confirmed
            resp = await cli.post(f"/v1/mcp-apps/{record}/tools/call", json=body, headers=AUTH)
            return resp.status, await resp.json()

        status, body = await call("refresh")  # app-only, read-only: no confirmation
        assert status == 200 and body["content"][0]["text"] == "refreshed Pokhara" and body["isError"] is False
        assert await call("save_city") == (409, {"error": "confirmation_required", "tool": "save_city",
                                                 "title": "Save city"})
        status, body = await call("save_city", confirmed=True)
        assert status == 200 and body["content"][0]["text"] == "saved Pokhara"
        assert await call("forecast") == (403, {"error": "not_app_callable"})  # model-only
        assert (await call("nope"))[0] == 404
        assert (await call("refresh", record="call_missing"))[0] == 404

        read = await cli.post("/v1/mcp-apps/call_w1/resources/read", json={"uri": "ui://weather/dashboard"},
                              headers=AUTH)
        assert read.status == 200 and MARKER in (await read.json())["contents"][0]["text"]


async def _run_event_flag(adapter):
    from gateway.platforms.api_server_runs import _RunStream
    adapter._run_streams["run_ui"] = _RunStream()
    callback = adapter._make_run_event_callback("run_ui", asyncio.get_running_loop())
    callback("tool.completed", "mcp__ui__weather", None, None, tool_call_id="call_w1", duration=0.1, result="x")
    callback("tool.completed", "mcp__ui__plain", None, None, tool_call_id="call_plain", duration=0.1, result="x")
    await asyncio.sleep(0)  # the callback hops onto the loop via call_soon_threadsafe
    events = [event for _, event in adapter._run_streams["run_ui"].backlog]
    assert events[0]["tool_call_id"] == "call_w1" and events[0]["app"] is True
    assert events[1]["tool_call_id"] == "call_plain" and "app" not in events[1]


@pytest.mark.no_isolate
@pytest.mark.platforms("posix")
def test_mcp_app_tool_call_records_widget_and_serves_app_doors(monkeypatch, tmp_path):
    pytest.importorskip("mcp.server.apps")
    home = tmp_path / "home"
    home.mkdir()
    (home / "server.py").write_text(SERVER, encoding="utf-8")
    (home / "config.yaml").write_text(
        f"mcp_servers:\n  ui:\n    command: {json.dumps(sys.executable)}\n    args: [{json.dumps(str(home / 'server.py'))}]\n",
        encoding="utf-8")
    monkeypatch.setenv("HERMES_HOME", str(home))

    from gateway.config import PlatformConfig
    from gateway.platforms.api_server import APIServerAdapter
    from tools import mcp_tool_apps as apps
    from tools import mcp_tool_discovery as disc
    from tools import mcp_tool_loop as _loop

    try:
        names = disc.discover_mcp_tools()
        assert {"mcp__ui__weather", "mcp__ui__forecast", "mcp__ui__plain"} <= set(names)
        assert not {"mcp__ui__refresh", "mcp__ui__save_city"} & set(names)  # app-only

        result = _dispatch("mcp__ui__weather", {"city": "Kathmandu"}, "call_w1")
        assert "sunny in Kathmandu; apps=yes" in result  # the extension was declared on initialize
        assert MARKER not in result and "ui://" not in result  # the widget never reaches the model

        record = apps.read_record("call_w1", home)
        assert record["server"] == "ui" and record["tool"] == "weather"
        assert record["resourceUri"] == "ui://weather/dashboard" and MARKER in record["html"]
        assert record["csp"] == {"connectDomains": ["https://api.example.test"]}
        assert record["prefersBorder"] is True and record["permissions"] is None
        assert record["toolInput"] == {"city": "Kathmandu"}
        assert record["toolResult"]["content"][0]["text"].startswith("sunny in Kathmandu")

        assert "plain Pokhara" in _dispatch("mcp__ui__plain", {"city": "Pokhara"}, "call_plain")
        assert not apps.has_record("call_plain", home)  # no UI link, no record

        adapter = APIServerAdapter(PlatformConfig(enabled=True, extra={"key": KEY}))
        asyncio.run(_http_checks(adapter))
        asyncio.run(_run_event_flag(adapter))
    finally:
        from tools.mcp_tool_lifecycle import shutdown_mcp_servers
        shutdown_mcp_servers()
        _loop._stop_mcp_loop()
