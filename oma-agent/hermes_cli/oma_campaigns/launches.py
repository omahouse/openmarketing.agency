"""The product launches and directory listings of a campaign, and the pages OMA keeps for the person.

A launch page or listing is kept twice: on the publication's result once it is live (or once the
publisher recorded a browser submission), and in the directory ledger as soon as an API route
booked it. Either is the link the person gets.
"""

import json
from pathlib import Path
from urllib.parse import urlsplit

from . import directory_ledger
from .directory_catalog import domain_rating, get_directory
from .directory_routes import DIRECTORY_ROUTES
from .launch_catalog import LAUNCH_KIND, LISTING_KIND, get_launch
from .publications import _SELECT, _campaign, _publication_task_states, _view
from .storage import connect_campaign_data

_WAITING = {"draft": "drafting", "pending_approval": "waiting for your approval", "approved": "approved",
            "publishing": "launching"}


def _https(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > 2048 or any(char.isspace() for char in value):
        return None
    try:
        parsed = urlsplit(value)
    except ValueError:
        return None
    return value if parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password else None


def _state(status: str, attempt: dict | None, result: dict | None) -> str:
    if status == "published":
        # An API board confirmed the launch is live; a browser launch is recorded once it is on the board.
        return "live" if attempt and attempt.get("state") == "live" else "launched"
    if status == "approved" and isinstance(result, dict) and result.get("error"):
        return "needs you"  # its last try stopped on an error, and its card waits for the owner
    if status == "failed":
        if isinstance(result, dict) and result.get("next_step") == "already_listed":
            return "already launched"
        return "needs you" if isinstance(result, dict) and result.get("next_step") else "stopped"
    if attempt and attempt.get("state") == "queued":
        return "scheduled"
    if attempt and attempt.get("state") == "blocked":
        return "needs you"
    return _WAITING.get(status, status)


def _submissions(home: Path, campaign_id: str, kind: str) -> tuple[dict, list, dict]:
    """The campaign's config, its publications of one kind (row, draft), and their ledger attempts."""
    directory, config = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(_SELECT + " ORDER BY p.seq").fetchall() if conn else []
    found = [(row, draft) for row in rows if (draft := json.loads(row["draft"])).get("kind") == kind]
    attempts = directory_ledger.for_publications(home, [row["id"] for row, _ in found], campaign_id=campaign_id)
    return config, found, attempts


def _page_url(result: dict | None, attempt: dict | None) -> str | None:
    url = _https((result or {}).get("url")) or _https((attempt or {}).get("listing_url"))
    if (result or {}).get("next_step") == "already_listed" and not url:
        error = str((result or {}).get("error", ""))
        url = next((_https(word.rstrip(".,")) for word in error.split() if word.startswith("https://")), None)
    return url


def campaign_launches(home: Path, campaign_id: str) -> list[dict]:
    """Every launch in the campaign: board, state, launch day and the launch page once there is one."""
    _config, launches, attempts = _submissions(home, campaign_id, LAUNCH_KIND)
    records = []
    for row, draft in launches:
        result = json.loads(row["result"]) if row["result"] else None
        attempt = attempts.get(row["id"])
        entry = get_launch(draft.get("platform", "")) or {}
        records.append({
            "publication_id": row["id"], "platform": draft.get("platform"), "board": entry.get("name", draft.get("platform")),
            "product": (draft.get("content") or {}).get("title"), "product_url": (draft.get("target") or {}).get("url"),
            "state": _state(row["status"], attempt, result), "launch_date": (attempt or {}).get("launch_date"),
            "launch_url": _page_url(result, attempt),
            **({"blocker": result["error"]} if isinstance(result, dict) and result.get("error")
               and result.get("next_step") != "already_listed" else {}),
        })
    return records


def live_launches(home: Path, campaign_id: str) -> list[dict]:
    """Launches with a launch page the person has not necessarily seen yet: live or launched on the board."""
    return [record for record in campaign_launches(home, campaign_id)
            if record["launch_url"] and record["state"] in {"live", "launched"}]


# A finished listing's next step says whether it waits on a person (parked), will never go (skipped), or must be
# drafted again (refused). Anything else that failed is a plain failure.
_PARKED_STEPS = frozenset({"needs_input", "manual", "captcha_only", "account_password", "sender_mismatch", "add_badge"})
_SKIPPED_STEPS = frozenset({"paid_only", "sign_in_only", "site_broken", "badge_only"})
_CONFIRMING = frozenset({"awaiting-verification", "verifying", "ready-to-publish", "publishing-listing"})


def _listing_stage(status: str, attempt: dict | None, result: dict | None, held: bool) -> str:
    step = result.get("next_step") if isinstance(result, dict) else None
    state = (attempt or {}).get("state")
    if status == "published":
        # A route confirms the listing live; a browser listing may still sit in the directory's review, so it is
        # submitted until the link check finds it on the page.
        return "live" if state == "live" else "submitted"
    if status == "failed":
        if step == "already_listed":
            return "already_listed"
        if step in _PARKED_STEPS:
            return "parked"
        if step in _SKIPPED_STEPS:
            return "skipped"
        return "refused" if step == "revise" else "failed"
    if status == "draft":
        return "drafting"
    if status == "pending_approval":
        return "waiting_approval"
    # Held for a retry, or its last try stopped on an error its card waits on the owner for.
    if state == "blocked" or held or (isinstance(result, dict) and result.get("error")):
        return "parked"
    if state == "queued":
        return "in_review"
    return "confirming" if state in _CONFIRMING else "submitting"


def _directory_name(platform: str) -> tuple[str, int | None]:
    entry = get_directory(platform) or {}
    route = DIRECTORY_ROUTES.get(platform)
    return entry.get("name") or (route.name if route else platform), domain_rating(entry)


def campaign_listings(home: Path, campaign_id: str) -> list[dict]:
    """Every directory listing in the campaign with one stage a plan can count, oldest first.

    ``stage`` is drafting, waiting_approval, scheduled (approved, its card waits for a later free slot), submitting,
    confirming (email or badge check), in_review (queued at the
    directory), submitted (the publisher sent a browser listing), live, already_listed, parked (waits on a person or a
    retry), skipped (paid-only, outside-account sign-in only, broken form), refused (needs a new draft) or failed.
    """
    config, listings, attempts = _submissions(home, campaign_id, LISTING_KIND)
    tasks = [row["task_id"] for row, _ in listings if row["task_id"] and row["status"] in ("approved", "publishing")]
    board = config.get("kanban_board")
    states = (_publication_task_states(home, board, tasks) if tasks and board else None) or {}
    records = []
    for row, draft in listings:
        view = _view(row)
        result = view.get("result")
        attempt = attempts.get(row["id"])
        task_state, _hold, _reason = states.get(row["task_id"], (None, False, None))
        # A card waiting for its own time (a directory's free slots reopen later) is scheduled and keeps its place in
        # the pace; only a delivery held for a retry, which carries a wait reason, is parked.
        retrying = bool(view.get("wait_reason"))
        held = retrying and task_state in ("scheduled", None)
        platform = str(draft.get("platform") or "")
        name, rating = _directory_name(platform)
        step = result.get("next_step") if isinstance(result, dict) else None
        stage = _listing_stage(row["status"], attempt, result, held)
        if stage == "submitting" and task_state == "scheduled" and not retrying:
            stage = "scheduled"
        records.append({
            "publication_id": row["id"], "directory": platform, "name": name, "domain_rating": rating,
            "status": row["status"], "stage": stage,
            **({"scheduled_at": view["scheduled_at"]} if stage == "scheduled" else {}),
            "created_at": row["created_at"], "updated_at": row["updated_at"],
            "listing_url": _page_url(result, attempt), "product_url": (draft.get("target") or {}).get("url"),
            **({"next_step": step} if step else {}),
            **({"error": result["error"]} if isinstance(result, dict) and result.get("error") else {}),
            **({"ledger_state": attempt["state"]} if attempt else {}),
            **({"ledger_detail": attempt["detail"]} if attempt and attempt.get("detail") else {}),
            **({"wait_reason": view["wait_reason"]} if held and view.get("wait_reason") else {}),
        })
    return records
