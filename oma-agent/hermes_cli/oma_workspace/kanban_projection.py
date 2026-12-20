"""Normalize Kanban reads for the Workspace and campaign progress views."""

import re

from agent.redact import redact_credential_shapes
from hermes_cli.kanban_db import RATE_LIMITED_REQUEUE_ERROR, USAGE_LIMIT_REQUEUE_ERROR

# The text cards got before RATE_LIMITED_REQUEUE_ERROR: still stored on cards that waited then.
_OLD_REQUEUE_ERROR = re.compile(r"pid \d+ exited rate-limited\b")


def progress_text(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ""


def progress_content(value, limit):
    if not value or not isinstance(value, str):
        return ""
    return redact_credential_shapes(value, force=True, redact_url_credentials=True).strip()[:limit]


def progress_excerpt(value, limit):
    """Prose a person reads, such as an agent's step-by-step instructions: a cut ends on a word, with an ellipsis."""
    text = progress_content(value, None)
    if len(text) <= limit:
        return text
    cut = text[:limit - 1]
    space = max(cut.rfind(" "), cut.rfind("\n"))
    return (cut[:space] if space > limit // 2 else cut).rstrip(" \n,;:—–-") + "…"


def progress_timestamp(value):
    return value if type(value) is int and 0 < value < 253402300800 else None


def _waiting(failure):
    """The plain wait text when the failure only says the card waits for the AI service and retries
    by itself, else ``""``.

    A prefix: the dispatcher may add the owner's note on how the attempt ended ("[...]")."""
    if failure.startswith(USAGE_LIMIT_REQUEUE_ERROR):
        return USAGE_LIMIT_REQUEUE_ERROR
    if failure.startswith(RATE_LIMITED_REQUEUE_ERROR) or _OLD_REQUEUE_ERROR.match(failure):
        return RATE_LIMITED_REQUEUE_ERROR
    return ""


def progress_task(task):
    failure = progress_content(task.get("last_failure_error"), 500)
    return {
        "id": task["id"], "title": progress_content(task.get("title"), 240),
        "status": progress_text(task.get("status"), 40), "assignee": progress_text(task.get("assignee"), 100),
        "createdAt": progress_timestamp(task.get("created_at")),
        "startedAt": progress_timestamp(task.get("current_run_started_at")) or progress_timestamp(task.get("started_at")),
        "completedAt": progress_timestamp(task.get("completed_at")),
        "summary": progress_content(task.get("latest_summary"), 400),
        "userSummary": progress_content(task.get("user_summary"), 400) or None,
        "failure": _waiting(failure) or failure,
        "waiting": bool(_waiting(failure)),
    }
