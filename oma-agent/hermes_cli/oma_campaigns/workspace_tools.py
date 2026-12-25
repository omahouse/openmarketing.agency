"""Tools connected elsewhere in the workspace: in another campaign, or in OMA's own Settings.

Each campaign uses only the tools connected for it, and nothing here changes that: a connection is never shared or
bound by itself, and agents never bind one. When a campaign needs a tool that is already connected elsewhere, its
agents ask the owner once, and the owner chooses in Campaign → Tools to reuse that connection or connect another
account. This module tells both sides what is connected where: the tool, its source, the account's name when it is
known, and the campaigns that use it. It never holds keys, tokens or addresses.

OMA keeps one brand per workspace, so a connection in another campaign belongs to the same business; each one names
the campaigns that use it, so the owner sees where an account comes from before reusing it.
"""

import json
from pathlib import Path

from hermes_cli.oma_campaigns.connection_state import (
    COMPOSIO, WORKSPACE_ENDPOINT, default_tool_bindings, inline_endpoint_id, saved_bindings, selected_ids,
)
from hermes_cli.oma_campaigns.integrations import canonical_integration_id, integration_catalog
from hermes_cli.oma_campaigns.source import read_mapping

# How the views name the default agent: the person knows it as OMA.
DEFAULT_AGENT = "OMA"
MAX_TOOLS = 8


def _records(home: Path):
    """Each saved campaign's id and record; a campaign that can't be read is left out."""
    root = home / "oma" / "campaigns"
    if root.parent.is_symlink() or root.is_symlink() or not root.is_dir():
        return
    for directory in sorted(root.iterdir()):
        path = directory / "config.yaml"
        if directory.name.startswith(".") or directory.is_symlink() or not path.is_file() or path.is_symlink():
            continue
        try:
            yield directory.name, read_mapping(path)
        except (OSError, ValueError):
            continue


def _saveable(binding: dict) -> dict | None:
    """The binding as another campaign saves it: an inline External MCP becomes the approved endpoint it names."""
    if binding["source"] != "external-mcp" or "url" not in binding:
        return dict(binding)
    from tools.mcp_approved_http import load_endpoints

    try:
        ident = inline_endpoint_id(binding["url"], load_endpoints())
    except ValueError:
        return None
    return {"source": "external-mcp", "endpoint_id": ident} if ident else None


def saved_elsewhere(home: Path, campaign_id: str) -> list[dict]:
    """Every saved connection outside *campaign_id*, one per tool and binding, with where it is used.

    Reads only saved records: other campaigns' sources, and the apps the person gave OMA in Settings.
    """
    found: dict[tuple[str, str], dict] = {}

    def add(tool: str, binding: dict, where: str) -> None:
        if tool not in integration_catalog() or tool == COMPOSIO or (binding := _saveable(binding)) is None:
            return
        entry = found.setdefault((tool, json.dumps(binding, sort_keys=True)),
                                 {"tool": tool, "binding": binding, "used_in": []})
        if where not in entry["used_in"]:
            entry["used_in"].append(where)

    for other, record in _records(home):
        if other == campaign_id:
            continue
        try:
            selected, bindings = set(selected_ids(record)), saved_bindings(record)
        except ValueError:
            continue
        name = record.get("name") if isinstance(record.get("name"), str) and record["name"].strip() else other
        for tool, binding in bindings.items():
            if binding and tool in selected:
                add(tool, binding, name.strip())
    try:
        default = default_tool_bindings(read_mapping(home / "oma" / "agents" / "default" / "config.yaml"))
    except (OSError, ValueError):
        default = {}
    for tool, binding in default.items():
        if binding:
            add(tool, binding, DEFAULT_AGENT)
    return list(found.values())


def connected_elsewhere(home: Path, campaign_id: str) -> set[str]:
    """The tools another campaign or OMA itself has a saved source for."""
    return {entry["tool"] for entry in saved_elsewhere(home, campaign_id)}


def composio_slugs(entries: list[dict]) -> list[str]:
    catalog = integration_catalog()
    return sorted({catalog[entry["tool"]]["composio"] for entry in entries
                   if entry["binding"]["source"] == COMPOSIO and catalog.get(entry["tool"], {}).get("composio")})


def _working(entry: dict, composio: tuple[bool, dict, str | None], accounts: dict, endpoints: dict, inventory: dict | None,
             registry: bool = True):
    """Whether the connection works now: True, False, or None when OMA couldn't check.

    *registry* says whether this process can read the private registry of the External MCPs the owner registered in
    the Console. Only the workspace server can; a campaign agent can't, so for such an endpoint it can't tell.
    """
    binding = entry["binding"]
    if binding["source"] == COMPOSIO:
        configured, connections, error = composio
        slug = integration_catalog().get(entry["tool"], {}).get("composio")
        if not configured:
            return False
        if connections.get(slug) is True and (chosen := binding.get("account")):
            return any(account["id"] == chosen for account in accounts.get(slug, []))
        return True if connections.get(slug) is True else None if error else False
    if binding["source"] == "external-mcp":
        ident = binding.get("endpoint_id")
        if ident in endpoints:
            return True
        return None if not registry and WORKSPACE_ENDPOINT.fullmatch(str(ident or "")) else False
    if inventory is None:
        return None
    from hermes_cli.oma_workspace.integration_bindings import deployment_row

    app = next((item for item in inventory.get("apps", []) if item["app_id"] == binding["app_id"]), None)
    row = deployment_row(inventory["instance_id"], app) if inventory.get("initialized") and app else None
    return bool(row and row["state"] == "running" and row["url"]
                and all(row[field] == binding[field] for field in ("instance_id", "app_id", "deployment_id")))


def describe(entries: list[dict], own: dict, *, composio: tuple[bool, dict, str | None], accounts: dict,
             endpoints: dict, inventory: dict | None, registry: bool = True) -> list[dict]:
    """The connections elsewhere, by tool, each with the account's name and whether it works now.

    *own* is this campaign's saved bindings: a connection it already uses the same way is left out, and so is every
    Composio one of a tool it runs through Composio itself, which chooses among the same accounts on its own row.
    *accounts* are those signed in through Composio, by toolkit; an External MCP is named as it was registered.
    """
    from hermes_cli.oma_workspace.composio_accounts import in_use

    catalog = integration_catalog()
    tools: dict[str, dict] = {}
    for entry in entries:
        tool, binding = entry["tool"], entry["binding"]
        if own.get(tool) == binding or binding["source"] == COMPOSIO == (own.get(tool) or {}).get("source"):
            continue
        item = catalog.get(tool, {})
        account = (in_use(accounts.get(item.get("composio"), []), binding.get("account")) if binding["source"] == COMPOSIO
                   else getattr(endpoints.get(binding.get("endpoint_id")), "name", None)
                   if binding["source"] == "external-mcp" else None)
        row = tools.setdefault(tool, {"id": tool, "name": item.get("name", tool), "composio": item.get("composio"),
                                      "connections": []})
        row["connections"].append({"source": binding["source"], "binding": binding, "account": account,
                                   "used_in": entry["used_in"],
                                   "working": _working(entry, composio, accounts, endpoints, inventory, registry)})
    return list(tools.values())


def _inventory(entries: list[dict]) -> dict | None:
    if not any(entry["binding"]["source"] == "oma-managed" for entry in entries):
        return None
    from hermes_cli.oma_workspace.integration_bindings import load_inventory

    try:
        return load_inventory()
    except ConnectionError:
        return None


def _requested(tools: list[str] | None) -> list[str]:
    if tools is None:
        return []
    if not (isinstance(tools, list) and len(tools) <= MAX_TOOLS
            and all(isinstance(tool, str) and tool.strip() for tool in tools)):
        raise ValueError(f"Name at most {MAX_TOOLS} tool ids.")
    named = list(dict.fromkeys(canonical_integration_id(tool.strip().lower()) for tool in tools))
    unknown = [tool for tool in named if tool not in integration_catalog() or tool == COMPOSIO]
    if unknown:
        raise ValueError(f"{', '.join(unknown)}: not a tool OMA knows; use the ids Campaign → Tools uses (e.g. github).")
    return named


def view(home: Path, campaign_id: str, tools: list[str] | None = None) -> dict:
    """What a campaign's agents read before they give the owner work by hand for lack of a tool.

    Lists each tool connected elsewhere that this campaign has no saved source for (or only *tools*), with where it is
    used and the account's name, and says how to ask the owner for it. Asks Composio whether its accounts work.
    """
    from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
    from hermes_cli.oma_workspace import external_mcp, server

    record = read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id))
    selected, own = selected_ids(record), saved_bindings(record)
    requested = _requested(tools)
    entries = [entry for entry in saved_elsewhere(home, campaign_id)
               if not requested or entry["tool"] in requested]
    slugs = composio_slugs(entries)
    composio = server.query_campaign_composio(home / "oma", slugs) if slugs else (True, {}, None)
    endpoints = server._external_endpoint_choices(home)
    described = {row["id"]: row for row in describe(
        entries, own, composio=composio, accounts=server.composio_accounts(home / "oma", slugs) if slugs else {},
        endpoints=endpoints, inventory=_inventory(entries), registry=external_mcp.available(home))}
    catalog = integration_catalog()
    listed = requested or [tool for tool in described if not own.get(tool)]
    result = []
    for tool in listed:
        here = "connected" if own.get(tool) else "no source yet" if tool in selected else "not added"
        connections = [{"source": item["source"], "account": item["account"], "used_in": item["used_in"],
                        "works": item["working"]} for item in described.get(tool, {}).get("connections", [])]
        result.append({"id": tool, "name": catalog.get(tool, {}).get("name", tool), "this_campaign": here,
                       "elsewhere": connections})
    return {
        "campaign_id": campaign_id,
        "tools": result,
        **({"composio": composio[2]} if composio[2] else {}),
        "next": ("A tool with a connection elsewhere whose works is true, or null (OMA can't check it from here), is "
                 "one the owner can add here: don't hand them the work. "
                 "Block the card that needs it with kanban_block, kind needs_input and tools: [<id>]; in the reason, "
                 "name the tool, the account and the campaign that uses it, and say they can use that connection or "
                 "connect another account in Campaign → Tools. The card resumes by itself once the tool is connected. "
                 "Never connect or add tools yourself."),
    }
