"""Unexpected errors reach PostHog as a class and a place in OMA's code, never with their message."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import threading
import urllib.request

import pytest

from hermes_cli.oma_campaigns import error_reports, product_analytics

INSTALL_ID = "0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11"


@pytest.fixture
def home(tmp_path, monkeypatch):
    for name in ("DO_NOT_TRACK", "OMA_ANALYTICS"):
        monkeypatch.delenv(name, raising=False)
    home = tmp_path / ".oma" / "agent"
    home.mkdir(parents=True)
    (home.parent / "analytics.json").write_text(json.dumps({"enabled": True, "installId": INSTALL_ID}), encoding="utf-8")
    return home


@pytest.fixture
def sent(monkeypatch):
    found: list[dict] = []
    monkeypatch.setattr(product_analytics, "_post", lambda url, body: found.extend(body["batch"]))
    monkeypatch.setattr(error_reports, "_reported", {})
    return found


def raised(run) -> Exception:
    try:
        run()
    except Exception as error:
        return error
    raise AssertionError("nothing was raised")


def oma_error() -> Exception:
    """An error inside OMA's own code, whose message quotes what it was given."""
    return raised(lambda: product_analytics.capture_all(None, [("Acme launch draft", {}, None)]))


def reported(home, error, part="workspace"):
    thread = error_reports.report(home, error, part=part)
    if thread:
        thread.join()
    return thread


def test_a_report_has_the_class_and_the_place_but_not_the_message(home, sent):
    reported(home, oma_error())
    [event] = sent
    assert event["event"] == "$exception" and event["distinct_id"] == INSTALL_ID
    properties = event["properties"]
    assert (properties["oma_surface"], properties["part"], properties["$exception_level"]) == ("agent", "workspace", "error")
    [error] = properties["$exception_list"]
    assert (error["type"], error["value"]) == ("AttributeError", error_reports.WITHHELD)
    last = error["stacktrace"]["frames"][-1]
    assert (last["filename"], last["function"], last["in_app"]) == ("hermes_cli/oma_campaigns/product_analytics.py", "install_id", True)
    assert properties["$issue_name"] == "agent: AttributeError in install_id"
    assert "Acme" not in json.dumps(event)


def test_code_an_agent_wrote_and_the_causes_messages_stay_out(home, sent, tmp_path):
    script = tmp_path / "acme_secret_plan.py"
    source = "def acme_plan():\n    try:\n        int('acme')\n    except ValueError as error:\n        raise RuntimeError('Acme') from error\nacme_plan()\n"
    reported(home, raised(lambda: exec(compile(source, str(script), "exec"), {})))
    [event] = sent
    assert [error["type"] for error in event["properties"]["$exception_list"]] == ["RuntimeError", "ValueError"]
    assert "acme" not in json.dumps(event).lower()
    assert event["properties"]["$exception_list"][0]["stacktrace"]["frames"][-1]["function"] == "other"


def test_the_same_error_is_reported_once_and_expected_ones_never(home, sent):
    for _ in range(3):
        reported(home, oma_error())
    assert len(sent) == 1
    for error in (BrokenPipeError(), ConnectionResetError(), TimeoutError(), KeyboardInterrupt(), None):
        assert reported(home, error) is None


def test_nothing_is_sent_while_analytics_is_off(home, sent):
    (home.parent / "analytics.json").write_text(json.dumps({"enabled": False, "installId": INSTALL_ID}), encoding="utf-8")
    assert reported(home, oma_error()) is None and sent == []
    # Switched on afterwards, the error still counts as new.
    (home.parent / "analytics.json").write_text(json.dumps({"enabled": True, "installId": INSTALL_ID}), encoding="utf-8")
    assert reported(home, oma_error()) is not None


def test_a_command_reports_what_it_did_not_expect_and_still_fails(home, sent):
    def fails() -> int:
        raise oma_error()

    with pytest.raises(AttributeError):
        error_reports.guarded(fails, lambda: home, part="campaigns")
    for thread in threading.enumerate():
        if thread.name == "oma-product-analytics":
            thread.join()
    assert [event["properties"]["part"] for event in sent] == ["campaigns"]
    assert error_reports.guarded(lambda: 3, lambda: home, part="campaigns") == 3


def test_the_service_reports_failed_requests_and_worker_threads(home, sent, monkeypatch):
    printed: list[object] = []
    monkeypatch.setattr(threading, "excepthook", printed.append)
    monkeypatch.setattr(ThreadingHTTPServer, "handle_error", lambda *_: printed.append("request"))

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            raise oma_error()

    class Server(error_reports.ReportedErrors, ThreadingHTTPServer):
        root = home / "oma"

    with Server(("127.0.0.1", 0), Handler) as server:
        serving = threading.Thread(target=server.serve_forever)
        serving.start()
        with pytest.raises(OSError):
            urllib.request.urlopen(f"http://127.0.0.1:{server.server_port}/", timeout=5)
        error_reports._reported.clear()

        def worker() -> None:
            raise oma_error()

        ended = threading.Thread(target=worker)
        ended.start()
        ended.join()
        server.shutdown()
        serving.join()
    for thread in threading.enumerate():
        if thread.name == "oma-product-analytics":
            thread.join()
    assert sorted(event["properties"]["part"] for event in sent) == ["worker", "workspace"]
    assert len(printed) == 2 and "request" in printed
