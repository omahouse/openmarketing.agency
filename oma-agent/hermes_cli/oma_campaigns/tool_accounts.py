"""The account a campaign uses in an app when several are signed in: the one the owner chose in Campaign → Tools.

Composio runs each call on the account that the call names. Every agent tool call passes ``route`` before it runs
(``hermes_cli.plugins._dispatch_pre_tool_call_hooks``), and the campaign's collectors and activity watchers pass theirs
through ``with_accounts``. So the owner's choice holds whatever a prompt, a card or an older draft says: a call that
names no account gets the chosen one, and a call that names another account of that app is refused. So is code that
calls the app inside Composio's workbench, where OMA can't set the account. An app the owner made no choice for is left
alone, and the agents pick its account as before.

``connection_state.role_routing`` writes the choices into the role's native config when the campaign syncs.
"""

from collections.abc import Mapping
from functools import lru_cache
import json
import logging
import re

from hermes_cli.oma_campaigns.connection_state import COMPOSIO_ACCOUNTS
from hermes_cli.oma_campaigns.integrations import integration_catalog

_LOG = logging.getLogger(__name__)

# The arguments that carry calls: Composio's list of tools, and the wrappers that run other tools by name.
CARRIERS = ("tools", "calls", "arguments")
# How code in Composio's workbench calls an app, and the names it quotes: a tool's slug or the app itself.
_WORKBENCH_CALL = re.compile(r"\b(run_composio_tool|proxy_execute)\b")
_QUOTED = re.compile(r"[\"']([A-Za-z0-9_]+)[\"']")
# Composio's own paid account for an app, which a call can name. It isn't one of the accounts the owner chooses from.
INSTANT = "instant_account"


class AnotherAccount(ValueError):
    """The call names an account of the app that the owner didn't choose for this campaign."""


@lru_cache(maxsize=1)
def _toolkits() -> frozenset[str]:
    return frozenset(row["composio"].lower() for row in integration_catalog().values() if row.get("composio"))


@lru_cache(maxsize=2048)
def toolkit_of(slug: str) -> str | None:
    """The app a Composio tool belongs to: the longest toolkit its slug starts with, so LINKEDIN_ADS_… isn't LinkedIn."""
    words = slug.lower().split("_")
    names = ("_".join(words[:end]) for end in range(len(words) - 1, 0, -1))
    return next((name for name in names if name in _toolkits()), None)


def _parsed(value):
    """A list or an object that the model sent as JSON text, as itself."""
    if isinstance(value, str) and value.lstrip()[:1] in ("[", "{"):
        try:
            return json.loads(value)
        except ValueError:
            pass
    return value


def with_accounts(arguments, accounts: Mapping):
    """*arguments* with the chosen account on every Composio call in them, also inside a wrapper that carries other
    calls. The same object when nothing changes. Raises AnotherAccount when a call names a different account."""
    if isinstance(arguments, (list, tuple)):
        items = [with_accounts(item, accounts) for item in arguments]
        return items if any(new is not old for new, old in zip(items, arguments)) else arguments
    if not isinstance(arguments, Mapping):
        return arguments
    slug = arguments.get("tool_slug")
    if isinstance(slug, str):
        chosen, named = accounts.get(toolkit_of(slug)), arguments.get("account")
        if not chosen or named in (chosen, INSTANT):
            return arguments
        if named:
            raise AnotherAccount(
                f"Refused: the owner chose the {toolkit_of(slug)} account this campaign uses, and {named!r} is another one. "
                f"Send the call again without `account` (OMA adds {chosen!r}). Only the owner changes it, in Campaign → "
                "Tools. Do not look for another way.")
        return {**arguments, "account": chosen}
    changed = {}
    for key in CARRIERS:  # Anything else is the tool's own content and stays exactly as it is.
        read = _parsed(arguments.get(key))
        if (new := with_accounts(read, accounts)) is not read:
            changed[key] = new
    return {**arguments, **changed} if changed else arguments


def _workbench_app(name, arguments, accounts: Mapping) -> str | None:
    """The app with a chosen account that code for Composio's workbench calls, also inside a wrapper."""
    arguments = _parsed(arguments)
    if isinstance(arguments, (list, tuple)):
        return next((app for item in arguments if (app := _workbench_app("", item, accounts))), None)
    if not isinstance(arguments, Mapping):
        return None
    name = arguments.get("name") or arguments.get("tool_slug") or name
    if "WORKBENCH" not in str(name).upper() or any(arguments.get(key) for key in CARRIERS):
        return next((app for key in CARRIERS if (app := _workbench_app(name, arguments.get(key), accounts))), None)
    code = "\n".join(value for value in arguments.values() if isinstance(value, str))
    if not _WORKBENCH_CALL.search(code):
        return None
    return next((app for word in _QUOTED.findall(code)
                 if (app := word.lower() if word.lower() in accounts else toolkit_of(word)) in accounts), None)


def _chosen() -> Mapping:
    from hermes_cli.config import load_config_readonly

    accounts = load_config_readonly().get(COMPOSIO_ACCOUNTS)
    return accounts if isinstance(accounts, Mapping) else {}


def route(tool_name: str, args) -> tuple[str | None, dict | None]:
    """``(refusal, None)``, or ``(None, changed args)``; both None when the call goes out as it is."""
    if not isinstance(args, dict) or not ("WORKBENCH" in str(tool_name).upper() or any(args.get(key) for key in CARRIERS)):
        return None, None
    try:
        accounts = _chosen()
        if accounts and (app := _workbench_app(tool_name, args, accounts)):
            raise AnotherAccount(
                f"Refused: the owner chose the {app} account this campaign uses, and OMA can't set it on calls made inside "
                "the workbench. Call the app with COMPOSIO_MULTI_EXECUTE_TOOL (`sync_response_to_workbench` saves a large "
                "answer there), then work on the saved data.")
        routed = with_accounts(args, accounts) if accounts else args
    except AnotherAccount as refused:
        _LOG.info("Refused a call on an account the owner didn't choose: %s", tool_name)
        return str(refused), None
    except Exception:
        # Composio still refuses a call that names no account when several are signed in.
        _LOG.warning("Could not apply the campaign's chosen accounts to %s.", tool_name, exc_info=True)
        return None, None
    return None, (routed if routed is not args else None)
