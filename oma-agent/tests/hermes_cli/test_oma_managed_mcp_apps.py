"""Workspace's managed-app MCP gateway passes MCP Apps through: tool ``_meta.ui`` on ``tools/list``,
``resources/read`` for ``ui://`` URIs forwarded to the upstream app, and the extension advertised on
both sides of the gateway. Non-``ui://`` reads and routes without an upstream are refused."""

from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from threading import Thread

from hermes_cli.oma_workspace.managed_mcp import Upstream
from hermes_cli.oma_workspace.managed_mcp_protocol import APPS_EXTENSION, dispatch

UI_TOOL = {"name": "show_stats", "inputSchema": {"type": "object"},
           "_meta": {"ui": {"resourceUri": "ui://stats/app", "visibility": ["model", "app"]}}}


class _Upstream(BaseHTTPRequestHandler):
    def do_POST(self):
        payload = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append(payload)
        if "id" not in payload:
            self.send_response(202)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        method = payload["method"]
        if method == "initialize":
            result = {"protocolVersion": "2025-06-18", "capabilities": {"tools": {}, "resources": {}},
                      "serverInfo": {"name": "fixture-app", "version": "1"}}
        elif method == "tools/list":
            result = {"tools": [UI_TOOL]}
        else:
            result = {"contents": [{"uri": payload["params"]["uri"], "mimeType": "text/html;profile=mcp-app",
                                    "text": "<p>stats</p>", "_meta": {"ui": {"prefersBorder": False}}}]}
        body = json.dumps({"jsonrpc": "2.0", "id": payload["id"], "result": result}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


class _UpstreamServer(ThreadingHTTPServer):
    def __init__(self):
        self.calls = []
        super().__init__(("127.0.0.1", 0), _Upstream)


@contextmanager
def _running():
    server = _UpstreamServer()
    with server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server, Upstream(f"http://127.0.0.1:{server.server_port}/mcp", "Bearer upstream", "umami")
        finally:
            server.shutdown()
            thread.join(timeout=5)


def _rpc(method, params=None, ident=1):
    return {"jsonrpc": "2.0", "id": ident, "method": method, "params": params or {}}


def test_tools_list_keeps_ui_meta_and_ui_resources_are_forwarded():
    with _running() as (server, endpoint):
        status, init = dispatch(endpoint, _rpc("initialize", {"protocolVersion": "2025-06-18"}))
        assert status == 200 and APPS_EXTENSION in init["result"]["capabilities"]["extensions"]

        _, listing = dispatch(endpoint, _rpc("tools/list"))
        assert listing["result"]["tools"][0]["_meta"] == UI_TOOL["_meta"]

        _, read = dispatch(endpoint, _rpc("resources/read", {"uri": "ui://stats/app"}))
        content = read["result"]["contents"][0]
        assert content["text"] == "<p>stats</p>" and content["_meta"] == {"ui": {"prefersBorder": False}}
        upstream_init = next(c for c in server.calls if c["method"] == "initialize")
        assert upstream_init["params"]["capabilities"]["extensions"][APPS_EXTENSION] == {
            "mimeTypes": ["text/html;profile=mcp-app"]}
        assert [c["params"]["uri"] for c in server.calls if c["method"] == "resources/read"] == ["ui://stats/app"]

        before = len(server.calls)
        _, refused = dispatch(endpoint, _rpc("resources/read", {"uri": "file:///etc/passwd"}))
        assert refused["error"]["code"] == -32602 and len(server.calls) == before


def test_routes_without_an_upstream_neither_advertise_nor_serve_app_resources():
    local = ([{"name": "local_tool", "inputSchema": {"type": "object"}}], lambda name, args: {"content": []})
    _, init = dispatch(None, _rpc("initialize"), local=local)
    assert "extensions" not in init["result"]["capabilities"]
    _, read = dispatch(None, _rpc("resources/read", {"uri": "ui://stats/app"}), local=local)
    assert read["error"]["code"] == -32601
