"""Serve History: who did what in the campaigns, newest first (see ``hermes_cli.oma_campaigns.history``)."""

import re
import sqlite3
from urllib.parse import parse_qs

from .errors import WorkspaceError

_CAMPAIGN = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_LIMIT = re.compile(r"[0-9]{1,3}")


def history_page(root, query: str) -> dict:
    """``campaign`` narrows it to one campaign, ``before`` is the previous page's ``next_before``, ``limit`` 1–200."""
    from hermes_cli.oma_campaigns.history import CURSOR, DEFAULT_LIMIT, HistoryError, campaign_history

    params = parse_qs(query, keep_blank_values=True, max_num_fields=4)
    value = {key: values[0] for key, values in params.items()}
    if (set(params) - {"campaign", "before", "limit"} or any(len(values) != 1 for values in params.values())
            or ("campaign" in value and (len(value["campaign"]) > 64 or not _CAMPAIGN.fullmatch(value["campaign"])))
            or ("before" in value and not CURSOR.fullmatch(value["before"]))
            or ("limit" in value and not _LIMIT.fullmatch(value["limit"]))):
        raise WorkspaceError(422, "Invalid history page.")
    try:
        return campaign_history(root.parent, campaign_id=value.get("campaign"), before=value.get("before"),
                                limit=int(value.get("limit", DEFAULT_LIMIT)))
    except HistoryError as exc:
        raise WorkspaceError(exc.status, str(exc)) from None
    except (OSError, sqlite3.Error):
        raise WorkspaceError(503, "Could not read the campaigns' history. Try again.") from None
