"""One test account for the product: saved once, tried at once, used by every campaign agent, never shown."""

import json
from pathlib import Path
import sys

import pytest

from agent.file_safety import get_read_block_error, is_write_denied
from agent.runtime_scope import bind_profile_scope
from agent.vault_backends.app_logins import AppLoginBackend, store_dir
from agent.vault_backends.base import backend_for_handle, enabled_backends
from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import app_logins, waiting
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_workspace import server
from hermes_cli.oma_workspace.blocked_tasks import blocker
from hermes_cli.oma_workspace.errors import WorkspaceError
from hermes_yaml import safe_dump, safe_load
from plugins.kanban.dashboard.plugin_api import _compact_task_detail
import tools.kanban_tools  # registers the kanban tools
from tools.registry import registry

BOARD = "campaign-tutorials"
APP = "https://app.tallyloop.example"
PASSWORD = 'p&ss "w0rd"/9'


@pytest.fixture
def home(tmp_path, monkeypatch):
    home = tmp_path / "hermes"
    _write(home, "campaigns/tutorials", {
        "id": "tutorials", "name": "Tutorials", "description": "Tutorials of the app.",
        "kanban_board": BOARD, "orchestrator": "tutorials__orchestrator",
        "agents": ["tutorials__orchestrator", "tutorials__researcher", "tutorials__producer"],
        "app_login": {"url": f"{APP}/dashboard", "why": "The tutorials record the app."},
    })
    for role, toolsets in {"orchestrator": ["file"], "researcher": ["web", "browser"],
                           "producer": ["terminal", "browser"]}.items():
        _write(home, f"agents/tutorials__{role}", {"id": f"tutorials__{role}", "agent": {"enabled_toolsets": toolsets}})
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(app_logins, "_install_status", lambda *_: {"state": "installed", "kanban_board": BOARD})
    with bind_profile_scope(home, hydrate_secrets=False):
        kb.create_board(BOARD)
    return home


def _write(home, folder, record):
    path = home / "oma" / folder / "config.yaml"
    path.parent.mkdir(parents=True)
    path.write_text(safe_dump(record))


def _campaign(home):
    return app_logins._campaign(home, "tutorials")


def _cards(home):
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        return [task for task in kb.list_tasks(conn, include_archived=True) if task.created_by == app_logins.AUTHOR]


def _save(home, **changes):
    return app_logins.save(home, "tutorials", **{
        "url": f"{APP}/login", "identifier": "demo@tallyloop.example", "password": PASSWORD, **changes})


def test_a_saved_account_is_tried_at_once_by_the_role_that_opens_the_product(home):
    assert app_logins.status(home, _campaign(home))["state"] == "missing"
    assert not store_dir(home).exists(), "reading never creates a vault"

    login = _save(home)
    assert PASSWORD not in json.dumps(login) and login["check"] == {"state": "pending"}
    [card] = _cards(home)
    assert card.assignee == "tutorials__producer" and card.priority > 0
    assert "browser_vault" in card.body and PASSWORD not in card.body
    assert PASSWORD.encode() not in b"".join(path.read_bytes() for path in store_dir(home).iterdir() if path.is_file())

    app_logins.record_check(home, f"{APP}/anything", "failed", "It asks for a code\nby email.")
    assert app_logins.status(home, _campaign(home)) == {
        "url": f"{APP}/dashboard", "origin": APP, "why": "The tutorials record the app.", "state": "failed",
        "identifier": "demo@tallyloop.example", "note": "It asks for a code by email."}
    app_logins.record_check(home, APP, "works")
    assert app_logins.status(home, _campaign(home))["state"] == "works"


def test_agents_cannot_read_or_rewrite_the_store_with_file_tools(home):
    _save(home)
    role = home / "profiles" / "tutorials__producer"
    role.mkdir(parents=True)
    with bind_profile_scope(role, hydrate_secrets=False):
        for name in ("vault.key", "vault.json.enc", "checks.json"):
            path = store_dir(home) / name
            assert path.is_file()
            assert "credential vault" in (get_read_block_error(str(path)) or "")
            assert is_write_denied(str(path))


def test_the_store_and_the_vault_folder_above_it_are_owner_only(home):
    _save(home)
    for folder in (store_dir(home), store_dir(home).parent):
        assert folder.stat().st_mode & 0o777 == 0o700, folder
    for name in ("vault.key", "vault.json.enc", "checks.json"):
        assert (store_dir(home) / name).stat().st_mode & 0o077 == 0, name


def test_saving_for_a_campaign_that_has_not_started_queues_no_card_and_reports_no_error(home, monkeypatch):
    from hermes_cli.oma_campaigns.install import _status

    monkeypatch.setattr(app_logins, "_install_status", _status)
    assert _save(home)["check"] == {"state": "pending"}
    assert _cards(home) == []
    # A record OMA can't read stops only the check, never the save.
    record = home / "oma/campaigns/tutorials/config.yaml"
    record.write_text(record.read_text().replace("name: Tutorials", "name: ''"))
    assert _save(home, identifier="other")["identifier"] == "other"
    assert [login["identifier"] for login in app_logins.list_logins(home)] == ["other"]


def test_a_failed_check_waits_in_approvals_until_a_new_account_replaces_it(home):
    _save(home)
    [first] = _cards(home)
    assert first.title == app_logins.CHECK_TITLE and "kanban_block" in first.body and "needs_input" in first.body
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        assert kb.block_task(conn, first.id, reason="It asks for a code by email.", kind="needs_input")
    _save(home, identifier="second@tallyloop.example")
    by_id = {card.id: card for card in _cards(home)}
    assert by_id[first.id].status == "archived", "the old account's question is closed"
    [new] = [card for card in by_id.values() if card.id != first.id]
    assert new.status != "archived" and "second@tallyloop.example" in new.body


def test_a_new_account_replaces_the_old_one_and_starts_unchecked(home):
    _save(home)
    app_logins.record_check(home, APP, "failed", "Wrong password.")
    # The sign-in page of a product can live on another site than the product.
    _save(home, url="https://auth.tallyloop.example/login", identifier="demo")
    [login] = app_logins.list_logins(home)
    assert (login["app"], login["origin"], login["identifier"]) == (APP, "https://auth.tallyloop.example", "demo")
    assert app_logins.status(home, _campaign(home))["state"] == "pending"
    assert [card.status for card in _cards(home)].count("archived") == 1 and len(_cards(home)) == 2

    app_logins.remove(home, login["id"])
    assert app_logins.status(home, _campaign(home))["state"] == "missing"
    with pytest.raises(app_logins.AppLoginError, match="already removed"):
        app_logins.remove(home, login["id"])


def test_every_campaign_role_fills_it_by_handle(home):
    role = home / "profiles" / "tutorials__producer"
    role.mkdir(parents=True)
    with bind_profile_scope(role, hydrate_secrets=False):
        assert not any(isinstance(backend, AppLoginBackend) for backend in enabled_backends())
    _save(home)
    with bind_profile_scope(role, hydrate_secrets=False):
        [backend] = [backend for backend in enabled_backends() if isinstance(backend, AppLoginBackend)]
        [meta] = backend.list_items()
        assert (meta.origin, meta.identifier) == (APP, "demo@tallyloop.example")
        assert backend_for_handle(meta.id).resolve_password(meta.id) == PASSWORD
        assert backend.get_meta(meta.id) == meta and backend.get_meta("oma_app_vault_missing") is None


def test_a_program_gets_the_account_and_its_output_is_masked(home, capfd):
    _save(home)
    script = ("import os, json, urllib.parse as u; p = os.environ['APP_PASSWORD']; "
              "print(os.environ['APP_EMAIL'], os.environ['APP_LOGIN_ORIGIN'], len(p)); "
              "print('plain', p); print('url', u.quote(p, safe='')); print(json.dumps({'p': p})); raise SystemExit(3)")
    assert app_logins.run(home, APP, [sys.executable, "-c", script]) == 3
    out = capfd.readouterr().out
    assert f"demo@tallyloop.example {APP} {len(PASSWORD)}" in out
    assert out.count("[password hidden]") == 3 and "w0rd" not in out
    with pytest.raises(app_logins.AppLoginError, match="Setup tab"):
        app_logins.run(home, "https://other.example", ["true"])


@pytest.mark.parametrize("changes, message", [
    ({"url": "app.tallyloop.example"}, "full address"),
    ({"url": "http://app.tallyloop.example/login"}, "must use https"),
    ({"url": None}, "full address"),
    ({"identifier": "  "}, "email or username"),
    ({"password": ""}, "password"),
    ({"password": "two\nlines"}, "password"),
])
def test_an_unusable_account_is_refused_before_anything_is_saved(home, changes, message):
    with pytest.raises(app_logins.AppLoginError, match=message):
        _save(home, **changes)
    assert app_logins.list_logins(home) == [] and _cards(home) == []


def test_a_local_app_may_use_plain_http(home):
    assert _save(home, url="http://localhost:5002/login")["origin"] == "http://localhost:5002"


def test_an_account_saved_before_the_campaign_had_a_board_is_tried_at_the_first_start(home, monkeypatch):
    monkeypatch.setattr(app_logins, "_install_status", lambda *_: {"state": "draft", "kanban_board": None})
    _save(home)
    assert _cards(home) == []
    monkeypatch.setattr(app_logins, "_install_status", lambda *_: {"state": "installed", "kanban_board": BOARD})
    app_logins.queue_check_at_start(home, _campaign(home))
    app_logins.queue_check_at_start(home, _campaign(home))
    assert len(_cards(home)) == 1

    # An account that already works for another campaign is used as it is.
    app_logins.record_check(home, APP, "works")
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=BOARD) as conn:
        kb.archive_task(conn, _cards(home)[0].id)
    app_logins.queue_check_at_start(home, _campaign(home))
    assert [card for card in _cards(home) if card.status != "archived"] == []


def test_a_product_that_needs_no_sign_in_is_asked_about_once(home):
    assert server.update_campaign_app_login(home / "oma", "tutorials", {"no_sign_in": True}) == {}
    assert app_logins.open_apps(home) == [APP]
    assert app_logins.status(home, _campaign(home)) is None and waiting.app_login(home, _campaign(home)) is None
    assert server.campaign_app_login(home, _campaign(home))["appLogin"]["noSignIn"] is True
    assert app_logins.list_logins(home) == []

    # The owner changes their mind: an account saved later is used.
    _save(home)
    assert app_logins.open_apps(home) == [] and app_logins.status(home, _campaign(home))["state"] == "pending"
    assert server.campaign_app_login(home, _campaign(home))["appLogin"]["noSignIn"] is False


def test_an_unreadable_vault_never_hides_the_campaign(home):
    _save(home)
    (store_dir(home) / "vault.json.enc").write_bytes(b"damaged")
    with pytest.raises(app_logins.AppLoginError, match="can't open"):
        app_logins.list_logins(home)
    assert server.campaign_app_login(home, _campaign(home))["appLogin"]["saved"] is None


def test_the_chat_and_the_console_learn_what_is_missing(home):
    asked = waiting.app_login(home, _campaign(home))
    assert asked["state"] == "missing" and asked["form"].endswith("/campaigns/tutorials?view=settings#app-sign-in")
    assert server.campaign_app_login(home, _campaign(home))["appLogin"]["saved"] is None
    assert server.campaign_app_login(home, {"id": "posts"}) == {}

    root = home / "oma"
    request = {"url": f"{APP}/login", "identifier": "demo@tallyloop.example", "password": PASSWORD}
    assert server.update_campaign_app_login(root, "tutorials", request) == {}
    projected = server.campaign_app_login(home, _campaign(home))
    assert projected["appLogin"]["saved"]["state"] == "pending" and PASSWORD not in json.dumps(projected)
    assert waiting.app_login(home, _campaign(home)) is None

    with pytest.raises(WorkspaceError, match="must use https") as refused:
        server.update_campaign_app_login(root, "tutorials", {**request, "url": "http://tallyloop.example"})
    assert refused.value.status == 422
    for bad in ({}, {"url": APP}, {**request, "extra": 1}, []):
        with pytest.raises(WorkspaceError, match="Enter the sign-in page"):
            server.update_campaign_app_login(root, "tutorials", bad)
    assert server.update_campaign_app_login(root, "tutorials", {"remove": projected["appLogin"]["saved"]["id"]}) == {}
    assert app_logins.list_logins(home) == []


@pytest.mark.parametrize("url, valid", [
    (f"{APP}/dashboard", True), ("http://localhost:5002", True), ("http://127.0.0.1:5001/upload", True),
    ("http://app.tallyloop.example", False), ("app.tallyloop.example", False), ("https://", False),
])
def test_the_campaign_record_names_a_usable_address(tmp_path, url, valid):
    record = yaml_example()
    record["app_login"]["url"] = url
    if valid:
        validate_record("campaign", record, tmp_path / "tutorials.yaml")
        assert app_logins.product(record)["url"] == url
    else:
        with pytest.raises(ValueError):
            validate_record("campaign", record, tmp_path / "tutorials.yaml")
        assert app_logins.product(record) is None


def yaml_example():
    """The tutorials play's own example campaign, which shows authors the field."""
    play = Path(__file__).parents[2] / "oma-bundle/skills/oma/oma-campaigns/plays/tutorials/example.md"
    return safe_load(play.read_text(encoding="utf-8").split("```yaml\n")[1].split("```")[0])


# --- a card that waits for the account ---

STEPS = ("No test account is saved for app.tallyloop.example, so this task can't finish.\n\n1. Open the campaign's Setup "
         'tab.\n2. Under "App sign-in", choose "Add account".')


@pytest.fixture
def worker(home, monkeypatch):
    """Starts a card as the producer and returns its ID."""
    record = home / "oma/campaigns/tutorials/config.yaml"
    record.write_text(safe_dump({**safe_load(record.read_text()), "installation_state": "installed"}))
    monkeypatch.setattr(app_logins, "installed", lambda _home: [{"id": "tutorials", "kanban_board": BOARD}])
    monkeypatch.setenv("HERMES_KANBAN_BOARD", BOARD)
    monkeypatch.setenv("HERMES_PROFILE", "tutorials__producer")

    def start():
        with connect_closing(board=BOARD) as conn:
            task_id = kb.create_task(conn, title="Write the product notes", assignee="tutorials__producer")
            claim = kb.claim_task(conn, task_id, expect_assignee="tutorials__producer")
        monkeypatch.setenv("HERMES_KANBAN_TASK", task_id)
        monkeypatch.setenv("HERMES_KANBAN_RUN_ID", str(claim.current_run_id))
        return task_id

    return start


def _block(**args):
    return json.loads(registry.dispatch("kanban_block", {
        "reason": STEPS, "user_summary": "Save a test account.", "kind": "needs_input", **args}))


def _card(task_id):
    with connect_closing(board=BOARD) as conn:
        task = kb.get_task(conn, task_id)
        detail = _compact_task_detail(conn, task)
        return task.status, blocker(detail["task"], detail), kb.parent_ids(conn, task_id)


@pytest.mark.parametrize("args, reason", [
    ({"app_login": True}, "OMA needs a test account for app.tallyloop.example.\n\nUse one with sample data, not your own."),
    ({}, STEPS),  # A worker that only wrote it in words.
])
def test_a_card_without_an_account_asks_for_it_and_carries_on_once_it_was_tried(home, worker, args, reason):
    waits = worker()
    assert _block(**args)["status"] == "blocked"
    other = worker()
    _block(reason="Which plan do the tutorials show?", options=["Free", "Team"])
    status, shown, _ = _card(waits)
    assert status == "blocked" and shown["block"]["appLogin"] is True and shown["blockReason"] == reason
    assert _card(other)[1]["block"]["appLogin"] is False

    _save(home, password="wrong")
    [check] = _cards(home)
    assert _card(waits)[::2] == ("todo", [check.id]), "it waits for the check, not for the person"
    assert _card(other)[0] == "blocked"

    # The first account doesn't work: the card must not run before one does.
    with connect_closing(board=BOARD) as conn:
        assert kb.block_task(conn, check.id, reason="Wrong password.", kind="needs_input")
    _save(home)
    [check] = [card for card in _cards(home) if card.status != "archived"]
    assert _card(waits)[0] == "todo"
    with connect_closing(board=BOARD) as conn:
        assert kb.complete_task(conn, check.id, result="Signed in.", force=True)
        kb.recompute_ready(conn)
    assert _card(waits)[0] == "ready"


def test_a_card_that_waits_for_an_account_carries_on_when_the_product_needs_none(home, worker):
    waits = worker()
    _block(app_login=True)
    app_logins.mark_open(home, "tutorials")
    assert _card(waits)[0] == "ready"


def test_a_failed_account_is_asked_for_on_one_card_only(home, worker):
    waits = worker()
    _save(home)
    assert "saved already" in _block(app_login=True)["error"], "a saved account is used, not asked for again"
    [check] = _cards(home)
    app_logins.record_check(home, APP, "failed", "It asks for a code by email.")
    assert _block(app_login=True)["status"] == "todo"
    assert _card(waits)[::2] == ("todo", [check.id])
