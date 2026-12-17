"""The owner's campaign instructions in the Console: read them and save them.

``GET /workspace/campaigns/{id}/instructions`` returns the text, its revision, what the team lead last applied and the
newest card that asks it to apply them. ``PUT`` takes ``{"revision", "text"}``: a stale revision is refused with 409,
and a save that changes the text of a started campaign queues the team lead's card
(``hermes_cli.oma_campaigns.instructions``). A draft gets its card when it first starts.
"""

import re
import sqlite3

from hermes_cli.oma_campaigns import instructions
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _status
from hermes_cli.oma_campaigns.source import read_mapping

from .errors import WorkspaceError, reply_with
from .paths import read_file

PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/instructions")
_REVISION = re.compile(r"[a-f0-9]{64}")


def _state(config: dict, text: str, revision: str) -> dict:
    return {"revision": revision, "applied": instructions.applied(config),
            "pending": instructions.pending(config, text, revision)}


def projection(data: dict, directory) -> dict:
    """The current revision and what the team lead applied, for the campaign record the Console reads."""
    try:
        text = read_file(directory, instructions.FILE)[0].decode("utf-8")
    except FileNotFoundError:
        text = ""
    except (WorkspaceError, UnicodeDecodeError):
        return {}
    return {"instructions": _state(data, text, instructions.revision_of(text))}


def _campaign(home, campaign_id) -> tuple[dict, dict]:
    try:
        config = read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id))
        return config, _status(home, campaign_id, config)
    except (FileNotFoundError, NotADirectoryError, ValueError):
        raise WorkspaceError(404, "Campaign not found.") from None


def read(root, campaign_id: str) -> dict:
    home = root.parent
    config, status = _campaign(home, campaign_id)
    text, revision = instructions.saved_text(home, campaign_id)
    started = status["state"] == "installed"
    try:
        card = instructions.latest_card(home, config, status["kanban_board"]) if started else None
    except sqlite3.Error:
        card = None  # The status shows as waiting; the text and its revision still load.
    return {"text": text, **_state(config, text, revision), "card": card, "started": started,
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
        config, status = _campaign(home, campaign_id)
        try:
            revision, changed = instructions.save_text(home, campaign_id, text, request["revision"])
        except instructions.StaleInstructions as error:
            raise WorkspaceError(409, str(error)) from None
        # Going back to the text the team lead last applied leaves nothing to do.
        if changed and status["state"] == "installed" and instructions.pending(config, text, revision):
            try:
                instructions.queue_review(home, config, status["kanban_board"])
            except sqlite3.Error:
                raise WorkspaceError(503, "The instructions are saved, but OMA couldn't ask the team lead to apply "
                                          "them. They are applied when the campaign next starts.") from None
        return read(root, campaign_id)


def route(path: str):
    """The handler for an instructions request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, match[1])) if match else None


def serve(handler, campaign_id: str) -> None:
    """GET reads the campaign's instructions; PUT saves them and asks the team lead to apply a change."""
    root = handler.server.root

    def change():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        return update(root, campaign_id, handler.read_update(64 * 1024), handler.server.edit_lock)

    try:
        reply_with(handler, (lambda: read(root, campaign_id)) if handler.command == "GET" else change)
    except OSError:
        handler.reply(503, {"message": "Could not read the agent workspace."})
