"""MCP Apps client contract: UI links and visibility from tool ``_meta``, app-only tools kept off the
model's tool list, and the per-call app record store (limits, privacy, retention)."""

import json
import os
import stat
import time
from types import SimpleNamespace

from mcp import types

from tools import mcp_tool_apps as apps
from tools.mcp_tool_registration import _tool_candidates


def _tool(name="t", meta=None, read_only=None):
    annotations = types.ToolAnnotations(read_only_hint=read_only) if read_only is not None else None
    return types.Tool(name=name, input_schema={"type": "object"}, annotations=annotations, _meta=meta)


def test_ui_link_reads_the_current_key_then_the_deprecated_one_and_only_ui_scheme():
    assert apps.ui_resource_uri(_tool(meta={"ui": {"resourceUri": "ui://w/app"}})) == "ui://w/app"
    assert apps.ui_resource_uri(_tool(meta={"ui/resourceUri": "ui://w/old"})) == "ui://w/old"
    assert apps.ui_resource_uri(_tool(meta={"ui": {"resourceUri": "ui://w/new"}, "ui/resourceUri": "ui://w/old"})) \
        == "ui://w/new"
    assert apps.ui_resource_uri(_tool(meta={"ui": {"resourceUri": "https://evil.test/app"}})) is None
    assert apps.ui_resource_uri(_tool()) is None
    assert apps.ui_resource_uri(SimpleNamespace(name="cached")) is None  # schema-cache stand-in


def test_visibility_defaults_to_model_and_app_and_app_only_tools_never_reach_the_model():
    both, app_only, model_only = (
        _tool("both", {"ui": {"resourceUri": "ui://w/a"}}),
        _tool("refresh", {"ui": {"resourceUri": "ui://w/a", "visibility": ["app"]}}),
        _tool("ask", {"ui": {"resourceUri": "ui://w/a", "visibility": ["model"]}}))
    assert apps.tool_visibility(both) == ("model", "app")
    assert apps.app_callable(app_only) and not apps.model_visible(app_only)
    assert apps.model_visible(model_only) and not apps.app_callable(model_only)

    names = [c.schema["name"] for c in _tool_candidates("srv", [both, app_only, model_only], lambda _n: True, 5)]
    assert any(n.endswith("both") for n in names) and any(n.endswith("ask") for n in names)
    assert not any(n.endswith("refresh") for n in names)


def test_tool_result_is_bounded_whole_then_content_only_then_dropped(monkeypatch):
    monkeypatch.setattr(apps, "MAX_TOOL_RESULT_BYTES", 400)
    small = types.CallToolResult(content=[types.TextContent(type="text", text="ok")], structured_content={"a": 1})
    assert apps.bounded_tool_result(small) == {
        "content": [{"type": "text", "text": "ok"}], "structuredContent": {"a": 1}, "isError": False}
    big_structured = types.CallToolResult(content=[types.TextContent(type="text", text="ok")],
                                          structured_content={"rows": "x" * 500})
    assert apps.bounded_tool_result(big_structured) == {"content": [{"type": "text", "text": "ok"}]}
    huge = types.CallToolResult(content=[types.TextContent(type="text", text="y" * 500)])
    assert apps.bounded_tool_result(huge) == {"content": [], "truncated": True}


def _record(call_id="call_1"):
    return apps.build_record(
        tool_call_id=call_id, server_name="srv", tool_name="weather", resource_uri="ui://w/a",
        resource={"html": "<p>hi</p>", "ui": {"csp": {"connectDomains": []}, "prefersBorder": True}},
        tool_input={"city": "Kathmandu"}, result=types.CallToolResult(content=[]))


def test_record_shape_store_privacy_and_lookup(tmp_path):
    record = _record()
    assert set(record) == {"version", "toolCallId", "server", "tool", "resourceUri", "html", "csp", "permissions",
                           "prefersBorder", "toolInput", "toolResult", "createdAt"}
    assert record["permissions"] is None and record["prefersBorder"] is True
    path = apps.write_record(record, tmp_path)
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert "call_1" not in path.name  # keyed by a hash, never the raw id
    assert apps.read_record("call_1", tmp_path) == json.loads(json.dumps(record))
    assert apps.has_record("call_1", tmp_path) and not apps.has_record("call_2", tmp_path)
    assert not apps.has_record("../x\n", tmp_path) and apps.read_record("", tmp_path) is None


def test_retention_drops_records_past_age_and_count(tmp_path, monkeypatch):
    monkeypatch.setattr(apps, "MAX_RECORDS", 3)
    for i in range(3):
        apps.write_record(_record(f"call_{i}"), tmp_path)
    old = apps._record_path("call_0", tmp_path)
    stale = time.time() - apps.MAX_RECORD_AGE_SECONDS - 10
    os.utime(old, (stale, stale))
    assert apps.prune_records(tmp_path) == 1 and not apps.has_record("call_0", tmp_path)
    for i in range(3, 6):
        apps.write_record(_record(f"call_{i}"), tmp_path)
    assert len(list(apps.records_dir(tmp_path).glob("*.json"))) == 3
