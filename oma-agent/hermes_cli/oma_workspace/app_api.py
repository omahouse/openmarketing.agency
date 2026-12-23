"""Authenticated REST passthrough for OMA-managed apps, served on the campaign's managed MCP route.

Workspace is only the interface here: it attaches the credential that Connect stored for the
campaign's pinned deployment and forwards the agent's request to the app's own REST API. It adds
no publishing rules; agents use the API their own way and record outcomes through the campaign's
publication workflow.
"""

import json
import mimetypes
import os
from pathlib import Path
import re
import stat
from urllib.parse import unquote, urlsplit
from uuid import UUID

import httpx

from . import integration_bindings
from .integration_bindings import resolve_listmonk, resolve_shlink, resolve_umami, resolve_wordpress, site_url
from .openscreen_files import _NAME, _saves_dir

_METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")
_MAX_RESPONSE = 2 * 1024 * 1024
_MAX_UPLOAD = 100 * 1024 * 1024
_PATH = re.compile(r"/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*")

APPS = {
    "wordpress": {
        "tool": "wordpress_api",
        "description": (
            "Call this campaign's WordPress REST API as its connected OMA user. `path` is a REST route such as "
            "/wp/v2/posts, /wp/v2/posts/42, /wp/v2/categories, /wp/v2/tags or /wp/v2/media; add `context: edit` "
            "in `query` to read raw fields. Send JSON in `body`. To upload media, set `file` to a path in your "
            "saves/ folder and POST to /wp/v2/media. Returns the HTTP status and the response body."
        ),
        "resolve": resolve_wordpress,
    },
    "listmonk": {
        "tool": "listmonk_api",
        "description": (
            "Call this campaign's Listmonk REST API as its connected OMA user. `path` starts with /api/, for "
            "example /api/lists, /api/subscribers, /api/templates, /api/campaigns, /api/campaigns/41/preview or "
            "PUT /api/campaigns/41/status with body {\"status\": \"running\"} to send. Send JSON in `body`. To "
            "upload media, set `file` to a path in your saves/ folder and POST to /api/media. Returns the HTTP "
            "status and the response body."
        ),
        "resolve": resolve_listmonk,
        "prefix": "/api/",
    },
    "shlink": {
        "tool": "shlink_api",
        "description": (
            "Call this campaign's Shlink REST API, its own URL shortener. `path` starts with /rest/v3/. Create a "
            "tracked short link with POST /rest/v3/short-urls and body {\"longUrl\": \"https://...\", \"customSlug\": "
            "\"pricing-x\", \"tags\": [...]}: `customSlug` is the readable ending people see, and `title` labels the "
            "link. The response's `shortUrl` is the link to share. Read clicks with GET "
            "/rest/v3/short-urls/{shortCode}/visits or /rest/v3/tags/{tag}/visits (query `excludeBots=true`), list "
            "links with GET /rest/v3/short-urls (query `searchTerm`, `tags[]`), and edit with PATCH "
            "/rest/v3/short-urls/{shortCode}. Returns the HTTP status and the response body."
        ),
        "resolve": resolve_shlink,
        "prefix": "/rest/",
        "uploads": False,
    },
    "umami": {
        "tool": "umami_api",
        "description": (
            "Read this campaign's Umami website analytics. `path` starts with /api/websites. List sites with GET "
            "/api/websites (query `search`). Every report takes `startAt` and `endAt` in milliseconds: "
            "/api/websites/{id}/stats for visits and visitors, /pageviews with `unit` and `timezone` for a series, and "
            "/metrics with `type` path, entry (landing page), referrer, channel, event, utmSource, utmCampaign or utmContent; "
            "path, referrer and the UTM names also work as filters, but Umami ignores a filter it doesn't know, such as entry "
            "or channel, and answers for the whole site. /metrics/expanded adds visits to each row. For signups by landing "
            "page, UTM tag or referrer, page through /sessions with `event` set to the signup event's name, then read "
            "/sessions/{sessionId}/activity and take the oldest row with eventType 1: a report that filters the event "
            "itself by UTM tag or referrer answers 0. POST creates goals and funnels. Get the tag for a site's pages from "
            "umami_tracking. Returns the HTTP status and the response body."
        ),
        "resolve": resolve_umami,
        "prefix": "/api/websites",
        "uploads": False,
        # Collected visits cannot be recovered, so removing or moving a site stays with the owner in the dashboard.
        "methods": ("GET", "POST"),
        "refused": re.compile(r"/api/websites/[^/]+/(?:reset|transfer)/?"),
    },
}
_DOMAIN = re.compile(r"(?=.{4,253}\Z)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]")

_TRACKING_TOOL = {
    "name": "umami_tracking",
    "description": (
        "Get the script tag that counts visits to one of the brand's own websites. Give its `domain`, such as "
        "example.com. OMA uses the site already in Umami for that domain or adds it, and returns `website_id` and "
        "`script`, the exact tag for the <head> of every page. It returns no tag while Umami has no lasting public "
        "address, because visitors' browsers could not reach it. The tag counts page views; a signup counts when "
        "the page calls umami.track('signup') after it succeeds."
    ),
    "inputSchema": {"type": "object", "properties": {"domain": {"type": "string"}}, "required": ["domain"],
                    "additionalProperties": False},
    "annotations": {"readOnlyHint": False, "destructiveHint": False, "openWorldHint": True},
}


def _settings_tool(app: str) -> dict:
    return {
        "name": f"{app}_settings",
        "description": (
            f"Read or change this campaign's {app} app settings, such as its email sending (SMTP) server. "
            "Call with no `values` to read them: each field's name, label, type, help, whether it is set, and its "
            "value (password fields only say whether they are set). To change, pass `values` mapping field names to "
            "new values, or null to clear one; fields you leave out keep their saved value. OMA applies the change "
            "to the app, tests it (an email setting sends a test email to the sender), and keeps the previous settings "
            "if the app refuses. You never set a password field: the person types it into the app's settings form. "
            "Ask for it with a needs_input card whose question has type app_settings and the values you know."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"values": {"type": "object", "additionalProperties": {"type": ["string", "null"]}}},
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True, "openWorldHint": True},
    }


def _configurable(binding: dict) -> bool:
    try:
        return "error" not in integration_bindings.app_config(binding, "")
    except (ConnectionError, ValueError, OSError):
        return False


def tools(app: str, binding: dict | None = None) -> list[dict]:
    spec = APPS[app]
    settings = [_settings_tool(app)] if binding and _configurable(binding) else []
    extra = [_TRACKING_TOOL] if app == "umami" else []
    properties = {
        "method": {"type": "string", "enum": list(spec.get("methods", _METHODS))},
        "path": {"type": "string", "description": "API path, beginning with /."},
        "query": {"type": "object", "additionalProperties": {"type": ["string", "number", "boolean"]}},
        "body": {"description": "JSON request body."},
    }
    if spec.get("uploads", True):
        properties["file"] = {"type": "string", "description": "Upload this file from your saves/ folder as the request body."}
    return [*settings, {
        "name": spec["tool"],
        "description": spec["description"],
        "inputSchema": {
            "type": "object",
            "properties": properties,
            "required": ["method", "path"],
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": False, "destructiveHint": True, "openWorldHint": True},
    }, *extra]


def _result(payload: dict, *, error: bool = False) -> dict:
    return {"content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False)}], **({"isError": True} if error else {})}


def _message(text: str) -> dict:
    return {"content": [{"type": "text", "text": text}], "isError": True}


def _target(app: str, url: str, path: str, query: dict) -> tuple[str, dict, dict]:
    """Return (URL, query, headers). A loopback development site is reached on 127.0.0.1 with its Host."""
    checked = site_url(url)
    if not checked:
        raise ValueError
    parsed = urlsplit(checked)
    headers = {}
    if parsed.scheme == "http":
        headers["Host"] = parsed.netloc
        parsed = parsed._replace(netloc=f"127.0.0.1:{parsed.port or 80}")
    base = parsed.geturl().rstrip("/")
    if app == "wordpress":
        # Plain permalinks are the catalog default, so address every route through rest_route.
        return base + "/", {**query, "rest_route": path}, headers
    return base + path, query, headers


def _creates_short_link(app: str, method: str, path: str) -> bool:
    return app == "shlink" and method == "POST" and path.rstrip("/") == "/rest/v3/short-urls"


def _short_links_open(url: str) -> bool:
    """Whether readers can open a short link on this address, today and later: it is baked into every post, so a
    local name or a temporary Quick Tunnel never makes one."""
    host = urlsplit(url).hostname or ""
    return not (integration_bindings._loopback_host(host) or host.endswith(".trycloudflare.com"))


def _upload(home: Path, agent: str, relative: object) -> tuple[bytes, str, str]:
    if (not isinstance(relative, str) or "\x00" in relative or relative.startswith("/")
            or any(part in ("", ".", "..") for part in relative.split("/"))):
        raise ValueError("file must be a path relative to your saves/ folder.")
    *folders, name = relative.split("/")
    if not all(_NAME.fullmatch(part) for part in (*folders, name)):
        raise ValueError("file must be a plain file name inside your saves/ folder.")
    directory = _saves_dir(home, agent)
    try:
        for part in folders:
            child = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=directory)
            os.close(directory)
            directory = child
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    except OSError:
        raise ValueError(f"There is no file saves/{relative}.") from None
    finally:
        os.close(directory)
    with os.fdopen(fd, "rb") as source:
        info = os.fstat(source.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > _MAX_UPLOAD:
            raise ValueError(f"saves/{relative} must be a regular file of at most {_MAX_UPLOAD // 1024 ** 2} MB.")
        data = source.read(_MAX_UPLOAD + 1)
    return data, name, mimetypes.guess_type(name)[0] or "application/octet-stream"


def settings(app: str, binding: dict, agent: str, arguments: dict) -> dict:
    values = arguments.get("values")
    if values is not None and (not isinstance(values, dict) or len(values) > 32 or any(
            not isinstance(key, str) or not (value is None or isinstance(value, str)) for key, value in values.items())):
        return _message("values must map setting names to strings, or null to clear one.")
    try:
        if values:
            # A password reaches the app only from the person's own settings form, never through an agent.
            current = integration_bindings.app_config(binding, agent)
            secret = sorted(name for name in values for field in current.get("fields", [])
                            if isinstance(field, dict) and field.get("name") == name and field.get("type") == "password")
            if secret:
                return _message(f"{', '.join(secret)}: you never set a password. Ask the person with a needs_input card "
                                f"whose question has type app_settings and app {app!r}; they type it into the form.")
        result = integration_bindings.app_config(binding, agent, values)
    except (ConnectionError, ValueError, OSError):
        return _message(f"The host could not reach the campaign's {app} settings. Check the app and retry.")
    if "error" in result:
        return _message(str(result["error"]))
    fields = [{key: field[key] for key in ("name", "label", "type", "options", "default", "required", "help", "set", "value")
               if key in field and not (key == "value" and field.get("type") == "password")}
              for field in result.get("fields", []) if isinstance(field, dict)]
    return _result({"fields": fields, "last_change": result.get("last_config")})


def tracking(home: Path, binding: dict, agent: str, arguments: dict) -> dict:
    domain = arguments.get("domain")
    domain = domain.strip().lower() if isinstance(domain, str) else ""
    if not _DOMAIN.fullmatch(domain):
        return _message("domain must be a website's host name, such as example.com.")
    try:
        url = urlsplit(APPS["umami"]["resolve"](home, binding)["url"])
    except (ConnectionError, ValueError):
        return _message("The campaign's umami connection is unavailable. Reconnect it in Campaign → Tools.")
    if url.scheme != "https" or (url.hostname or "").endswith((".trycloudflare.com", ".localhost")):
        return _message("Umami has no lasting public HTTPS address yet, so visitors' browsers can't reach it. The owner "
                        "gives it one in Settings → Apps → Umami → Domains, or with `oma tunnel setup` on the server. "
                        "Don't add a tag before that.")

    def request(method, **details):
        result = call(home, "umami", binding, agent, "umami_api", {"method": method, "path": "/api/websites", **details})
        return result, None if result.get("isError") else json.loads(result["content"][0]["text"])["body"]

    try:
        # Umami keeps the domain as typed; www and the bare domain are one site.
        wanted = domain.removeprefix("www.")
        result, listed = request("GET", query={"search": wanted, "pageSize": 100})
        if listed is None:
            return result
        site = next((row for row in listed["data"] if (row.get("domain") or "").lower().removeprefix("www.") == wanted), None)
        if site is None:
            result, site = request("POST", body={"name": domain, "domain": domain})
            if site is None:
                return result
        website_id = str(UUID(site["id"]))
    except (KeyError, TypeError, ValueError, AttributeError):
        return _message("Umami did not return the website. Check the app and retry.")
    return _result({"website_id": website_id, "domain": site["domain"],
                    "script": f'<script defer src="{url.geturl().rstrip("/")}/script.js" data-website-id="{website_id}"></script>'})


def call(home: Path, app: str, binding: dict, agent: str, name: str, arguments: dict) -> dict:
    if name == f"{app}_settings":
        return settings(app, binding, agent, arguments)
    if app == "umami" and name == _TRACKING_TOOL["name"]:
        return tracking(home, binding, agent, arguments)
    method, path, query = arguments.get("method"), arguments.get("path"), arguments.get("query", {})
    prefix, methods = APPS[app].get("prefix", "/"), APPS[app].get("methods", _METHODS)
    if (method not in methods or not isinstance(path, str) or len(path) > 2048 or not _PATH.fullmatch(path)
            or "//" in path or any(part in (".", "..") for part in path.split("/"))
            or not path.startswith(prefix)):
        return _message(f"Use method {', '.join(methods[:-1])} or {methods[-1]} and an API path beginning with {prefix}.")
    if "refused" in APPS[app] and APPS[app]["refused"].fullmatch(unquote(path)):
        return _message(f"The owner does this in the {app} dashboard; it can't be undone.")
    if "file" in arguments and not APPS[app].get("uploads", True):
        return _message(f"The {app} API takes no file uploads.")
    if not isinstance(query, dict) or any(not isinstance(key, str) or type(value) not in (str, int, float, bool)
                                          for key, value in query.items()):
        return _message("query must map names to strings, numbers or booleans.")
    try:
        target = APPS[app]["resolve"](home, binding)
    except (ConnectionError, ValueError):
        return _message(f"The campaign's {app} connection is unavailable. Reconnect it in Campaign → Tools.")
    if _creates_short_link(app, method, path) and not _short_links_open(target["url"]):
        return _message("Shlink has no lasting web address yet, so readers could not open its links. Use the full link "
                        "and go on with the work; don't make a card for this. The owner gives Shlink an address with "
                        "`oma tunnel setup` on the server, or with a domain in Settings → Apps.")
    request = {}
    if "file" in arguments:
        try:
            data, filename, content_type = _upload(home, agent, arguments["file"])
        except (ValueError, OSError) as error:
            return _message(str(error) if isinstance(error, ValueError) else "Your saves/ folder is not available.")
        if app == "listmonk":
            request["files"] = {"file": (filename, data, content_type)}
        else:
            request["content"] = data
            request["headers"] = {"Content-Type": content_type, "Content-Disposition": f'attachment; filename="{filename}"'}
    elif "body" in arguments:
        request["json"] = arguments["body"]
    # Shlink authenticates with its own header and Umami with a bearer; the others use HTTP basic auth.
    auth = None if app in ("shlink", "umami") else (target["username"], target.get("application_password") or target["api_token"])
    if app == "shlink":
        request["headers"] = {**request.get("headers", {}), "X-Api-Key": target["api_key"], "Accept": "application/json"}
    elif app == "umami":
        request["headers"] = {"Authorization": f"Bearer {target['api_key']}", "Accept": "application/json"}
    try:
        url, params, headers = _target(app, target["url"], path, {k: str(v).lower() if type(v) is bool else v
                                                                  for k, v in query.items()})
        headers = {**headers, **request.pop("headers", {}), "Accept-Encoding": "identity"}
        with httpx.Client(timeout=httpx.Timeout(30, write=120), trust_env=False, follow_redirects=False) as client:
            with client.stream(method, url, params=params, headers=headers, auth=auth, **request) as response:
                payload = bytearray()
                for chunk in response.iter_raw():
                    payload.extend(chunk)
                    if len(payload) > _MAX_RESPONSE:
                        break
                status = response.status_code
    except (httpx.HTTPError, ValueError):
        return _message(f"The {app} API did not respond. Check the app before retrying a write.")
    truncated = len(payload) > _MAX_RESPONSE
    text = bytes(payload[:_MAX_RESPONSE]).decode("utf-8", errors="replace")
    try:
        body = json.loads(text) if not truncated else text
    except ValueError:
        body = text
    return _result({"status": status, "body": body, **({"truncated": True} if truncated else {})}, error=status >= 400)
