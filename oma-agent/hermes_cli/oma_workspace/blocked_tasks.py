"""A blocked task as the Console shows it, and the answer a person gives to continue it.

``kanban_block(kind="needs_input", options=[...])`` keeps the answers it offers on its ``blocked`` event.
A person either picks one (``choose``: the comment ``Chose: "<label>"``) or writes their own instructions
(``answer``: their text as the comment). The resumed worker reads comments in its context. The comment and
the unblock share one transaction, so a refused unblock leaves no answer behind. A pick about a directory's mail
(``oma_campaigns.directory_mail_card``) is also saved for ``directory-inbox``, last, so it too needs the unblock.
"""

import json
import re

from hermes_cli import kanban_db

from .errors import WorkspaceError
from .kanban_projection import progress_content, progress_excerpt

_AUTHOR_LIMIT = 254
_ANSWER_LIMIT = 4000
_ANSWER_ACTIONS = {"choose": "option", "answer": "body"}


def blocker(task: dict, result: dict) -> dict:
    """``blockReason`` and ``block`` (the open blocker's event, when it started, the offered answers, its form, the
    campaign tools it waits for and whether it waits for the product's test account) for a dashboard task read."""
    if task.get("status") != "blocked":
        return {"blockReason": "", "block": None}
    event_id, options, at = result.get("block_event_id"), result.get("block_options"), result.get("block_at")
    block = {"event": event_id, "at": at if type(at) is int and at > 0 else None,
             "options": [progress_content(item, 80) for item in options if isinstance(item, str)]
             if isinstance(options, list) else [],
             "questions": _questions(result.get("block_questions")),
             "tools": _tools(result.get("block_tools")),
             "appLogin": result.get("block_app_login") is True} if type(event_id) is int else None
    return {"blockReason": task_block_reason(task, result), "block": block}


def _tools(value) -> list[dict]:
    """The campaign tools the open blocker waits for the person to connect, each with the name Tools shows."""
    from hermes_cli.oma_campaigns.integrations import integration_catalog

    catalog = integration_catalog()
    return [{"id": tool, "name": catalog.get(tool, {}).get("name", tool)}
            for tool in (value if isinstance(value, list) else []) if isinstance(tool, str)][:8]


_APP_ID = re.compile(r"[a-z][a-z0-9-]{0,47}")
_SETTING_NAME = re.compile(r"[A-Z][A-Z0-9_]{0,47}")


def _app_settings(item: dict) -> dict | None:
    """An app_settings question's app and the values its agent filled in, as saved by kanban_block; None when unusable."""
    app = item.get("app")
    if not (isinstance(app, str) and _APP_ID.fullmatch(app)):
        return None
    values = item.get("values") if isinstance(item.get("values"), dict) else {}
    return {"app": app, "values": {name: value for name, value in list(values.items())[:32]
                                   if isinstance(name, str) and _SETTING_NAME.fullmatch(name)
                                   and isinstance(value, str) and len(value) <= 512}}


def _questions(value) -> list[dict]:
    """The open blocker's form: each question's label, type, hint and whether it may stay empty. An app_settings
    question also gives the app and the values to fill in; without a usable app it shows as a text question."""
    out = []
    for item in value if isinstance(value, list) else []:
        if isinstance(item, dict) and isinstance(item.get("label"), str) and item["label"].strip():
            kind = item.get("type") if item.get("type") in ("text", "yes_no", "link", "files", "app_settings") else "text"
            app = _app_settings(item) if kind == "app_settings" else None
            if kind == "app_settings" and app is None:
                kind = "text"
            out.append({"label": progress_content(item["label"], 200), "type": kind,
                        "hint": progress_content(item.get("hint") or "", 200), "optional": item.get("optional") is True,
                        **(app or {})})
    return out[:8]


def task_block_reason(task: dict, result: dict) -> str:
    if task.get("status") != "blocked":
        return ""
    # The reason is often the person's step-by-step instructions, so it gets an answer's room.
    if "block_reason" in result:
        return progress_excerpt(result["block_reason"], _ANSWER_LIMIT)
    events = result.get("events")
    for event in reversed(events if isinstance(events, list) else []):
        payload = event.get("payload") if isinstance(event, dict) and event.get("kind") == "blocked" else None
        if isinstance(payload, dict):
            return progress_excerpt(payload.get("reason"), _ANSWER_LIMIT)
    return ""


def _open_payload(event) -> dict:
    """The task's open blocker as it was saved; empty once it was unblocked or gave up."""
    if event is None or event["kind"] != "blocked":
        return {}
    try:
        payload = json.loads(event["payload"] or "{}")
    except ValueError:
        return {}
    return payload if isinstance(payload, dict) else {}


def block_mail(event) -> dict | None:
    """The directory mail the task's open blocker asks the owner about."""
    from hermes_cli.oma_campaigns.directory_mail_card import asked_mail

    return asked_mail(_open_payload(event))


def block_options(event) -> list[str]:
    """The answers the task's open blocker offers; none once it was unblocked or gave up."""
    options = _open_payload(event).get("options")
    return [item for item in options if isinstance(item, str)] if isinstance(options, list) else []


def _answer_text(request: dict, event) -> str:
    """The comment that carries the person's answer, from a picked option or their own instructions."""
    if request["action"] == "answer":
        body = request["body"].strip() if isinstance(request["body"], str) else ""
        if not 0 < len(body) <= _ANSWER_LIMIT:
            raise WorkspaceError(422, "Write instructions of 1–4,000 characters.")
        return body
    option, options = request["option"], block_options(event)
    if type(option) is not int or not 0 <= option < len(options):
        raise WorkspaceError(422, "Choose one of the answers the task offers.")
    return f'Chose: "{options[option]}"'


def answer_blocked_task(conn, task_id: str, request: dict) -> dict:
    """Record a person's answer and continue the task, or change nothing."""
    field = _ANSWER_ACTIONS.get(str(request.get("action")))
    raw_author, event_id = request.get("author"), request.get("blockEvent")
    author = raw_author.strip() if isinstance(raw_author, str) else ""
    if field is None or set(request) != {"action", "author", field, "blockEvent"} \
            or not 0 < len(author) <= _AUTHOR_LIMIT or type(event_id) is not int:
        raise WorkspaceError(422, "Invalid task update.")
    with kanban_db.write_txn(conn):
        task = kanban_db.get_task(conn, task_id)
        if task is None or task.status == "archived":
            raise WorkspaceError(404, "Task not found on this board.")
        event = kanban_db.latest_block_event(conn, task_id)
        if task.status != "blocked" or (event["id"] if event else 0) != event_id:
            raise WorkspaceError(409, "This task isn't waiting on that question anymore. Refresh to see where it stands.")
        answer = _answer_text(request, event)
        kanban_db.add_comment(conn, task_id, author, answer)
        if not kanban_db.unblock_task(conn, task_id, expected_block_event_id=event_id):
            raise WorkspaceError(409, "OMA couldn't continue this task. Its campaign may be paused.")
        if request["action"] == "choose" and (mail := block_mail(event)):
            from hermes_cli.oma_campaigns.directory_mail_card import AUTHOR, settle_mail

            kanban_db.add_comment(conn, task_id, AUTHOR, settle_mail(mail, request["option"]))
        resumed = kanban_db.get_task(conn, task_id)
        return {"status": resumed.status if resumed else "", "answer": answer}
