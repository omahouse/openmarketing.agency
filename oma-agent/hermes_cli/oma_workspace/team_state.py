"""What a campaign's team did recently, is doing now and will do next, as the Console's campaign Overview shows it.

The same live view ``campaign-state`` gives the agents (``oma_campaigns.campaign_status``), read from the campaign's
board, publications and scheduled jobs; nothing here is saved. The Overview lists every card and post in progress
except blocked cards (they wait for the person in its own deck), with the two latest done and the two soonest next,
and each column's full count for its badge.
"""

from pathlib import Path

from hermes_cli.oma_campaigns.campaign_status import CONSOLE_LIMITS, campaign_status


def projection(home: Path, campaign_id: str, data: dict, installation: str) -> dict:
    """``{"state": {...}}`` for an installed campaign; a draft has no team at work yet."""
    if installation != "installed":
        return {}
    state = campaign_status(home, campaign_id, data, limits=CONSOLE_LIMITS)
    return {"state": {"done": state["done"], "doing": state["doing"], "next": state["next"], "counts": state["counts"],
                      "awaitingApproval": state["awaiting_approval"], "asOf": state["as_of"]}}
