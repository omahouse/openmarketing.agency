"""Calls an MCP App makes back to its own server (``tools/call``, ``resources/read``) through the
calling profile's live connection, with the MCP Apps host rules: only tools whose visibility
includes ``"app"``, and a write-capable tool only after the owner confirmed it (``confirmed``
stands in for the agent's trust prompt). Replies are ``(status, body)`` for the HTTP layer."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from functools import partial
from typing import Any

from tools import mcp_tool_apps as _apps
from tools import mcp_tool_handlers as _handlers
from tools.mcp_tool_common import _core
from tools.mcp_tool_registration import _make_tool_filter

logger = logging.getLogger("tools.mcp_tool")

MAX_APP_REPLY_BYTES = 4 * 1024 * 1024
MAX_RESOURCE_URI_CHARS = 2048


@dataclass(frozen=True)
class AppReply:
    status: int
    body: dict


def _error_text(payload: str) -> str:
    try:
        return str(json.loads(payload).get("error") or payload)
    except (ValueError, AttributeError):
        return payload


def _acquire(server_name: str):
    """``(server, None)`` for the profile's live connection to *server_name*, else ``(None, reply)``."""
    error = _handlers._check_circuit_breaker(server_name)
    server = None
    if error is None:
        server, error = _handlers._acquire_call_server(server_name, 5.0)
    if server is None:
        return None, AppReply(503, {"error": "server_unavailable", "message": _error_text(error)})
    return server, None


def _reply(server_name: str, outcome: Any) -> AppReply:
    if isinstance(outcome, str):  # a recoverer's or the generic call-failed tool_error
        return AppReply(502, {"error": "call_failed", "message": _error_text(outcome)})
    if len(json.dumps(outcome, ensure_ascii=False, default=str).encode("utf-8")) > MAX_APP_REPLY_BYTES:
        logger.warning("MCP Apps: reply from '%s' exceeded %d bytes", server_name, MAX_APP_REPLY_BYTES)
        return AppReply(502, {"error": "result_too_large"})
    return AppReply(200, outcome)


def call_tool(server_name: str, tool_name: str, arguments: dict, *, confirmed: bool) -> AppReply:
    """``tools/call`` from an app rendered for *server_name*; ``CallToolResult`` JSON on success."""
    server, failed = _acquire(server_name)
    if failed is not None:
        return failed
    tool = _apps.find_tool(server, tool_name)
    if tool is None:
        return AppReply(404, {"error": "unknown_tool"})
    if not _apps.app_callable(tool) or not _make_tool_filter(server_name, getattr(server, "_config", None) or {})(
            tool_name):
        return AppReply(403, {"error": "not_app_callable"})
    read_only = _apps.tool_read_only(tool)
    if not read_only and not confirmed:
        return AppReply(409, {"error": "confirmation_required", "tool": tool_name,
                              "title": getattr(tool, "title", None) or tool_name})
    from tools.mcp_tool_scope import _server_key
    with _core._lock:
        parallel = _server_key(server_name) in _core._parallel_safe_servers
    op = f"tools/call {tool_name}"
    logger.info("MCP Apps: app call %s on '%s' (%s)", tool_name, server_name,
                "read-only" if read_only else "owner-confirmed write")

    async def _call():
        async with _handlers._tool_call_scope(server, parallel, ()), _handlers._track_inflight_rpc(
                server, server_name, op, retry_safe=read_only):
            result = await _handlers._call_tool_racing_stdio_death(server, server_name, tool_name, arguments)
        return result.model_dump(mode="json", by_alias=True, exclude_none=True)

    session_expired = partial(_handlers._handle_session_expired_and_retry, call_may_have_side_effects=not read_only)
    outcome = _handlers._dispatch(
        server_name, server, op, _call, server.tool_timeout,
        (_handlers._handle_stdio_child_exited_and_retry, _handlers._handle_auth_error_and_retry, session_expired),
        lambda exc: logger.warning("MCP Apps: %s on '%s' failed: %s", op, server_name, exc))
    return _reply(server_name, outcome)


def read_resource(server_name: str, uri: str) -> AppReply:
    """``resources/read`` from an app rendered for *server_name*; ``ReadResourceResult`` JSON."""
    if not isinstance(uri, str) or not uri or len(uri) > MAX_RESOURCE_URI_CHARS:
        return AppReply(400, {"error": "invalid_request"})
    server, failed = _acquire(server_name)
    if failed is not None:
        return failed

    async def _read():
        async with server._rpc_lock:
            result = await server.session.read_resource(uri)
        return result.model_dump(mode="json", by_alias=True, exclude_none=True)

    outcome = _handlers._dispatch(
        server_name, server, "resources/read", _read, server.tool_timeout,
        (_handlers._handle_auth_error_and_retry, _handlers._handle_session_expired_and_retry),
        lambda exc: logger.warning("MCP Apps: resources/read on '%s' failed: %s", server_name, exc))
    return _reply(server_name, outcome)
