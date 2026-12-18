"""What a campaign's team did recently, is doing now and will do next, as the Console's campaign Overview shows it.

The same live view ``campaign-state`` gives the agents (``oma_campaigns.campaign_status``), read from the campaign's
board, publications and scheduled jobs; nothing here is saved.
"""

from pathlib import Path

from hermes_cli.oma_campaigns.campaign_status import campaign_status


def projection(home: Path, campaign_id: str, data: dict, installation: str) -> dict:
    """``{"state": {...}}`` for an installed campaign; a draft has no team at work yet."""
    if installation != "installed":
        return {}
    state = campaign_status(home, campaign_id, data)
    return {"state": {"done": state["done"], "doing": state["doing"], "next": state["next"],
                      "awaitingApproval": state["awaiting_approval"], "asOf": state["as_of"]}}
