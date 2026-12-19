"""The owner's time zone for the Console: read it, save the browser's zone once, or change it.

GET returns ``{"timezone": "<IANA zone or empty>"}``. POST takes ``{"timezone": zone}`` and, for the
Console's first guess, ``"onlyIfEmpty": true``, which never replaces a saved zone. A save writes the
default profile and gives the zone to every campaign role (``hermes_cli.oma_campaigns.owner_timezone``).
"""

import subprocess
import sys

from hermes_cli.oma_campaigns.owner_timezone import checked_timezone, saved_timezone

from . import managed_mcp
from .errors import WorkspaceError, reply_with
from .process import run_campaign_command

PATH = "/workspace/agents/default/timezone"


def read(root) -> dict:
    return {"timezone": saved_timezone(root.parent)}


def update(root, request, edit_lock) -> dict:
    if (not isinstance(request, dict) or request.keys() - {"onlyIfEmpty"} != {"timezone"}
            or not isinstance(request["timezone"], str) or len(request["timezone"]) > 64
            or not isinstance(request.get("onlyIfEmpty", False), bool)):
        raise WorkspaceError(422, "Choose a time zone from the list.")
    only_if_empty = request.get("onlyIfEmpty", False)
    home = root.parent
    with edit_lock:
        current = saved_timezone(home)
        # A first guess never replaces a saved zone, so it needs no check either.
        if only_if_empty and current:
            return {"timezone": current}
        try:
            zone = checked_timezone(request["timezone"])
        except ValueError:
            raise WorkspaceError(422, "Choose a time zone from the list.") from None
        command = [sys.executable, "-m", "hermes_cli.oma_campaigns.owner_timezone", zone]
        if only_if_empty:
            command.insert(-1, "--if-empty")
        try:
            run_campaign_command(root, command, {"HERMES_HOME": str(home), **managed_mcp.sync_env(home)})
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired, OSError):
            if saved_timezone(home) != zone:
                raise WorkspaceError(503, "Could not save your time zone. Try again.") from None
            # Saved, but a campaign was busy: its roles take the zone at that campaign's next sync.
            return {"timezone": zone, "rolesPending": True}
        return {"timezone": saved_timezone(home)}


def serve(handler) -> None:
    """GET reads the owner's time zone; POST saves it and gives it to every campaign role."""
    root = handler.server.root

    def change():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        return update(root, handler.read_update(1024), handler.server.edit_lock)

    try:
        reply_with(handler, (lambda: read(root)) if handler.command == "GET" else change)
    except OSError:
        handler.reply(503, {"message": "Could not read the agent workspace."})
