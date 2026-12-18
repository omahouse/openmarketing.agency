"""The owner's campaign instructions in the Console: read them and save them.

``GET /workspace/campaigns/{id}/instructions`` returns the text, its revision and when it was saved. ``PUT`` takes
``{"revision", "text"}``: a stale revision is refused with 409, and a save that changes the text of a started campaign
renders it, as written, into every role's SOUL at once (``hermes_cli.oma_campaigns.instructions``). A draft's roles
get it when the campaign is installed.
"""

from datetime import UTC, datetime
import re

from hermes_cli.oma_campaigns import instructions
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _status
from hermes_cli.oma_campaigns.source import read_mapping

from .errors import WorkspaceError, reply_with

PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/instructions")
_REVISION = re.compile(r"[a-f0-9]{64}")


def _status_of(home, campaign_id) -> dict:
    try:
        return _status(home, campaign_id, read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id)))
    except (FileNotFoundError, NotADirectoryError, ValueError):
        raise WorkspaceError(404, "Campaign not found.") from None


def read(root, campaign_id: str) -> dict:
    home = root.parent
    status = _status_of(home, campaign_id)
    text, revision = instructions.saved_text(home, campaign_id)
    saved = instructions.saved_at(home, campaign_id)
    return {"text": text, "revision": revision, "started": status["state"] == "installed",
            "savedAt": datetime.fromtimestamp(saved, UTC).isoformat(timespec="seconds") if saved else None,
            "maxLength": instructions.MAX_CHARS}


def update(root, campaign_id: str, request, edit_lock) -> dict:
    if (not isinstance(request, dict) or set(request) != {"revision", "text"} or not isinstance(request["text"], str)
            or not isinstance(request["revision"], str) or not _REVISION.fullmatch(request["revision"])):
        raise WorkspaceError(422, "Send the instructions with the revision you opened.")
    try:
        text = instructions.checked_text(request["text"])
    except ValueError as error:
        raise WorkspaceError(422, str(error)) from None
    home = root.parent
    with edit_lock:
        _status_of(home, campaign_id)
        try:
            instructions.save_text(home, campaign_id, text, request["revision"])
        except (instructions.StaleInstructions, instructions.CampaignBusy) as error:
            raise WorkspaceError(409, str(error)) from None
        except instructions.NotRendered as error:
            raise WorkspaceError(503, str(error)) from None
        return read(root, campaign_id)


def route(path: str):
    """The handler for an instructions request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, match[1])) if match else None


def serve(handler, campaign_id: str) -> None:
    """GET reads the campaign's instructions; PUT saves them into every role's SOUL."""
    root = handler.server.root

    def change():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        return update(root, campaign_id, handler.read_update(64 * 1024), handler.server.edit_lock)

    try:
        reply_with(handler, (lambda: read(root, campaign_id)) if handler.command == "GET" else change)
    except OSError:
        handler.reply(503, {"message": "Could not read the agent workspace."})
