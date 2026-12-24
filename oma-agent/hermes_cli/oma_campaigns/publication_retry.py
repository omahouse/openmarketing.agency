"""The owner's answer to a delivery the publisher could not finish, and recovery of claims whose delivery run stopped.

Where a delivery stands lives on its publisher card only. A delivery blocked on its owner is an approved publication
whose last try stopped on an error (kept in ``result``) and whose card is blocked with that error. Trying again works
on that same card: now (the card is unblocked) or at a time the owner picks (the card is held for release until
then). Dropping it is final, and completes the card so the campaign's follow-up may fill its slot.

A publisher can also block its card while it still holds the claim, to ask the owner something (a page it can't
change, say). The owner can drop that delivery too, whatever the card offers as answers: the claim is released, so
that run can record nothing more.
"""

from contextlib import ExitStack
from hmac import compare_digest
import json
import logging
from pathlib import Path
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.launch_catalog import SUBMISSION_KINDS
from hermes_cli.oma_campaigns.publications import (
    PublicationError, _SELECT, _campaign, _canonical_schedule, _check_revision, _clear_person_step, _publisher,
    _publication_task_states, _routed_listing, _row, _store_schedule, _view, _waiting, result_digest,
)
from hermes_cli.oma_campaigns.storage import campaign_data_exists, connect_campaign_data

_LOG = logging.getLogger(__name__)
STOPPED = "The delivery stopped before it finished."
_GONE = "This delivery is no longer waiting for you. Refresh to see where it is."


def _check_approver(approver: object) -> str:
    if not isinstance(approver, str) or not 0 < len(approver) <= 128 or not approver.isprintable() or not approver.strip():
        raise PublicationError(422, "A valid approver is required.")
    return approver


def _blocked_delivery(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                      digest: object, stack: ExitStack) -> tuple[sqlite3.Connection, sqlite3.Connection, sqlite3.Row]:
    """The campaign and board connections (held until the caller is done) and the publication, still blocked on the
    exact error the owner saw, on its own card: a stale click is refused."""
    _check_approver(approver)
    conn, board_conn, row, card = _delivery_card(home, campaign_id, publication_id, revision, stack)
    result = json.loads(row["result"]) if row["result"] else None
    if row["status"] != "approved" or not isinstance(result, dict) or "error" not in result or card is None:
        raise PublicationError(409, _GONE)
    if not isinstance(digest, str) or not compare_digest(result_digest(result), digest):
        raise PublicationError(409, "This delivery changed. Refresh and try again.")
    return conn, board_conn, row


def _delivery_card(home: Path, campaign_id: str, publication_id: str, revision: int, stack: ExitStack):
    """The campaign and board connections (held until the caller is done), the publication, and its own publisher
    card while that card is blocked (None otherwise)."""
    directory, config = _campaign(home, campaign_id)
    if not campaign_data_exists(directory):
        raise PublicationError(404, "Publication not found.")
    publisher, board = _publisher(home, config)
    # Writers take the campaign lock before the board's.
    conn = stack.enter_context(connect_campaign_data(directory, write=True))
    row = _row(conn, publication_id)
    _check_revision(row, revision)
    stack.enter_context(bind_profile_scope(home, hydrate_secrets=False))
    board_conn = stack.enter_context(connect_closing(board=board))
    card = kanban_db.get_task(board_conn, row["task_id"]) if row["task_id"] else None
    own = (card is not None and card.status == "blocked" and card.assignee == publisher
           and card.created_by == "oma-publications"
           and card.idempotency_key == f"oma-publication:{row['id']}:{row['revision']}")
    return conn, board_conn, row, card if own else None


# What the owner's answer about a mail OMA left closed tells the publisher, on its card.
_MAIL_ANSWERS = {
    "open": "The owner says the mail from {sender} is real. Run `directory-inbox` again: it returns that mail now. Use its "
            "link or code, then carry on with the listing.",
    "confirmed": "The owner confirmed the account themselves. Sign in and carry on with the listing.",
}


def _answer_mail(home: Path, row: sqlite3.Row, answer: object) -> str:
    """Keep the owner's answer about the mail this delivery stopped on, and say what the publisher does next."""
    from .directory_web import answer_mail

    result, draft = json.loads(row["result"]), _view(row)
    mail = result.get("mail") or {}
    if answer not in _MAIL_ANSWERS or result.get("next_step") != "sender_mismatch" or (answer == "open" and not mail):
        raise PublicationError(422, "This delivery is not waiting for an answer about a mail.")
    try:
        answer_mail(home, str(draft["platform"]), publications._listing_mailbox(draft), mail, answer)
    except ValueError as exc:
        raise PublicationError(422, str(exc)) from None
    return _MAIL_ANSWERS[answer].format(sender=mail.get("from"))


def retry_blocked_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                              result_digest: str, scheduled_at: str | None = None, mail: str | None = None) -> dict:
    """Try the same approved copy again on the same card: now (the card is unblocked), or at ``scheduled_at`` (a
    future time with an explicit offset; the card is held for release until then). ``mail`` answers a delivery that
    stopped on a mail OMA left closed: ``open`` (it is real) or ``confirmed`` (the owner confirmed the account)."""
    at = None if scheduled_at is None else _canonical_schedule(scheduled_at)
    if at is not None and (not _waiting(at) or mail is not None):
        raise PublicationError(422, "Choose a future time to try again.")
    with ExitStack() as stack:
        conn, board_conn, row = _blocked_delivery(home, campaign_id, publication_id, revision, approver,
                                                  result_digest, stack)
        if mail is not None:
            kanban_db.add_comment(board_conn, row["task_id"], "oma-publications", _answer_mail(home, row, mail))
        # The owner's choice supersedes the error it answers.
        conn.execute("UPDATE publications SET result = NULL, updated_at = ? WHERE id = ?",
                     (publications._now(), publication_id))
        if at is None:
            moved = kanban_db.unblock_task(board_conn, row["task_id"])
        else:
            _store_schedule(conn, publication_id, at)
            moved = kanban_db.hold_publication_task(board_conn, row["task_id"], expected_run_id=None,
                                                    reason=f"{approver} tries it again at {at}.")
        if not moved:
            raise PublicationError(409, _GONE)
        return _view(_row(conn, publication_id))


def drop_blocked_publication(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                             result_digest: str | None = None, block_event: int | None = None) -> dict:
    """The owner gives up on a blocked delivery: it becomes final, and its card completes, so the campaign's next
    follow-up may fill the slot. A delivery whose last try stopped on an error is named by that error's digest; one
    whose publisher still holds the claim and asks the owner on its card is named by the card's open question
    (``block_event``, as Approvals read it), so a stale click is refused either way."""
    if (result_digest is None) == (block_event is None):
        raise PublicationError(422, "Name the blocked delivery by its result_digest or by its card's block_event.")
    if block_event is not None:
        return _drop_asking_delivery(home, campaign_id, publication_id, revision, approver, block_event)
    with ExitStack() as stack:
        conn, board_conn, row = _blocked_delivery(home, campaign_id, publication_id, revision, approver,
                                                  result_digest, stack)
        at = publications._now()
        result = {**json.loads(row["result"]), "dropped_by": approver, "dropped_at": at}
        conn.execute("UPDATE publications SET status = 'failed', result = ?, updated_at = ? WHERE id = ?",
                     (json.dumps(result), at, publication_id))
        if not kanban_db.complete_task(board_conn, row["task_id"],
                                       result=f"{approver} dropped this delivery: {result['error'][:300]}"):
            raise PublicationError(409, _GONE)
        return _view(_row(conn, publication_id))


# Why a delivery the owner dropped while its card asked them never went out, when the card's question can't be read.
_DROPPED_ASKING = "The owner chose not to publish it while the publisher waited for their answer."


def _drop_asking_delivery(home: Path, campaign_id: str, publication_id: str, revision: int, approver: str,
                          block_event: object) -> dict:
    """The owner drops a delivery whose publisher holds the claim and blocked its own card to ask them, whatever the
    card offered as answers. It fails as their drop (``dropped_by``, why the card waited as the error), the claim is
    released so the stopped run can record nothing more, and the card completes."""
    _check_approver(approver)
    with ExitStack() as stack:
        conn, board_conn, row, card = _delivery_card(home, campaign_id, publication_id, revision, stack)
        event = kanban_db.latest_block_event(board_conn, card.id) if card else None
        if (row["status"] != "publishing" or card is None or type(block_event) is not int
                or (event["id"] if event else 0) != block_event):
            raise PublicationError(409, _GONE)
        payload = json.loads(event["payload"] or "{}") if event is not None and event["kind"] == "blocked" else {}
        reason = payload.get("reason") if isinstance(payload, dict) else None
        error = " ".join(reason.split())[:2000] if isinstance(reason, str) and reason.strip() else _DROPPED_ASKING
        at = publications._now()
        result = {"error": error, "dropped_by": approver, "dropped_at": at}
        conn.execute("UPDATE publications SET status = 'failed', claim_token = NULL, result = ?, updated_at = ? "
                     "WHERE id = ?", (json.dumps(result), at, publication_id))
        _clear_person_step(conn, publication_id)
        if not kanban_db.complete_task(board_conn, card.id, result=f"{approver} chose not to publish it: {error[:300]}"):
            raise PublicationError(409, _GONE)
        return _view(_row(conn, publication_id))


def _claims(conn: sqlite3.Connection | None) -> dict[str, tuple[str, bool]]:
    """Claims held for a delivery card: ``{publication_id: (task_id, submission)}``. A routed listing is left out: its
    card ends once the directory has the listing, and the directory ledger follows the claim."""
    rows = conn.execute(_SELECT + " WHERE p.status = 'publishing' AND p.task_id IS NOT NULL").fetchall() if conn else []
    return {row["id"]: (row["task_id"], _view(row)["kind"] in SUBMISSION_KINDS)
            for row in rows if not _routed_listing(_view(row))}


def recover_orphaned_claims(home: Path, campaign_id: str) -> dict[str, list[str]]:
    """Settle claims whose delivery run is gone, so the card alone says where each delivery stands. A running card is
    left alone. When the card is done, archived or missing, nothing will finish the claim: the publication fails with
    ``STOPPED``. When the card is still open (ready after a restart, held or blocked), a listing or launch is released
    to ``approved``, because its next run first looks for it on the site; a post keeps its claim, so it is never sent
    twice, and fails once its card closes."""
    settled: dict[str, list[str]] = {"failed": [], "released": []}
    directory, config = _campaign(home, campaign_id)
    board = config.get("kanban_board")
    if not board or not campaign_data_exists(directory):
        return settled
    with connect_campaign_data(directory) as conn:
        if not _claims(conn):
            return settled
    # Read the cards under the campaign lock: a card's next run can only take a claim over through it.
    with connect_campaign_data(directory, write=True) as conn:
        claims = _claims(conn)
        states = _publication_task_states(home, board, [task for task, _ in claims.values()]) if claims else None
        if states is None:
            return settled  # a board OMA can't read right now says nothing about the run
        at = publications._now()
        for publication_id, (task_id, submission) in claims.items():
            card = states.get(task_id, ("missing",))[0]
            if card in ("done", "archived", "missing"):
                conn.execute("UPDATE publications SET status = 'failed', claim_token = NULL, result = ?, "
                             "updated_at = ? WHERE id = ?", (json.dumps({"error": STOPPED}), at, publication_id))
                settled["failed"].append(publication_id)
            elif card != "running" and submission:
                conn.execute("UPDATE publications SET status = 'approved', claim_token = NULL, updated_at = ? "
                             "WHERE id = ?", (at, publication_id))
                settled["released"].append(publication_id)
            else:
                continue
            _clear_person_step(conn, publication_id)
    for publication_id in settled["failed"]:
        _LOG.warning("Publication %s of campaign %s lost its delivery run before it finished.", publication_id,
                     campaign_id)
    return settled


def _unblocked_errors(conn: sqlite3.Connection | None) -> dict[str, tuple[str, str]]:
    """Approved publications whose last try stopped on an error the owner can act on: ``{publication_id: (task_id,
    error)}``. A routed listing is left out: its error is final."""
    rows = conn.execute(_SELECT + " WHERE p.status = 'approved' AND p.result IS NOT NULL AND p.task_id IS NOT NULL"
                        ).fetchall() if conn else []
    errors = {}
    for row in rows:
        result = json.loads(row["result"])
        if isinstance(result, dict) and publications.retryable(result) and not _routed_listing(_view(row)):
            errors[row["id"]] = (row["task_id"], result["error"])
    return errors


def block_unblocked_errors(home: Path, campaign_id: str) -> dict[str, list[str]]:
    """The publisher blocks its own card after ``finish`` records an error the owner can act on (its terminal may not
    write the board). When its run ended without doing so, settle it here: a card back in ``ready`` (its run is gone)
    is blocked with the error, so the owner sees it in Approvals; a card that closed (completed, archived, missing)
    leaves nothing to try again on, so the error is final. A running card is left to its run."""
    settled: dict[str, list[str]] = {"blocked": [], "failed": []}
    directory, config = _campaign(home, campaign_id)
    board = config.get("kanban_board")
    if not board or not campaign_data_exists(directory):
        return settled
    with connect_campaign_data(directory) as conn:
        if not _unblocked_errors(conn):
            return settled
    # Writers take the campaign lock before the board's.
    with connect_campaign_data(directory, write=True) as conn:
        errors = _unblocked_errors(conn)
        states = _publication_task_states(home, board, [task for task, _ in errors.values()]) if errors else None
        if states is None:
            return settled
        for publication_id, (task_id, error) in errors.items():
            card = states.get(task_id, ("missing",))[0]
            if card == "ready":
                with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as board_conn:
                    if kanban_db.block_task(board_conn, task_id, kind="needs_input", reason=error[:500]):
                        settled["blocked"].append(publication_id)
            elif card in ("done", "archived", "missing"):
                conn.execute("UPDATE publications SET status = 'failed', updated_at = ? WHERE id = ?",
                             (publications._now(), publication_id))
                settled["failed"].append(publication_id)
    return settled
