"""The owner moves a planned post on the Console calendar.

``POST /workspace/campaigns/{id}/planned-posts/{planned}/move`` takes ``{"version", "go_live_at"}`` and returns the
planned post as the calendar shows it; one that changed since it was read is refused with 409.
"""

import re
import sqlite3

from .errors import WorkspaceError, reply_with

PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/planned-posts/([a-f0-9]{32})/move")


def move(root, campaign_id: str, planned_id: str, request) -> dict:
    if not isinstance(request, dict) or set(request) != {"version", "go_live_at"}:
        raise WorkspaceError(422, "Send the planned post's version and its new time.")
    from hermes_cli.oma_campaigns.planned_posts import move_by_owner
    from hermes_cli.oma_campaigns.publications import PublicationError

    try:
        return move_by_owner(root.parent, campaign_id, planned_id, request["version"], request["go_live_at"])
    except PublicationError as error:
        raise WorkspaceError(error.status, str(error)) from None
    except (OSError, sqlite3.Error):
        raise WorkspaceError(503, "Could not save the planned post. Try again.") from None


def route(path: str):
    """The handler for a planned post request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, *match.groups())) if match else None


def serve(handler, campaign_id: str, planned_id: str) -> None:
    def call():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        request = handler.read_update(1024)
        with handler.server.edit_lock:
            return move(handler.server.root, campaign_id, planned_id, request)

    reply_with(handler, call)
