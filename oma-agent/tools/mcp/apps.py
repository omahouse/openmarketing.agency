"""MCP Apps (``io.modelcontextprotocol/ui``) on the client side: the capability Hermes declares,
reading a tool's UI link and visibility, and the per-call app record a host UI renders.

The record holds the ``ui://`` HTML, the tool input and the raw ``CallToolResult``. It is written
beside the tool call, never into the model's tool result: the model keeps getting text only, so
the prompt cache and the context budget are untouched. Records live under the profile home
(``<home>/mcp_apps/``), one 0600 file per tool call id, pruned by age and count.
"""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Callable, Optional

from approval.context import _approval_tool_call_id
from hermes_constants import get_hermes_home
from tools.mcp.models import _check_call_admission, mcp_field
from utils.files import atomic_write_text

logger = logging.getLogger("tools.mcp.client")

EXTENSION_ID = "io.modelcontextprotocol/ui"
APP_MIME_TYPE = "text/html;profile=mcp-app"
# ``capabilities.extensions`` Hermes declares on ``initialize``.
CLIENT_EXTENSIONS = {EXTENSION_ID: {"mimeTypes": [APP_MIME_TYPE]}}
DEFAULT_VISIBILITY = ("model", "app")
RECORD_VERSION = 1
RECORDS_DIRNAME = "mcp_apps"
MAX_HTML_BYTES = 1024 * 1024
MAX_TOOL_RESULT_BYTES = 512 * 1024
MAX_TOOL_CALL_ID_CHARS = 256
# Retention: a record backs one chat step's widget; older chats fall back to the text result.
MAX_RECORDS = 2000
MAX_RECORD_AGE_SECONDS = 30 * 24 * 3600
# A UI resource read must not hold the tool call's caller for long; it never fails the call.
RESOURCE_READ_TIMEOUT_SECONDS = 15.0


# ------------------------------------------------------------------ tool metadata

def _tool_meta(tool: Any) -> dict:
    meta = mcp_field(tool, "meta", "_meta")
    if isinstance(meta, dict):
        return meta
    if isinstance(tool, dict) and isinstance(tool.get("_meta"), dict):
        return tool["_meta"]
    return {}


def ui_resource_uri(tool: Any) -> Optional[str]:
    """``_meta.ui.resourceUri``, else the deprecated ``_meta["ui/resourceUri"]``; only ``ui://`` counts."""
    meta = _tool_meta(tool)
    ui = meta.get("ui")
    uri = ui.get("resourceUri") if isinstance(ui, dict) else None
    if not isinstance(uri, str):
        uri = meta.get("ui/resourceUri")
    return uri if isinstance(uri, str) and uri.startswith("ui://") else None


def tool_visibility(tool: Any) -> tuple[str, ...]:
    """``_meta.ui.visibility`` (default ``("model", "app")``); a malformed value keeps the default."""
    ui = _tool_meta(tool).get("ui")
    raw = ui.get("visibility") if isinstance(ui, dict) else None
    if not isinstance(raw, list):
        return DEFAULT_VISIBILITY
    return tuple(v for v in raw if isinstance(v, str))


def model_visible(tool: Any) -> bool:
    """A tool whose visibility lacks ``"model"`` is not given to the model (its apps may still call it)."""
    return "model" in tool_visibility(tool)


def app_callable(tool: Any) -> bool:
    return "app" in tool_visibility(tool)


def tool_read_only(tool: Any) -> bool:
    annotations = mcp_field(tool, "annotations", "annotations")
    if isinstance(annotations, dict):
        hint = annotations.get("readOnlyHint", annotations.get("read_only_hint"))
    else:
        hint = mcp_field(annotations, "read_only_hint", "readOnlyHint")
    return hint is True


def find_tool(server: Any, tool_name: str) -> Any:
    """The live listing's tool named *tool_name* on *server*, or None."""
    return next((t for t in (getattr(server, "_tools", None) or ()) if getattr(t, "name", None) == tool_name), None)


def current_tool_call_id() -> str:
    """The model tool call being executed (bound around every dispatch)."""
    return _approval_tool_call_id.get() or ""


def valid_tool_call_id(value: Any) -> bool:
    return (isinstance(value, str) and 0 < len(value) <= MAX_TOOL_CALL_ID_CHARS
            and value.isprintable() and value.strip() == value)


# ------------------------------------------------------------------ UI resource

def _dump(model: Any) -> Any:
    if hasattr(model, "model_dump"):
        return model.model_dump(mode="json", by_alias=True, exclude_none=True)
    return model


def _ui_meta(meta: Any) -> dict:
    ui = meta.get("ui") if isinstance(meta, dict) else None
    return ui if isinstance(ui, dict) else {}


def _is_app_mime(mime: Any) -> bool:
    return isinstance(mime, str) and mime.replace(" ", "").lower() == APP_MIME_TYPE


def _html_of(content: Any) -> Optional[str]:
    text = getattr(content, "text", None)
    if isinstance(text, str):
        return text
    blob = getattr(content, "blob", None)
    if isinstance(blob, str):
        try:
            return base64.b64decode(blob, validate=True).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            return None
    return None


async def _listing_ui_meta(session: Any, uri: str) -> dict:
    """``_meta.ui`` from the server's resource listing (first page only: a bounded fallback)."""
    try:
        listing = await session.list_resources()
    except Exception as exc:  # health: allow BLE001 -- the listing is an optional source
        logger.debug("MCP Apps: resources/list for %s failed: %s", uri, exc)
        return {}
    for resource in getattr(listing, "resources", None) or ():
        if str(getattr(resource, "uri", "")) == uri:
            return _ui_meta(mcp_field(resource, "meta", "_meta"))
    return {}


async def read_ui_resource(server: Any, uri: str) -> Optional[dict]:
    """``{"html", "ui"}`` for *uri* on *server*'s live session, cached per connection and URI;
    None when the resource is not a usable MCP App (wrong MIME type, oversized, unreadable)."""
    session = getattr(server, "session", None)
    if session is None:
        return None
    cache = getattr(server, "_app_resource_cache", None)
    if not cache or cache[0] is not session:
        cache = (session, {})
        server._app_resource_cache = cache
    if uri in cache[1]:
        return cache[1][uri]
    async with server._rpc_lock:
        _check_call_admission(server)
        result = await session.read_resource(uri)
    content = next((c for c in (getattr(result, "contents", None) or ())
                    if _is_app_mime(mcp_field(c, "mime_type", "mimeType"))), None)
    html = _html_of(content) if content is not None else None
    if html is None or len(html.encode("utf-8")) > MAX_HTML_BYTES:
        logger.info("MCP Apps: %s is not a usable app resource (missing, wrong MIME type or over %d bytes)",
                    uri, MAX_HTML_BYTES)
        return None
    ui = _ui_meta(mcp_field(content, "meta", "_meta"))
    if not ui:
        async with server._rpc_lock:
            _check_call_admission(server)
            ui = await _listing_ui_meta(session, uri)
    entry = {"html": html, "ui": ui}
    cache[1][uri] = entry
    return entry


_TOOL_RESULT_KEYS = ("content", "structuredContent", "_meta", "isError")


def bounded_tool_result(result: Any) -> dict:
    """The raw ``CallToolResult`` for the app, within ``MAX_TOOL_RESULT_BYTES``: whole, else
    ``content`` only, else ``{"content": [], "truncated": true}``."""
    dumped = _dump(result)
    dumped = dumped if isinstance(dumped, dict) else {}
    full = {key: dumped[key] for key in _TOOL_RESULT_KEYS if key in dumped}
    full.setdefault("content", [])
    full.setdefault("isError", bool(mcp_field(result, "is_error", "isError", False)))
    for candidate in (full, {"content": full["content"]}):
        if len(json.dumps(candidate, ensure_ascii=False, default=str).encode("utf-8")) <= MAX_TOOL_RESULT_BYTES:
            return candidate
    return {"content": [], "truncated": True}


def build_record(*, tool_call_id: str, server_name: str, tool_name: str, resource_uri: str, resource: dict,
                 tool_input: Any, result: Any) -> dict:
    ui = resource.get("ui") or {}
    csp, permissions, border = ui.get("csp"), ui.get("permissions"), ui.get("prefersBorder")
    return {
        "version": RECORD_VERSION,
        "toolCallId": tool_call_id,
        "server": server_name,
        "tool": tool_name,
        "resourceUri": resource_uri,
        "html": resource["html"],
        "csp": csp if isinstance(csp, dict) else None,
        "permissions": permissions if isinstance(permissions, dict) else None,
        "prefersBorder": border if isinstance(border, bool) else None,
        "toolInput": tool_input if isinstance(tool_input, dict) else {},
        "toolResult": bounded_tool_result(result),
        "createdAt": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


async def capture_record(server: Any, server_name: str, tool_name: str, tool_input: Any, result: Any,
                         tool_call_id: str, home: Path) -> bool:
    """Read the UI resource of a UI-linked tool and store its record; False when there is none."""
    tool = find_tool(server, tool_name)
    uri = ui_resource_uri(tool) if tool is not None else None
    if uri is None:
        return False
    resource = await read_ui_resource(server, uri)
    if resource is None:
        return False
    write_record(build_record(tool_call_id=tool_call_id, server_name=server_name, tool_name=tool_name,
                              resource_uri=uri, resource=resource, tool_input=tool_input, result=result), home)
    return True


def record_tool_call(server: Any, server_name: str, tool_name: str, tool_input: Any, result: Any,
                     tool_call_id: str, run: Callable[[Callable, float], Any]) -> None:
    """Sync entry from the tool handler (agent thread): store the call's app record when the tool is
    UI-linked. *run* is the handler's admitted dispatch onto the MCP loop (``run(coroutine_function,
    timeout)``). Never raises and never touches the model's result; a failed read stores nothing."""
    tool = find_tool(server, tool_name)
    if not valid_tool_call_id(tool_call_id) or tool is None or ui_resource_uri(tool) is None:
        return
    home = get_hermes_home()  # the calling profile's home, read on its own thread
    try:
        run(lambda: capture_record(server, server_name, tool_name, tool_input, result, tool_call_id, home),
            RESOURCE_READ_TIMEOUT_SECONDS)
    except Exception as exc:  # health: allow BLE001 -- the widget is optional; the tool result stands
        logger.info("MCP Apps: no app record for %s/%s (%s)", server_name, tool_name, type(exc).__name__)
        logger.debug("MCP Apps: record capture failed", exc_info=True)


# ------------------------------------------------------------------ record store

def records_dir(home: Optional[Path] = None) -> Path:
    return Path(home or get_hermes_home()) / RECORDS_DIRNAME


def _record_path(tool_call_id: str, home: Optional[Path]) -> Path:
    return records_dir(home) / f"{hashlib.sha256(tool_call_id.encode('utf-8')).hexdigest()}.json"


def write_record(record: dict, home: Optional[Path] = None) -> Path:
    directory = records_dir(home)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = _record_path(record["toolCallId"], home)
    atomic_write_text(path, json.dumps(record, ensure_ascii=False), mode=0o600)
    prune_records(home)
    return path


def read_record(tool_call_id: str, home: Optional[Path] = None) -> Optional[dict]:
    if not valid_tool_call_id(tool_call_id):
        return None
    try:
        record = json.loads(_record_path(tool_call_id, home).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    return record if isinstance(record, dict) and record.get("toolCallId") == tool_call_id else None


def has_record(tool_call_id: Any, home: Optional[Path] = None) -> bool:
    return valid_tool_call_id(tool_call_id) and _record_path(tool_call_id, home).is_file()


def prune_records(home: Optional[Path] = None, *, now: Optional[float] = None) -> int:
    """Drop records older than ``MAX_RECORD_AGE_SECONDS`` and the oldest beyond ``MAX_RECORDS``."""
    now = time.time() if now is None else now
    entries = []
    for path in records_dir(home).glob("*.json"):
        if path.name.startswith("."):
            continue
        try:
            entries.append((path.stat().st_mtime, path))
        except OSError:
            continue
    entries.sort(reverse=True)
    stale = [p for i, (mtime, p) in enumerate(entries) if i >= MAX_RECORDS or now - mtime > MAX_RECORD_AGE_SECONDS]
    for path in stale:
        path.unlink(missing_ok=True)
    return len(stale)
