"""A campaign's agents and its Tools tab see the tools other campaigns and OMA connect: the account, where it is used
and whether it works, never a key, token or address. Nothing is bound by reading it."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from hermes_cli.oma_campaigns import workspace_tools
from hermes_cli.oma_campaigns.workspace_tools import connected_elsewhere, view
from hermes_cli.oma_workspace import external_mcp, integration_bindings, server

ENDPOINT = "workspace_" + "a" * 32
INSTANCE, DEPLOYMENT = "inst_" + "b" * 12, "c" * 8 + "-" + "-".join(["d" * 4] * 3) + "-" + "e" * 12
MANAGED = {"source": "oma-managed", "instance_id": INSTANCE, "app_id": "wordpress", "deployment_id": DEPLOYMENT}
SECRETS = ("sk-secret", "token=", "https://", "Bearer", "ak_fixture")


def _campaign(home: Path, campaign_id: str, name: str, tools: list[str], connections: dict | None = None) -> Path:
    directory = home / "oma" / "campaigns" / campaign_id
    directory.mkdir(parents=True, exist_ok=True)
    record = {"id": campaign_id, "name": name, "description": "Test.", "orchestrator": f"{campaign_id}__orchestrator",
              "agents": [f"{campaign_id}__orchestrator"], "goals": ["Grow"], "plans": ["Work"], "integrations": tools,
              **({"integration_connections": connections} if connections is not None else {})}
    (directory / "config.yaml").write_text(json.dumps(record), encoding="utf-8")
    return directory / "config.yaml"


def _account(ident: str, name: str | None) -> dict:
    return {"id": ident, "name": name, "default": False, "person": name}


@pytest.fixture
def workspace(tmp_path, monkeypatch):
    """Directory Listings has GitHub without a source; Search Content and Technical SEO connect GitHub and WordPress,
    and OMA runs the WordPress app from Settings."""
    home = tmp_path / ".hermes"
    _campaign(home, "listings", "Directory Listings", ["github"])
    _campaign(home, "content", "Search Content", ["wordpress", "github"], {
        "wordpress": {"source": "external-mcp", "endpoint_id": ENDPOINT},
        "composio": {"source": "composio", "integrations": ["github"]}})
    _campaign(home, "seo", "Technical SEO", ["github"], {"composio": {"source": "composio", "integrations": ["github"]}})
    default = home / "oma" / "agents" / "default"
    default.mkdir(parents=True)
    (default / "config.yaml").write_text(json.dumps({"id": "default", "integration_connections": {
        "wordpress": MANAGED, "composio": {"url": "https://backend.composio.dev/tool_router/x/mcp"}}}), encoding="utf-8")
    probes = []

    def composio(_root, slugs, **_):
        probes.append(slugs)
        return True, {"github": True}, None

    monkeypatch.setattr(server, "query_campaign_composio", composio)
    signed_in = {"github": [_account("github_blue-fox", "surajbeston")]}
    monkeypatch.setattr(server, "composio_accounts", lambda _root, slugs: {slug: signed_in[slug] for slug in slugs if slug in signed_in})
    monkeypatch.setattr(server, "_external_endpoint_choices", lambda _home: {ENDPOINT: SimpleNamespace(
        name="Acme blog", url="https://blog.example.test/mcp?token=abc", headers={"Authorization": "Bearer sk-secret"})})
    monkeypatch.setattr(integration_bindings, "load_inventory", lambda: {"initialized": True, "instance_id": INSTANCE, "apps": [
        {"app_id": "wordpress", "deployment": {"deployment_id": DEPLOYMENT, "state": "running", "url": "https://wp.example.test"}}]})
    return SimpleNamespace(home=home, probes=probes, signed_in=signed_in)


def test_the_view_names_each_connection_elsewhere_and_where_it_is_used(workspace):
    result = view(workspace.home, "listings")
    tools = {tool["id"]: tool for tool in result["tools"]}
    assert tools["github"] == {"id": "github", "name": "GitHub", "this_campaign": "no source yet", "elsewhere": [
        {"source": "composio", "account": "surajbeston", "used_in": ["Search Content", "Technical SEO"], "works": True}]}
    assert tools["wordpress"]["this_campaign"] == "not added"
    assert tools["wordpress"]["elsewhere"] == [
        {"source": "external-mcp", "account": "Acme blog", "used_in": ["Search Content"], "works": True},
        {"source": "oma-managed", "account": None, "used_in": ["OMA"], "works": True}]
    assert "Never connect or add tools yourself" in result["next"]
    # Composio is asked only about the toolkits a connection elsewhere uses.
    assert workspace.probes == [["github"]]


def test_the_view_holds_no_keys_tokens_or_addresses(workspace):
    text = json.dumps([view(workspace.home, "listings"),
                       server._campaign_tool_connections(workspace.home / "oma", "listings")["elsewhere"]])
    assert not [secret for secret in SECRETS if secret in text]


def test_a_campaign_does_not_see_its_own_connections_as_elsewhere(workspace):
    # Technical SEO connects GitHub the same way the others do; only WordPress is missing there.
    assert [tool["id"] for tool in view(workspace.home, "seo")["tools"]] == ["wordpress"]
    # Search Content has both tools; OMA's own WordPress app is another way, but it isn't missing there.
    assert view(workspace.home, "content")["tools"] == []
    assert connected_elsewhere(workspace.home, "seo") == {"github", "wordpress"}


def test_a_named_tool_is_listed_even_when_nothing_connects_it(workspace):
    result = view(workspace.home, "seo", ["TikTok", "wordpress-com"])
    assert [(tool["id"], tool["this_campaign"], tool["elsewhere"]) for tool in result["tools"]] == [
        ("tiktok", "not added", []), ("wordpress", "not added", [
            {"source": "external-mcp", "account": "Acme blog", "used_in": ["Search Content"], "works": True},
            {"source": "oma-managed", "account": None, "used_in": ["OMA"], "works": True}])]
    with pytest.raises(ValueError, match="not a tool OMA knows"):
        view(workspace.home, "seo", ["no-such-tool"])


def test_a_connection_that_stopped_working_says_so(workspace, monkeypatch):
    monkeypatch.setattr(server, "query_campaign_composio", lambda _root, slugs, **_: (True, {"github": False}, None))
    # The registry is readable and no longer has the endpoint: the owner revoked it.
    monkeypatch.setattr(external_mcp, "available", lambda _home: True)
    monkeypatch.setattr(server, "_external_endpoint_choices", lambda _home: {})
    tools = {tool["id"]: tool for tool in view(workspace.home, "listings")["tools"]}
    assert [item["works"] for item in tools["github"]["elsewhere"]] == [False]
    assert [item["works"] for item in tools["wordpress"]["elsewhere"]] == [False, True]
    # Composio couldn't answer: OMA can't say whether the account works.
    monkeypatch.setattr(server, "query_campaign_composio", lambda _root, slugs, **_: (True, {}, "Couldn’t check Composio."))
    result = view(workspace.home, "listings")
    assert result["composio"] == "Couldn’t check Composio."
    assert {tool["id"]: tool for tool in result["tools"]}["github"]["elsewhere"][0]["works"] is None


def test_an_agent_that_cannot_read_the_external_mcp_registry_does_not_call_it_broken(workspace, monkeypatch):
    # Only the workspace server reads the owner's registered External MCPs; a campaign agent's process can't.
    monkeypatch.setattr(external_mcp, "available", lambda _home: False)
    monkeypatch.setattr(server, "_external_endpoint_choices", lambda _home: {})
    wordpress = {tool["id"]: tool for tool in view(workspace.home, "listings")["tools"]}["wordpress"]["elsewhere"]
    external = next(item for item in wordpress if item["source"] == "external-mcp")
    assert external["works"] is None and external["used_in"] == ["Search Content"] and external["account"] is None


def test_tools_tab_offers_the_connections_elsewhere_with_the_binding_to_save(workspace):
    result = server._campaign_tool_connections(workspace.home / "oma", "listings")
    shared = {tool["id"]: tool for tool in result["elsewhere"]}
    assert shared["github"]["connections"] == [{
        "source": "composio", "binding": {"source": "composio"}, "account": "surajbeston",
        "used_in": ["Search Content", "Technical SEO"], "working": True}]
    assert [item["binding"] for item in shared["wordpress"]["connections"]] == [
        {"source": "external-mcp", "endpoint_id": ENDPOINT}, MANAGED]
    # Reading never saves a source for the campaign.
    record = json.loads((workspace.home / "oma/campaigns/listings/config.yaml").read_text())
    assert "integration_connections" not in record


def test_an_unreadable_campaign_is_left_out(workspace):
    (workspace.home / "oma/campaigns/broken").mkdir()
    (workspace.home / "oma/campaigns/broken/config.yaml").write_text("integration_connections: [", encoding="utf-8")
    _campaign(workspace.home, "odd", "Odd", ["github"], {"github": {"source": "composio", "extra": "x"}})
    entries = workspace_tools.saved_elsewhere(workspace.home, "listings")
    assert {where for entry in entries for where in entry["used_in"]} == {"Search Content", "Technical SEO", "OMA"}
