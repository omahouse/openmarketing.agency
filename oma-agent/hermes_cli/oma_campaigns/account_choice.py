"""Validate an explicitly selected publication destination without choosing it."""

import json
from pathlib import Path

from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.storage import connect_campaign_data


def resolve(draft: dict) -> dict:
    """Keep a single explicit account, or leave the destination unset for a draft."""
    draft = {key: value for key, value in draft.items() if key != "account_choice"}
    if "account_options" not in draft:
        return draft

    base = {key: value for key, value in draft.items() if key not in ("account", "account_options")}
    options = draft["account_options"]
    # The stored schema also validates account lists used by older review records.
    validate_record("publication", {**base, "account_options": options, "account_choice": "choose"}, "Draft")
    if "account" not in draft:
        return base
    selected = draft["account"]
    validate_record("publication", {**base, "account": selected}, "Draft")
    account = next((option for option in options if option["id"] == selected["id"]), None)
    if account is None:
        raise ValueError("The requested account is not in the campaign's connected account options.")
    return {**base, "account": account}


_PICTURE_LOOKBACK = 200


def known_picture(directory: Path, draft: object) -> object:
    """Give the account its profile picture when an earlier draft for the same account had one, so Approvals shows
    the account's own face instead of its first letter."""
    if not isinstance(draft, dict) or not isinstance(account := draft.get("account"), dict):
        return draft
    if account.get("avatar_url") or not account.get("id") or not draft.get("platform"):
        return draft
    with connect_campaign_data(directory) as conn:
        rows = conn.execute("SELECT draft FROM publication_revisions ORDER BY rowid DESC LIMIT ?",
                            (_PICTURE_LOOKBACK,)).fetchall() if conn else []
    for row in rows:
        try:
            earlier = json.loads(row["draft"])
        except (TypeError, ValueError):
            continue
        known = earlier.get("account") if isinstance(earlier, dict) else None
        if (isinstance(known, dict) and earlier.get("platform") == draft["platform"]
                and known.get("id") == account["id"] and isinstance(known.get("avatar_url"), str)
                and known["avatar_url"].startswith("https://")):
            return {**draft, "account": {**account, "avatar_url": known["avatar_url"]}}
    return draft
