"""The accounts signed in to an app through Composio, each with the name its owner knows it by.

Composio lists every sign-in, so a person who connected the same app twice is there twice; ``different`` folds those into
one. Each app describes the account in its own words (a login, an email, a channel, the sites of a Search Console
account) and some say nothing: such an account has no name, and Composio's words in its ID (gmail_blue-fox) tell it apart.
"""

from urllib.parse import urlsplit

from hermes_cli.oma_campaigns.connection_state import ACCOUNT

# What apps call the account, most telling first.
_NAMES = ("login", "username", "handle", "screen_name", "email", "emailAddress", "customUrl", "display_name", "displayName",
          "name", "title")
# The name it goes by in public, which the Console shows over the handle or email above.
_TITLES = ("display_name", "displayName", "name", "title")
# Its picture, and what an app may wrap the link in (Facebook's picture, YouTube's thumbnails).
_PICTURES = ("profile_picture_url", "profile_image_url", "avatar_url", "avatar_URL", "avatar", "picture", "icon_img", "thumbnails")
_WRAPS = ("data", "medium", "default", "url")
# What stays the same when one person signs in twice.
_IDS = ("sub", "id", "ID", "user_id", "open_id")
# Where an app puts the account when it isn't at the top of its answer. Nothing else is looked into, so the name of a
# plan or a team is never taken for the account's.
_WITHIN = ("data", "user", "me", "viewer", "profile", "account", "channel", "items", "snippet", "response")
# Answers that list the account's websites instead: Search Console and Bing Webmaster Tools.
_SITES = (("siteEntry", "siteUrl"), ("d", "Url"))
_MAX_NAME, _MAX_PICTURE = 80, 2000


def _values(info: dict, keys: tuple[str, ...]):
    """What the answer has under *keys*, in their order: at the top first, then further inside."""
    level = [info]
    while level:
        yield from [part[key] for key in keys for part in level if key in part]
        inside = [part[key] for part in level for key in _WITHIN if part.get(key)]
        level = [item for value in inside for item in (value[:1] if isinstance(value, list) else [value]) if isinstance(item, dict)]


def _first(info: dict, keys: tuple[str, ...]) -> str | None:
    """The first of *keys* that says something."""
    return next((str(value).strip() for value in _values(info, keys)
                 if isinstance(value, (str, int)) and not isinstance(value, bool) and str(value).strip()), None)


def _picture(info: dict) -> str | None:
    """The link to the account's own picture, when its app gives a safe one."""
    for value in _values(info, _PICTURES):
        while isinstance(value, dict):
            value = next((value[key] for key in _WRAPS if key in value), None)
        if isinstance(value, str) and value.startswith("https://") and len(value) <= _MAX_PICTURE:
            return value
    return None


def _sites(info: dict) -> list[dict]:
    return next((rows for key, _ in _SITES if isinstance(info.get(key), list)
                 and (rows := [row for row in info[key] if isinstance(row, dict)])), [])


def _site_name(row: dict) -> str | None:
    """A property as a person says it: example.com for sc-domain:example.com and https://www.example.com/."""
    address = next((row[key] for _, key in _SITES if isinstance(row.get(key), str)), "").strip()
    try:
        host = urlsplit(address).hostname if "://" in address else address.removeprefix("sc-domain:")
    except ValueError:
        return None
    return (host or "").strip("/").removeprefix("www.") or None


def _name(account: dict, info: dict) -> str | None:
    alias = account.get("alias")
    if isinstance(alias, str) and alias.strip():
        return alias.strip()[:_MAX_NAME]
    if sites := list(dict.fromkeys(name for row in _sites(info) if (name := _site_name(row)))):
        return sites[0][:_MAX_NAME] + (f" and {len(sites) - 1} more" if len(sites) > 1 else "")
    name = _first(info, _NAMES)
    return name[:_MAX_NAME] if name else None


def _person(info: dict) -> str | None:
    if sites := _sites(info):
        # The same sites with the same rights read the same data, whoever signed in.
        return "sites " + str(sorted(sorted((key, str(value)) for key, value in row.items() if key in (
            "siteUrl", "permissionLevel", "Url", "IsVerified")) for row in sites))
    return _first(info, _IDS) or _first(info, _NAMES)


def signed_in(row: object) -> list[dict]:
    """The active accounts of one toolkit in the router's "list" answer: ``id``, ``name`` (None when the app doesn't say),
    ``title`` (the name it goes by, when that is another one) and ``picture`` (its link), each None when the app has none,
    ``default`` (Composio's own pick) and ``person``, equal for two sign-ins of one."""
    accounts = row.get("accounts") if isinstance(row, dict) else None
    found = []
    for account in accounts if isinstance(accounts, list) else []:
        if (not isinstance(account, dict) or str(account.get("status", "")).lower() != "active"
                or not isinstance(account.get("id"), str) or not ACCOUNT.fullmatch(account["id"])):
            continue
        info = account["user_info"] if isinstance(account.get("user_info"), dict) else {}
        name, title = _name(account, info), _first(info, _TITLES)
        found.append({"id": account["id"], "name": name, "title": title[:_MAX_NAME] if title and title != name else None,
                      "picture": _picture(info), "default": account.get("is_default") is True, "person": _person(info)})
    return found


def different(accounts: list[dict], chosen: str | None = None) -> list[dict]:
    """The accounts the owner can tell apart, by name. Of several sign-ins of one person: the chosen one, else Composio's
    default, else the last one listed."""
    kept = {}
    for account in sorted(accounts, key=lambda item: (item["id"] == chosen, item["default"])):
        kept[account["person"] or account["id"]] = account
    return sorted(kept.values(), key=lambda item: (item["name"] is None, (item["name"] or "").lower(), item["id"]))


def in_use(accounts: list[dict], chosen: str | None = None) -> str | None:
    """The name of the account that runs the work: the chosen one, or the only one there is. None when the agents pick
    among several, or when the app doesn't name it."""
    known = different(accounts, chosen)
    if chosen:
        return next((account["name"] for account in known if account["id"] == chosen), None)
    return known[0]["name"] if len(known) == 1 else None
