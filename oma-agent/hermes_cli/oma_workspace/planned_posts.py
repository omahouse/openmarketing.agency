"""The owner's planned posts, from the Console calendar and the Console's MCP tools.

Under ``/workspace/campaigns/{id}/planned-posts``, each a POST that returns the planned post as the calendar shows it:

- ``""`` adds one: ``{"go_live_at", "platform"}`` and optionally ``kind``, ``account``, ``topic`` and ``note``.
- ``/{planned}/update`` changes one: its ``version`` and the fields to change.
- ``/{planned}/remove`` takes one off the calendar: its ``version`` and optionally a ``reason``.

A planned post that changed since it was read is refused with 409.
"""

import re
import sqlite3

from .errors import WorkspaceError, reply_with

PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/planned-posts(?:/([a-f0-9]{32})/(update|remove))?")


def save(root, campaign_id: str, planned_id: str | None, action: str | None, request) -> dict:
    if not isinstance(request, dict):
        raise WorkspaceError(422, "Send the planned post as a JSON object.")
    from hermes_cli.oma_campaigns import planned_posts
    from hermes_cli.oma_campaigns.publications import PublicationError

    home, fields = root.parent, dict(request)
    try:
        if planned_id is None:
            return planned_posts.add_by_owner(home, campaign_id, fields)
        version = fields.pop("version", None)
        if action == "update":
            return planned_posts.update_by_owner(home, campaign_id, planned_id, version, fields)
        reason = fields.pop("reason", None)
        if fields:
            raise WorkspaceError(422, "Send only the planned post's version and a reason.")
        return planned_posts.remove_by_owner(home, campaign_id, planned_id, version, reason)
    except PublicationError as error:
        raise WorkspaceError(error.status, str(error)) from None
    except (OSError, sqlite3.Error):
        raise WorkspaceError(503, "Could not save the planned post. Try again.") from None


def route(path: str):
    """The handler for a planned post request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, *match.groups())) if match else None


def serve(handler, campaign_id: str, planned_id: str | None, action: str | None) -> None:
    def call():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        request = handler.read_update(16 * 1024)
        with handler.server.edit_lock:
            return save(handler.server.root, campaign_id, planned_id, action, request)

    reply_with(handler, call)
