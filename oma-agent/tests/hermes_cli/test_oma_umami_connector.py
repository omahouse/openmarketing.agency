"""Umami as an OMA-managed API app: Connect stores a key the host issues, and agents read analytics and get the tag."""

from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlsplit

import pytest

from hermes_cli.oma_workspace import app_api, integration_bindings as bindings, managed_mcp

KEY = "umami_" + "k" * 32
SITE = "0b7c2a4e-1111-4222-8333-444455556666"
BINDING = {"source": "oma-managed", "instance_id": "inst_0123456789ab", "app_id": "umami",
           "deployment_id": "66666666-6666-4666-8666-666666666666"}


class FakeUmami(BaseHTTPRequestHandler):
    def _reply(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length)) if length else None
        self.server.calls.append((self.command, self.path))
        url, status = urlsplit(self.path), 200
        if self.headers.get("Authorization") != f"Bearer {self.server.key}":
            status, reply = 401, {"error": {"code": "unauthorized"}}
        elif self.command == "POST":
            reply = {"id": SITE, **body}
            self.server.sites.append(reply)
        else:
            search = parse_qs(url.query).get("search", [""])[0]
            reply = {"data": [site for site in self.server.sites if search in site["domain"]]}
        data = json.dumps(reply).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = do_DELETE = _reply

    def log_message(self, format, *args):
        pass


@contextmanager
def umami(key=KEY):
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeUmami)
    server.calls, server.key, server.sites = [], key, []
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server, f"http://stats.localhost:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


@pytest.fixture
def deployed(monkeypatch, tmp_path):
    private = tmp_path / "connector-private"
    private.mkdir(mode=0o700)
    monkeypatch.setenv("OMA_CONNECTOR_PRIVATE_DIR", str(private))
    home = tmp_path / "home"
    home.mkdir()

    def deploy(url):
        inventory = {"initialized": True, "instance_id": BINDING["instance_id"], "apps": [
            {"app_id": "umami", "deployment": {"deployment_id": BINDING["deployment_id"], "state": "running", "url": url}}]}
        monkeypatch.setattr(bindings, "load_inventory", lambda: inventory)
        return inventory
    return home, private, deploy


def _call(name, arguments):
    return app_api.call(Path("/unused"), "umami", BINDING, "demo__analyst", name, arguments)


def test_connect_stores_the_hosts_key_and_reports_connected(deployed, monkeypatch):
    home, _, deploy = deployed
    issued = []
    monkeypatch.setattr(bindings, "_provision_app_credentials", lambda binding: issued.append(binding) or {"api_key": KEY})
    with umami() as (_, url):
        inventory = deploy(url)
        assert bindings.local_status(home, "umami", {"local": True}, BINDING, inventory)[0] == "needs-setup"
        connected, fresh = bindings.preflight_umami(home, BINDING, lambda: None)
        assert connected == url and fresh == bindings.UmamiCredentials(KEY) and KEY not in repr(fresh)
        bindings.save_credentials(home, BINDING, url, fresh)
        assert bindings.resolve_umami(home, BINDING) == {"url": url, "api_key": KEY}
        assert bindings.local_status(home, "umami", {"local": True}, BINDING, inventory)[0] == "connected"
        assert managed_mcp._ready(home, BINDING) and managed_mcp._registered_upstream(home, BINDING) is None
        assert bindings.preflight_umami(home, BINDING, lambda: None) == (url, None) and len(issued) == 1


def test_connect_replaces_a_revoked_key_and_explains_a_changed_password(deployed, monkeypatch):
    home, _, deploy = deployed
    with umami() as (_, url):
        deploy(url)
        bindings.save_credentials(home, BINDING, url, bindings.UmamiCredentials("umami_" + "o" * 32))
        monkeypatch.setattr(bindings, "_provision_app_credentials", lambda binding: {"api_key": KEY})
        assert bindings.preflight_umami(home, BINDING, lambda: None) == (url, bindings.UmamiCredentials(KEY))

        def changed(binding):
            raise bindings.AppSetupRequired("setup")
        monkeypatch.setattr(bindings, "_provision_app_credentials", changed)
        with pytest.raises(ConnectionError, match="UMAMI_ADMIN_PASSWORD"):
            bindings.preflight_umami(home, BINDING, lambda: None)
        monkeypatch.setattr(bindings, "_provision_app_credentials", lambda binding: {"api_key": "short"})
        with pytest.raises(ConnectionError, match="could not provide"):
            bindings.preflight_umami(home, BINDING, lambda: None)


def test_an_endpoint_the_operator_registered_stays_the_route(deployed):
    home, private, deploy = deployed
    deploy("https://stats.example.com")
    path = private / f"mcp-{BINDING['deployment_id']}.json"
    path.write_text(json.dumps({"instance_id": BINDING["instance_id"], "app_id": "umami",
                                "url": "https://stats.example.com/mcp", "authorization": "Bearer x"}))
    path.chmod(0o600)
    assert managed_mcp._registered_upstream(home, BINDING).url == "https://stats.example.com/mcp"
    assert managed_mcp._ready(home, BINDING)


def test_umami_api_reads_reports_and_never_removes_collected_visits(monkeypatch):
    with umami() as (server, url):
        monkeypatch.setitem(app_api.APPS["umami"], "resolve", lambda _home, binding: {"url": url, "api_key": KEY})
        assert not _call("umami_api", {"method": "GET", "path": "/api/websites"}).get("isError")
        for method, path in (("DELETE", f"/api/websites/{SITE}"), ("POST", f"/api/websites/{SITE}/reset"),
                             ("POST", f"/api/websites/{SITE}/%72eset"), ("POST", f"/api/websites/{SITE}/transfer"),
                             ("GET", "/api/users"), ("GET", "/api/me/api-keys")):
            assert _call("umami_api", {"method": method, "path": path})["isError"], path
        assert server.calls == [("GET", "/api/websites")]


def test_umami_tracking_adds_a_site_once_and_returns_its_tag(monkeypatch):
    with umami() as (server, url):
        public = {"url": "https://stats.example.com", "api_key": KEY}
        monkeypatch.setitem(app_api.APPS["umami"], "resolve", lambda _home, binding: public)
        target = app_api._target
        monkeypatch.setattr(app_api, "_target", lambda app, _url, path, query: target(app, url, path, query))
        for domain in ("Example.com", "www.example.com"):
            result = json.loads(_call("umami_tracking", {"domain": domain})["content"][0]["text"])
            assert result == {"website_id": SITE, "domain": "example.com", "script":
                              f'<script defer src="https://stats.example.com/script.js" data-website-id="{SITE}"></script>'}
        assert [method for method, _ in server.calls] == ["GET", "POST", "GET"]
        for domain in ("https://example.com", 'x"><script>.com', "localhost", None):
            assert _call("umami_tracking", {"domain": domain})["isError"]


@pytest.mark.parametrize("address", ["http://umami.localhost:3000", "https://two-words.trycloudflare.com", "http://stats.example.com"])
def test_umami_tracking_gives_no_tag_before_a_lasting_address(monkeypatch, address):
    monkeypatch.setitem(app_api.APPS["umami"], "resolve", lambda _home, binding: {"url": address, "api_key": KEY})
    result = _call("umami_tracking", {"domain": "example.com"})
    assert result["isError"] and "lasting public HTTPS address" in result["content"][0]["text"]
