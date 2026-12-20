"""Which Search Console and Bing Webmaster properties the workspace's connected accounts hold, and which brand hosts
each one covers.

The search foundation records, for every brand host, whether a connected property covers it. Left to the model, that
check can be skipped and a connected property recorded as "not connected", so this command asks Composio directly,
through the workspace's router and read-only: it lists the connected accounts and their sites, and reads each covering
property's top queries. It never adds, verifies or connects anything.

The answer is saved under the brand: ``research/search/properties.json`` (the check, which ``validate_search.py``
holds the foundation record to) and ``research/search/queries.json`` (the query rows). When Composio isn't set up or
doesn't answer, every host is ``unknown``: OMA could not check, which is not the same as nothing being connected. The
output never carries a key, token or verification code.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
import json
from pathlib import Path
import re
from typing import Callable
from urllib.parse import urlsplit

import anyio

from hermes_cli.oma_campaigns.directory_provider import DirectoryProviderError, _tool_response
from hermes_cli.oma_workspace.custom_mcp import (COMPOSIO_CONNECTIONS, _active_accounts, _connections_payload,
                                                 _router_session)
from hermes_cli.oma_workspace.server import composio_credentials
from utils import atomic_write_text

MULTI = "COMPOSIO_MULTI_EXECUTE_TOOL"
CHECK_FILE = Path("research/search/properties.json")
QUERIES_FILE = Path("research/search/queries.json")
HOST = re.compile(r"^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$")
ACCOUNT = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,127}\Z")
MAX_ROWS, TOP_ROWS, MAX_OTHERS = 250, 10, 50
TIMEOUT = 90
# Search Console data lags two to three days; a 90-day window that ends before the lag holds only final numbers.
LAG_DAYS, WINDOW_DAYS = 3, 90
NOT_CONFIGURED = ("Composio is not set up in OMA Settings, so OMA could not check Search Console or Bing Webmaster "
                  "Tools. Record each host as unknown.")
UNREACHABLE = ("Composio did not answer, so OMA could not check Search Console or Bing Webmaster Tools. Record each "
               "host as unknown, or run the check again later.")


@dataclass(frozen=True)
class Site:
    url: str
    verified: bool
    account: str | None
    permission: str | None = None


@dataclass(frozen=True)
class Engine:
    key: str  # The field this engine fills in foundation.yaml.
    name: str
    toolkit: str
    list_sites: str
    read_queries: str
    sites: Callable[[dict, str | None], list[Site]]
    query_arguments: Callable[[str, date], dict]
    rows: Callable[[dict], list[dict]]


def _search_console_sites(payload: dict, account: str | None) -> list[Site]:
    entries = payload.get("siteEntry")
    found = []
    for entry in entries if isinstance(entries, list) else []:
        if isinstance(entry, dict) and isinstance(entry.get("siteUrl"), str):
            permission = entry.get("permissionLevel") if isinstance(entry.get("permissionLevel"), str) else None
            # An unverified user sees the property listed but can't read its data.
            found.append(Site(entry["siteUrl"], permission != "siteUnverifiedUser", account, permission))
    return found


def _bing_sites(payload: dict, account: str | None) -> list[Site]:
    # Bing lists each site's verification codes too; only the address and whether it is verified are kept.
    sites = payload.get("sites")
    return [Site(site["url"], site.get("is_verified") is True, account) for site in sites
            if isinstance(site, dict) and isinstance(site.get("url"), str)] if isinstance(sites, list) else []


def _search_console_query(url: str, today: date) -> dict:
    end = today - timedelta(days=LAG_DAYS)
    return {"site_url": url, "start_date": (end - timedelta(days=WINDOW_DAYS - 1)).isoformat(),
            "end_date": end.isoformat(), "dimensions": ["query"], "row_limit": MAX_ROWS}


def _bing_query(url: str, _today: date) -> dict:
    return {"site_url": url, "report": "top_queries"}


def _row(query: str, item: dict, position: str) -> dict:
    row = {"query": query}
    for key, source in (("clicks", "clicks"), ("impressions", "impressions"), ("ctr", "ctr"), ("position", position)):
        value = item.get(source)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            row[key] = value
    return row


def _search_console_rows(payload: dict) -> list[dict]:
    return [_row(item["keys"][0], item, "position") for item in payload.get("rows") or []
            if isinstance(item, dict) and isinstance(item.get("keys"), list) and item["keys"]
            and isinstance(item["keys"][0], str)]


def _bing_rows(payload: dict) -> list[dict]:
    return [_row(item["query"], item, "avg_impression_position") for item in payload.get("rows") or []
            if isinstance(item, dict) and isinstance(item.get("query"), str)]


ENGINES = (
    Engine("search_console", "Search Console", "google_search_console", "GOOGLE_SEARCH_CONSOLE_LIST_SITES",
           "GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY", _search_console_sites, _search_console_query,
           _search_console_rows),
    Engine("bing", "Bing Webmaster Tools", "bing_webmaster_tools", "BING_WEBMASTER_TOOLS_LIST_SITES",
           "BING_WEBMASTER_TOOLS_GET_SEARCH_PERFORMANCE", _bing_sites, _bing_query, _bing_rows),
)


def coverage(url: str, host: str) -> str | None:
    """``"host"`` when the property covers every page of ``host``, ``"part"`` when only some, else None.

    A domain property (``sc-domain:example.com``) covers the domain and all its subdomains, never another
    registrable domain. A URL-prefix property covers only the URLs that start with it, so only an ``https://``
    prefix at the root of the host covers the whole host.
    """
    if url.startswith("sc-domain:"):
        domain = url.removeprefix("sc-domain:").strip().rstrip(".").lower()
        return "host" if domain and (host == domain or host.endswith("." + domain)) else None
    try:
        parts = urlsplit(url)
        found = (parts.hostname or "").rstrip(".")
    except ValueError:
        return None
    if found != host:
        return None
    return "host" if parts.scheme == "https" and parts.path in ("", "/") else "part"


def parse_hosts(values: list[str]) -> list[str]:
    """Host names from hosts or URLs, lowercased, in order, without repeats."""
    hosts = []
    for value in values:
        text = value.strip()
        try:
            host = (urlsplit(text if "://" in text else f"//{text}").hostname or "").rstrip(".")
        except ValueError:
            host = ""
        if not HOST.match(host):
            raise ValueError(f"{value!r} is not a host name; give hosts such as www.example.com.")
        if host not in hosts:
            hosts.append(host)
    if not hosts:
        raise ValueError("Name the brand's hosts, such as www.example.com docs.example.com.")
    return hosts


async def _read(session, slug: str, arguments: dict, account: str | None) -> dict:
    tool = {"tool_slug": slug, "arguments": arguments, **({"account": account} if account else {})}
    result = await session.call_tool(MULTI, {
        "tools": [tool], "sync_response_to_workbench": False, "thought": "Read the brand's search properties.",
        "current_step": "READING_SEARCH_PROPERTIES", "current_step_metric": "1/1 tools"})
    return _tool_response(result, slug)


def _account_ids(row) -> list[str | None]:
    """Each active account's id; None asks Composio for the toolkit's default account."""
    ids = []
    for account in _active_accounts(row):
        key = account.get("id") or account.get("account_id") or account.get("connected_account_id")
        ids.append(key if isinstance(key, str) and ACCOUNT.match(key) else None)
    return list(dict.fromkeys(ids))


async def _engine(session, engine: Engine, accounts: list[str | None]) -> dict:
    """The engine's connection and its sites across every connected account."""
    if not accounts:
        return {"connection": "not_connected", "sites": []}
    sites, answered = {}, False
    for account in accounts:
        try:
            payload = await _read(session, engine.list_sites, {}, account)
        except DirectoryProviderError:
            continue
        answered = True
        for site in engine.sites(payload, account):
            sites.setdefault(site.url, site)
    if not answered:
        return {"connection": "unknown", "sites": [],
                "note": f"{engine.name} is connected, but it did not list its sites."}
    return {"connection": "connected", "sites": list(sites.values())}


async def _queries(session, engine: Engine, sites: list[Site], hosts: list[str], today: date) -> list[dict]:
    """The top queries of every verified property that covers a brand host, all or part of it."""
    found = []
    for site in sites:
        if not site.verified or not any(coverage(site.url, host) for host in hosts):
            continue
        arguments = engine.query_arguments(site.url, today)
        period = {"start": arguments["start_date"], "end": arguments["end_date"]} if "start_date" in arguments else None
        entry = {"engine": engine.key, "property": site.url, "period": period}
        try:
            rows = engine.rows(await _read(session, engine.read_queries, arguments, site.account))
        except DirectoryProviderError:
            found.append({**entry, "error": f"{engine.name} did not return query rows for {site.url}."})
            continue
        found.append({**entry, "rows": rows[:MAX_ROWS]})
    return found


async def _ask(url: str, headers: dict, hosts: list[str], today: date) -> dict:
    with anyio.fail_after(TIMEOUT):
        async with _router_session(url, headers) as session:
            # Only "list": the other actions start or remove connections.
            listed = await session.call_tool(COMPOSIO_CONNECTIONS, {
                "toolkits": [{"name": engine.toolkit, "action": "list"} for engine in ENGINES]})
            if getattr(listed, "is_error", getattr(listed, "isError", False)):
                raise ValueError("Composio connection list failed.")
            rows = {str(row.get("toolkit", name)).lower(): row
                    for name, row in _connections_payload(listed).items() if isinstance(row, dict)}
            found = {}
            for engine in ENGINES:
                answer = await _engine(session, engine, _account_ids(rows.get(engine.toolkit)))
                answer["queries"] = await _queries(session, engine, answer["sites"], hosts, today)
                found[engine.key] = answer
            return found


def _host(host: str, found: dict) -> dict:
    """One host's foundation values: verified, not_covered, not_connected or unknown, per engine."""
    row, notes = {"host": host}, []
    for engine in ENGINES:
        answer = found[engine.key]
        if answer["connection"] != "connected":
            row[engine.key] = answer["connection"]
            continue
        whole = [site.url for site in answer["sites"] if site.verified and coverage(site.url, host) == "host"]
        row[engine.key] = "verified" if whole else "not_covered"
        if whole:
            row[f"{engine.key}_properties"] = whole
        for site in answer["sites"]:
            scope = coverage(site.url, host)
            if scope and not site.verified:
                notes.append(f"{engine.name}: {site.url} is listed but not verified for the connected account, so "
                             "its data can't be read.")
            elif scope == "part":
                notes.append(f"{engine.name}: {site.url} covers only part of this host.")
    if notes:
        row["notes"] = notes
    return row


def _property(site: Site, hosts: list[str]) -> dict:
    scopes = {host: coverage(site.url, host) for host in hosts}
    whole = [host for host, scope in scopes.items() if scope == "host"]
    part = [host for host, scope in scopes.items() if scope == "part"]
    return {"property": site.url, "verified": site.verified,
            **({"permission": site.permission} if site.permission else {}),
            **({"covers": whole} if whole else {}), **({"covers_part_of": part} if part else {})}


def _engine_summary(answer: dict, hosts: list[str]) -> dict:
    mine = [site for site in answer["sites"] if any(coverage(site.url, host) for host in hosts)]
    # Properties for no given host may still be the brand's, on a host the list missed.
    others = [site.url for site in answer["sites"] if site not in mine]
    return {"connection": answer["connection"], **({"note": answer["note"]} if answer.get("note") else {}),
            "properties": [_property(site, hosts) for site in mine],
            **({"other_properties": others[:MAX_OTHERS]} if others else {})}


def _query_summary(entry: dict) -> dict:
    if "error" in entry:
        return entry
    return {**{key: value for key, value in entry.items() if key != "rows"}, "rows": len(entry["rows"]),
            "top": entry["rows"][:TOP_ROWS]}


def check(home: Path, hosts: list[str], *, today: date | None = None) -> dict:
    """Check the brand's hosts against the connected search properties, save the answer and return it."""
    hosts = parse_hosts(hosts)
    status, note = "checked", None
    unchecked = {"connection": "unknown", "sites": [], "queries": []}
    found = {engine.key: unchecked for engine in ENGINES}
    router, key = composio_credentials(home / "oma")
    if not key:
        status, note = "not_configured", NOT_CONFIGURED
    else:
        try:
            found = anyio.run(_ask, router["url"], {router["header"]: key}, hosts,
                              today or datetime.now(UTC).date())
        except Exception:
            # Router errors can echo request details, the key included; say only that Composio didn't answer.
            status, note = "unreachable", UNREACHABLE
    checked_at = datetime.now(UTC).isoformat(timespec="seconds")
    queries = [entry for engine in ENGINES for entry in found[engine.key]["queries"]]
    result = {"checked_at": checked_at, "composio": status, **({"note": note} if note else {}),
              "hosts": [_host(host, found) for host in hosts],
              **{engine.key: _engine_summary(found[engine.key], hosts) for engine in ENGINES},
              "queries": [_query_summary(entry) for entry in queries],
              "saved": [CHECK_FILE.as_posix(), QUERIES_FILE.as_posix()]}
    brand = home / "oma" / "brand"
    (brand / CHECK_FILE).parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(brand / QUERIES_FILE, json.dumps({"checked_at": checked_at, "properties": queries}, indent=2,
                                                       ensure_ascii=False) + "\n")
    atomic_write_text(brand / CHECK_FILE, json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    return result
