"""Campaign publication records and the publisher's Kanban handoff (no provider calls)."""

import argparse
from collections import Counter
from contextlib import ExitStack, closing
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from hmac import compare_digest
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from urllib.parse import urlsplit
from uuid import uuid4

from agent.runtime_scope import bind_profile_scope
from hermes_constants import get_hermes_home
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing, write_txn
from hermes_cli.oma_campaigns import (
    account_choice, directory_ledger, launch_film, platform_rules, product_analytics, reply_targets,
    website_changes,
)
from hermes_cli.oma_campaigns.directory_catalog import directory_names, get_directory, has_captcha
from hermes_cli.oma_campaigns.directory_routes import DIRECTORY_ROUTES
from hermes_cli.oma_campaigns.draft_edits import owner_edits, record_edit
from hermes_cli.oma_campaigns.launch_catalog import (
    LAUNCH_KIND, LISTING_KIND, SUBMISSION_KINDS, browser_launch, get_launch,
)
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _status
from hermes_cli.oma_campaigns.kickoff import campaign_play
from hermes_cli.oma_campaigns.publication_tasks import (
    FINAL_STEPS, MAX_DELIVERY_WAITS, NEXT_STEPS, _task_body,
)
from hermes_cli.oma_campaigns.quota import unnamed_deliverable
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.skips import (
    Skip, log_skip, parse_skip, remake_wanted, since_time, skip_from, stop_kind, stored_skip, tell_team_lead,
)
from hermes_cli.oma_campaigns.source import DEFAULT_CAMPAIGN_MODE, campaign_role_id, read_mapping
from hermes_cli.oma_campaigns.storage import campaign_data_exists, connect_campaign_data
from hermes_cli.sqlite_safe_read import connect_tracked

_ID = re.compile(r"[a-f0-9]{32}")
_OFFSET_TIMESTAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]{1,6})?)?(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")
_MAX_DRAFT_BYTES = 96 * 1024
# A repository change: it goes through approval like any publication, then the publisher opens the pull request.
PULL_REQUEST_KIND = "pull-request"
# Once a pull request is open, this card asks the person to merge it. OMA never offers to merge (see merge_guard).
MERGE_AUTHOR = "oma-pull-requests"
_MAX_WAIT = timedelta(days=7)
# A platform wait up to this long goes out again by itself; a longer one goes back to Approvals (retry_publication).
SHORT_WAIT = timedelta(hours=1)
# A short break (Reddit's "take an 8-minute break") often answers a try at the very minute it named with a longer one,
# so OMA waits twice the break, and at least COOLDOWN_STEP doubled for each earlier refusal (at most COOLDOWN_CAP).
# The same approved words then try up to MAX_COOLDOWN_WAITS times before they go back to the person.
COOLDOWN_STEP, COOLDOWN_CAP, MAX_COOLDOWN_WAITS = timedelta(minutes=15), timedelta(hours=4), 6
_SCHEDULE_GRACE = timedelta(minutes=15)
# Directories OMA does not list on: recorded so they are never drafted again, and paid ones asked about at the end.
SKIP_STEPS = {"paid_only": "paid", "sign_in_only": "sign_in", "site_broken": "broken", "captcha_only": "captcha"}
# A CAPTCHA the publisher can't clear itself opens its live tab in Approvals for a person (ask, the default), or the
# listing waits until every other one is done and OMA asks about all of them once (skip).
CAPTCHA_DIRECTORIES = ("ask", "skip")
# Directories that list the product free only while their badge is on its site: OMA adds the badges with one pull
# request through GitHub (github), the owner adds each from its listing's approval card (owner), or OMA leaves them
# out (skip). Not chosen: they wait for GitHub, as before the choice existed.
BADGE_DIRECTORIES = ("github", "owner", "skip")
REPLY_APPROVAL = ("approve", "auto")
# Brand facts a person supplied for listing forms, shared by every directory in the campaign.
LISTING_FACTS = "listing-facts.json"
_MAX_QUESTIONS = 8
_MAX_ANSWER = 1000
# The publication schema's own limits, checked first so a reviewer reads what to change.
_MAX_EDIT_TEXT = 40000
_MAX_EDIT_TITLE = 256
_NO_DESTINATION = ("Name where this goes: its platform, one of the campaign's connected accounts as account, and the "
                   "target for a reply. If no connected account fits, block the card and ask the operator to connect "
                   "one in Campaign → Tools.")
# Who posts a publication: OMA's publisher, or the owner from their own account (OMA never posts that one).
PERSON_DELIVERY = "person"
# A change to the brand's own profile: fields and pictures the owner (or, where the API allows, OMA) sets.
PROFILE_KIND = "profile-update"
_MAX_SKIP_REASON = 200
# One wait for a person's step, inside the terminal tool's default 180-second limit; the publisher repeats it.
PERSON_WAIT_SECONDS = 150
_SELECT = """SELECT p.*, r.draft FROM publications p JOIN publication_revisions r
    ON r.publication_id = p.id AND r.revision = p.revision"""
_LOG = logging.getLogger(__name__)


class PublicationError(ValueError):
    def __init__(self, status: int, message: str, *, code: str | None = None):
        super().__init__(message)
        self.status = status
        # A stable reason a caller can act on (``schedule_expired``), beside the message it shows.
        self.code = code


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _canonical_schedule(value: object) -> str:
    if isinstance(value, str) and _OFFSET_TIMESTAMP.fullmatch(value):
        try:
            return datetime.fromisoformat(value).astimezone(UTC).isoformat()
        except (ValueError, OverflowError):
            pass
    raise PublicationError(422, "scheduled_at must be an ISO-8601 date and time with an explicit UTC offset.")


def _schedule(row: sqlite3.Row) -> str | None:
    return row["scheduled_at"] if "scheduled_at" in row.keys() else None


def _release_time(draft: dict) -> str:
    """Every saved publication says exactly when it goes live. A time just past means as soon as it is approved."""
    if "scheduled_at" not in draft:
        raise PublicationError(422, "Add scheduled_at: the exact time this should go live, as an ISO-8601 timestamp with "
                                    "a UTC offset (for example 2035-01-01T09:30:00+05:45). Use the time the task gives; "
                                    "for a reply or anything urgent, use the current time.")
    scheduled_at = _canonical_schedule(draft["scheduled_at"])
    if datetime.fromisoformat(scheduled_at) < datetime.fromisoformat(_now()) - _SCHEDULE_GRACE:
        raise PublicationError(422, "scheduled_at is in the past. Choose when this should go live: a future time, or "
                                    "the current time for a reply or anything urgent.")
    return scheduled_at


def _waiting(scheduled_at: str | None) -> bool:
    return scheduled_at is not None and datetime.fromisoformat(scheduled_at) > datetime.fromisoformat(_now())


SCHEDULE_EXPIRED = "schedule_expired"
_NO_RELEASE_TIME = SUBMISSION_KINDS | {PULL_REQUEST_KIND}


def has_release_time(draft: dict) -> bool:
    """Whether the draft can miss its time. A pull request, a directory listing, a launch and the launch film can't:
    approved after its time, it goes out at once. The Console's missedTime and scheduleExpired say the same, so its
    Approve is never refused for the time."""
    return draft.get("kind") not in _NO_RELEASE_TIME and launch_film.film_item(draft) is None


def _check_not_expired(scheduled_at: str | None) -> None:
    """A release time more than the grace period past is no longer the person's choice: they pick a new one, or
    post it now, before approving. A time just past still means as soon as it is approved."""
    at = datetime.fromisoformat(scheduled_at) if scheduled_at else None
    if at is not None and at < datetime.fromisoformat(_now()) - _SCHEDULE_GRACE:
        raise PublicationError(409, f"It was scheduled for {at:%Y-%m-%d %H:%M} UTC, and that time has passed. "
                                    "Choose a new time, or post it now.", code=SCHEDULE_EXPIRED)


def _schedule_version(row: sqlite3.Row) -> int:
    return row["schedule_version"] if "schedule_version" in row.keys() else 0


def _check_schedule_version(row: sqlite3.Row, expected: object, *, allow_legacy: bool = False) -> None:
    current = _schedule_version(row)
    if allow_legacy and expected is None and current == 0:
        return
    if type(expected) is not int or expected != current:
        raise PublicationError(409, "The publication release time changed. Refresh and try again.")


def _campaign(home: Path, campaign_id: str) -> tuple[Path, dict]:
    try:
        path = _campaign_config_path(_campaigns_dir(home), campaign_id)
        config = read_mapping(path)
    except FileNotFoundError:
        raise PublicationError(404, "Campaign not found.") from None
    validate_record("campaign", config, path)
    if config["id"] != campaign_id:
        raise PublicationError(404, "Campaign not found.")
    return path.parent, config


def _publisher(home: Path, config: dict) -> tuple[str, str]:
    with bind_profile_scope(home, hydrate_secrets=False):
        campaign = _status(home, config["id"], config)
    publisher = campaign_role_id(config["id"], "publisher")
    if campaign["state"] != "installed" or publisher not in campaign["present_profiles"]:
        raise PublicationError(409, "Install the campaign's publisher agent before queuing a publication.")
    return publisher, campaign["kanban_board"]


def _row(conn: sqlite3.Connection | None, publication_id: str) -> sqlite3.Row:
    if not isinstance(publication_id, str) or not _ID.fullmatch(publication_id):
        raise PublicationError(404, "Publication not found.")
    row = conn.execute(_SELECT + " WHERE p.id = ?", (publication_id,)).fetchone() if conn else None
    if row is None:
        raise PublicationError(404, "Publication not found.")
    return row


def _check_revision(row: sqlite3.Row, revision: object) -> None:
    if type(revision) is not int or revision < 1:
        raise PublicationError(422, "A positive publication revision is required.")
    if row["revision"] != revision:
        raise PublicationError(409, "This publication changed. Review the new revision before continuing.")


def _column(row: sqlite3.Row, name: str, default=None):
    return row[name] if name in row.keys() else default


_METRIC_LIMIT = 5000


def metric_records(directory: Path) -> list[dict]:
    """The campaign's publications as facts a data collector can count or look up, newest first: never their
    content, accounts or delivery tokens. ``provider_id`` is the platform's ID for the published post and ``media``
    counts its files by kind, so a collector can find the campaign's own posts on a brand account and check each
    one's format with the platform. A document's page pictures are the owner's preview, not files of the post."""
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(_SELECT + " ORDER BY p.seq DESC LIMIT ?", (_METRIC_LIMIT,)).fetchall() if conn else []
    records = []
    for row in rows:
        draft, result = json.loads(row["draft"]), json.loads(row["result"]) if row["result"] else {}
        published = row["status"] == "published"
        media = Counter(item.get("kind") for item in (draft.get("content") or {}).get("media") or []
                        if isinstance(item, dict) and item.get("role") != "page")
        records.append({
            **{key: row[key] for key in ("id", "revision", "status", "created_at", "updated_at", "approved_at")},
            "kind": draft.get("kind"), "platform": draft.get("platform"), "author": _column(row, "author"),
            "approval": None if not row["approved_at"] else "human" if row["approved_by"] else "automatic",
            "scheduled_at": _schedule(row),
            "published_at": (result.get("published_at") or row["updated_at"]) if published else None,
            "url": result.get("url"),
            "provider_id": result.get("provider_id"),
            "media": {kind: media[kind] for kind in ("image", "video", "document")},
        })
    return records


def _chosen(row: sqlite3.Row, draft: dict) -> dict:
    """The draft as it will be delivered: a reviewer's account choice replaces the options."""
    chosen = _column(row, "chosen_account")
    if not chosen or draft.get("account_choice") != "choose":
        return draft
    rest = {key: value for key, value in draft.items() if key not in ("account_options", "account_choice")}
    return {**rest, "account": json.loads(chosen), "account_choice": "chosen"}


def _view(row: sqlite3.Row) -> dict:
    approval = {"revision": row["revision"], "by": row["approved_by"], "at": row["approved_at"],
                "source": "human" if row["approved_by"] else "automatic"}
    draft = _chosen(row, json.loads(row["draft"]))
    result = json.loads(row["result"]) if row["result"] else None
    if result and "account" in result:
        # It went out from the campaign's connected account, not the one its writer saved.
        draft = {**draft, "account": result["account"]}
        result = {key: value for key, value in result.items() if key != "account"}
    if result and "first_comment_error" in result:
        result = _missing_comment(draft, result)
    waits = _column(row, "delivery_attempts", 0)
    return {
        **draft,
        **({"delivery_waits": waits, "wait_reason": _column(row, "retry_reason")} if waits else {}),
        **{k: row[k] for k in ("id", "revision", "status", "task_id", "created_at", "updated_at")},
        "scheduled_at": _schedule(row),
        "schedule_version": _schedule_version(row),
        "approval": approval if row["approved_at"] else None,
        "result": result,
        **({"directory_terms_url": _directory_terms(draft)} if _directory_terms(draft) else {}),
        # The launch film's upload: wherever the owner sees it, it asks whether they like the film.
        **({"launch_film": True} if launch_film.film_item(draft) else {}),
        **({"directory_captcha": captcha} if (captcha := _directory_captcha(draft)) else {}),
        **({"person_step": step} if (step := _person_step(row)) else {}),
        # What a reply answers (a post, a comment, a message or a review), whenever OMA can tell. The saved target
        # itself stays exactly as approved.
        **({"target_type": answers} if (answers := reply_targets.target_type(draft)) else {}),
        # The campaign agent that wrote this revision; a reviewer's own edit keeps it.
        **({"author": author} if (author := _column(row, "author")) else {}),
        # Made again after the owner skipped an earlier draft: that draft's ID, and the reasons they gave.
        **({"remake_of": remake_of, "remade_after": _remade_after(row)} if (remake_of := _column(row, "remake_of"))
           else {}),
        **({"schedule_editable": True} if row["status"] in ("draft", "pending_approval") else {}),
    }


def _remade_after(row: sqlite3.Row) -> dict:
    skip = skip_from(json.loads(_column(row, "remade_after") or "{}"))
    return {"why": list(skip.why), **({"note": skip.note} if skip.note else {})}


def result_digest(result: object) -> str:
    """The digest of a recorded result: an owner's answer to a blocked delivery names the exact error it answers, so
    a stale click is refused."""
    return sha256(json.dumps(result, sort_keys=True).encode()).hexdigest()


def _directory_captcha(draft: dict) -> str:
    """The bot check the research saw on a browser-delivered directory, so a reviewer knows a step may need them."""
    if draft.get("kind") not in SUBMISSION_KINDS or draft.get("platform") in DIRECTORY_ROUTES:
        return ""
    platform = str(draft.get("platform", ""))
    entry = browser_launch(platform) if draft.get("kind") == LAUNCH_KIND else get_directory(platform)
    return str(entry["captcha"]) if entry and has_captcha(entry) else ""


def _person_step(row: sqlite3.Row) -> dict | None:
    raw = _column(row, "person_step")
    return json.loads(raw) if raw else None


def _directory_terms(draft: dict) -> str:
    """The terms a person accepts for this directory, whichever of its routes the draft takes."""
    names = directory_names(draft.get("platform")) if draft.get("kind") in SUBMISSION_KINDS else ()
    routes = (DIRECTORY_ROUTES.get(name) for name in names)
    return next((route.review_terms_url for route in routes if route and route.review_terms_url), "")


def person_delivery(draft: dict) -> bool:
    """The owner posts this one from their own account; OMA only shows it and records that it went out."""
    return draft.get("delivery") == PERSON_DELIVERY


def _connected_platforms(config: dict) -> set[str]:
    from hermes_cli.oma_campaigns.connection_state import saved_bindings

    try:
        return set(saved_bindings(config))
    except ValueError:
        return set()


def person_sends(config: dict, draft: dict) -> bool:
    """Whether the owner sends this draft, decided now rather than when it was written. An action the platform keeps
    from apps stays with the owner, and so does an answer in someone else's thread that was saved for them to post.
    A missing connection is never a reason: on a platform OMA can connect to, the draft waits for that connection
    (:func:`needs_connection`) and OMA sends it."""
    if not person_delivery(draft):
        return False
    if platform_rules.person_only(draft) or platform_rules.owners_choice(draft):
        return True
    platform = draft.get("platform")
    if isinstance(platform, str) and platform_rules.connect_route(platform):
        return False
    return platform not in _connected_platforms(config)


def needs_connection(config: dict, draft: dict) -> str | None:
    """The platform to connect before this draft can be approved, because OMA sends it through that connection.
    None when the platform is connected, has no connection to make, or keeps this action for a person."""
    platform = draft.get("platform")
    if (not isinstance(platform, str) or not platform_rules.connect_route(platform) or platform_rules.person_only(draft)
            or person_sends(config, draft)):
        return None
    return None if platform in _connected_platforms(config) else platform


def _connect_first(platform: str) -> str:
    name = platform_rules.rules()[platform]["name"]
    return (f"{name} isn't connected. Connect it in the campaign's Tools, then approve: OMA posts this through "
            "that connection.")


def _with_delivery(config: dict, view: dict) -> dict:
    """The view as Approvals shows it: who sends it now, why the owner sends it, or the connection approval waits on."""
    if person_delivery(view):
        if person_sends(config, view):
            if platform_rules.person_only(view):
                return {**view, "person_reason": "platform"}
            if platform_rules.owners_choice(view):
                return view
            return {**view, "person_reason": "not_connected",
                    "connect": platform_rules.connect_route(str(view.get("platform") or "")) or "composio"}
        view = {key: value for key, value in view.items() if key not in ("delivery", "post_by")}
        view = {**view, "delivery": "oma"}
    if platform := needs_connection(config, view):
        return {**view, "needs_connection": {"platform": platform, "connect": platform_rules.connect_route(platform)}}
    return view


def _needs_person(draft: dict) -> bool:
    """A person approves this draft in every campaign mode: directory terms to accept, a product launch, or the launch
    film, which goes on the owner's own channel only once they said they like it."""
    return bool(_directory_terms(draft)) or draft.get("kind") == LAUNCH_KIND or launch_film.film_item(draft) is not None


def _approves_itself(config: dict, draft: dict) -> bool:
    """Whether the campaign's mode lets OMA approve this draft, connection aside."""
    if _needs_person(draft):
        return False
    mode = config.get("mode", DEFAULT_CAMPAIGN_MODE)
    return mode == "yolo" or (mode == "approve" and draft.get("kind") == "reply" and config.get("replies") == "auto")


def automatic_approval(config: dict, draft: dict) -> bool:
    """Whether OMA approves this draft itself: anything in yolo mode, and replies in approve mode when the campaign
    lets replies go out automatically (``replies: auto``). Never what a person must approve, never in control mode,
    and never before its platform is connected (:func:`release_connection_holds` approves it then)."""
    return _approves_itself(config, draft) and not needs_connection(config, draft)


# Older unsettled publications the first page of a list adds: those that wait or go out, and those that stopped on an
# error the owner hasn't dropped, which Approvals counts as theirs to settle. A listing the directory already holds is not.
_UNSETTLED = ("(p.status IN ('pending_approval', 'approved', 'publishing') OR (p.status = 'failed' "
              "AND json_extract(p.result, '$.error') IS NOT NULL AND json_extract(p.result, '$.dropped_by') IS NULL "
              "AND COALESCE(json_extract(p.result, '$.next_step'), '') != 'already_listed'))")
_MAX_UNSETTLED = 200


def list_publications(home: Path, campaign_id: str, *, before: int | None = None, limit: int = 30,
                      id: str | None = None) -> dict:
    """One page of reviewable publications, newest first; with ``id``, only that one (for its own link).

    The first page also ends with the older ones that are not settled yet, so what waits for the owner never drops out
    of sight behind newer posts. ``next_cursor`` still follows the page itself."""
    if type(limit) is not int or not 1 <= limit <= 50 or (
        before is not None and (type(before) is not int or not 0 < before < 2**53)
    ) or (id is not None and (not isinstance(id, str) or not _ID.fullmatch(id) or before is not None)):
        raise PublicationError(422, "Invalid publications page.")
    directory, config = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(
            _SELECT + " WHERE p.status != 'draft' AND (? IS NULL OR p.seq < ?) AND (? IS NULL OR p.id = ?)"
            " ORDER BY p.seq DESC LIMIT ?",
            (before, before, id, id, limit + 1),
        ).fetchall() if conn else []
        unsettled = conn.execute(
            _SELECT + f" WHERE {_UNSETTLED} AND p.seq < ? ORDER BY p.seq DESC LIMIT ?",
            (rows[limit - 1]["seq"], _MAX_UNSETTLED),
        ).fetchall() if before is None and len(rows) > limit else []
    publications = [_with_delivery(config, _view(row)) for row in [*rows[:limit], *unsettled]]
    mode = config.get("mode", DEFAULT_CAMPAIGN_MODE)
    states = with_delivery_states(home, config, publications)
    for item in publications:
        if item["kind"] in SUBMISSION_KINDS:
            attempt = directory_ledger.get(home, item["id"], campaign_id=campaign_id)
            if attempt:
                item["directory_state"] = attempt["state"]
                if attempt.get("detail"):
                    item["directory_detail"] = attempt["detail"]
                if item["kind"] == LAUNCH_KIND:
                    # The launch page and day, known once the board scheduled the launch.
                    for key in ("listing_url", "launch_date"):
                        if attempt.get(key):
                            item["launch_url" if key == "listing_url" else key] = attempt[key]
                # When OMA sent the listing and when it looks again, so Approvals can say who the wait is on.
                for key, column in (("directory_sent_at", "submission_started_at"), ("directory_next_check_at", "next_check_at")):
                    if attempt.get(column):
                        item[key] = datetime.fromtimestamp(attempt[column], UTC).isoformat()
            if listing := listing_state(item, attempt):
                item["listing_state"] = listing
        state, hold, _reason = (states or {}).get(item["task_id"], (None, False, None))
        # A card its publisher parked for a later try has no publication hold, but waits for its time all the same.
        held = item["status"] == "approved" and bool(item["scheduled_at"] and state == "scheduled")
        future_hold = held and _waiting(item["scheduled_at"])
        if held:
            item["schedule_editable"] = True
        if future_hold and hold:
            item["scheduled_hold"] = True
        if future_hold and (automatic_approval(config, item) or item["approval"]["source"] == "human"):
            item["can_post_now"] = True
        if item["status"] == "publishing" and item["task_id"] and states is not None and state != "running":
            item["needs_verification"] = True
        # A person's step stands only while its card can still carry on from it; a card closed meanwhile (its listing
        # redrafted, say) leaves nothing for the person to do.
        if item.get("person_step") and states is not None and state not in _STEP_CARD_STATES:
            item.pop("person_step")
    return {"campaign_id": campaign_id, "mode": mode,
            "publications": publications,
            "next_cursor": rows[limit - 1]["seq"] if len(rows) > limit else None}


def listing_state(item: dict, attempt: dict | None) -> str | None:
    """Where a directory listing that went out stands: ``live`` once its ledger attempt is live, else ``sent``.

    A route records a listing only once the directory shows it, so its attempt is live. A browser listing is recorded
    as soon as its form went out, often to a preview page, and most directories review it first: nothing says it is
    live until a check finds it there. Any other publication has no listing state."""
    if item.get("kind") != LISTING_KIND or item.get("status") != "published":
        return None
    return "live" if (attempt or {}).get("state") == "live" else "sent"


def with_listing_states(home: Path, campaign_id: str, items: list[dict]) -> None:
    """Add ``listing_state`` to each directory listing among ``items`` that went out, reading the ledger once."""
    sent = [item for item in items if listing_state(item, None)]
    ids = list(dict.fromkeys(item["id"] for item in sent))
    attempts = {}
    try:
        # The ledger reads at most 500 attempts at a time.
        for start in range(0, len(ids), 500):
            attempts.update(directory_ledger.for_publications(home, ids[start:start + 500], campaign_id=campaign_id))
    except (OSError, sqlite3.Error):
        attempts = {}  # an unreadable ledger never makes a listing look live
    for item in sent:
        item["listing_state"] = listing_state(item, attempts.get(item["id"]))


def _publication_task_states(home: Path, board: str, task_ids: list[str]) -> dict | None:
    """``{task_id: (status, publication_hold, block_reason)}`` for publication cards; None if the board can't be read."""
    # Keep the publication listing read-only and bounded even if Kanban is busy.
    slots = ",".join("?" for _ in task_ids)
    try:
        with bind_profile_scope(home, hydrate_secrets=False):
            path = kanban_db.kanban_db_path(board=board).resolve()
        with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(tasks)")}
            hold = "t.publication_hold" if "publication_hold" in columns else "0"
            # A blocked card's reason is on its newest block event.
            reason = ("CASE WHEN t.status = 'blocked' THEN (SELECT json_extract(e.payload, '$.reason') FROM task_events e "
                      "WHERE e.task_id = t.id AND e.kind = 'blocked' ORDER BY e.id DESC LIMIT 1) END")
            return {row[0]: (row[1], row[2], row[3]) for row in conn.execute(
                f"SELECT t.id, t.status, {hold}, {reason} FROM tasks t WHERE t.id IN ({slots})", task_ids,
            )}
    except (OSError, sqlite3.Error):
        # An unavailable board does not tell us whether the current worker stopped.
        return None


# Where an approved delivery stands, by its publisher card's status.
_CARD_DELIVERY = {"scheduled": "held", "todo": "queued", "ready": "queued", "running": "going_out", "blocked": "blocked"}


def with_delivery_states(home: Path, config: dict, views: list[dict]) -> dict | None:
    """Add where each approved delivery stands, read from its publisher card, which is the only record of it:
    ``held`` (until its ``scheduled_at``), ``queued``, ``going_out`` or ``blocked`` (with the card's
    ``blocked_reason`` and the ``result_digest`` an owner's answer names). Nothing for a card that is closed or can't
    be read, or for what the owner posts. Returns the card states it read, for callers that need more of them."""
    tracked = [view for view in views if view["status"] in ("approved", "publishing") and view.get("task_id")
               and not person_sends(config, view)]
    board = config.get("kanban_board")
    cards = _publication_task_states(home, board, [view["task_id"] for view in tracked]) if tracked and board else None
    for view in tracked:
        status, _hold, reason = (cards or {}).get(view["task_id"], (None, False, None))
        if state := _CARD_DELIVERY.get(status):
            view["delivery_state"] = state
        if state == "blocked":
            result = view.get("result")
            view["blocked_reason"] = reason or (result or {}).get("error") or ""
            if view["status"] == "approved" and isinstance(result, dict) and "error" in result:
                # Its last try stopped on this error: the owner tries it again or drops it, naming the error.
                view["result_digest"] = result_digest(result)
    return cards


_CALENDAR_SPAN = timedelta(days=62)
# Card states from which a publisher still carries on after a person's step (asking, held for a retry, or queued).
_STEP_CARD_STATES = frozenset({"running", "scheduled", "ready", "todo", "blocked"})
_CALENDAR_LIMIT = 500
# Only these go out without a release time (once approved), so the calendar lists them as unscheduled.
_OPEN_STATUSES = ("draft", "pending_approval", "approved", "publishing")


def _calendar_rows(conn: sqlite3.Connection, start: str, end: str, include_drafts: bool) -> list[sqlite3.Row]:
    # Timestamps are stored as canonical UTC ISO strings, so they compare in time order as text.
    columns = {entry[1] for entry in conn.execute("PRAGMA table_info(publications)")}
    scheduled = "p.scheduled_at" if "scheduled_at" in columns else "NULL"
    published = "COALESCE(json_extract(p.result, '$.published_at'), p.updated_at)"
    open_slots = ",".join("?" for _ in _OPEN_STATUSES)
    drafts = "" if include_drafts else " AND p.status != 'draft'"
    # An approved one whose last try stopped on an error may be blocked on its owner (its card says), whatever its
    # time: it is listed so the card can say so.
    stopped = "(p.status = 'approved' AND json_extract(p.result, '$.error') IS NOT NULL)"
    return conn.execute(
        _SELECT + f" WHERE ((p.status = 'published' AND {published} >= ? AND {published} < ?)"
        f" OR (p.status != 'published' AND {scheduled} >= ? AND {scheduled} < ?)"
        f" OR (p.status IN ({open_slots}) AND {scheduled} IS NULL) OR {stopped}){drafts}"
        " ORDER BY p.seq DESC LIMIT ?",
        (start, end, start, end, *_OPEN_STATUSES, _CALENDAR_LIMIT + 1),
    ).fetchall()


def _calendar_item(campaign_id: str, config: dict, view: dict) -> dict:
    content, account, result = view.get("content") or {}, view.get("account") or {}, view.get("result") or {}
    published, state = view["status"] == "published", view.get("delivery_state")
    at = (result.get("published_at") or view["updated_at"]) if published else view["scheduled_at"]
    if state in ("queued", "going_out") and (approved := (view.get("approval") or {}).get("at")):
        at = max(at, approved) if at else approved  # it goes out from its approval, never before
    # A blocked one waits on its owner, not on a day: the calendar lists it apart, whatever its old time.
    at, basis = (None, "blocked") if state == "blocked" else (at, "published" if published else "scheduled" if at
                                                                else "unscheduled")
    return {
        "campaign_id": campaign_id, "campaign_name": config.get("name", campaign_id),
        **{key: view[key] for key in ("id", "revision", "status", "kind", "task_id", "scheduled_at",
                                      "schedule_version", "created_at", "updated_at")},
        "platform": view.get("platform"),
        "account": {key: account[key] for key in ("id", "name", "handle") if key in account} or None,
        "title": content.get("title"), "excerpt": content.get("text", "")[:280],
        "media_count": len(content.get("media") or []),
        "approval_source": (view.get("approval") or {}).get("source"),
        "url": result.get("url"), "error": result.get("error"), "next_step": result.get("next_step"),
        **({"mail": result["mail"]} if result.get("mail") else {}),
        # The publisher's sentence for the owner when it went out in another form than approved.
        **({"note": result["note"]} if result.get("note") else {}),
        **{key: view[key] for key in ("delivery_waits", "wait_reason", "delivery_state", "blocked_reason",
                                      "result_digest") if view.get(key)},
        **({"person_step": view["person_step"].get("reason")} if view.get("person_step") else {}),
        **({"remade_after": view["remade_after"]} if view.get("remade_after") else {}),
        **({"launch_film": True} if view.get("launch_film") else {}),
        # A directory listing that went out: only sent until a check finds it live.
        **({"listing_state": view["listing_state"]} if view.get("listing_state") else {}),
        "schedule_editable": bool(view.get("schedule_editable")),
        "calendar_at": at, "calendar_basis": basis,
        # The owner posts this one from their own account: the calendar must not show it as a post OMA sends.
        **({"delivery": PERSON_DELIVERY, "post_by": view.get("post_by")} if person_sends(config, view) else {}),
    }


def _calendar_campaign(home: Path, campaign_id: str, start: str, end: str,
                       include_drafts: bool) -> tuple[list[dict], bool]:
    directory, config = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        rows = _calendar_rows(conn, start, end, include_drafts) if conn else []
    views = [_view(row) for row in rows[:_CALENDAR_LIMIT]]
    states = with_delivery_states(home, config, views)
    with_listing_states(home, campaign_id, views)
    items = [_calendar_item(campaign_id, config, view) for view in views]
    for item in items:
        state, _hold, _reason = (states or {}).get(item["task_id"], (None, False, None))
        if item["status"] == "approved" and item["scheduled_at"] and state == "scheduled":
            # Only one that waits for its time can move; the same rule as the Approvals queue.
            item["schedule_editable"] = True
    return items, len(rows) > _CALENDAR_LIMIT


def calendar_publications(home: Path, start: str, end: str, *, campaign_id: str | None = None,
                          include_drafts: bool = True) -> dict:
    """Saved publications on the calendar: when each goes live (its release time) or went live (published), between
    ``start`` and ``end``, plus open ones with no release time yet, which go out as soon as they are approved.
    Agents see drafts so they don't book a taken slot; people don't, since a draft cannot go live as it is."""
    start, end = _canonical_schedule(start), _canonical_schedule(end)
    if not datetime.fromisoformat(start) < datetime.fromisoformat(end) <= datetime.fromisoformat(start) + _CALENDAR_SPAN:
        raise PublicationError(422, "Choose a calendar range that ends after it starts, at most 62 days long.")
    campaigns = _campaigns_dir(home)
    ids = [campaign_id] if campaign_id is not None else sorted(
        entry.name for entry in campaigns.iterdir() if entry.is_dir() and not entry.name.startswith(".")
    ) if campaigns.is_dir() else []
    items, unavailable, truncated = [], [], False
    for current in ids:
        try:
            found, more = _calendar_campaign(home, current, start, end, include_drafts)
        except PublicationError as exc:
            if campaign_id is not None:
                raise
            # A folder without a campaign record is not a campaign; a broken one is reported, not hidden.
            if exc.status != 404:
                unavailable.append(current)
            continue
        except (ValueError, OSError, sqlite3.Error):
            if campaign_id is not None:
                raise
            unavailable.append(current)
            continue
        items += found
        truncated = truncated or more
    items.sort(key=lambda item: (item["calendar_at"] is None, item["calendar_at"] or "", item["campaign_id"], item["id"]))
    from .planned_posts import calendar_planned
    return {"start": start, "end": end, "publications": items[:_CALENDAR_LIMIT],
            "planned_posts": calendar_planned(home, start, end, ids),
            "truncated": truncated or len(items) > _CALENDAR_LIMIT, "unavailable_campaigns": unavailable}


def _draft_json(draft: dict) -> str:
    validate_record("publication", draft, "Draft")
    payload = json.dumps(draft, ensure_ascii=False, sort_keys=True)
    if "\x00" in payload or "\\u0000" in payload or len(payload.encode()) > _MAX_DRAFT_BYTES:
        raise PublicationError(422, "The publication is too large or contains invalid text.")
    return payload


def _prepare_draft(draft: dict, *, reviewer: bool = False) -> tuple[str, bool, list[str]]:
    """A draft is ready for approval once it names its exact platform, its account (or the connected accounts
    a reviewer chooses from) and any reply target, and fits what the platform accepts. ``reviewer`` is the owner's
    own edit of it."""
    payload = _draft_json(draft)
    if draft["kind"] in SUBMISSION_KINDS:
        from .directory_listings import listing_destination

        listing_destination(draft)
    errors, warnings = platform_rules.check(draft, reviewer=reviewer)
    if errors:
        raise PublicationError(422, " ".join(errors))
    # A person posts from their own account, so no connected account is needed.
    has_account = "account" in draft or draft.get("account_choice") == "choose" or person_delivery(draft)
    return payload, "platform" in draft and has_account and (draft["kind"] in ("post", PROFILE_KIND) or "target" in draft), warnings


def _agent_campaign() -> tuple[Path, str, str]:
    profile = get_hermes_home().resolve()
    if profile.parent.name != "profiles" or "__" not in profile.name:
        raise PublicationError(403, "Run this command from a campaign agent profile.")
    return profile.parent.parent, profile.name.split("__", 1)[0], profile.name


def _with_approval_link(home: Path, campaign_id: str, record: dict) -> dict:
    if record.get("status") != "pending_approval":
        return record
    from hermes_cli.oma_workspace.links import approval_path, link

    return {**record, "approval_url": link(approval_path(campaign_id, record["id"]), home)}


def get_publication(home: Path, campaign_id: str, agent_id: str, publication_id: str) -> dict:
    directory, config = _campaign(home, campaign_id)
    if agent_id not in config["agents"]:
        raise PublicationError(403, "The agent does not belong to this campaign.")
    with connect_campaign_data(directory) as conn:
        return _view(_row(conn, publication_id))


def edited_publications(home: Path, campaign_id: str, agent_id: str, since: str | None, limit: int) -> dict:
    """The drafts whose words the owner changed, newest first: what a writer reads before it writes again."""
    directory, config = _campaign(home, campaign_id)
    if agent_id not in config["agents"]:
        raise PublicationError(403, "The agent does not belong to this campaign.")
    return owner_edits(directory, since_time(since), limit=limit)


def stopped_publication(home: Path, campaign_id: str, agent_id: str, publication_id: str) -> dict:
    """A publication a person stopped, as it was when they did: what a teammate reads to make a skipped draft again.
    ``status`` says how it stopped (``skipped``, ``rejected`` or ``cancelled``), ``skip`` why the owner skipped it and
    whether they asked for a better one, and ``put_back`` whether it is back in the campaign."""
    directory, config = _campaign(home, campaign_id)
    if agent_id not in config["agents"]:
        raise PublicationError(403, "The agent does not belong to this campaign.")
    if not isinstance(publication_id, str) or not _ID.fullmatch(publication_id):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory) as conn:
        stop = conn.execute("SELECT * FROM stopped_publications WHERE id = ? ORDER BY seq DESC LIMIT 1",
                            (publication_id,)).fetchone() if conn is not None and conn.execute(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone() else None
    if stop is None:
        raise PublicationError(404, "Publication not found.")
    skip = stored_skip(stop)
    view = _view({**json.loads(stop["publication"]), "draft": stop["draft"], "revision": stop["revision"]})
    return {**view, "status": stop_kind(stop["status"], stop["reason"], skip), "stopped_at": stop["stopped_at"],
            **({"skip": {"why": skip.labels(), "note": skip.note, "remake": skip.remake}} if skip else {}),
            "put_back": stop["restored_at"] is not None}


def review_pending_publication(home: Path, campaign_id: str, publication_id: str) -> dict:
    """Return the current review snapshot for an already authorized workspace operator."""
    directory, _ = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        row = _row(conn, publication_id)
        if row["status"] != "pending_approval":
            raise PublicationError(409, "This publication is no longer awaiting approval.")
        return _view(row)


def _page_waits_for(home: Path, campaign_id: str, draft: dict, config: dict) -> list[str]:
    """What a Product Hunt launch page still lacks before the owner can review it whole (launch_producthunt). The
    page waits for the film's link when the campaign posts on YouTube, has a video maker making the film, or has made
    a launch film. The page often finishes before the film, so the film's preview existing is not enough to know one is
    coming; OMA puts the link in itself once the film's upload has gone out (launch_film). In a campaign of the
    Product Hunt play it also waits for the launch day its plan chose."""
    if draft.get("kind") != LAUNCH_KIND or draft.get("platform") != "product-hunt":
        return []
    from hermes_cli.oma_workspace.previews import previews_root

    from .launch_producthunt import page_waits_for

    film = ((previews_root(home) / campaign_id / "launch-film").is_dir()
            or any(str(agent).endswith("__video-maker") for agent in config.get("agents") or []))
    return page_waits_for((draft.get("content") or {}).get("text", ""),
                          video=film or "youtube" in (config.get("integrations") or []),
                          planned_day=campaign_play(home, {"id": campaign_id, **config}) == "product-hunt-launch")


def _listed(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


FIRST_POST_DAYS_ENV = "OMA_FIRST_POST_MAX_DAYS"
_FIRST_POST_DAYS = 7


def first_post_days() -> float:
    """How many days after a campaign's first start its first post must go live: ``OMA_FIRST_POST_MAX_DAYS``, else 7."""
    try:
        days = float(os.environ.get(FIRST_POST_DAYS_ENV, ""))
    except ValueError:
        return _FIRST_POST_DAYS
    return days if 0 < days <= 365 else _FIRST_POST_DAYS


def _check_opening(directory: Path, config: dict, scheduled_at: str | None, publication_id: str | None):
    """While a campaign's opening window is open, its first post must go live in it. A post set after the window is
    refused until some post of the campaign goes live inside it."""
    started, days = config.get("kickoff_queued_at"), first_post_days()
    if not (scheduled_at and started):
        return
    deadline = datetime.fromisoformat(started) + timedelta(days=days)
    if datetime.fromisoformat(_now()) >= deadline or datetime.fromisoformat(scheduled_at) <= deadline:
        return
    with connect_campaign_data(directory) as conn:
        earlier = conn and conn.execute(
            f"SELECT 1 FROM publications WHERE status IN ({','.join('?' for _ in _OPEN_STATUSES)}, 'published') "
            "AND scheduled_at IS NOT NULL AND scheduled_at <= ? AND id IS NOT ? LIMIT 1",
            (*_OPEN_STATUSES, deadline.astimezone(UTC).isoformat(), publication_id)).fetchone()
    if earlier is None:
        raise PublicationError(422, f"This campaign started {started[:16].replace('T', ' ')} UTC and its first post "
                                    f"must go live within {days:g} days, by {deadline.astimezone(UTC):%Y-%m-%d %H:%M} "
                                    "UTC. No post goes live by then yet. Set this post's scheduled_at in that window, "
                                    "or first save the post that does.")


_REPEAT_DAYS = 90
_REPEAT_LINE = 25  # characters; shorter lines (a sign-off, "New:") may repeat
_REPEAT_TEXT = 80  # characters; a short post such as "Shipped." may say what another said
_PAGE_PLATFORMS = ("wordpress", "ghost", "webflow")


def _changes_a_live_page(draft: dict) -> bool:
    """A publication that changes a page which is live already: its fields name the page's `URL`. Its text is a line to
    the owner about the change (a title fix, a refresh, a thumbnail) or the same page written again, not a new post."""
    fields = (draft.get("content") or {}).get("fields") or []
    return draft.get("platform") in _PAGE_PLATFORMS and any(
        str(field.get("label", "")).strip().lower() == "url" for field in fields)


def _post_lines(text: str) -> set[str]:
    """A post's long lines without links, as compared for repeats."""
    lines = (re.sub(r"\s+", " ", line).strip(" \t-–—•*").lower() for line in text.splitlines())
    return {line for line in lines if len(line) >= _REPEAT_LINE and not re.search(r"https?://", line)}


def _check_repeat(directory: Path, draft: dict, publication_id: str | None) -> None:
    """A post never repeats another post of the campaign from the last 90 days, on its platform or another one:
    two shared long lines, or long text that is mostly the same, are refused. The same post sent to two chosen
    accounts of one platform is one post. Two pages of a blog may share lines (the brand's own row in every price
    table is one fact), but not most of their text; a change to a live page is no new post at all."""
    if draft.get("kind") != "post" or not isinstance((draft.get("content") or {}).get("text"), str):
        return
    if _changes_a_live_page(draft):
        return
    from difflib import SequenceMatcher

    text = draft["content"]["text"]
    mine = _post_lines(text)
    since = (datetime.fromisoformat(_now()) - timedelta(days=_REPEAT_DAYS)).isoformat()
    with connect_campaign_data(directory) as conn:
        if conn:
            conn.row_factory = sqlite3.Row
        rows = conn.execute(
            f"SELECT p.*, r.draft AS revision_draft FROM publications p JOIN publication_revisions r "
            "ON r.publication_id = p.id AND r.revision = p.revision "
            f"WHERE p.status IN ({','.join('?' for _ in _OPEN_STATUSES)}, 'published') AND p.id IS NOT ? "
            "AND p.created_at >= ?", (*_OPEN_STATUSES, publication_id, since)).fetchall() if conn else []
    for row in rows:
        other = json.loads(row["revision_draft"])
        if other.get("kind") != "post" or not isinstance((other.get("content") or {}).get("text"), str):
            continue
        if _changes_a_live_page(other):
            continue
        accounts = ((other.get("account") or {}).get("id"), (draft.get("account") or {}).get("id"))
        if other.get("platform") == draft.get("platform") and None not in accounts and accounts[0] != accounts[1]:
            continue  # one post sent to two chosen accounts of a platform
        shared = sorted(mine & _post_lines(other["content"]["text"]), key=len, reverse=True)
        theirs = other["content"]["text"]
        matcher = SequenceMatcher(None, text, theirs)
        similar = (min(len(text), len(theirs)) >= _REPEAT_TEXT and matcher.real_quick_ratio() >= 0.75
                   and matcher.ratio() >= 0.75)
        pages = draft.get("platform") in _PAGE_PLATFORMS and other.get("platform") in _PAGE_PLATFORMS
        if (len(shared) >= 2 and not pages) or similar:
            when = f" for {scheduled[:10]}" if (scheduled := _column(row, "scheduled_at")) else ""
            line = f": \"{shared[0]}\"" if shared else ""
            raise PublicationError(422, f"This post repeats the {other.get('platform', 'other')} post{when}{line}. "
                                        "Write it again in new words for its platform: no two posts of a campaign "
                                        "share their text, on one platform or across platforms.")


# A draft writes its own ID as this, for example in a link's ``utm_content``: the ID exists only once OMA saves it.
OWN_ID = "{publication_id}"


def _with_own_id(value: object, publication_id: str) -> object:
    if isinstance(value, str):
        return value.replace(OWN_ID, publication_id).replace("%7Bpublication_id%7D", publication_id)
    if isinstance(value, list):
        return [_with_own_id(item, publication_id) for item in value]
    if isinstance(value, dict):
        return {key: _with_own_id(item, publication_id) for key, item in value.items()}
    return value


def _remake_source(conn: sqlite3.Connection, skipped_id: object) -> str:
    """The owner's skip a new draft makes good (``Skip.record``), refused unless the owner asked for a better one, it
    still stands and nothing was made from it yet: a skipped draft is made again once, and the launch film each time
    the owner says what to change (``remake_wanted``)."""
    if not isinstance(skipped_id, str) or not _ID.fullmatch(skipped_id):
        raise PublicationError(422, "--remake-of takes the ID of the draft the owner skipped, from the team lead's card.")
    stop = conn.execute("SELECT * FROM stopped_publications WHERE id = ? ORDER BY seq DESC LIMIT 1",
                        (skipped_id,)).fetchone()
    skip = stored_skip(stop) if stop is not None else None
    if skip is None:
        raise PublicationError(404, "The owner skipped no draft with this ID. Use the ID from the team lead's card.")
    if stop["restored_at"] is not None or conn.execute("SELECT 1 FROM publications WHERE id = ?", (skipped_id,)).fetchone():
        raise PublicationError(409, "The owner put the skipped draft back, so it waits for them again. Don't make it "
                                    "again.")
    if json.loads(stop["publication"]).get("remake_of") and not skip.remake:
        raise PublicationError(409, "This draft was already made again after an earlier skip, and the owner skipped it "
                                    "too. Leave the idea out.")
    if not skip.remake:
        raise PublicationError(409, "The owner didn't ask for this draft to be made again.")
    if (conn.execute("SELECT 1 FROM publications WHERE remake_of = ?", (skipped_id,)).fetchone()
            or conn.execute("SELECT 1 FROM stopped_publications WHERE json_extract(publication, '$.remake_of') = ?",
                            (skipped_id,)).fetchone()):
        raise PublicationError(409, "This skipped draft was made again already. OMA makes a skipped draft again only "
                                    "once.")
    return json.dumps({"why": list(skip.why), **({"note": skip.note} if skip.note else {})}, ensure_ascii=False)


def save_publication(home: Path, campaign_id: str, agent_id: str, draft: dict, *,
                     publication_id: str | None = None, revision: int | None = None,
                     remake_of: str | None = None, planned: str | None = None) -> dict:
    """Save a new draft, or a new revision of one. ``remake_of`` is the draft the owner skipped and asked to have made
    again (``skips``): the new draft keeps the link and the owner's reasons in all its revisions, and always waits for
    the owner's OK, whatever the campaign approves by itself. ``planned`` is the planned post whose place it takes."""
    directory, config = _campaign(home, campaign_id)
    if agent_id not in config["agents"]:
        raise PublicationError(403, "The agent does not belong to this campaign.")
    if publication_id is None and revision is not None:
        raise PublicationError(422, "A new publication has no previous revision.")
    if publication_id is not None and remake_of is not None:
        raise PublicationError(422, "Give --remake-of only when you save the new draft; its later revisions keep it.")
    scheduled_at = None
    if isinstance(draft, dict):
        scheduled_at = _release_time(draft)
        # Timing is mutable metadata, never part of the approved content/destination bytes.
        draft = {key: value for key, value in draft.items() if key != "scheduled_at"}
    draft = account_choice.resolve(draft) if isinstance(draft, dict) else draft
    draft = account_choice.known_picture(directory, draft)
    draft = launch_film.with_film(directory, draft)
    item_id = publication_id if publication_id is not None else uuid4().hex
    if isinstance(draft, dict) and "content" in draft:
        draft = {**draft, "content": _with_own_id(draft["content"], item_id)}
    payload, ready, warnings = _prepare_draft(draft)
    # The play's quota counts drafts by their deliverable, so a paced play's draft must name it.
    if problem := unnamed_deliverable(home, config, draft) or website_changes.outcome_problem(draft):
        raise PublicationError(422, problem)
    _check_opening(directory, config, scheduled_at, publication_id)
    if isinstance(draft, dict):
        _check_repeat(directory, draft, publication_id)
    if not ready:
        # Saved work always enters approval or delivery; an unrouted copy would wait where no one acts on it.
        raise PublicationError(422, _NO_DESTINATION)
    from .media import check_draft_media  # media imports this module, so it is resolved at call time
    check_draft_media(home, campaign_id, draft, publication_id=publication_id)
    if faults := launch_film.upload_faults(home, campaign_id, draft):
        raise PublicationError(422, " ".join(faults))
    if publication_id is None and draft["kind"] == LISTING_KIND:
        _check_new_listing(home, campaign_id, config, draft["platform"])
    if publication_id is None and draft["kind"] == LAUNCH_KIND:
        _check_new_launch(directory, draft["platform"])
    if draft["kind"] == LAUNCH_KIND and draft["platform"] == "product-hunt":
        from .launch_producthunt import check_topics

        try:
            check_topics(home, draft["content"].get("text", ""), draft["target"]["url"])
        except ValueError as error:
            raise PublicationError(422, str(error)) from None
    waits = _page_waits_for(home, campaign_id, draft, config)
    if waits:
        warnings = [*warnings, f"Saved, but not in Approvals yet: the launch page still needs {_listed(waits)}. "
                               "Save a new revision of this publication once they are in; that revision goes to "
                               "Approvals." + (launch_film.LINK_COMES if launch_film.VIDEO_LINK in waits else "")]
    at = _now()
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, item_id) if publication_id is not None else None
        if row is not None:
            _check_revision(row, revision)
            if row["status"] not in ("draft", "pending_approval"):
                raise PublicationError(409, "Only drafts and publications awaiting approval can be edited.")
        remade_after = _remake_source(conn, remake_of) if remake_of is not None else None
        # The owner skipped the draft this one makes again: they see the new one before it goes out.
        remake = remake_of is not None or (row is not None and bool(_column(row, "remake_of")))
        automatic = not waits and not remake and automatic_approval(config, draft)
        status = "draft" if waits else "approved" if automatic else "pending_approval"
        if automatic:
            _publisher(home, config)
        if row is None:
            revision = 1
            conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at, approved_at, author) "
                         "VALUES (?, 1, ?, ?, ?, ?, ?)",
                         (item_id, status, at, at, at if automatic else None, agent_id))
        else:
            revision = row["revision"] + 1
            conn.execute("UPDATE publications SET revision = ?, status = ?, updated_at = ?, approved_at = ?, "
                         "approved_by = NULL, task_id = NULL, claim_token = NULL, result = NULL, "
                         "chosen_account = NULL, delivery_attempts = 0, retry_reason = NULL, author = ? WHERE id = ?",
                         (revision, status, at, at if automatic else None, agent_id, item_id))
        conn.execute("UPDATE publications SET scheduled_at = ?, schedule_version = 1 WHERE id = ?",
                     (scheduled_at, item_id))
        if remake_of is not None:
            conn.execute("UPDATE publications SET remake_of = ?, remade_after = ? WHERE id = ?",
                         (remake_of, remade_after, item_id))
        # A draft OMA would approve itself but for a missing connection waits for that connection, not for a person.
        # A remake waits for the person in any case.
        hold = (needs_connection(config, draft)
                if status == "pending_approval" and not remake and _approves_itself(config, draft) else None)
        conn.execute("UPDATE publications SET connection_hold = ? WHERE id = ?", (hold, item_id))
        conn.execute("INSERT INTO publication_revisions VALUES (?, ?, ?)", (item_id, revision, payload))
        if planned is not None:
            from .planned_posts import take  # planned_posts imports this module, so it is resolved at call time
            take(conn, planned, item_id, draft, scheduled_at)
        record = product_analytics.publication_saved(home, _view(_row(conn, item_id)), planned=planned is not None)
    if automatic:
        record = _try_enqueue(home, directory, config, record)
    elif status == "pending_approval" and _without_face(draft):
        warnings = [*warnings, "The account has no picture, so Approvals shows its first letter. When your read-only account "
                               "tool returned a profile picture, save this publication again with its https link as the "
                               "account's `avatar_url`."]
    return {**record, "warnings": warnings} if warnings else record


def _without_face(draft: dict) -> bool:
    """A post or reply that names its account in full but for the picture the owner knows it by."""
    account = draft.get("account") or {}
    return draft["kind"] in ("post", "reply") and bool(account.get("name")) and not account.get("avatar_url")


def _account_pick(row: sqlite3.Row, account_id: object) -> dict | None:
    """The connected account the reviewer picked, when this revision asks for one."""
    draft = json.loads(row["draft"])
    if draft.get("account_choice") != "choose" or _column(row, "chosen_account"):
        if account_id is not None:
            raise PublicationError(422, "This publication already names its account.")
        return None
    picked = next((item for item in draft["account_options"] if item["id"] == account_id), None)
    if picked is None:
        raise PublicationError(409, "Choose which connected account posts this before approving it.")
    return picked


def approve_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                        *, schedule_version: int | None = None, post_now: bool = False,
                        require_pending: bool = False, account_id: str | None = None) -> dict:
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        needs_account = json.loads(row["draft"]).get("account_choice") == "choose"
        # A draft can wait in yolo mode too: one the owner put back, or one saved before the mode changed.
        if (config.get("mode", DEFAULT_CAMPAIGN_MODE) not in ("approve", "control") and row["status"] != "pending_approval"
                and not _needs_person(_view(row)) and not needs_account and not _column(row, "remake_of")):
            raise PublicationError(409, "This campaign does not use manual publication approval.")
        _check_revision(row, revision)
        if row["status"] == "draft":
            if waits := _page_waits_for(home, campaign_id, json.loads(row["draft"]), config):
                raise PublicationError(409, f"This launch page isn't complete yet: it still needs {_listed(waits)}. "
                                            "It comes back to Approvals once they are in.")
            raise PublicationError(409, "Set the publication's exact destination before approving it.")
        if row["status"] == "pending_approval" and (platform := needs_connection(config, json.loads(row["draft"]))):
            raise PublicationError(409, _connect_first(platform))
        picked = _account_pick(row, account_id) if row["status"] == "pending_approval" else None
        if picked is not None:
            conn.execute("UPDATE publications SET chosen_account = ? WHERE id = ?",
                         (json.dumps(picked, sort_keys=True), publication_id))
        _check_schedule_version(row, schedule_version, allow_legacy=not post_now)
        if (post_now or require_pending) and row["status"] != "pending_approval":
            raise PublicationError(409, "This publication is no longer awaiting approval.")
        # One the owner makes or posts themselves (a profile change, a "you post" reply) is never sent by OMA, so it
        # has no release time to miss: the owner's "I'll do it" is the whole approval. Others have none either.
        draft = json.loads(row["draft"])
        if (row["status"] == "pending_approval" and not post_now and has_release_time(draft)
                and not person_sends(config, draft)):
            _check_not_expired(_schedule(row))
        if row["status"] == "pending_approval" or (row["status"] == "approved" and row["approved_by"] is None):
            _publisher(home, config)
            at = _now()
            conn.execute("UPDATE publications SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?",
                         (approver, at, at, publication_id))
            # The launch film goes up on this yes, whatever later time it was saved with. Only a time the platform
            # named still holds it.
            film = launch_film.film_item(draft) is not None and not _column(row, "retry_reason")
            if post_now or (film and _waiting(_schedule(row))):
                _store_schedule(conn, publication_id, None)
        elif row["approved_by"] is None:
            raise PublicationError(409, "The publication is no longer awaiting approval.")
        record = _view(_row(conn, publication_id))
    return _try_enqueue(home, directory, config, product_analytics.publication_approved(home, record, approver))


def _store_schedule(conn: sqlite3.Connection, publication_id: str, scheduled_at: str | None) -> dict:
    conn.execute("UPDATE publications SET scheduled_at = ?, schedule_version = schedule_version + 1, "
                 "updated_at = ? WHERE id = ?", (scheduled_at, _now(), publication_id))
    return _view(_row(conn, publication_id))


def _check_task_hold(board_conn: sqlite3.Connection, row: sqlite3.Row, publisher: str) -> None:
    """The card waits for the release time and no run has it. A card held for a later try ran before, and one its
    publisher parked itself has no publication hold: the board releases all of them by the same time
    (``kanban_db._release_held_publications``), so the owner can change it for all of them."""
    held = board_conn.execute(
        "SELECT 1 FROM tasks WHERE id = ? AND assignee = ? AND created_by = 'oma-publications' "
        "AND idempotency_key = ? AND status = 'scheduled' "
        "AND claim_lock IS NULL AND current_run_id IS NULL",
        (row["task_id"], publisher, f"oma-publication:{row['id']}:{row['revision']}"),
    ).fetchone()
    if not held:
        raise PublicationError(409, "This publication is no longer held for release.")


def _edit_schedule(home: Path, campaign_id: str, publication_id: str, revision: int,
                   schedule_version: int, status: str, scheduled_at: str | None) -> dict:
    directory, config = _campaign(home, campaign_id)
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    # Writers take the campaign lock before the board lock. Keep the board lock through
    # the campaign commit so that the dispatcher's release CAS cannot race this edit.
    with ExitStack() as board_lock, connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        _check_schedule_version(row, schedule_version)
        if status not in ("draft", "approved", "pending_approval") or row["status"] != status:
            raise PublicationError(409, "This publication is no longer a draft, awaiting approval or held for release.")
        if status == "approved":
            if not row["task_id"] or not _schedule(row):
                raise PublicationError(409, "This publication no longer has a release hold.")
            if scheduled_at is None and not automatic_approval(config, _view(row)) and not row["approved_by"]:
                raise PublicationError(409, "This campaign requires human approval before publishing.")
            publisher, board = _publisher(home, config)
            board_lock.enter_context(bind_profile_scope(home, hydrate_secrets=False))
            board_conn = board_lock.enter_context(connect_closing(board=board))
            board_lock.enter_context(write_txn(board_conn))
            _check_task_hold(board_conn, row, publisher)
            if scheduled_at is None and not _waiting(_schedule(row)):
                raise PublicationError(409, "This publication is no longer held for future release.")
        if scheduled_at is not None and not _waiting(scheduled_at):
            raise PublicationError(422, "Choose a future release time.")
        return _store_schedule(conn, publication_id, scheduled_at)


def change_publication_schedule(home: Path, campaign_id: str, publication_id: str, revision: int,
                                schedule_version: int, status: str, scheduled_at: str) -> dict:
    return _edit_schedule(home, campaign_id, publication_id, revision, schedule_version, status,
                          _canonical_schedule(scheduled_at))


def post_publication_now(home: Path, campaign_id: str, publication_id: str, revision: int,
                         schedule_version: int, status: str, approver: str) -> dict:
    if status == "pending_approval":
        return approve_publication(home, campaign_id, publication_id, revision, approver,
                                   schedule_version=schedule_version, post_now=True)
    if status != "approved":
        raise PublicationError(409, "This publication is no longer awaiting approval or held for release.")
    return _edit_schedule(home, campaign_id, publication_id, revision, schedule_version, status, None)


def unapprove_publication(home: Path, campaign_id: str, publication_id: str, revision: int,
                          schedule_version: int, approver: str) -> dict:
    """Undo a person's approval while nothing has gone out: the publication waits for approval again, with the same
    revision, copy, account and release time, and its delivery card is archived and unlinked (archiving starts no
    follow-up). Approving it again queues a fresh card. Refused once it is claimed, running or settled."""
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if config.get("mode", DEFAULT_CAMPAIGN_MODE) not in ("approve", "control"):
        raise PublicationError(409, "This campaign approves publications itself, so an approval can't be undone here.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    # As in _edit_schedule: the campaign lock, then the board lock held through the campaign commit, so the
    # dispatcher can't claim the card in between.
    with ExitStack() as board_lock, connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        _check_schedule_version(row, schedule_version)
        result = json.loads(row["result"]) if row["result"] else None
        stopped = isinstance(result, dict) and "error" in result  # only a stopped try's receipt digest is kept
        if row["status"] == "publishing" or (row["status"] == "approved" and row["claim_token"] and not stopped):
            raise PublicationError(409, "This publication is already going out, so its approval can't be undone.")
        if row["status"] in ("published", "failed"):
            raise PublicationError(409, "This publication already went out or was settled, so its approval can't be "
                                        "undone.")
        if row["status"] != "approved":
            raise PublicationError(409, "This publication is not approved.")
        if not row["approved_by"]:
            raise PublicationError(409, "OMA approved this one itself, so there is no approval of yours to undo.")
        if row["task_id"]:
            _publisher_id, board = _publisher(home, config)
            board_lock.enter_context(bind_profile_scope(home, hydrate_secrets=False))
            board_conn = board_lock.enter_context(connect_closing(board=board))
            board_lock.enter_context(write_txn(board_conn))
            card = board_conn.execute("SELECT status FROM tasks WHERE id = ?", (row["task_id"],)).fetchone()
            if card is not None and card[0] == "running":
                raise PublicationError(409, "This publication is already going out, so its approval can't be undone.")
            if card is not None and card[0] in ("done", "archived"):
                kanban_db.free_publication_key(board_conn, row["task_id"])
            elif card is not None and not kanban_db.archive_idle_publication_task(board_conn, row["task_id"]):
                raise PublicationError(409, "This publication is already going out, so its approval can't be undone.")
        conn.execute("UPDATE publications SET status = 'pending_approval', approved_by = NULL, approved_at = NULL, "
                     "task_id = NULL, claim_token = NULL, result = NULL, delivery_attempts = 0, retry_reason = NULL, "
                     "updated_at = ? WHERE id = ?", (_now(), publication_id))
        _clear_person_step(conn, publication_id)
        view = _view(_row(conn, publication_id))
    _LOG.info("Approval of publication %s of campaign %s undone by %s.", publication_id, campaign_id, approver)
    return view


def edit_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                     text: str, title: str | None = None, media: list | None = None) -> dict:
    """A reviewer's own wording for a draft awaiting approval. It becomes the next revision, still awaiting approval,
    with the same destination, account and release time, so the reviewer approves exactly what they wrote. The campaign's
    agents learn their wording from it (``draft_edits``).

    ``media`` is a post's pictures and videos as the reviewer left them (``media.edited_media``); without it they stay.

    A launch or listing is edited as the same copy its writer saved (the board's fields as JSON, or the listing text)
    and passes the same checks as the writer's save, so an edit can't approve what the board would refuse."""
    directory, _config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if not isinstance(text, str) or not text.strip():
        raise PublicationError(422, "Write the post before saving it.")
    if len(text.strip()) > _MAX_EDIT_TEXT:
        raise PublicationError(422, f"A post is at most {_MAX_EDIT_TEXT:,} characters.")
    if title is not None and (not isinstance(title, str) or len(title.strip()) > _MAX_EDIT_TITLE):
        raise PublicationError(422, f"A title is at most {_MAX_EDIT_TITLE} characters.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory) as conn:
        draft = _edited_draft(_row(conn, publication_id), revision, text, title, media)
    try:
        payload, _ready, warnings = _prepare_draft(draft, reviewer=True)
        if media is not None:
            from .media import check_draft_media  # media imports this module, so it is resolved at call time

            check_draft_media(home, campaign_id, draft, publication_id=publication_id, reviewer=True)
        if draft["kind"] == LAUNCH_KIND and draft["platform"] == "product-hunt":
            from .launch_producthunt import check_topics

            check_topics(home, draft["content"].get("text", ""), draft["target"]["url"])
        if faults := launch_film.upload_faults(home, campaign_id, draft, reviewer=True):
            raise PublicationError(422, " ".join(faults))
    except PublicationError:
        raise
    except ValueError as error:
        raise PublicationError(422, str(error)) from None
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        # The checks ran outside the write lock: the draft must still be the one they checked.
        if _edited_draft(row, revision, text, title, media) != draft:
            raise PublicationError(409, "This publication changed while you edited it. Refresh and try again.")
        updated, at = row["revision"] + 1, _now()
        conn.execute("UPDATE publications SET revision = ?, updated_at = ? WHERE id = ?", (updated, at, publication_id))
        conn.execute("INSERT INTO publication_revisions VALUES (?, ?, ?)", (publication_id, updated, payload))
        record_edit(conn, publication_id, updated, at)
        record = _view(_row(conn, publication_id))
    return {**record, "warnings": warnings} if warnings else record


def delete_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                       reason: str | None = None, skip: object = None) -> dict:
    """A reviewer's no: the publication leaves the campaign before anything of it goes out, and the publisher's card
    for it, when there is one, is archived so it never runs. Its row and current revision move to
    ``stopped_publications``, so History can show it and ``restore_publication`` can put it back. Once the publisher
    has claimed it (it is going out or went out) it stays. A reason ("Skip: no time") is also kept in the campaign's
    skip log for the learn step.

    ``skip`` is the owner's skip of a draft that waits for their OK, with why when they said it (``skips``): it is kept
    with the stopped post, logged for the learn step, and its reason goes to the team lead at once."""
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if reason is not None and (not isinstance(reason, str) or not reason.strip() or len(reason) > _MAX_SKIP_REASON
                               or not reason.isprintable()):
        raise PublicationError(422, f"Say why in at most {_MAX_SKIP_REASON} characters.")
    try:
        owner_skip = None if skip is None else parse_skip(skip)
    except ValueError as error:
        raise PublicationError(422, str(error)) from None
    if owner_skip is not None and reason is not None:
        raise PublicationError(422, "Send a skip or a reason, not both.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    # Writers take the campaign lock before the board lock, and the publisher claims under the campaign lock, so no
    # claim can slip in between the status check and the delete.
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        if row["status"] in ("publishing", "published"):
            raise PublicationError(409, "This publication is already going out or went out, so it can't be deleted.")
        if owner_skip is not None and row["status"] != "pending_approval":
            raise PublicationError(409, "Only a draft that waits for your OK can be skipped. Refresh to see where it is.")
        stopped = _view(row)
        film = bool(stopped.get("launch_film"))
        if film and reason:
            # They stopped the film after their yes and said why: that is what to change, like any other no to it.
            owner_skip = Skip(note=reason.strip())
        if owner_skip is not None:
            owner_skip = remake_wanted(owner_skip, _column(row, "remake_of"), film=film)
        if row["task_id"] and config.get("kanban_board"):
            with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=config["kanban_board"]) as board:
                card = kanban_db.get_task(board, row["task_id"])
                if card and card.status not in ("done", "archived"):
                    kanban_db.archive_task(board, row["task_id"])
                if card:  # Put back and approved again, the same revision queues a fresh card.
                    kanban_db.free_publication_key(board, row["task_id"])
        words = owner_skip.words() if owner_skip else reason.strip() if reason else None
        saved = {key: row[key] for key in row.keys() if key != "draft"}
        stop = conn.execute(
            "INSERT INTO stopped_publications (id, revision, status, stopped_at, stopped_by, reason, publication, draft, "
            "skip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (publication_id, row["revision"], row["status"], _now(), approver.strip(), words, json.dumps(saved),
             row["draft"], owner_skip.record() if owner_skip else None)).lastrowid
        conn.execute("DELETE FROM publication_revisions WHERE publication_id = ?", (publication_id,))
        conn.execute("DELETE FROM publications WHERE id = ?", (publication_id,))
    if reason or owner_skip:
        log_skip(directory, stopped, words, approver, _now(), owner_skip)
    # The launch page waits for the film's link, so the team lead hears of every no to the film, a plain Delete too.
    if owner_skip is not None or film:
        tell_team_lead(home, config, stopped, owner_skip or Skip(), f"{publication_id}:{stop}")
    _LOG.info("Publication %s of campaign %s stopped by %s.", publication_id, campaign_id, approver)
    return {"id": publication_id, "revision": revision, "deleted": True,
            "stopped": stop_kind(row["status"], reason, owner_skip),
            # Whether the team makes it again: the owner asked for a better one, said why, and it wasn't a remake.
            **({"remake": owner_skip.remake} if owner_skip is not None else {})}


# A restored publication starts its approval again: nothing of its old approval, claim, delivery or holds carries on.
_RESTORE_CLEARS = {"approved_by": None, "approved_at": None, "task_id": None, "claim_token": None, "result": None,
                   "delivery_attempts": 0, "retry_reason": None, "person_step": None, "connection_hold": None}


def restore_publication(home: Path, campaign_id: str, publication_id: str, approver: str) -> dict:
    """Put back a publication a person rejected or cancelled. It waits for approval again (a draft stays a draft), with
    the revision it had when it stopped, and its next release time is the one it had; a time that passed means it
    goes out once approved, as for any late draft."""
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory, write=True) as conn:
        stop = conn.execute("SELECT * FROM stopped_publications WHERE id = ? AND restored_at IS NULL "
                            "ORDER BY seq DESC LIMIT 1", (publication_id,)).fetchone()
        if stop is None:
            raise PublicationError(404, "This post isn't stopped, or it was put back already.")
        if conn.execute("SELECT 1 FROM publications WHERE id = ?", (publication_id,)).fetchone():
            raise PublicationError(409, "This post is in the campaign already.")
        saved, at = json.loads(stop["publication"]), _now()
        if saved.get("task_id") and config.get("kanban_board"):
            # OMA versions that stopped a publication without freeing its card's key left the key on that card.
            with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=config["kanban_board"]) as board:
                kanban_db.free_publication_key(board, saved["task_id"])
        columns = [entry[1] for entry in conn.execute("PRAGMA table_info(publications)") if entry[1] != "seq"]
        values = {**saved, **_RESTORE_CLEARS, "id": publication_id, "revision": stop["revision"],
                  "status": "draft" if stop["status"] == "draft" else "pending_approval", "updated_at": at,
                  "schedule_version": int(saved.get("schedule_version") or 0) + 1}
        values = {key: values[key] for key in columns if key in values}
        conn.execute(f"INSERT INTO publications ({', '.join(values)}) VALUES ({', '.join('?' for _ in values)})",
                     tuple(values.values()))
        conn.execute("INSERT INTO publication_revisions (publication_id, revision, draft) VALUES (?, ?, ?)",
                     (publication_id, stop["revision"], stop["draft"]))
        conn.execute("UPDATE stopped_publications SET restored_at = ?, restored_by = ? WHERE seq = ?",
                     (at, approver.strip(), stop["seq"]))
        view = _view(_row(conn, publication_id))
    _LOG.info("Publication %s of campaign %s put back by %s.", publication_id, campaign_id, approver)
    return view


def _edited_draft(row: sqlite3.Row, revision: int, text: str, title: str | None, media: list | None = None) -> dict:
    """The draft of *row* with the reviewer's wording and media, refused when it is stale, no longer pending or
    unchanged."""
    _check_revision(row, revision)
    draft = json.loads(row["draft"])
    # A person may still change their own words after approval, until they post it.
    if row["status"] != "pending_approval" and not (row["status"] == "approved" and person_delivery(draft)):
        raise PublicationError(409, "This publication is no longer awaiting approval.")
    content = {**draft["content"], "text": text.strip()}
    if title is not None:
        if title.strip():
            content["title"] = title.strip()
        elif draft["kind"] in SUBMISSION_KINDS:
            raise PublicationError(422, "Name the product before saving.")
        else:
            content.pop("title", None)
    if media is not None:
        from .media import edited_media

        content["media"] = edited_media(draft, media)
        if not content["media"] and not draft["content"].get("media"):
            content = {key: value for key, value in content.items() if key != "media" or key in draft["content"]}
    if content == draft["content"]:
        raise PublicationError(422, "Change the wording before saving." if media is None else "Change something before saving.")
    # The writer's checks were for their own words, not the reviewer's.
    return {**{key: value for key, value in draft.items() if key != "checks"}, "content": content}


def _routed_listing(draft: dict) -> bool:
    """Listings and launches with a dedicated adapter run through directory-submit; the rest use the browser."""
    return draft.get("kind") in SUBMISSION_KINDS and draft.get("platform") in DIRECTORY_ROUTES


def _check_new_listing(home: Path, campaign_id: str, config: dict, platform: str) -> None:
    """A new listing goes only to a directory that doesn't list the product yet, that OMA doesn't skip, and that the
    campaign can reach by the route the draft names."""
    from .directory_existing import SKIP_REASONS, already_listed, skipped

    if existing := already_listed(home, campaign_id, platform):
        where = f" ({existing['url']})" if existing.get("url") else ""
        raise PublicationError(409, f"The product is already listed on {existing['name']}{where}. Don't draft it: "
                                    "it waits in the update queue until every new listing is done.")
    if passed := skipped(home, campaign_id, platform):
        later = (" Paid listings wait for one question once every free listing is done."
                 if passed["skipped"] == "paid" else "")
        raise PublicationError(409, f"OMA skips {passed['name']}: {SKIP_REASONS[passed['skipped']]}.{later}")
    if platform in DIRECTORY_ROUTES:
        from .directory_listings import route_problem  # directory_listings imports this module

        if problem := route_problem(config, platform):
            raise PublicationError(409, problem)


def _check_new_launch(directory: Path, platform: str) -> None:
    """One launch per board in a campaign: a second draft for the same board would launch the product twice."""
    with connect_campaign_data(directory) as conn:
        rows = conn.execute(_SELECT + " WHERE p.status != 'failed'").fetchall() if conn else []
    for row in rows:
        draft = json.loads(row["draft"])
        if draft.get("kind") == LAUNCH_KIND and draft.get("platform") == platform:
            raise PublicationError(409, f"This campaign already has a {get_launch(platform)['name']} launch "
                                        f"({row['id']}). Revise that one instead of drafting another.")


def release_connection_holds(home: Path, campaign_id: str) -> list[str]:
    """Approve and queue the drafts that waited only for their platform's connection, now that it is there. The current
    revision is approved only when OMA would approve it itself right now (same mode, connected), so nothing a person
    must approve goes out. Its release time stays: a past one goes out at once, a future one waits for it."""
    directory, config = _campaign(home, campaign_id)
    if (config.get("installation_state") != "installed" or config.get("lifecycle_state", "resumed") != "resumed"
            or not campaign_data_exists(directory)):
        return []
    held = _SELECT + " WHERE p.status = 'pending_approval' AND p.connection_hold IS NOT NULL ORDER BY p.seq"
    with connect_campaign_data(directory) as conn:
        try:
            ready = conn is not None and any(automatic_approval(config, _view(row)) for row in conn.execute(held))
        except sqlite3.OperationalError:
            ready = False  # saved before connection holds existed: none to release
    if not ready:
        return []
    released = []
    with connect_campaign_data(directory, write=True) as conn:
        for row in conn.execute(held).fetchall():
            if not automatic_approval(config, _view(row)) or _column(row, "remake_of"):
                continue
            at = _now()
            conn.execute("UPDATE publications SET status = 'approved', approved_by = NULL, approved_at = ?, "
                         "updated_at = ?, connection_hold = NULL WHERE id = ? AND revision = ?",
                         (at, at, row["id"], row["revision"]))
            released.append(_view(_row(conn, row["id"])))
    for record in released:
        _try_enqueue(home, directory, config, record)
    return [record["id"] for record in released]


def _try_enqueue(home: Path, directory: Path, config: dict, record: dict) -> dict:
    try:
        record = _enqueue(home, directory, config, record["id"], record["revision"])
    except (OSError, sqlite3.Error):
        # Approval is durable. Return the saved ID/revision so a caller doesn't submit a new post.
        _LOG.warning("Publisher handoff pending for publication %s revision %d; workspace will retry.",
                     record["id"], record["revision"])
        return record
    # The view an approval returns says where its delivery stands, as a page of publications lists it.
    with_delivery_states(home, config, [record])
    return record


def _enqueue(home: Path, directory: Path, config: dict, publication_id: str, revision: int) -> dict:
    # Serialize attempts for this revision across processes. If Kanban committed before we
    # did, its idempotency key lets us link the original card instead of creating another.
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        if (row["status"] != "approved" or row["task_id"] or not row["approved_at"]
                or (not automatic_approval(config, _view(row)) and not row["approved_by"])
                or person_sends(config, json.loads(row["draft"])) or needs_connection(config, json.loads(row["draft"]))):
            return _view(row)
        publisher, board = _publisher(home, config)
        view = _view(row)
        directory_listing = view["kind"] in SUBMISSION_KINDS
        launch = view["platform"] if view["kind"] == LAUNCH_KIND else None
        web_listing = directory_listing and not _routed_listing(view)
        if launch:
            title, summary = (f"Launch product {publication_id}",
                              "Launch the approved product on its board and keep the launch page.")
        elif directory_listing:
            title, summary = (f"Submit directory listing {publication_id}",
                              "Submit the approved directory listing and record the result.")
        elif view["kind"] == PULL_REQUEST_KIND:
            title, summary = (f"Open pull request {publication_id}",
                              "Open the approved pull request on its repository and record its link.")
        else:
            title, summary = (f"Publish publication {publication_id}",
                              "Publish the approved revision to its saved destination and verify delivery.")
        with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as board_conn:
            task_id = kanban_db.create_task(
                board_conn, board=board, assignee=publisher, created_by="oma-publications",
                title=title,
                body=_task_body(publication_id, revision, directory_listing=directory_listing, web_listing=web_listing,
                                launch_platform=launch, listing_platform=view["platform"],
                                captcha=config.get("captcha_directories", "ask"), badges=badge_route(config),
                                pull_request=view["kind"] == PULL_REQUEST_KIND,
                                film_upload=launch_film.film_item(view) is not None,
                                film_cover=any(item.get("role") == "cover" for item in view["content"].get("media") or []),
                                campaign_files=any(item.get("preview") for item in view["content"].get("media") or [])),
                user_summary=summary,
                idempotency_key=f"oma-publication:{publication_id}:{revision}",
                publication_hold=_waiting(_schedule(row)),
            )
        conn.execute("UPDATE publications SET task_id = ?, updated_at = ? WHERE id = ?", (task_id, _now(), publication_id))
        return _view(_row(conn, publication_id))


def _validate_publish_authority(config: dict, row: sqlite3.Row) -> None:
    if (config.get("lifecycle_state", "resumed") != "resumed" or not row["task_id"] or not row["approved_at"]
            or _waiting(_schedule(row))
            or (not automatic_approval(config, _view(row)) and not row["approved_by"])):
        raise PublicationError(409, "This revision is not available to publish.")


def _claim(conn: sqlite3.Connection, row: sqlite3.Row) -> str:
    token = uuid4().hex
    # A new try: the error an earlier one stopped on is no longer the outcome.
    conn.execute("UPDATE publications SET status = 'publishing', claim_token = ?, result = NULL, updated_at = ? "
                 "WHERE id = ?", (token, _now(), row["id"]))
    return token


def _active_publisher_task(home: Path, board: str, publisher: str, row: sqlite3.Row) -> int:
    with bind_profile_scope(home, hydrate_secrets=False):
        path = kanban_db.kanban_db_path(board=board).resolve()
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        task = conn.execute("SELECT assignee, created_by, status, idempotency_key, current_run_id FROM tasks WHERE id = ?",
                            (row["task_id"],)).fetchone()
    if (task is None or task[:4] != (publisher, "oma-publications", "running", f"oma-publication:{row['id']}:{row['revision']}")
            or type(task[4]) is not int):
        raise PublicationError(409, "Run delivery from the assigned publisher's active Kanban task.")
    return task[4]


def claim_publication(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int, *,
                      directory_listing: bool = False) -> dict:
    directory, config = _campaign(home, campaign_id)
    publisher, board = _publisher(home, config)
    if agent_id != publisher:
        raise PublicationError(403, "Only the campaign publisher can claim publications.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        _validate_publish_authority(config, row)
        is_listing = _routed_listing(_view(row))
        if is_listing != directory_listing:
            raise PublicationError(409, "Use the assigned publication command for this kind of delivery.")
        if row["status"] == "publishing" and _view(row).get("kind") in SUBMISSION_KINDS:
            # The active task may recover a claim interrupted before directory reservation. A browser listing's run
            # can also die mid-delivery (a restart, a crash): the card's next run takes the claim over, and its
            # first step searches the directory for the product, so a form that did go out is not sent twice.
            _active_publisher_task(home, board, publisher, row)
            return {**_with_delivery(config, _view(row)), "claim_token": row["claim_token"]}
        if row["status"] != "approved":
            raise PublicationError(409, "This revision is not available to publish.")
        if is_listing or _schedule_version(row):
            _active_publisher_task(home, board, publisher, row)
        token = _claim(conn, row)
        return {**_for_delivery(_with_delivery(config, _view(_row(conn, publication_id)))), "claim_token": token}


def _for_delivery(view: dict) -> dict:
    """What the publisher sends: a post's first comment apart from its text, so the text goes out exactly as given."""
    parts = platform_rules.first_comment(view)
    if parts is None:
        return view
    return {**view, "content": {**view["content"], "text": parts[0]}, "first_comment": parts[1]}


def _missing_comment(draft: dict, result: dict) -> dict:
    """A live post whose first comment the platform refused, with the note that asks the owner to add it. The Console
    shows no note that holds a link or an error code, so the note names neither: the draft still shows the comment."""
    name = platform_rules.rules()[draft["platform"]]["name"]
    note = f"The post is live, but {name} did not take its first comment. Copy that comment from here and add it yourself."
    return {**{key: value for key, value in result.items() if key != "first_comment_error"},
            "note": " ".join(filter(None, (result.get("note"), note)))}


def linked_publication_task(directory: Path, task_id: str, *, require_human: bool = False,
                            require_unclaimed: bool = False, config: dict | None = None) -> bool:
    """Do not run a delivery card before the approved revision has linked it.

    With ``require_human``, the revision needs a person's approval unless the campaign ``config`` lets OMA approve
    it itself (``automatic_approval``)."""
    try:
        with connect_campaign_data(directory) as conn:
            row = conn.execute(_SELECT + " WHERE p.task_id = ? AND p.approved_at IS NOT NULL",
                               (task_id,)).fetchone() if conn else None
            human = require_human and not (config is not None and row and automatic_approval(config, _view(row)))
            return bool(row and (not human or row["approved_by"])
                        and (not require_unclaimed or row["status"] == "approved") and not _waiting(_schedule(row)))
    except (OSError, ValueError, sqlite3.Error):
        return False


def _requeue(conn: sqlite3.Connection, row: sqlite3.Row, *, at: str, waits: int, reason: str, ask: bool) -> None:
    """The same copy as a new revision at ``at``, so its delivery gets a fresh card; nothing here writes the board,
    which the publisher's terminal may not do. With ``ask`` it goes back to Approvals for a person's yes; otherwise
    it keeps its approval and the workspace queues its held card (``publication_recovery``)."""
    revision = row["revision"] + 1
    approved = (None, None) if ask else (row["approved_by"], row["approved_at"])
    conn.execute("UPDATE publications SET revision = ?, status = ?, approved_by = ?, approved_at = ?, task_id = NULL, "
                 "claim_token = NULL, result = NULL, scheduled_at = ?, schedule_version = schedule_version + 1, "
                 "delivery_attempts = ?, retry_reason = ?, updated_at = ? WHERE id = ?",
                 (revision, "pending_approval" if ask else "approved", *approved, at, waits, reason, _now(), row["id"]))
    conn.execute("INSERT INTO publication_revisions VALUES (?, ?, ?)", (row["id"], revision, row["draft"]))
    _clear_person_step(conn, row["id"])


def _cooldown_until(now: datetime, named: datetime, waits: int) -> datetime:
    """When a post or reply tries again after a short platform break: past the named time, longer after each refusal."""
    grown = min(COOLDOWN_STEP * 2 ** (max(waits, 1) - 1), COOLDOWN_CAP)
    return max(named + (named - now), now + grown).replace(microsecond=0)


def retry_publication(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int,
                      token: str, retry_at: str, reason: str) -> dict:
    """The platform said to wait. A post or reply goes out again by itself when the wait is short or the campaign
    approves its own posts: after a short break later than ``retry_at`` (``_cooldown_until``), up to
    ``MAX_COOLDOWN_WAITS`` times; otherwise at ``retry_at``, up to ``MAX_DELIVERY_WAITS`` times. The launch film's yes
    is for the film and not for a time, so it goes out again by itself that way too. Any other longer wait goes
    back to Approvals with the reason and ``retry_at`` as its new time, so the person approves it again or picks
    another time. Either way it gets a new revision and card, and the
    publisher completes its own card. A directory listing or launch holds its own card instead, or, when the
    publisher's shell may not write the board, answers ``park_card`` for the publisher to park it itself."""
    directory, config = _campaign(home, campaign_id)
    publisher, board = _publisher(home, config)
    if agent_id != publisher:
        raise PublicationError(403, "Only the campaign publisher can wait on a platform limit.")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 500 or not reason.isprintable():
        raise PublicationError(422, "Say which platform limit to wait for, in at most 500 characters.")
    at = _canonical_schedule(retry_at)
    now = datetime.fromisoformat(_now())
    if not now < datetime.fromisoformat(at) <= now + _MAX_WAIT:
        raise PublicationError(422, "Choose a retry time after now and within 7 days.")
    if not isinstance(token, str) or not _ID.fullmatch(token):
        raise PublicationError(409, "The publisher does not own this claim.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        if row["status"] != "publishing" or not compare_digest(row["claim_token"] or "", token):
            raise PublicationError(409, "The publisher does not own this claim.")
        # Waiting on a person's step (a CAPTCHA only they can clear) is not a platform limit: it never uses up the
        # holds, so a listing is never given up just because nobody was there to answer yet.
        waits = _column(row, "delivery_attempts", 0) + (0 if _person_step(row) else 1)
        run_id = _active_publisher_task(home, board, publisher, row)
        if _view(row)["kind"] not in SUBMISSION_KINDS:
            automatic = automatic_approval(config, _view(row))
            named = datetime.fromisoformat(at)
            short = named <= now + SHORT_WAIT
            limit = MAX_COOLDOWN_WAITS if short else MAX_DELIVERY_WAITS
            # The owner's yes to the launch film is not for a time, so it stands through a longer wait too.
            film = launch_film.film_item(json.loads(row["draft"])) is not None
            again = (automatic or short or film) and waits <= limit
            if automatic and not again:
                raise PublicationError(409, f"This publication already waited {limit} times. Finish it "
                                            "with an error and a next step.")
            if again and short:
                at = _cooldown_until(now, named, waits).isoformat()
            _requeue(conn, row, at=at, waits=waits, reason=reason.strip(), ask=not again)
            return _view(_row(conn, publication_id))
        if waits > MAX_DELIVERY_WAITS:
            raise PublicationError(409, f"This publication already waited {MAX_DELIVERY_WAITS} times. Finish it with "
                                        "an error and a next step, or block the task for a person.")
        conn.execute("UPDATE publications SET status = 'approved', claim_token = NULL, scheduled_at = ?, "
                     "schedule_version = schedule_version + 1, delivery_attempts = ?, retry_reason = ?, updated_at = ? "
                     "WHERE id = ?", (at, waits, reason.strip(), _now(), publication_id))
        _clear_person_step(conn, publication_id)
        hold = f"Waiting until {at}: {reason.strip()}"
        # The campaign row commits after the board; until then the held card cannot be released.
        try:
            with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as board_conn:
                held = kanban_db.hold_publication_task(board_conn, row["task_id"], expected_run_id=run_id,
                                                       reason=hold)
        except PermissionError:
            # The publisher's own shell may not write its board (the worker's commands run fenced), so the
            # publisher parks the card with its kanban_schedule tool; the board releases a parked publication
            # card once this row is approved and due (``kanban_db._release_held_publications``).
            return {**_view(_row(conn, publication_id)),
                    "park_card": {"tool": "kanban_schedule", "task_id": row["task_id"], "reason": hold}}
        if not held:
            raise PublicationError(409, "Run the retry from the assigned publisher's active Kanban task.")
        return _view(_row(conn, publication_id))


def finish_publication(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int,
                       token: str, result: dict) -> dict:
    directory, config = _campaign(home, campaign_id)
    publisher, board = _publisher(home, config)
    if agent_id != publisher:
        raise PublicationError(403, "Only the campaign publisher can record a result.")
    # note: one sentence for the owner when it went out in another form than approved, such as a LinkedIn document's
    # pages posted as pictures after LinkedIn refused the PDF.
    # account: the connected account that posted it, when the writer saved another one.
    # first_comment_id, or first_comment_error saying why it is missing: what became of the approved first comment.
    if not isinstance(result, dict) or set(result) - (_WITH_RECEIPT if "provider_id" in result else set()) not in (
            {"provider_id"}, {"provider_id", "url"}, {"provider_id", "note"}, {"provider_id", "url", "note"},
            {"error"}, {"error", "next_step"}, {"error", "next_step", "questions"}, {"error", "dropped"}):
        raise PublicationError(422, "Supply a provider receipt or a definitive error.")
    if any(not isinstance(value, str) or not value.strip() or len(value) > 2048
           for key, value in result.items() if key not in ("questions", "dropped", "account")):
        raise PublicationError(422, "Invalid publication result.")
    if len(result.get("first_comment_error", "")) > 300:
        raise PublicationError(422, "Say in at most 300 characters why the first comment did not go out.")
    if "dropped" in result and result["dropped"] is not True:
        raise PublicationError(422, "dropped must be true: the owner chose on this card that it doesn't go out.")
    # The owner's skip on the card is recorded as theirs, as a drop in Approvals is; the flag itself isn't kept.
    recorded = {key: value for key, value in result.items() if key != "dropped"}
    if result.get("next_step", NEXT_STEPS[0]) not in NEXT_STEPS:
        raise PublicationError(422, f"next_step must be one of {', '.join(NEXT_STEPS)}.")
    if (result.get("next_step") == "needs_input") != ("questions" in result):
        raise PublicationError(422, "Use next_step needs_input with a questions list naming each missing detail.")
    if "questions" in result:
        result = {**result, "questions": _questions(result["questions"])}
    if "url" in result:
        url = urlsplit(result["url"])
        if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password:
            raise PublicationError(422, "Invalid receipt URL.")
    if not isinstance(token, str) or not _ID.fullmatch(token):
        raise PublicationError(409, "The publisher does not own this claim.")
    receipt_key = sha256(token.encode("ascii")).hexdigest()
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        if (row["status"] in ("published", "failed") or (row["status"] == "approved" and row["result"])) \
                and compare_digest(row["claim_token"] or "", receipt_key):
            saved = _view(row)
            if {key: value for key, value in json.loads(row["result"]).items() if key not in _RECORDED} != recorded:
                raise PublicationError(409, "A different result is already recorded for this claim.")
            replayed = saved
        else:
            if row["status"] != "publishing" or not compare_digest(row["claim_token"] or "", token):
                raise PublicationError(409, "The publisher does not own this claim.")
            _check_first_comment(_chosen(row, json.loads(row["draft"])), result)
            if "account" in result:
                draft = _chosen(row, json.loads(row["draft"]))
                if draft.get("kind") not in ("post", "reply"):
                    raise PublicationError(422, "Only a post or a reply records the account it went out from.")
                try:
                    _draft_json({**{key: value for key, value in draft.items() if key not in _ACCOUNT_KEYS},
                                 "account": result["account"]})
                except ValueError as error:
                    raise PublicationError(422, f"Invalid account in the result: {str(error)[:300]}") from None
            at = _now()
            # An error the owner can act on keeps the publication approved with its claim released, and the publisher
            # blocks its own card with it (``block_card``): the card is where it stands. Nothing here writes the board,
            # which the publisher's terminal may not do. Without a live card to block (a routed listing settled in the
            # background), the error is final.
            held = retryable(result) and _live_delivery_card(home, board, publisher, row)
            status = "published" if "error" not in result else "approved" if held else "failed"
            if result.get("dropped"):
                # Final and the owner's: it leaves what waits for them, and History says they stopped it.
                owner = _card_answer_author(home, board, row["task_id"])
                if owner is None:
                    raise PublicationError(409, "Nobody answered on this card, so only the owner can drop it: ask them "
                                                "on the card first, or record the error without dropped.")
                result = {**recorded, "dropped_by": owner, "dropped_at": at}
            result = {**result, "published_at": at} if status == "published" else result
            if result.get("next_step") == "sender_mismatch":
                from .directory_web import mail_question

                # Who sent the mail, when, and why it stayed closed: Approvals asks the owner with these facts.
                draft = _view(row)
                if mail := mail_question(home, str(draft["platform"]), _listing_mailbox(draft)):
                    result = {**result, "mail": mail}
            # Keep only the digest on a settled claim so a receipt can be replayed, but the token cannot be read back.
            conn.execute("UPDATE publications SET status = ?, claim_token = ?, result = ?, updated_at = ? WHERE id = ?",
                         (status, receipt_key, json.dumps(result), at, publication_id))
            _clear_person_step(conn, publication_id)
            replayed = None
        view = replayed or _view(_row(conn, publication_id))
    # An open pull request asks the person to merge it; idempotent on a replayed receipt.
    website_changes.ask_to_merge(home, config, view)
    # The launch film is on YouTube: the launch page that waits for its link gets it, and goes to Approvals once whole.
    page = launch_film.finish_page(home, campaign_id, view)
    launch_page = {"launch_page": page} if page else {}
    if replayed:
        return {**_with_block_card(replayed), **launch_page}
    if result.get("next_step") in SKIP_STEPS and view.get("kind") == "directory-listing":
        from .directory_existing import ExistingListingError, skip

        try:
            skip(home, campaign_id, view["platform"], SKIP_STEPS[result["next_step"]], detail=result["error"][:500],
                 how="publisher")
        except ExistingListingError:
            pass
    return {**_with_block_card(product_analytics.publication_finished(home, view)), **launch_page}


def _check_first_comment(draft: dict, result: dict) -> None:
    """A receipt for a post with an approved first comment says what became of it, so its link is never lost unseen."""
    told = {"first_comment_id", "first_comment_error"} & set(result)
    if platform_rules.first_comment(draft) is None:
        if told:
            raise PublicationError(422, "This publication has no first comment.")
    elif "provider_id" in result and len(told) != 1:
        raise PublicationError(422, "This post has an approved first comment. Add it under the live post, then finish with "
                                    "`first_comment_id`, or with `first_comment_error` (one plain sentence) when the "
                                    "platform refuses it. Never send the post again.")


# What a receipt may add: the account it went out from, and what became of the first comment.
_WITH_RECEIPT = {"account", "first_comment_id", "first_comment_error"}
_ACCOUNT_KEYS = ("account", "account_options", "account_choice")
# What OMA adds to a recorded result: the publish time, and who dropped a blocked delivery.
_RECORDED = ("published_at", "dropped_by", "dropped_at", "mail")


def retryable(result: dict) -> bool:
    """Whether a publisher error leaves the same approved copy deliverable once its owner acts, rather than final: an
    error with no next step, or one OMA does not pursue (already listed, revise, or a directory it skips)."""
    return "error" in result and bool(result.get("next_step")) and result["next_step"] not in FINAL_STEPS


# A person signs a card's comment with their email, or as "Name (channel)" from a chat; an agent with its profile.
FROM_A_PERSON = "(author LIKE '%@%' OR author LIKE '%_ (_%)')"


def _card_answer_author(home: Path, board: str, task_id: str | None) -> str | None:
    """Who answered this delivery card, in Approvals or a chat: the author of its newest comment from a person. None
    when nobody has, or the board can't be read (a read; the publisher's terminal may not write the board)."""
    if not task_id:
        return None
    try:
        with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
            row = conn.execute(f"SELECT author FROM task_comments WHERE task_id = ? AND {FROM_A_PERSON} "
                               "ORDER BY id DESC LIMIT 1", (task_id,)).fetchone()
    except (OSError, sqlite3.Error):
        return None
    author = row[0].strip() if row and isinstance(row[0], str) else ""
    return author or None


def _live_delivery_card(home: Path, board: str, publisher: str, row: sqlite3.Row) -> bool:
    """Whether the publisher's own card is running this delivery, so it can block that card with the error (a read;
    the publisher's terminal may not write the board). False for a routed listing, which settles in the background
    after its card, so its error is final."""
    if _routed_listing(_view(row)):
        return False
    try:
        _active_publisher_task(home, board, publisher, row)
    except (PublicationError, OSError, sqlite3.Error):
        return False
    return True


def _with_block_card(view: dict) -> dict:
    """An error the owner can act on answers ``block_card``: the publisher blocks its own card with its
    ``kanban_block`` tool and the error as the reason, so the owner tries it again or drops it in Approvals."""
    result = view.get("result") or {}
    if view.get("status") != "approved" or not view.get("task_id") or not retryable(result):
        return view
    return {**view, "block_card": {"tool": "kanban_block", "task_id": view["task_id"], "kind": "needs_input",
                                   "reason": result["error"][:500]}}


def _questions(value: object) -> list[str]:
    if (not isinstance(value, list) or not 0 < len(value) <= _MAX_QUESTIONS
            or any(not isinstance(item, str) or not item.strip() or len(item) > 160 or not item.isprintable()
                   for item in value)):
        raise PublicationError(422, f"questions must list 1 to {_MAX_QUESTIONS} short questions for the person.")
    questions = list(dict.fromkeys(item.strip() for item in value))
    return questions


def _facts_path(directory: Path) -> Path:
    return directory / LISTING_FACTS


def listing_facts(home: Path, campaign_id: str) -> dict:
    """Answers a person gave for listing forms, keyed by the question asked."""
    directory, _config = _campaign(home, campaign_id)
    try:
        facts = json.loads(_facts_path(directory).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError):
        raise PublicationError(503, "The saved listing answers could not be read.") from None
    return {key: value for key, value in facts.items() if isinstance(key, str) and isinstance(value, str)} \
        if isinstance(facts, dict) else {}


def _save_facts(directory: Path, facts: dict) -> None:
    path = _facts_path(directory)
    temporary = path.with_name(f".{path.name}.{uuid4().hex}")
    temporary.write_text(json.dumps(facts, indent=2, sort_keys=True), encoding="utf-8")
    os.replace(temporary, path)


def _waiting_for_input(row: sqlite3.Row) -> list[str] | None:
    result = json.loads(row["result"]) if row["result"] else None
    if (not _awaits_owner(row["status"], result) or result.get("next_step") != "needs_input"
            or _routed_listing(json.loads(row["draft"]))):
        return None
    return result.get("questions") or []


# Waiting on the owner: an approved one whose last try stopped on an error (its card is blocked for them), or one that
# failed with a next step and was never dropped. A person's answer can still send it.
_OWNER_STATUSES = "('failed', 'approved')"


def _awaits_owner(status: str, result: object) -> bool:
    return isinstance(result, dict) and "error" in result and (
        status == "approved" or (status == "failed" and "dropped_by" not in result))


def _reopen(home: Path, config: dict, conn: sqlite3.Connection, row: sqlite3.Row, approver: str) -> None:
    """Queue the same approved copy again as a new revision, so the publisher gets a fresh task. The old card, blocked
    on the owner, is archived as superseded: it never runs, and closing it starts no follow-up."""
    if row["task_id"] and config.get("kanban_board"):
        with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=config["kanban_board"]) as board:
            card = kanban_db.get_task(board, row["task_id"])
            if card and card.status not in ("done", "archived"):
                kanban_db.archive_task(board, row["task_id"])
    at = _now()
    revision = row["revision"] + 1
    conn.execute("UPDATE publications SET revision = ?, status = 'approved', updated_at = ?, approved_at = ?, "
                 "approved_by = ?, task_id = NULL, claim_token = NULL, result = NULL, delivery_attempts = 0, "
                 "retry_reason = NULL, scheduled_at = NULL, schedule_version = 0 WHERE id = ?",
                 (revision, at, at, approver, row["id"]))
    conn.execute("INSERT INTO publication_revisions VALUES (?, ?, ?)", (row["id"], revision, row["draft"]))


def captcha_directories(home: Path, campaign_id: str) -> str:
    """Whether a CAPTCHA the publisher can't clear goes to a person in Approvals (the default) or waits for the end."""
    try:
        _directory, config = _campaign(home, campaign_id)
    except (PublicationError, OSError, ValueError):
        return "ask"
    value = config.get("captcha_directories", "ask")
    return value if value in CAPTCHA_DIRECTORIES else "ask"


def badge_route(config: dict) -> str:
    """How badge directories go now: ``github`` (GitHub connected, so one badge pull request), ``wait`` (GitHub
    chosen or nothing chosen, and GitHub not connected yet), ``owner`` or ``skip``."""
    value = config.get("badge_directories")
    if value in ("owner", "skip"):
        return value
    return "github" if "github" in _connected_platforms(config) else "wait"


def campaign_badge_route(home: Path, campaign_id: str) -> str:
    try:
        _directory, config = _campaign(home, campaign_id)
    except (PublicationError, OSError, ValueError):
        return "wait"
    return badge_route(config)


def with_publishing(config: dict, settings: dict) -> dict:
    """The campaign record with these publishing settings (``replies``, ``captcha_directories``,
    ``badge_directories``). Choosing GitHub for badges adds it to the campaign's tools, so the campaign's Connections
    ask for it before the badge pull request is needed."""
    from hermes_cli.oma_campaigns.connection_state import selected_ids

    updated = {**config, **settings}
    selected = selected_ids(config)
    if settings.get("badge_directories") == "github" and "github" not in selected:
        updated["integrations"] = [*selected, "github"]
    return updated


def set_badge_directories(home: Path, campaign_id: str, value: str) -> dict:
    """Save the owner's choice for badge directories."""
    from hermes_cli.config import atomic_config_write
    from hermes_cli.oma_campaigns.connection_state import selected_ids
    from hermes_cli.oma_campaigns.install import _install_lock

    if value not in BADGE_DIRECTORIES:
        raise PublicationError(422, "Choose github, owner or skip.")
    _campaign(home, campaign_id)
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        current = read_mapping(path)
        updated = with_publishing(current, {"badge_directories": value})
        added = value == "github" and "github" not in selected_ids(current)
        validate_record("campaign", updated, path)
        atomic_config_write(path, updated)
    return {"id": campaign_id, "badge_directories": value, "github_added": added, "route": badge_route(updated)}


def set_reply_approval(home: Path, campaign_id: str, value: str) -> dict:
    """Let replies go out without a person's approval in approve mode (``auto``), or keep approving each (``approve``).
    Posts, launches and directory listings keep the campaign mode. Applies to replies saved from now on."""
    from hermes_cli.config import atomic_config_write
    from hermes_cli.oma_campaigns.install import _install_lock

    if value not in REPLY_APPROVAL:
        raise PublicationError(422, "Choose approve or auto.")
    _campaign(home, campaign_id)
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        updated = {**read_mapping(path), "replies": value}
        validate_record("campaign", updated, path)
        atomic_config_write(path, updated)
    return {"id": campaign_id, "replies": value, "mode": updated.get("mode", DEFAULT_CAMPAIGN_MODE)}


def set_captcha_directories(home: Path, campaign_id: str, value: str) -> dict:
    """Skip directories with a CAPTCHA (the default), or let a person clear them, also those skipped before."""
    from hermes_cli.config import atomic_config_write
    from hermes_cli.oma_campaigns.install import _install_lock

    if value not in CAPTCHA_DIRECTORIES:
        raise PublicationError(422, "Choose skip or ask.")
    _campaign(home, campaign_id)
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        updated = {**read_mapping(path), "captcha_directories": value}
        validate_record("campaign", updated, path)
        atomic_config_write(path, updated)
    reopened = reopen_captcha_directories(home, campaign_id) if value == "ask" else {"cleared": [], "queued": []}
    return {"id": campaign_id, "captcha_directories": value, **reopened}


def reopen_captcha_directories(home: Path, campaign_id: str) -> dict:
    """Once a person clears CAPTCHAs: every directory skipped for its CAPTCHA can be drafted again, and every listing
    that stopped at one is queued again under its approval."""
    from .directory_existing import unskip

    directory, config = _campaign(home, campaign_id)
    cleared = unskip(home, campaign_id, "captcha")
    records = []
    if campaign_data_exists(directory):
        _publisher(home, config)
        with connect_campaign_data(directory, write=True) as conn:
            for row in conn.execute(_SELECT + f" WHERE p.status IN {_OWNER_STATUSES}").fetchall():
                result = json.loads(row["result"]) if row["result"] else {}
                if _awaits_owner(row["status"], result) and result.get("next_step") == "captcha_only":
                    _reopen(home, config, conn, row, row["approved_by"])
                    records.append(_view(_row(conn, row["id"])))
    _directory, config = _campaign(home, campaign_id)
    queued = [_try_enqueue(home, directory, config, record)["id"] for record in records]
    return {"cleared": cleared, "queued": queued}


def remember_facts(home: Path, campaign_id: str, answers: object) -> dict:
    """Save listing answers an agent worked out (competitors, a written paragraph, a launch date) and queue again
    every listing that was waiting on only those answers, under its original approval."""
    directory, config = _campaign(home, campaign_id)
    if (not isinstance(answers, dict) or not 0 < len(answers) <= _MAX_QUESTIONS
            or any(not isinstance(key, str) or not key.strip() or len(key) > 160 or not key.isprintable()
                   or not isinstance(value, str) or not value.strip() or len(value) > _MAX_ANSWER
                   for key, value in answers.items())):
        raise PublicationError(422, f"Save 1 to {_MAX_QUESTIONS} answers as {{\"<question>\": \"<answer>\"}}, "
                                    "each answer at most 1000 characters.")
    facts = {**listing_facts(home, campaign_id), **{key.strip(): value.strip() for key, value in answers.items()}}
    _save_facts(directory, facts)
    if not campaign_data_exists(directory):
        return {"facts": facts, "queued": []}
    _publisher(home, config)
    with connect_campaign_data(directory, write=True) as conn:
        reopened = []
        for waiting in conn.execute(_SELECT + f" WHERE p.status IN {_OWNER_STATUSES}").fetchall():
            needed = _waiting_for_input(waiting)
            if needed and waiting["approved_by"] and set(needed) <= set(facts):
                _reopen(home, config, conn, waiting, waiting["approved_by"])
                reopened.append(waiting["id"])
        records = [_view(_row(conn, item)) for item in reopened]
    queued = [_try_enqueue(home, directory, config, record) for record in records]
    return {"facts": facts, "queued": [record["id"] for record in queued]}


def answer_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                       answers: dict) -> dict:
    """Save a person's answers to a listing's questions and queue every listing they now unblock."""
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    _publisher(home, config)
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        questions = _waiting_for_input(row)
        if questions is None:
            raise PublicationError(409, "This listing is not waiting for your answers.")
        if (not isinstance(answers, dict) or set(answers) != set(questions)
                or any(not isinstance(value, str) or not value.strip() or len(value) > _MAX_ANSWER
                       for value in answers.values())):
            raise PublicationError(422, "Answer every question, in at most 1000 characters each.")
        facts = {**listing_facts(home, campaign_id), **{key: value.strip() for key, value in answers.items()}}
        _save_facts(directory, facts)
        reopened = []
        for waiting in conn.execute(_SELECT + f" WHERE p.status IN {_OWNER_STATUSES}").fetchall():
            needed = _waiting_for_input(waiting)
            if needed is not None and (waiting["id"] == publication_id or set(needed) <= set(facts)):
                _reopen(home, config, conn, waiting, approver)
                reopened.append(waiting["id"])
        records = [_view(_row(conn, item)) for item in reopened]
    queued = [_try_enqueue(home, directory, config, record) for record in records]
    return next(record for record in queued if record["id"] == publication_id)



def _listing_mailbox(draft: dict) -> str:
    return str((draft.get("account") or {}).get("id", "")).strip().lower()


def listing_account(home: Path, campaign_id: str, publication_id: str) -> dict:
    """The sign-in OMA keeps for a directory listing, password included, for the person to see and save."""
    from . import directory_accounts

    directory, _config = _campaign(home, campaign_id)
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory) as conn:
        draft = _view(_row(conn, publication_id))
    if draft["kind"] not in SUBMISSION_KINDS or not directory_accounts.supports_account(draft["platform"]):
        raise PublicationError(404, "This listing does not use an account OMA keeps.")
    waiting = _awaits_owner(draft["status"], draft.get("result")) and draft["result"].get("next_step") == "account_password"
    # A password the directory just refused is not one to save: the person enters theirs, or asks for a reset.
    found = None if waiting else directory_accounts.account(home, draft["platform"], _listing_mailbox(draft))
    return {"publication_id": publication_id, "platform": draft["platform"], "account": found,
            "needs_password": waiting}


def answer_account(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                   password: str | None = None, reset: bool = False) -> dict:
    """Keep the person's password for a directory, or let OMA reset it, then send the listing again."""
    from . import directory_accounts, directory_ledger

    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if type(reset) is not bool:
        raise PublicationError(422, "Enter the password, or choose a reset.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    _publisher(home, config)
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        result = json.loads(row["result"]) if row["result"] else None
        if not _awaits_owner(row["status"], result) or result.get("next_step") != "account_password":
            raise PublicationError(409, "This listing is not waiting for an account password.")
        draft = _view(row)
        try:
            directory_accounts.save_password(home, draft["platform"], _listing_mailbox(draft), password, reset=reset)
        except ValueError as exc:
            raise PublicationError(422, str(exc)) from None
        directory_ledger.release_blocked(home, publication_id)
        _reopen(home, config, conn, row, approver)
        record = _view(_row(conn, publication_id))
    return _try_enqueue(home, directory, config, record)

def _check_link(url: object) -> str:
    if not isinstance(url, str) or len(url) > 2048:
        raise PublicationError(422, "Paste the link to your post.")
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise PublicationError(422, "Paste the link to your post (it starts with https://).")
    return url.strip()


def person_posted(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                  url: str | None = None) -> dict:
    """The owner says they posted an approved "you post" publication. It counts as published from now; without a
    link, the publisher gets a card to find the post and record its link."""
    directory, config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    link = _check_link(url) if url not in (None, "") else None
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        if not person_delivery(json.loads(row["draft"])):
            raise PublicationError(409, "OMA posts this one; it is not waiting for you to post it.")
        if row["status"] == "pending_approval":
            raise PublicationError(409, "Approve it before you post it.")
        if row["status"] != "approved":
            raise PublicationError(409, "This one is already recorded as posted.")
        at = _now()
        result = {"posted_by": "person", "by": approver, "published_at": at, **({"url": link} if link else {})}
        conn.execute("UPDATE publications SET status = 'published', result = ?, updated_at = ? WHERE id = ?",
                     (json.dumps(result), at, publication_id))
        view = _view(_row(conn, publication_id))
    # A profile change has no post to find.
    if not link and view["kind"] != PROFILE_KIND:
        _try_ask_for_link(home, directory, config, view)
    return view


def _try_ask_for_link(home: Path, directory: Path, config: dict, view: dict) -> None:
    """The publisher finds the post the person made and records its link, so OMA can track it."""
    try:
        publisher, board = _publisher(home, config)
        target = view.get("target") or {}
        where = target.get("url") or target.get("community") or view.get("platform", "the platform")
        account = view.get("account") or {}
        who = account.get("handle") or account.get("name") or "the owner"
        with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as board_conn:
            task_id = kanban_db.create_task(
                board_conn, board=board, assignee=publisher, created_by="oma-publications",
                title=f"Find the post {view['id']}",
                body=(f"{who} posted publication {view['id']} revision {view['revision']} themselves, on "
                      f"{view.get('platform')}: {where}. Read it with `hermes --run-module hermes_cli.oma_campaigns.publications show {view['id']}`. "
                      "Find that post with a read-only tool and record its link with "
                      f"`hermes --run-module hermes_cli.oma_campaigns.publications found {view['id']} {view['revision']}` and {{\"url\": \"...\"}} on stdin. "
                      "Never post, reply or vote. If you cannot find it after 3 tries a day apart, complete the card "
                      "and say so."),
                user_summary="Find the post you made and keep its link, so OMA can track replies to it.",
                idempotency_key=f"oma-publication-link:{view['id']}",
            )
        with connect_campaign_data(directory, write=True) as conn:
            conn.execute("UPDATE publications SET task_id = ? WHERE id = ?", (task_id, view["id"]))
    except (OSError, sqlite3.Error, PublicationError):
        _LOG.warning("Could not ask the publisher to find the link of publication %s.", view["id"])


def record_found_link(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int,
                      url: str) -> dict:
    """The publisher records the link of a post a person made themselves."""
    directory, config = _campaign(home, campaign_id)
    if agent_id != _publisher(home, config)[0]:
        raise PublicationError(403, "Only the campaign publisher can record the link.")
    link = _check_link(url)
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        result = json.loads(row["result"]) if row["result"] else {}
        if row["status"] != "published" or result.get("posted_by") != "person":
            raise PublicationError(409, "Only a post a person made themselves waits for its link.")
        conn.execute("UPDATE publications SET result = ?, updated_at = ? WHERE id = ?",
                     (json.dumps({**result, "url": link}), _now(), publication_id))
        return _view(_row(conn, publication_id))


def _clear_person_step(conn: sqlite3.Connection, publication_id: str) -> None:
    if "person_step" in {entry[1] for entry in conn.execute("PRAGMA table_info(publications)")}:
        conn.execute("UPDATE publications SET person_step = NULL WHERE id = ?", (publication_id,))


def _owned_claim(conn: sqlite3.Connection, publication_id: str, revision: int, token: object) -> sqlite3.Row:
    row = _row(conn, publication_id)
    _check_revision(row, revision)
    if (not isinstance(token, str) or not _ID.fullmatch(token) or row["status"] != "publishing"
            or not compare_digest(row["claim_token"] or "", token)):
        raise PublicationError(409, "The publisher does not own this claim.")
    return row


def _keep_tab_open(home: Path, campaign_id: str, step: dict) -> bool:
    from .directory_live import keep_open

    return keep_open(home, campaign_id, step)


def _close_finished_tabs(home: Path, campaign_id: str, directory: Path, config: dict, asked: str) -> None:
    """Free the publisher's browser when it asks a person, keeping every page someone is asked to work on."""
    from .directory_live import close_finished_tabs

    keep = {urlsplit(asked).hostname or ""}
    _, board = _publisher(home, config)
    for task_id, step in _browser_steps(directory).items():
        card, run_id = _publisher_card(home, board, task_id) if TASK_ID.fullmatch(task_id) else (None, None)
        if card is not None and card[1] == "blocked" and isinstance(step, dict) and run_id == step.get("run_id"):
            keep.add(urlsplit(str(step.get("url", ""))).hostname or "")
    with connect_campaign_data(directory) as conn:
        for row in (conn.execute("SELECT * FROM publications WHERE status = 'publishing'") if conn else []):
            step = _person_step(row)
            if step and not step.get("done_at"):
                keep.add(urlsplit(str(step.get("url", ""))).hostname or "")
    close_finished_tabs(home, campaign_id, keep - {""})


def ask_person(home: Path, campaign_id: str, agent_id: str, publication_id: str, revision: int, token: str,
               url: str, reason: str, *, wait: float = PERSON_WAIT_SECONDS, sleep=time.sleep) -> dict:
    """Ask a person to do one step (a CAPTCHA) in the publisher's open browser tab, and wait for them.

    The tab stays open while this run waits. Approvals shows it live; the person works in it and presses
    Done. Returns ``done`` once they have, or ``waiting`` after ``wait`` seconds so the publisher can ask again.
    """
    directory, config = _campaign(home, campaign_id)
    if agent_id != _publisher(home, config)[0]:
        raise PublicationError(403, "Only the campaign publisher can ask for a person's step.")
    parts = urlsplit(url) if isinstance(url, str) else None
    if not parts or parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise PublicationError(422, "Give the http(s) address of the page the person should work on.")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 300 or not reason.isprintable():
        raise PublicationError(422, "Say what the person should do, in at most 300 characters.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _owned_claim(conn, publication_id, revision, token)
        step = _person_step(row)
        if step and step.get("done_at"):
            _clear_person_step(conn, publication_id)
            return {"status": "done", "done_by": step.get("done_by")}
        if not step or step.get("url") != url:
            step = {"kind": "captcha", "url": url, "reason": reason.strip(), "asked_at": _now()}
            conn.execute("UPDATE publications SET person_step = ?, updated_at = ? WHERE id = ?",
                         (json.dumps(step), _now(), publication_id))
            asked = True
        else:
            asked = False
    if asked:
        _close_finished_tabs(home, campaign_id, directory, config, url)
    deadline = time.monotonic() + max(0.0, wait)
    while True:
        with connect_campaign_data(directory, write=True) as conn:
            row = _owned_claim(conn, publication_id, revision, token)
            step = _person_step(row)
            if step and step.get("done_at"):
                _clear_person_step(conn, publication_id)
                return {"status": "done", "done_by": step.get("done_by")}
        if time.monotonic() >= deadline:
            return {"status": "waiting", "asked_at": step["asked_at"] if step else None,
                    "message": "Nobody has finished the step yet. Keep the tab open and run person-step again."}
        if step and not _keep_tab_open(home, campaign_id, step):
            # The browser closed the tab: the person has nothing to work in. Open the page again, fill it,
            # and ask again; never wait on a tab that is gone.
            with connect_campaign_data(directory, write=True) as conn:
                _owned_claim(conn, publication_id, revision, token)
                _clear_person_step(conn, publication_id)
            return {"status": "tab_closed", "message": "The browser closed this tab. Open the page again, fill "
                    "the form again from the approved copy, and run person-step again."}
        sleep(2)


def finish_person_step(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str) -> dict:
    """A person says the step in the publisher's tab is done; the waiting publisher carries on."""
    directory, _config = _campaign(home, campaign_id)
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    with connect_campaign_data(directory, write=True) as conn:
        row = _row(conn, publication_id)
        _check_revision(row, revision)
        step = _person_step(row)
        if row["status"] != "publishing" or not step or step.get("done_at"):
            raise PublicationError(409, "This listing is not waiting for you in the browser.")
        step = {**step, "done_at": _now(), "done_by": approver}
        conn.execute("UPDATE publications SET person_step = ?, updated_at = ? WHERE id = ?",
                     (json.dumps(step), _now(), publication_id))
        return _view(_row(conn, publication_id))


def active_person_step(home: Path, campaign_id: str, publication_id: str) -> dict | None:
    """The open step a person may work on in the publisher's browser, read-only (only while its card can carry on)."""
    directory, config = _campaign(home, campaign_id)
    with connect_campaign_data(directory) as conn:
        row = _row(conn, publication_id) if conn else None
        step = _person_step(row) if row is not None and row["status"] == "publishing" else None
    if row is None or not step or step.get("done_at"):
        return None
    board = config.get("kanban_board")
    states = _publication_task_states(home, board, [row["task_id"]]) if board and row["task_id"] else None
    if states is not None and states.get(row["task_id"], (None, False))[0] not in _STEP_CARD_STATES:
        return None
    return step


# A step in the publisher's browser on a card that delivers no publication yet: signing up on a directory to read
# the form behind its sign-in, or making the account a listing needs. Kept beside the campaign's data by card.
TASK_ID = re.compile(r"t_[0-9a-f]{8}")
BROWSER_STEPS = "browser-steps.json"


def _publisher_card(home: Path, board: str, task_id: str):
    with bind_profile_scope(home, hydrate_secrets=False):
        path = kanban_db.kanban_db_path(board=board).resolve()
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        card = conn.execute("SELECT assignee, status, created_by, current_run_id FROM tasks WHERE id = ?",
                            (task_id,)).fetchone()
        last_run = conn.execute("SELECT max(id) FROM task_runs WHERE task_id = ?", (task_id,)).fetchone()
    return card, (last_run[0] if last_run else None)


def _browser_steps(directory: Path) -> dict:
    try:
        steps = json.loads((directory / BROWSER_STEPS).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    return steps if isinstance(steps, dict) else {}


def ask_browser_step(home: Path, campaign_id: str, agent_id: str, task_id: str, url: str, reason: str) -> dict:
    """Ask a person to do one step (a CAPTCHA) in the publisher's browser for a card with no publication yet.

    The card then blocks (the publisher's own kanban_block, as the answer says) and its run ends, so the publisher
    works on other cards meanwhile. Approvals shows the blocked card with the publisher's real browser on that page;
    the person does the step there and answers Done, and the card's next run carries on in the same browser session.
    """
    directory, config = _campaign(home, campaign_id)
    publisher, board = _publisher(home, config)
    if agent_id != publisher:
        raise PublicationError(403, "Only the campaign publisher can ask for a person's step.")
    if not isinstance(task_id, str) or not TASK_ID.fullmatch(task_id):
        raise PublicationError(422, "Give your card's task id (t_ and 8 hex digits).")
    card, run_id = _publisher_card(home, board, task_id)
    if card is None or card[0] != publisher or card[1] != "running" or type(run_id) is not int:
        raise PublicationError(409, "Ask from your own running card on this campaign's board.")
    if card[2] == "oma-publications":
        raise PublicationError(409, "This card delivers a publication: use person-step with its claim token.")
    parts = urlsplit(url) if isinstance(url, str) else None
    if not parts or parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        raise PublicationError(422, "Give the http(s) address of the page the person should work on.")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 300 or not reason.isprintable():
        raise PublicationError(422, "Say what the person should do, in at most 300 characters.")
    step = {"kind": "captcha", "url": url, "reason": reason.strip(), "asked_at": _now(), "run_id": run_id}
    steps = {key: value for key, value in _browser_steps(directory).items() if TASK_ID.fullmatch(key)}
    steps[task_id] = step
    temporary = directory / f".{BROWSER_STEPS}.{uuid4().hex}"
    temporary.write_text(json.dumps(steps), encoding="utf-8")
    os.replace(temporary, directory / BROWSER_STEPS)
    _close_finished_tabs(home, campaign_id, directory, config, url)
    # A solved check lasts about two minutes and this card resumes later than that, so the person finishes the page's
    # own button too (Create account, Sign up): OMA clicking it on its next run comes too late.
    block = (f"{step['reason']} OMA's browser is open on {parts.hostname}: solve the check there, then press the page's "
             "own button right away (Create account, Sign up, Log in or Continue) before the check runs out, and "
             "answer Done. OMA does the rest itself: the email, signing in and the form.")
    return {"status": "asked", "block_card": {"tool": "kanban_block", "task_id": task_id, "reason": block},
            "message": "Block your card now with kanban_block, using block_card's task_id and reason, and end this "
                       "run. Leave the tab open: OMA keeps the page there for the person, and opens it again when it is "
                       "gone, so never tell them to hurry. The person presses the form's own button right after the "
                       "check (a solved check expires before your next run), so never tell them you will click it. When the "
                       "card resumes, open the same page in your browser again (the session keeps its cookies), see "
                       "where it is, and carry on yourself: confirm an email from the listing inbox, finish signing "
                       "in, read the form."}


def active_browser_step(home: Path, campaign_id: str, task_id: str) -> dict | None:
    """The step a person may work on for a publisher card, while that card is blocked on it."""
    if not isinstance(task_id, str) or not TASK_ID.fullmatch(task_id):
        return None
    directory, config = _campaign(home, campaign_id)
    step = _browser_steps(directory).get(task_id)
    if not isinstance(step, dict) or not isinstance(step.get("url"), str):
        return None
    publisher, board = _publisher(home, config)
    card, run_id = _publisher_card(home, board, task_id)
    # Only the block that asked it: once the card runs again (or blocks for something else), the step is over.
    if card is None or card[0] != publisher or card[1] != "blocked" or run_id != step.get("run_id"):
        return None
    return step


def open_browser_steps(home: Path, campaign_id: str, since: datetime) -> list[dict]:
    """The steps asked after ``since`` whose card isn't finished, each with its ``task_id`` and ``board``.

    ``waits`` is true while the card is blocked on the step, and false once it runs again and uses the page itself.
    """
    directory, config = _campaign(home, campaign_id)
    _, board = _publisher(home, config)
    steps = []
    for task_id, step in _browser_steps(directory).items():
        if not isinstance(step, dict) or datetime.fromisoformat(str(step.get("asked_at"))) < since:
            continue
        waits = active_browser_step(home, campaign_id, task_id) is not None
        card = None if waits else _publisher_card(home, board, task_id)[0]
        if waits or (card is not None and card[1] in ("ready", "running")):
            steps.append({**step, "task_id": task_id, "board": board, "waits": waits})
    return steps


def _input() -> dict:
    payload = sys.stdin.buffer.read(_MAX_DRAFT_BYTES + 1)
    if len(payload) > _MAX_DRAFT_BYTES:
        raise PublicationError(422, "Publication input is too large.")
    if not payload.strip():
        raise PublicationError(422, "Pass the JSON input on standard input.")
    return json.loads(payload)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    save = commands.add_parser("save", help="Submit a draft (JSON on stdin)",
        epilog="scheduled_at is required: the exact time the publication should go live, as an ISO-8601 timestamp with "
               "an explicit UTC offset; the current time for a reply or anything urgent. It is shown on the campaign "
               "calendar and OMA holds delivery until then. "
               "Choose one connected destination as account per save; OMA refuses a save without one. "
               "To publish to more than one account, submit a separate publication for each. Replies also require a target. "
               "A pull request is kind pull-request on platform github: account {id: owner/repo}, target {id: base "
               "branch, url: the repository page}, content.title the pull request title, content.text its "
               "description with the exact change, and outcome what gets better once it is live, in one short plain "
               "line: the heading the owner reads. OMA opens it only after approval. "
               "delivery person: the owner posts it from their own account (OMA never posts it); no connected account "
               "is needed, post_by says until when it is worth posting, and the owner taps \"I posted it\" in "
               "Approvals.")
    save.add_argument("--id")
    save.add_argument("--revision", type=int)
    save.add_argument("--remake-of", metavar="ID", help="The ID of the draft the owner skipped and asked to have made "
                      "again, from the team lead's card; only for the new draft. OMA makes a skipped draft again once.")
    save.add_argument("--planned", metavar="ID", help="The planned post on your task: this draft takes its place on the "
                      "calendar. Save it with the planned post's go-live time as scheduled_at.")
    commands.add_parser("show", help="Read a saved publication or draft by ID, or one the owner skipped "
                        "(status skipped, with why)").add_argument("id")
    edits = commands.add_parser("edits", help="Read what the owner changed in the words of drafts, newest first: the "
                                "passages as they were and as they are now (changes), and the whole text as the owner "
                                "left it (text)")
    edits.add_argument("--since", help="Only edits after this time, as an ISO-8601 timestamp with a UTC offset")
    edits.add_argument("--limit", type=int, default=10, choices=range(1, 51), metavar="1-50",
                       help="How many edits to read (default 10)")
    calendar = commands.add_parser("calendar", help="List this campaign's publications and planned posts by time, from now")
    calendar.add_argument("--days", type=int, required=True, choices=range(1, 63), metavar="1-62",
                          help="How many days ahead to read")
    facts = commands.add_parser("facts", help="Read the answers saved for listing forms")
    facts.add_argument("--save", action="store_true",
                       help="Save answers you worked out, as {\"<question>\": \"<answer>\"} on stdin, and queue "
                            "again the listings waiting on them")
    for name, help_text in (("claim", "Claim an approved revision (publisher only)"),
                            ("finish", "Record {claim_token, result} on stdin (publisher only)"),
                            ("retry", "Wait for a platform limit: {claim_token, retry_at, reason} on stdin (publisher only)"),
                            ("person-step", "Ask a person to solve a CAPTCHA in the open browser tab and wait: "
                                            "{claim_token, url, reason} on stdin (publisher only)"),
                            ("found", "Record the link of a post the owner made themselves: {url} on stdin "
                                      "(publisher only)")):
        sub = commands.add_parser(name, help=help_text)
        sub.add_argument("id")
        sub.add_argument("revision", type=int)
    browser_step = commands.add_parser(
        "browser-step", help="Ask a person to solve a CAPTCHA in your browser for a card with no publication yet "
                             "(signing up to read a form): {url, reason} on stdin (publisher only)")
    browser_step.add_argument("task_id", help="Your running card's task id")
    args = parser.parse_args(argv)
    try:
        scope = _agent_campaign()
        if args.command == "save":
            result = save_publication(*scope, _input(), publication_id=args.id, revision=args.revision,
                                      remake_of=args.remake_of, planned=args.planned)
            result = _with_approval_link(*scope[:2], result)
        elif args.command == "show":
            try:
                result = _with_approval_link(*scope[:2], get_publication(*scope, args.id))
            except PublicationError as error:
                if error.status != 404:
                    raise
                result = stopped_publication(*scope, args.id)
        elif args.command == "edits":
            result = edited_publications(*scope, args.since, args.limit)
        elif args.command == "calendar":
            start = datetime.fromisoformat(_now())
            result = calendar_publications(scope[0], start.isoformat(), (start + timedelta(days=args.days)).isoformat(),
                                           campaign_id=scope[1])
        elif args.command == "facts":
            result = (remember_facts(scope[0], scope[1], _input()) if args.save
                      else {"facts": listing_facts(scope[0], scope[1])})
        elif args.command == "claim":
            result = claim_publication(*scope, args.id, args.revision)
        elif args.command == "person-step":
            data = _input()
            if not isinstance(data, dict) or set(data) != {"claim_token", "url", "reason"}:
                raise PublicationError(422, "Supply {claim_token, url, reason} on stdin.")
            result = ask_person(*scope, args.id, args.revision, data["claim_token"], data["url"], data["reason"])
        elif args.command == "browser-step":
            data = _input()
            if not isinstance(data, dict) or set(data) != {"url", "reason"}:
                raise PublicationError(422, "Supply {url, reason} on stdin.")
            result = ask_browser_step(*scope, args.task_id, data["url"], data["reason"])
        elif args.command == "found":
            data = _input()
            if not isinstance(data, dict) or set(data) != {"url"}:
                raise PublicationError(422, "Supply {url} on stdin.")
            result = record_found_link(*scope, args.id, args.revision, data["url"])
        elif args.command == "retry":
            data = _input()
            if not isinstance(data, dict) or set(data) != {"claim_token", "retry_at", "reason"}:
                raise PublicationError(422, "Supply {claim_token, retry_at, reason} on stdin.")
            result = retry_publication(*scope, args.id, args.revision, data["claim_token"], data["retry_at"],
                                       data["reason"])
        else:
            data = _input()
            if not isinstance(data, dict) or set(data) != {"claim_token", "result"}:
                raise PublicationError(422, "Supply {claim_token, result} on stdin.")
            result = finish_publication(*scope, args.id, args.revision, data["claim_token"], data["result"])
        print(json.dumps(result))
        return 0
    except (ValueError, OSError, sqlite3.Error) as exc:
        print(f"OMA publications: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
