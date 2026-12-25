"""The test account OMA signs in with to the brand's own product.

Some campaigns open the product itself, such as tutorials that record it. Such a campaign says so in its record
(``app_login: {url, why}``), so the Console asks for the account in the step before the first start, together with
the tools to connect, instead of when a task is already stuck on it. The account is saved once for the workspace
(``agent.vault_backends.app_logins``): the next campaign that opens the same product uses it and asks nothing.

Agents never see the password. In OMA's browsers they fill it with ``browser_vault``; a program of their own, such as
the tutorial recorder, gets it through ``app-login run``, in that program's environment only and masked in its output.
"""

from __future__ import annotations

from collections.abc import Sequence
from contextlib import contextmanager, suppress
from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from urllib.parse import quote, quote_plus, urlsplit

from agent.runtime_scope import bind_profile_scope
from agent.vault_backends.app_logins import has_store, private_dir, store, store_dir
from agent.vault_store import VaultError, VaultItemMeta, normalize_origin
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.install import (
    _campaign_config_path, _campaigns_dir, _status as _install_status, installed,
)
from hermes_cli.oma_campaigns.source import read_mapping
from terminal_backends.local import build_subprocess_env
from utils import atomic_write_bytes

logger = logging.getLogger(__name__)

AUTHOR = "oma-app-login"
CLI = "hermes --run-module hermes_cli.oma_campaigns"
CHECKS = "checks.json"
#: In the checks file, beside the logins' results: the products the owner said open without a sign-in.
_OPEN = "no_sign_in"
#: Ahead of the kickoff tasks: a wrong password should show before the work that needs it.
CHECK_PRIORITY = 10
#: The Console knows the check card by this title: blocked, it shows the account form in Approvals.
CHECK_TITLE = "Check the app sign-in"
#: Open check cards a new account replaces. A running one finishes with the account it started with.
_SUPERSEDED = {"todo", "ready", "blocked", "triage"}
_CLOSED = {"done", "archived"}
_MAX_NOTE = 300
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class AppLoginError(ValueError):
    """A refusal to show the person as it is."""


@contextmanager
def _readable():
    """A vault that can't be opened is one plain refusal, with the cause for the log."""
    try:
        yield
    except VaultError as error:
        raise AppLoginError("OMA can't open its saved sign-ins. Its key may be missing: restore it from a backup.") from error


def page_origin(url: object) -> str:
    """The site a sign-in page belongs to. Plain HTTP is for this machine only, since a password crosses it."""
    try:
        origin = normalize_origin(url if isinstance(url, str) else "")
    except VaultError:
        raise AppLoginError("Enter the full address of the sign-in page, such as https://app.example.com/login.") from None
    parts = urlsplit(origin)
    if parts.scheme != "https" and not (parts.scheme == "http" and parts.hostname in _LOCAL_HOSTS):
        raise AppLoginError("The sign-in page must use https.")
    return origin


def product(campaign: dict) -> dict | None:
    """The product the campaign signs in to, as its record names it."""
    wanted = campaign.get("app_login")
    if not isinstance(wanted, dict):
        return None
    try:
        origin = page_origin(wanted.get("url"))
    except AppLoginError:
        return None
    return {"url": wanted["url"].strip(), "origin": origin, "why": str(wanted.get("why") or "").strip()}


def need(home: Path, campaign: dict) -> dict | None:
    """The product the campaign signs in to, unless the owner said it opens without a sign-in."""
    wanted = product(campaign)
    return wanted if wanted and wanted["origin"] not in open_apps(home) else None


def _checks(home: Path) -> dict:
    try:
        data = json.loads((store_dir(home) / CHECKS).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _save_checks(home: Path, checks: dict) -> None:
    atomic_write_bytes(private_dir(home) / CHECKS, (json.dumps(checks, indent=2) + "\n").encode(), mode=0o600)


def open_apps(home: Path) -> list[str]:
    """The products the owner said open without a sign-in, so no campaign asks for an account there again."""
    origins = _checks(home).get(_OPEN)
    return [origin for origin in origins if isinstance(origin, str)] if isinstance(origins, list) else []


def mark_open(home: Path, campaign_id: str) -> None:
    wanted = need(home, _campaign(home, campaign_id))
    if wanted:
        _save_checks(home, {**_checks(home), _OPEN: sorted({*open_apps(home), wanted["origin"]})})
        _resume_waiting(home, wanted["origin"], f"The owner says {urlsplit(wanted['origin']).netloc} opens without a "
                                                "sign-in. Carry on without an account.")


def _resume_waiting(home: Path, app: str, text: str, *, besides: str | None = None) -> None:
    """Carry on with the cards that wait for this product's account, in every campaign that opens it."""
    from hermes_cli.oma_campaigns.app_login_waits import resume

    try:
        for record in installed(home):
            wanted = product(_campaign(home, record["id"]))
            if record["id"] == besides or not wanted or wanted["origin"] != app or not record["kanban_board"]:
                continue
            with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=record["kanban_board"]) as conn:
                resume(conn, text)
    except (ValueError, OSError, sqlite3.Error):
        # The owner's answer is saved; a card left waiting can still be answered in Approvals.
        logger.warning("cards that wait for the account of %s were not resumed", app, exc_info=True)


def _view(meta: VaultItemMeta, checks: dict) -> dict:
    check = checks.get(meta.id)
    return {"id": meta.id, "app": meta.label, "origin": meta.origin, "identifier": meta.identifier,
            "saved_at": meta.created_at, "check": check if isinstance(check, dict) else {"state": "pending"}}


def list_logins(home: Path) -> list[dict]:
    if not has_store(home):
        return []
    checks = _checks(home)
    with _readable():
        return [_view(meta, checks) for meta in store(home).list_items()]


def _matches(login: dict, origin: str) -> bool:
    """A product's sign-in page can live on another host, so a login also answers for the app it was saved for."""
    return origin in {login["origin"], login["app"]}


def find(home: Path, url: str) -> dict | None:
    origin = page_origin(url)
    return next((login for login in list_logins(home) if _matches(login, origin)), None)


def status(home: Path, campaign: dict) -> dict | None:
    """What the campaign needs and whether it has it: ``missing``, ``pending``, ``works`` or ``failed``."""
    wanted = need(home, campaign)
    if wanted is None:
        return None
    login = find(home, wanted["origin"])
    if login is None:
        return {**wanted, "state": "missing"}
    return {**wanted, "state": login["check"]["state"], "identifier": login["identifier"],
            **({"note": login["check"]["note"]} if login["check"].get("note") else {})}


def _campaign(home: Path, campaign_id: str) -> dict:
    try:
        path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    except ValueError:
        raise AppLoginError("Campaign not found.") from None
    if not path.is_file():  # config-reader: ok — existence check of an authored campaign record
        raise AppLoginError("Campaign not found.")
    return read_mapping(path)


def save(home: Path, campaign_id: str, *, url: object, identifier: object, password: object) -> dict:
    """Save the account for the campaign's product, replacing the one it had, and have the team try it."""
    campaign = _campaign(home, campaign_id)
    origin = page_origin(url)
    if not isinstance(identifier, str) or not 0 < len(identifier.strip()) <= 254 or not identifier.isprintable():
        raise AppLoginError("Enter the email or username of the test account.")
    if not isinstance(password, str) or not 0 < len(password) <= 256 or not password.isprintable():
        raise AppLoginError("Enter the password of the test account.")
    identifier = identifier.strip()
    wanted = product(campaign)
    app = wanted["origin"] if wanted else origin
    private_dir(home)
    vault = store(home)
    replaced = [login for login in list_logins(home) if login["app"] == app or login["origin"] == origin]
    with _readable():
        meta = vault.add_item("login", app, {
            "identifier_type": "email" if "@" in identifier else "username", "identifier": identifier,
            "password": password,
        }, origin=origin)
    # The new one is saved before the old one goes, so a failure in between never leaves the team without an account.
    checks = _checks(home)
    for login in replaced:
        vault.remove_item(login["id"])
        checks.pop(login["id"], None)
    checks[_OPEN] = [item for item in open_apps(home) if item != app]
    _save_checks(home, checks)
    try:
        _queue_check(home, campaign, origin=origin, identifier=identifier, login_id=meta.id)
    except (ValueError, OSError, sqlite3.Error):
        # The account is saved; the first start or the team lead's next review tries it.
        logger.warning("app login for %s saved, but its sign-in check was not queued", campaign_id, exc_info=True)
    _resume_waiting(home, app, f"The owner saved a test account for {urlsplit(origin).netloc}. Carry on with the step "
                               "this card waited for.", besides=campaign_id)
    return _view(meta, checks)


def remove(home: Path, login_id: object) -> None:
    if not isinstance(login_id, str) or not has_store(home) or not store(home).remove_item(login_id):
        raise AppLoginError("This sign-in was already removed.")
    checks = _checks(home)
    if checks.pop(login_id, None) is not None:
        _save_checks(home, checks)


def record_check(home: Path, url: str, state: str, note: str = "") -> dict:
    """Keep what happened when an agent signed in, for the Console to show."""
    if state not in {"works", "failed"}:
        raise AppLoginError("A check either works or failed.")
    login = find(home, url)
    if login is None:
        raise AppLoginError("No sign-in is saved for this site.")
    note = " ".join(note.split())[:_MAX_NOTE]
    if state == "failed" and not note:
        raise AppLoginError("Say in one plain sentence what the sign-in page showed.")
    checks = _checks(home)
    checks[login["id"]] = {"state": state, "at": datetime.now(UTC).isoformat(), **({"note": note} if note else {})}
    _save_checks(home, checks)
    return find(home, url) or login


def _signs_in(campaign: dict, home: Path) -> str:
    """The role that opens the product: the first one with a browser, else the team lead."""
    for agent_id in campaign.get("agents") or []:
        with suppress(ValueError, OSError):
            config = read_mapping(home / "oma" / "agents" / agent_id / "config.yaml")
            toolsets = (config.get("agent") or {}).get("enabled_toolsets") or []
            if "browser" in toolsets and "terminal" in toolsets:
                return agent_id
    return campaign["orchestrator"]


def _check_body(origin: str, identifier: str) -> str:
    return "\n".join([
        f"The owner saved a test account for {origin} ({identifier}). Sign in with it once, now, so a wrong password or "
        "an extra step shows today and not in the middle of the work that needs it.",
        "",
        f"1. Open the sign-in page on {origin} in your browser.",
        "2. Use `browser_vault` to list the saved logins and fill the one for this site. Submit the form. Never type a "
        "password yourself, and never ask for one.",
        "3. Make sure you see the product itself, signed in. If it asks for a code by email or text, shows a CAPTCHA you "
        "can't pass, or refuses the account, the sign-in failed.",
        f"4. Save the result: `{CLI} app-login checked {origin} works`, or "
        f"`{CLI} app-login checked {origin} failed --note \"<what the page showed, in one plain sentence>\"`.",
        "5. If it worked, complete this card. If it failed, block this card with `kanban_block`, kind `needs_input`, and "
        "the same sentence as its user summary: the owner sees it in Approvals with the form to save another account, "
        "and saving one queues a new check.",
        "",
        "Change nothing in the account.",
    ])


def _queue_check(home: Path, campaign: dict, *, origin: str, identifier: str, login_id: str) -> str | None:
    """Queue the card that tries the account. The cards that wait for one carry on once it signed in."""
    from hermes_cli.oma_campaigns.app_login_waits import resume

    with bind_profile_scope(home, hydrate_secrets=False):
        installed = _install_status(home, campaign["id"], campaign)
        if installed["state"] != "installed" or not installed.get("kanban_board"):
            return None  # `queue_check_at_start` asks once the campaign has a board
        board = installed["kanban_board"]
        key = f"{AUTHOR}:{campaign['id']}:{login_id}"
        with connect_closing(board=board) as conn:
            check = kanban_db.create_task(
                conn, board=board, assignee=_signs_in(campaign, home), created_by=AUTHOR, priority=CHECK_PRIORITY,
                title=CHECK_TITLE, body=_check_body(origin, identifier), workspace_kind="scratch",
                user_summary=f"Sign in to {urlsplit(origin).hostname} once with the test account you saved.",
                idempotency_key=key)
            # The account the other checks try is gone, so they would only ask the owner again. What waited for them
            # waits for this one: closing a check first would let it run with no account that works.
            for task in kanban_db.list_tasks(conn):
                if task.created_by == AUTHOR and task.status in _SUPERSEDED and task.id != check:
                    for child in kanban_db.child_ids(conn, task.id):
                        with suppress(ValueError):  # a card already at work can't be held back
                            kanban_db.link_tasks(conn, check, child, inherit_notifications=False)
                    kanban_db.archive_task(conn, task.id)
            resume(conn, f"The owner saved a test account for {urlsplit(origin).netloc}. OMA tries it once first. Then "
                         "carry on with the step this card waited for.", after=check)
            return check


def queue_check_at_start(home: Path, campaign: dict) -> None:
    """At the first start, try an account that was saved before the campaign had a board."""
    wanted = need(home, campaign)
    login = find(home, wanted["origin"]) if wanted else None
    if login and login["check"]["state"] == "pending":
        _queue_check(home, campaign, origin=login["origin"], identifier=login["identifier"], login_id=login["id"])


def _masks(password: str) -> list[str]:
    """The password as it can appear in a program's output: plain, in a URL, in JSON."""
    forms = {password, quote(password, safe=""), quote_plus(password), json.dumps(password)[1:-1],
             json.dumps(password, ensure_ascii=False)[1:-1]}
    return sorted((form for form in forms if form), key=len, reverse=True)


def run(home: Path, url: str, argv: Sequence[str]) -> int:
    """Run a program with the account in its environment, and mask the password in everything it prints."""
    if not argv:
        raise AppLoginError("Name the program to run after `--`.")
    login = find(home, url)
    if login is None:
        raise AppLoginError("No sign-in is saved for this site. The owner adds it on the campaign's Setup tab.")
    with _readable():
        password = str(store(home).resolve_secret(login["id"]).get("password") or "")
    masked = re.compile("|".join(re.escape(form) for form in _masks(password)))
    env = build_subprocess_env(scrub_secrets=False, inherit_profile_home=False, extra={
        "APP_EMAIL": login["identifier"], "APP_USERNAME": login["identifier"],
        "APP_PASSWORD": password, "APP_LOGIN_ORIGIN": login["origin"]})
    with subprocess.Popen(list(argv), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                          encoding="utf-8", errors="replace") as process:
        assert process.stdout is not None
        for line in process.stdout:
            sys.stdout.write(masked.sub("[password hidden]", line))
            sys.stdout.flush()
    return process.returncode
