"""The owner's campaign instructions in the Console: read them, save them, see what each version changed, undo or apply.

``GET /workspace/campaigns/{id}/instructions`` returns the text in effect, its revision, when it was saved, and the
version history (newest first). ``PUT`` takes ``{"revision", "text"}``: a stale revision is refused with 409, and a
save that changes the text adds a version and queues the team lead's card (``hermes_cli.oma_campaigns.instructions``).
``GET .../instructions/versions/{n}`` returns what version *n* changed, in the instructions and in each affected
teammate's SOUL, as line diffs. ``POST .../instructions/undo`` and ``.../apply`` take ``{"version"}``.
"""

from datetime import UTC, datetime
from difflib import SequenceMatcher
import re

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import instructions
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _status
from hermes_cli.oma_campaigns.source import read_mapping

from .errors import WorkspaceError, reply_with

PATH = re.compile(r"/workspace/campaigns/([a-z0-9]+(?:-[a-z0-9]+)*)/instructions"
                  r"(?:/(undo|apply)|/versions/([1-9][0-9]{0,8}))?")
_REVISION = re.compile(r"[a-f0-9]{64}")
# The instructions error that matches each status; NotRendered and UnknownVersion are ValueErrors, so they go first.
_STATUSES = ((instructions.NotRendered, 503), (instructions.UnknownVersion, 404),
             ((instructions.StaleInstructions, instructions.CampaignBusy, instructions.Conflict), 409),
             (ValueError, 422))


def _status_of(home, campaign_id) -> dict:
    try:
        return _status(home, campaign_id, read_mapping(_campaign_config_path(_campaigns_dir(home), campaign_id)))
    except (FileNotFoundError, NotADirectoryError, ValueError):
        raise WorkspaceError(404, "Campaign not found.") from None


def _workspace_error(error: ValueError) -> WorkspaceError:
    status = next(status for kind, status in _STATUSES if isinstance(error, kind))
    return WorkspaceError(status, str(error))


def hunks(before: str, after: str) -> list[dict]:
    """A line diff of *before* → *after*: equal, insert, delete and replace runs with 1-based start lines."""
    old, new = before.splitlines(), after.splitlines()
    return [{"op": op, "beforeStart": i1 + 1, "afterStart": j1 + 1, "before": old[i1:i2], "after": new[j1:j2]}
            for op, i1, i2, j1, j2 in SequenceMatcher(None, old, new, autojunk=False).get_opcodes()]


def _counts(edit: dict) -> dict:
    changed = [hunk for hunk in hunks(edit["before"], edit["after"]) if hunk["op"] != "equal"]
    return {"agentId": edit["agent_id"], "role": instructions.role_of(edit["agent_id"]),
            "added": sum(len(hunk["after"]) for hunk in changed),
            "removed": sum(len(hunk["before"]) for hunk in changed)}


def _card_statuses(home, status: dict, data: dict) -> dict[str, str]:
    """The board status of each version's card; none before the campaign has a board."""
    ids = [version["card"] for version in data["versions"] if version.get("card")]
    if not ids or status["state"] != "installed" or not kanban_db.board_exists(status["kanban_board"]):
        return {}
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=status["kanban_board"]) as conn:
        tasks = {task_id: kanban_db.get_task(conn, task_id) for task_id in ids}
    return {task_id: task.status for task_id, task in tasks.items() if task is not None}


def _apply_mode(home, data: dict, version: dict) -> str | None:
    if version["version"] == data["current"]:
        return None
    return "redo" if instructions.redoable(home, data, version) else "restore"


def _version(home, data: dict, version: dict, cards: dict[str, str]) -> dict:
    card = version.get("card")
    return {"version": version["version"], "savedAt": version["saved_at"], "source": version["source"],
            "restores": version["restores"], "base": version["base"], "text": version["text"],
            "state": version["state"], "appliedAt": version["applied_at"], "undoneAt": version["undone_at"],
            "summary": version["summary"], "card": {"id": card, "status": cards[card]} if card in cards else None,
            "edits": [_counts(edit) for edit in version["edits"]],
            "canUndo": version["version"] == data["current"], "applyMode": _apply_mode(home, data, version)}


def read(root, campaign_id: str) -> dict:
    home = root.parent
    status = _status_of(home, campaign_id)
    text, revision = instructions.saved_text(home, campaign_id)
    saved = instructions.saved_at(home, campaign_id)
    data = instructions.history(home, campaign_id)
    cards = _card_statuses(home, status, data)
    return {"text": text, "revision": revision, "started": status["state"] == "installed",
            "savedAt": datetime.fromtimestamp(saved, UTC).isoformat(timespec="seconds") if saved else None,
            "maxLength": instructions.MAX_CHARS, "current": data["current"],
            "versions": [_version(home, data, version, cards) for version in reversed(data["versions"])]}


def version_detail(root, campaign_id: str, number: int) -> dict:
    home = root.parent
    _status_of(home, campaign_id)
    try:
        version = instructions.find(instructions.history(home, campaign_id), number)
    except instructions.UnknownVersion as error:
        raise WorkspaceError(404, str(error)) from None
    return {"version": number,
            "instructions": {"before": version["base_text"], "after": version["text"],
                             "hunks": hunks(version["base_text"], version["text"])},
            "edits": [{"agentId": edit["agent_id"], "role": instructions.role_of(edit["agent_id"]),
                       "before": edit["before"], "after": edit["after"], "hunks": hunks(edit["before"], edit["after"])}
                      for edit in version["edits"]]}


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
        except ValueError as error:
            raise _workspace_error(error) from None
        return read(root, campaign_id)


_CHANGES = {"undo": instructions.undo, "apply": instructions.apply}


def change(root, campaign_id: str, action: str, request, edit_lock) -> dict:
    """Undo the version in effect, or apply another version again."""
    if (not isinstance(request, dict) or set(request) != {"version"} or type(request["version"]) is not int
            or request["version"] < 1):
        raise WorkspaceError(422, "Choose a version from the history.")
    home = root.parent
    with edit_lock:
        _status_of(home, campaign_id)
        try:
            _CHANGES[action](home, campaign_id, request["version"])
        except ValueError as error:
            raise _workspace_error(error) from None
        return read(root, campaign_id)


def route(path: str):
    """The handler for an instructions request, or None for any other path."""
    match = PATH.fullmatch(path)
    return (lambda handler: serve(handler, match[1], match[2], match[3])) if match else None


def serve(handler, campaign_id: str, action: str | None, version: str | None) -> None:
    """GET reads the instructions or one version's changes; PUT saves them; POST undoes or applies a version."""
    root = handler.server.root
    lock = handler.server.edit_lock

    def body():
        if handler.headers.get_content_type() != "application/json":
            raise WorkspaceError(415, "This update requires a JSON request.")
        return handler.read_update(64 * 1024)

    if handler.command == "GET" and action is None:
        call = (lambda: read(root, campaign_id)) if version is None else (
            lambda: version_detail(root, campaign_id, int(version)))
    elif handler.command == "PUT" and action is None and version is None:
        call = lambda: update(root, campaign_id, body(), lock)
    elif handler.command == "POST" and action is not None:
        call = lambda: change(root, campaign_id, action, body(), lock)
    else:
        return handler.reply(405, {"message": "This instructions request isn't supported."})
    try:
        reply_with(handler, call)
    except OSError:
        handler.reply(503, {"message": "Could not read the agent workspace."})
