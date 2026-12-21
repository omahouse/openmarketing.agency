"""MCP Apps doors of the API server (``/v1/mcp-apps/...``): the app record of one tool call, a batch
presence lookup, and the calls an app makes back to its own MCP server. Same bearer key as
``/v1/runs``; records and MCP connections are the served profile's (the prefix middleware has
already bound its scope, so ``get_hermes_home()`` is that profile's home)."""

import asyncio
import logging
from functools import partial
from typing import Any

from aiohttp import web

from tools import mcp_tool_app_calls as _app_calls
from tools import mcp_tool_apps as _apps

logger = logging.getLogger("gateway.platforms.api_server")

MAX_LOOKUP_IDS = 200


def _error(code: str, status: int) -> web.Response:
    return web.json_response({"error": code}, status=status)


async def _json_object(request: web.Request) -> dict | None:
    try:
        body = await request.json()
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


def _record_or_404(request: web.Request) -> dict | web.Response:
    record = _apps.read_record(request.match_info.get("tool_call_id", ""))
    return record if record is not None else _error("not_found", 404)


async def handle_get_record(adapter, request: web.Request) -> web.Response:
    """GET /v1/mcp-apps/{toolCallId}: the record, or 404."""
    if (auth_err := adapter._check_auth(request)) is not None:
        return auth_err
    record = _record_or_404(request)
    return record if isinstance(record, web.Response) else web.json_response(record)


async def handle_lookup(adapter, request: web.Request) -> web.Response:
    """POST /v1/mcp-apps/lookup ``{"ids": [...]}`` (at most 200): ``{"ids": [ids with a record]}``."""
    if (auth_err := adapter._check_auth(request)) is not None:
        return auth_err
    body = await _json_object(request)
    ids = body.get("ids") if body is not None else None
    if not isinstance(ids, list) or len(ids) > MAX_LOOKUP_IDS:
        return _error("invalid_request", 400)
    present = [i for i in dict.fromkeys(ids) if isinstance(i, str) and _apps.has_record(i)]
    return web.json_response({"ids": present})


async def handle_tool_call(adapter, request: web.Request) -> web.Response:
    """POST /v1/mcp-apps/{toolCallId}/tools/call ``{"name", "arguments", "confirmed"?}``."""
    if (auth_err := adapter._check_auth(request)) is not None:
        return auth_err
    body = await _json_object(request)
    arguments = (body or {}).get("arguments", {})
    if (body is None or not isinstance(body.get("name"), str) or not body["name"]
            or not isinstance(arguments if arguments is not None else {}, dict)
            or not isinstance(body.get("confirmed", False), bool)):
        return _error("invalid_request", 400)
    record = _record_or_404(request)
    if isinstance(record, web.Response):
        return record
    reply = await asyncio.to_thread(_app_calls.call_tool, record["server"], body["name"], arguments or {},
                                    confirmed=body.get("confirmed", False))
    return web.json_response(reply.body, status=reply.status)


async def handle_resource_read(adapter, request: web.Request) -> web.Response:
    """POST /v1/mcp-apps/{toolCallId}/resources/read ``{"uri"}``: read on the record's server only."""
    if (auth_err := adapter._check_auth(request)) is not None:
        return auth_err
    body = await _json_object(request)
    if body is None or not isinstance(body.get("uri"), str):
        return _error("invalid_request", 400)
    record = _record_or_404(request)
    if isinstance(record, web.Response):
        return record
    reply = await asyncio.to_thread(_app_calls.read_resource, record["server"], body["uri"])
    return web.json_response(reply.body, status=reply.status)


def has_app_record(home: Any, tool_call_id: Any) -> bool:
    """Whether ``tool.completed`` for *tool_call_id* carries ``"app": true``."""
    return _apps.has_record(tool_call_id, home)


def _http_routes(adapter) -> list[tuple[str, str, Any]]:
    # ``lookup`` before ``{tool_call_id}``: a literal segment wins over the variable route.
    return [
        ("POST", "/v1/mcp-apps/lookup", partial(handle_lookup, adapter)),
        ("GET", "/v1/mcp-apps/{tool_call_id}", partial(handle_get_record, adapter)),
        ("POST", "/v1/mcp-apps/{tool_call_id}/tools/call", partial(handle_tool_call, adapter)),
        ("POST", "/v1/mcp-apps/{tool_call_id}/resources/read", partial(handle_resource_read, adapter)),
    ]