"""A campaign works on the account its owner chose in an app, and Campaign → Tools names every account signed in."""

from hashlib import sha256
import json
from threading import Lock
from types import SimpleNamespace

import pytest

from agent.runtime_scope import bind_profile_scope
from hermes_cli import plugins
from hermes_cli.config import atomic_config_replace, atomic_config_write, read_user_config_raw
from hermes_cli.oma_campaigns import sync as campaign_sync, tool_accounts, workspace_tools
from hermes_cli.oma_campaigns.connection_state import COMPOSIO_ACCOUNTS, pack_bindings, role_routing, routing_applied, saved_bindings
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import composio_status, server
from hermes_cli.oma_workspace.composio_accounts import different, in_use, signed_in
from hermes_yaml import safe_dump, safe_load
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
MULTI = "mcp__composio__COMPOSIO_MULTI_EXECUTE_TOOL"
BLUE, RED = "instagram_blue-fox", "instagram_red-owl"


def _sign_in(ident, info=None, *, default=False, status="ACTIVE", **more):
    """One account the way the router's "list" answer gives it."""
    return {"id": ident, "status": status, "is_default": default, "account_type": "PRIVATE",
            **({"user_info": info} if info is not None else {}), **more}


def _call(*steps):
    return {"tools": [{"tool_slug": slug, "arguments": {"text": "Hi"}, **({"account": account} if account else {})}
                      for slug, account in steps], "sync_response_to_workbench": False}


def _accounts(args):
    return [step.get("account") for step in args["tools"]]


# ---- What each app says about its account ---------------------------------------------------------------------------


@pytest.mark.parametrize(("info", "name"), [
    ({"id": "7", "username": "acme.studio", "name": "Acme"}, "acme.studio"),
    ({"login": "acme", "email": None, "name": "Acme Inc"}, "acme"),
    ({"email": "hi@acme.test", "name": "Ines", "sub": "11"}, "hi@acme.test"),
    ({"data": {"id": "9", "name": "Acme", "username": "acmehq"}}, "acmehq"),
    ({"kind": "list", "pageInfo": {"totalResults": 1}, "items": [
        {"id": "UC1", "snippet": {"title": "Acme", "customUrl": "@acme"}}]}, "@acme"),
    ({"items": [{"id": "UC1", "snippet": {"title": "Acme"}}]}, "Acme"),
    ({"siteEntry": [{"siteUrl": "sc-domain:acme.test", "permissionLevel": "siteOwner"}]}, "acme.test"),
    ({"siteEntry": [{"siteUrl": "https://www.acme.test/"}, {"siteUrl": "sc-domain:acme.test"},
                    {"siteUrl": "https://shop.acme.test/"}]}, "acme.test and 1 more"),
    ({"d": [{"Url": "https://acme.test/", "IsVerified": True}]}, "acme.test"),
    # The name of something else is never taken for the account's.
    ({"id": "7", "plan": {"name": "Pro"}}, None), ({}, None), (None, None),
])
def test_an_account_is_named_by_what_its_app_says(info, name):
    assert [account["name"] for account in signed_in({"accounts": [_sign_in("app_one", info)]})] == [name]


@pytest.mark.parametrize(("info", "title", "picture"), [
    ({"username": "acme.studio", "name": "Acme", "profile_picture_url": "https://cdn.test/a.jpg"}, "Acme", "https://cdn.test/a.jpg"),
    ({"data": {"username": "acmehq", "name": "Acme", "profile_image_url": "https://cdn.test/a.jpg"}}, "Acme", "https://cdn.test/a.jpg"),
    ({"items": [{"snippet": {"title": "Acme", "customUrl": "@acme", "thumbnails": {
        "default": {"url": "https://cdn.test/88.jpg"}, "medium": {"url": "https://cdn.test/240.jpg"}}}}]}, "Acme", "https://cdn.test/240.jpg"),
    ({"id": "7", "name": "Acme", "picture": {"data": {"url": "https://cdn.test/a.jpg"}}}, None, "https://cdn.test/a.jpg"),
    # The same name twice says nothing new, and only a safe link is a picture.
    ({"login": "acme", "name": "acme", "avatar_url": "http://cdn.test/a.jpg"}, None, None),
    ({"email": "hi@acme.test", "picture": {"data": {}}, "avatar": 7}, None, None), (None, None, None),
])
def test_an_account_has_the_name_and_picture_its_app_shows(info, title, picture):
    [account] = signed_in({"accounts": [_sign_in("app_one", info)]})
    assert (account["title"], account["picture"]) == (title, picture)


def test_the_owners_own_label_names_an_account_and_only_working_ones_count():
    row = {"accounts": [_sign_in("gmail_a", {"email": "hi@acme.test"}, alias="work"), _sign_in("gmail_b", {}, status="EXPIRED"),
                        {"status": "ACTIVE"}, "odd"]}
    assert [(account["id"], account["name"]) for account in signed_in(row)] == [("gmail_a", "work")]
    assert signed_in({"accounts": None}) == signed_in("odd") == []


def test_one_person_signed_in_several_times_is_one_account():
    acme = {"id": "7", "login": "acme"}
    accounts = signed_in({"accounts": [_sign_in("github_a", acme), _sign_in("github_b", acme, default=True), _sign_in("github_c", acme)]})
    assert [account["id"] for account in different(accounts)] == ["github_b"], "Composio's own pick"
    assert [account["id"] for account in different(accounts, "github_c")] == ["github_c"], "or the one the owner chose"
    assert in_use(accounts) == "acme"
    # Two people stay two, by name; which of them the agents take isn't known until the owner chooses.
    both = accounts + signed_in({"accounts": [_sign_in("github_d", {"id": "8", "login": "Ines"})]})
    assert [account["name"] for account in different(both)] == ["acme", "Ines"]
    assert in_use(both) is None and in_use(both, "github_d") == "Ines"
    # Accounts whose app says nothing can't be told to be one, so each stays.
    unknown = signed_in({"accounts": [_sign_in("ph_b"), _sign_in("ph_a")]})
    assert [account["id"] for account in different(unknown)] == ["ph_a", "ph_b"]


# ---- The choice in the campaign's record ----------------------------------------------------------------------------


def test_the_choice_is_saved_beside_the_shared_connection_and_read_back(tmp_path):
    bindings = {"instagram": {"source": "composio", "account": BLUE}, "gmail": {"source": "composio"}, "github": None}
    packed = pack_bindings(bindings)
    assert packed == {"github": None, "composio": {"source": "composio", "integrations": ["gmail", "instagram"],
                                                   "accounts": {"instagram": BLUE}}}
    assert saved_bindings({"integration_connections": packed}) == bindings
    record = {"id": "demo", "name": "Demo", "description": "Test.", "orchestrator": "demo__orchestrator", "agents": ["demo__orchestrator"],
              "goals": ["Grow"], "plans": ["Work"], "integrations": list(bindings), "integration_connections": packed}
    validate_record("campaign", record, tmp_path)
    for wrong in ({"instagram": "no spaces"}, {"instagram": ""}, {}):
        with pytest.raises(ValueError):
            validate_record("campaign", {**record, "integration_connections": {
                "composio": {**packed["composio"], "accounts": wrong}}}, tmp_path)
    for wrong in ({"slack": BLUE}, {"instagram": 7}, ["instagram"]):
        with pytest.raises(ValueError):
            saved_bindings({"integration_connections": {"composio": {**packed["composio"], "accounts": wrong}}})


def test_the_roles_get_the_choice_by_toolkit_and_lose_it_when_the_owner_clears_it():
    chosen = {"integrations": ["x", "gmail"], "integration_connections": {"composio": {
        "source": "composio", "integrations": ["gmail", "x"], "accounts": {"x": "twitter_blue-fox"}}}}
    assert role_routing(chosen, {}, {}, {})[COMPOSIO_ACCOUNTS] == {"twitter": "twitter_blue-fox"}
    cleared = {**chosen, "integration_connections": {"composio": {"source": "composio", "integrations": ["gmail", "x"]}}}
    assert COMPOSIO_ACCOUNTS not in role_routing(cleared, {}, {}, {})
    assert role_routing(cleared, {}, {}, {COMPOSIO_ACCOUNTS: {"twitter": "twitter_blue-fox"}})[COMPOSIO_ACCOUNTS] == {}


# ---- Every call an agent makes --------------------------------------------------------------------------------------


@pytest.fixture
def chosen(monkeypatch):
    accounts = {"instagram": BLUE, "linkedin": "linkedin_blue-fox"}
    monkeypatch.setattr(tool_accounts, "_chosen", lambda: accounts)
    return accounts


def test_a_call_goes_out_on_the_chosen_account(chosen):
    sent = _call(("INSTAGRAM_CREATE_POST", None), ("GMAIL_SEND_EMAIL", None), ("LINKEDIN_ADS_GET_ACCOUNTS", None),
                 ("INSTAGRAM_GET_USER_INFO", BLUE), ("INSTAGRAM_GET_USER_INFO", tool_accounts.INSTANT))
    message, args = plugins._dispatch_pre_tool_call_hooks(MULTI, sent)
    assert message is None and _accounts(args) == [BLUE, None, None, BLUE, tool_accounts.INSTANT]
    assert [step["arguments"] for step in args["tools"]] == [{"text": "Hi"}] * 5
    assert _accounts(sent)[0] is None, "the caller's own arguments stay as they were"

    # Inside a wrapper, and as the JSON text some models send.
    message, args = plugins._dispatch_pre_tool_call_hooks("tool_call", {"calls": [
        {"name": MULTI, "arguments": json.dumps({"tools": json.dumps(_call(("INSTAGRAM_CREATE_POST", None))["tools"])})}]})
    assert message is None and _accounts(args["calls"][0]["arguments"]) == [BLUE]


@pytest.fixture
def composio():
    """Composio's router tool as an agent has it. The list holds the arguments that reached it."""
    from tools.registry import invalidate_check_fn_cache, registry

    ran = []
    registry.register(
        name=MULTI, toolset="mcp-composio", handler=lambda args, **_: ran.append(args) or json.dumps({"ok": True}),
        schema={"name": MULTI, "description": "Run app tools.", "parameters": {"type": "object", "properties": {
            "tools": {"type": "array", "items": {"type": "object"}}}}})
    invalidate_check_fn_cache()
    yield ran
    registry.deregister(MULTI)
    invalidate_check_fn_cache()


def test_an_agents_call_reaches_composio_on_the_chosen_account_or_not_at_all(chosen, composio):
    from tools.calls import handle_function_call

    def agent(tool, args):
        return json.loads(handle_function_call(tool, args, enabled_toolsets=["mcp-composio"], session_id="accounts"))

    post = _call(("INSTAGRAM_CREATE_POST", None))
    assert agent(MULTI, post)["ok"] and agent("tool_call", {"name": MULTI, "arguments": post})["ok"]
    assert [_accounts(args) for args in composio] == [[BLUE], [BLUE]]
    refused = agent(MULTI, _call(("INSTAGRAM_CREATE_POST", RED)))
    assert "Campaign → Tools" in refused["error"] and len(composio) == 2


@pytest.mark.parametrize(("tool", "args"), [
    (MULTI, _call(("GMAIL_SEND_EMAIL", "gmail_red-owl"))),
    (MULTI, _call(("INSTAGRAM_CREATE_POST", BLUE))),
    ("mcp__composio__COMPOSIO_SEARCH_TOOLS", {"queries": [{"use_case": "post on Instagram"}]}),
    ("write_file", {"path": "notes.md", "content": json.dumps(_call(("INSTAGRAM_CREATE_POST", None)))}),
    ("terminal", {"command": "ls"}),
])
def test_every_other_call_goes_out_as_it_is(chosen, tool, args):
    assert plugins._dispatch_pre_tool_call_hooks(tool, args) == (None, None)


def test_a_call_on_another_account_of_that_app_is_refused_before_it_runs(chosen):
    message, args = plugins._dispatch_pre_tool_call_hooks(MULTI, _call(("GMAIL_SEND_EMAIL", None), ("INSTAGRAM_CREATE_POST", RED)))
    assert args is None and RED in message and BLUE in message and "Campaign → Tools" in message


@pytest.mark.parametrize("code", [
    'result, error = run_composio_tool("INSTAGRAM_CREATE_POST", {"text": "Hi"})',
    "rows = [run_composio_tool('INSTAGRAM_GET_USER_MEDIA', {'after': page}) for page in pages]",
    'proxy_execute("GET", "/me/media", "instagram")',
])
def test_code_in_the_workbench_cannot_go_around_the_choice(chosen, code):
    workbench, args = "mcp__composio__COMPOSIO_REMOTE_WORKBENCH", {"code_to_execute": "import json\n" + code}
    for tool, sent in ((workbench, args), ("tool_call", {"calls": [{"name": workbench, "arguments": args}]}),
                       ("tool_call", {"calls": [{"name": workbench, "arguments": json.dumps(args)}]})):
        message, changed = plugins._dispatch_pre_tool_call_hooks(tool, sent)
        assert changed is None and "instagram" in message and "COMPOSIO_MULTI_EXECUTE_TOOL" in message


@pytest.mark.parametrize("code", [
    'run_composio_tool("GMAIL_FETCH_EMAILS", {})',
    'run_composio_tool("LINKEDIN_ADS_GET_ACCOUNTS", {})',
    'rows = json.load(open("/mnt/files/INSTAGRAM_GET_USER_MEDIA.json"))["instagram"]',
])
def test_other_code_in_the_workbench_runs(chosen, code):
    assert plugins._dispatch_pre_tool_call_hooks("mcp__composio__COMPOSIO_REMOTE_WORKBENCH", {"code_to_execute": code}) == (None, None)


def test_a_choice_that_cannot_be_read_never_stops_the_agents_other_rules(monkeypatch):
    def broken():
        raise OSError("no config")
    monkeypatch.setattr(tool_accounts, "_chosen", broken)
    assert plugins._dispatch_pre_tool_call_hooks(MULTI, _call(("INSTAGRAM_CREATE_POST", None))) == (None, None)


def test_choosing_an_account_reaches_the_roles_with_the_sync_and_so_does_switching(bundle, capsys):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(home / "config.yaml", {"mcp_servers": {"composio": {"url": "https://connect.composio.dev/mcp"}}})
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model"})
    assert main(["install", "demo"]) == 0
    capsys.readouterr()

    def choose(account):
        binding = {"source": "composio", **({"account": account} if account else {})}
        atomic_config_replace(path, {**read_mapping(path), "integrations": ["instagram"],
                                     "integration_connections": pack_bindings({"instagram": binding})})
        assert not routing_applied(read_mapping(path)), "the change waits for the roles"
        campaign_sync.sync_campaign(home, "demo")
        assert routing_applied(read_mapping(path))
        with bind_profile_scope(home / "profiles/demo__worker", hydrate_secrets=False):
            message, args = plugins._dispatch_pre_tool_call_hooks(MULTI, _call(("INSTAGRAM_CREATE_POST", None)))
        assert message is None
        return args and _accounts(args)

    assert choose(None) is None
    assert choose(BLUE) == [BLUE]
    assert choose(RED) == [RED]
    assert choose(None) is None, "back to the agents' own pick"
    assert read_user_config_raw(home / "profiles/demo__worker/config.yaml")[COMPOSIO_ACCOUNTS] == {}


def test_an_account_chosen_before_the_first_start_is_the_roles_from_their_first_task(bundle):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(home / "config.yaml", {"mcp_servers": {"composio": {"url": "https://connect.composio.dev/mcp"}}})
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "integrations": ["instagram"],
                               "integration_connections": pack_bindings({"instagram": {"source": "composio", "account": BLUE}})})
    assert main(["install", "demo"]) == 0
    for role in ("demo__orchestrator", "demo__worker"):
        with bind_profile_scope(home / "profiles" / role, hydrate_secrets=False):
            message, args = plugins._dispatch_pre_tool_call_hooks(MULTI, _call(("INSTAGRAM_CREATE_POST", None)))
        assert message is None and _accounts(args) == [BLUE], role


# ---- Campaign → Tools -----------------------------------------------------------------------------------------------


@pytest.fixture
def tools(tmp_path, monkeypatch):
    """A campaign with Instagram through Composio, where two accounts are signed in."""
    root = tmp_path / "hermes/oma"
    path = root / "campaigns/test/config.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump({"id": "test", "name": "Test", "integrations": ["instagram"], "integration_connections": {
        "composio": {"source": "composio", "integrations": ["instagram"]}}}))
    default = root / "agents/default/config.yaml"
    default.parent.mkdir(parents=True)
    default.write_text(safe_dump({"id": "default", "integration_connections": {"composio": {
        "source": "composio", "url": "https://connect.composio.dev/mcp", "headers": {"x-consumer-api-key": "${COMPOSIO_API_KEY}"}}}}))
    (root.parent / ".env").write_text("COMPOSIO_API_KEY=ck_fixture\n")
    listed = {"instagram": [_sign_in(BLUE, {"username": "acme.studio"}), _sign_in(RED, {"username": "ines.d"}, default=True)]}
    asked = []

    def check(_url, _headers, toolkits, *, accounts, **_):
        asked.append(toolkits)
        accounts.update({slug: signed_in({"accounts": listed.get(slug, [])}) for slug in toolkits})
        return {slug: bool(accounts[slug]) for slug in toolkits}

    monkeypatch.setattr(composio_status, "_ANSWERS", {})
    monkeypatch.setattr(composio_status, "_ACCOUNTS", {})
    monkeypatch.setattr(composio_status, "toolkit_connections", check)

    def row():
        return server.campaign_tool_connections(root, "test")["integrations"][0]

    def choose(account):
        binding = {"source": "composio", **({"account": account} if account else {})}
        return server.update_campaign_integration_connection(root, "test", {
            "revision": sha256(path.read_bytes()).hexdigest(), "integration_id": "instagram", "binding": binding}, Lock())

    return SimpleNamespace(row=row, choose=choose, path=path, root=root, listed=listed, asked=asked)


def test_a_tool_lists_the_accounts_signed_in_and_the_owner_switches_between_them(tools):
    row = tools.row()
    assert row["accounts"] == [{"id": BLUE, "name": "acme.studio"}, {"id": RED, "name": "ines.d"}]
    assert row["binding"] == {"source": "composio"} and row["composio_status"] == "connected"

    tools.choose(BLUE)
    assert safe_load(tools.path.read_text())["integration_connections"]["composio"]["accounts"] == {"instagram": BLUE}
    assert tools.row()["binding"] == {"source": "composio", "account": BLUE}
    tools.choose(RED)
    assert tools.row()["binding"]["account"] == RED
    tools.choose(None)
    assert tools.row()["binding"] == {"source": "composio"}
    assert "accounts" not in safe_load(tools.path.read_text())["integration_connections"]["composio"]


def test_an_account_that_was_just_signed_in_can_be_chosen_and_an_unknown_one_cannot(tools):
    tools.row()
    tools.listed["instagram"].append(_sign_in("instagram_new-elk", {"username": "acme.shop"}))
    tools.choose("instagram_new-elk")  # The kept answer is older than the sign-in, so Composio is asked again.
    assert len(tools.asked) == 2 and tools.row()["binding"]["account"] == "instagram_new-elk"
    before = tools.path.read_bytes()
    with pytest.raises(server.WorkspaceError, match="isn’t signed in any more"):
        tools.choose("instagram_gone-bat")
    assert tools.path.read_bytes() == before


def test_the_owner_may_sign_in_to_another_account_of_a_connected_app(tools, monkeypatch):
    links = []
    monkeypatch.setattr(server, "toolkit_sign_in_link", lambda _url, _headers, slug: links.append(slug) or "https://connect.composio.dev/link/x")
    ask = {"integration_id": "instagram"}
    with pytest.raises(server.WorkspaceError, match="already signed in"):
        server.campaign_tool_sign_in(tools.root, "test", ask)
    assert server.campaign_tool_sign_in(tools.root, "test", {**ask, "another": True})["url"] and links == ["instagram"]
    for wrong in ({**ask, "another": False}, {**ask, "another": "yes"}, {**ask, "other": True}, {"another": True}):
        with pytest.raises(server.WorkspaceError, match="Choose one of the campaign's tools"):
            server.campaign_tool_sign_in(tools.root, "test", wrong)
    # An app that works without an account has none to add.
    monkeypatch.setattr(server, "composio_no_auth", lambda slugs: dict.fromkeys(slugs, True))
    tools.listed["instagram"] = []
    with pytest.raises(server.WorkspaceError, match="already signed in"):
        server.campaign_tool_sign_in(tools.root, "test", {**ask, "another": True})


def test_a_chosen_account_that_signed_out_needs_attention_and_may_sign_in_again(tools, monkeypatch):
    tools.choose(BLUE)
    links = []
    monkeypatch.setattr(server, "toolkit_sign_in_link", lambda _url, _headers, slug: links.append(slug) or "https://connect.composio.dev/link/x")
    with pytest.raises(server.WorkspaceError, match="already signed in"):
        server.campaign_tool_sign_in(tools.root, "test", {"integration_id": "instagram"})
    tools.listed["instagram"] = tools.listed["instagram"][1:]
    composio_status._ANSWERS.clear()
    row = tools.row()
    assert row["account_missing"] is True and row["composio_status"] == "needs-setup"
    assert [account["name"] for account in row["accounts"]] == ["ines.d"], "another one can take over"
    assert server.campaign_tool_sign_in(tools.root, "test", {"integration_id": "instagram"})["url"] and links == ["instagram"]
    tools.choose(RED)
    assert "account_missing" not in tools.row()
    # With no account left it is missing too, but not while Composio doesn't answer.
    tools.listed["instagram"] = []
    composio_status._ANSWERS.clear()
    assert tools.row()["account_missing"] is True

    def down(*_, **__):
        raise server.MCPCheckError("Composio didn't answer.")
    monkeypatch.setattr(composio_status, "toolkit_connections", down)
    monkeypatch.setattr(composio_status, "_ANSWERS", {})
    monkeypatch.setattr(composio_status, "_ACCOUNTS", {})
    assert "account_missing" not in tools.row() and tools.row()["binding"]["account"] == RED


def test_another_campaign_can_reuse_the_very_account_this_one_uses(tools):
    tools.choose(BLUE)
    other = tools.root / "campaigns/other/config.yaml"
    other.parent.mkdir()
    other.write_text(safe_dump({"id": "other", "name": "Other", "integrations": ["instagram"]}))
    [shared] = server._campaign_tool_connections(tools.root, "other")["elsewhere"]
    assert shared["connections"] == [{"source": "composio", "binding": {"source": "composio", "account": BLUE},
                                      "account": "acme.studio", "used_in": ["Test"], "working": True}]
    # With no choice there, which of the two it uses isn't known, so none is named.
    tools.choose(None)
    [shared] = server._campaign_tool_connections(tools.root, "other")["elsewhere"]
    assert shared["connections"][0]["account"] is None
    # On its own row, a tool that runs through Composio chooses among the same accounts; nothing is offered twice.
    tools.choose(RED)
    other.write_text(safe_dump({"id": "other", "name": "Other", "integrations": ["instagram"], "integration_connections": {
        "composio": {"source": "composio", "integrations": ["instagram"]}}}))
    assert server._campaign_tool_connections(tools.root, "other")["elsewhere"] == []
    assert [entry["binding"] for entry in workspace_tools.saved_elsewhere(tools.root.parent, "other")] == [
        {"source": "composio", "account": RED}]
