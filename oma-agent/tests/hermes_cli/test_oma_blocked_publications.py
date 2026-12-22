"""A delivery the publisher could not finish stays with its owner: the publication stays approved with the error in its
result, and its publisher card is blocked with that error. The card is the only record of where a delivery stands
(held, queued, going out or blocked); the owner tries the same card again (now or at a time) or drops it. Also covers
recovery of a claim whose delivery run is gone, and the refusal to approve once a release time has expired.

Seen on the directory-listings run (Agent37, Dec 2026): failed listings were replaced by the orchestrator and an
interrupted claim stayed ``publishing`` forever.
"""

from datetime import UTC, datetime, timedelta
import sqlite3

import pytest

from gateway import oma_alert_actions
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import publication_retry, publications, storage
from hermes_cli.oma_workspace.channel_actions import ChannelActions
from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs
from hermes_cli.oma_workspace.server import WorkspaceError, campaign_publications
from tests import oma_campaign_fixtures
from tests.hermes_cli.test_oma_social_publishing import AUTHOR, PUBLISHER, _campaign, _post, _running_claim

bundle = oma_campaign_fixtures.bundle
BOARD = "campaign-demo"
ERROR = "Messaging window closed."


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2035, 1, 1, tzinfo=UTC)]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())
    return now


def _cards(**where) -> list:
    with connect_closing(board=BOARD) as conn:
        return [card for card in kanban_db.list_tasks(conn, include_archived=True)
                if all(getattr(card, key) == value for key, value in where.items())]


def _card(task_id: str):
    with connect_closing(board=BOARD) as conn:
        return kanban_db.get_task(conn, task_id)


def _listed(home, publication_id: str) -> dict:
    [item] = publications.list_publications(home, "demo", id=publication_id)["publications"]
    # A page lists each one exactly as its own link reads it.
    assert item in publications.list_publications(home, "demo")["publications"]
    return item


def _calendar(home, publication_id: str) -> dict:
    items = publications.calendar_publications(home, "2034-12-01T00:00:00+00:00", "2035-02-01T00:00:00+00:00")
    [item] = [entry for entry in items["publications"] if entry["id"] == publication_id]
    return item


def _statuses(home) -> set[str]:
    with storage.connect_campaign_data(home / "oma/campaigns/demo") as conn:
        return {row[0] for row in conn.execute("SELECT status FROM publications")}


def _approved(home, scheduled_at: str | None = None) -> dict:
    draft = {**_post("x"), "account": {"id": "1"}, **({"scheduled_at": scheduled_at} if scheduled_at else {})}
    saved = publications.save_publication(home, "demo", AUTHOR, draft)
    if saved["status"] == "approved":
        return saved
    return publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)


def _block_own_card(answer: dict) -> None:
    """What the publisher's kanban_block tool does with ``block_card``: block its own running card (the tool runs in
    the worker, which may write its own card; only its terminal is fenced)."""
    block = answer["block_card"]
    card = _card(block["task_id"])
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.block_task(conn, block["task_id"], kind=block["kind"], reason=block["reason"],
                                    expected_run_id=card.current_run_id)


def _blocked(home, next_step="manual") -> dict:
    approved = _approved(home)
    _, token = _running_claim(home, approved)
    _block_own_card(publications.finish_publication(home, "demo", PUBLISHER, approved["id"], approved["revision"],
                                                    token, {"error": ERROR, "next_step": next_step}))
    return _listed(home, approved["id"])


@pytest.mark.parametrize("next_step", ["manual", "reconnect", "wait_for_message"])
def test_a_retryable_error_leaves_the_publication_approved_and_blocks_its_card(bundle, clock, monkeypatch, next_step):
    from agent.delegation_context import DELEGATED_CHILD_ENV_MARKER

    home = _campaign(bundle)
    approved = _approved(home)
    task, token = _running_claim(home, approved)
    finish = (home, "demo", PUBLISHER, approved["id"], 1, token, {"error": ERROR, "next_step": next_step})
    # The publisher runs finish from its terminal, which may not write the board: finish records the error only.
    with monkeypatch.context() as fenced:
        fenced.setenv(DELEGATED_CHILD_ENV_MARKER, str(kanban_db.kanban_home()))
        finished = publications.finish_publication(*finish)
        with connect_closing(board=BOARD) as conn, pytest.raises(PermissionError):
            kanban_db.block_task(conn, task, kind="needs_input", reason=ERROR)
    assert finished["status"] == "approved" and finished["result"] == {"error": ERROR, "next_step": next_step}
    assert finished["block_card"] == {"tool": "kanban_block", "task_id": task, "kind": "needs_input", "reason": ERROR}
    assert _card(task).status == "running"
    _block_own_card(finished)
    # The claim is released: the run's token can't wait or record anything else, and a replay is idempotent.
    assert publications.finish_publication(*finish) == finished
    with pytest.raises(publications.PublicationError, match="different result"):
        publications.finish_publication(*finish[:-1], {"provider_id": "1"})
    with pytest.raises(publications.PublicationError, match="does not own"):
        publications.retry_publication(home, "demo", PUBLISHER, approved["id"], 1, token,
                                       "2035-01-01T01:00:00+00:00", "Rate limit")
    card = _card(approved["task_id"])
    assert (card.status, card.block_kind) == ("blocked", "needs_input")
    listed = _listed(home, approved["id"])
    assert (listed["delivery_state"], listed["blocked_reason"]) == ("blocked", ERROR) and listed["result_digest"]
    assert _statuses(home) == {"approved"}
    # The orchestrator never hears the slot is free: no completion follow-up, only a triage that leaves it be.
    assert not _cards(created_by="oma-completion-follow-up")
    [triage] = _cards(created_by="oma-block-triage")
    assert "belongs to the owner" in triage.body and "never unblock, replace or redraft it" in triage.body
    item = _calendar(home, approved["id"])
    assert (item["delivery_state"], item["calendar_basis"], item["calendar_at"]) == ("blocked", "blocked", None)
    assert item["blocked_reason"] == ERROR and item["result_digest"] == listed["result_digest"]


@pytest.mark.parametrize("result", [{"error": "Duplicate post.", "next_step": "revise"},
                                    {"error": "Paid only.", "next_step": "paid_only"},
                                    {"error": "CAPTCHA.", "next_step": "captcha_only"},
                                    {"error": "Already listed: https://x.com/1", "next_step": "already_listed"},
                                    {"error": "Rejected."}])
def test_final_errors_stay_failed_and_leave_the_card_to_its_run(bundle, clock, result):
    home = _campaign(bundle)
    approved = _approved(home)
    task, token = _running_claim(home, approved)
    done = publications.finish_publication(home, "demo", PUBLISHER, approved["id"], 1, token, result)
    assert done["status"] == "failed" and _card(task).status == "running" and "block_card" not in done
    assert "delivery_state" not in _listed(home, approved["id"])


def test_the_delivery_state_follows_the_card(bundle, clock):
    home = _campaign(bundle)
    later = _approved(home, "2035-01-01T09:00:00+00:00")
    now = _approved(home)
    held, queued = _listed(home, later["id"]), _listed(home, now["id"])
    assert (held["delivery_state"], held["scheduled_at"]) == ("held", "2035-01-01T09:00:00+00:00")
    assert queued["delivery_state"] == "queued" and "blocked_reason" not in queued
    assert _calendar(home, later["id"])["delivery_state"] == "held"
    _running_claim(home, now)
    assert _listed(home, now["id"])["delivery_state"] == "going_out"
    # The card, not the release time, says it is held: past its time it is held until the board releases it.
    clock[0] += timedelta(hours=10)
    assert _listed(home, later["id"])["delivery_state"] == "held"
    with connect_closing(board=BOARD) as conn:
        kanban_db.block_task(conn, now["task_id"], kind="needs_input", reason="Someone blocked it on the board.")
    blocked = _listed(home, now["id"])
    assert (blocked["status"], blocked["delivery_state"], blocked["blocked_reason"]) == (
        "publishing", "blocked", "Someone blocked it on the board.")


def test_trying_again_now_unblocks_the_same_card(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    again = campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="retry",
                                  request={"revision": 1, "approver": "owner", "result_digest": blocked["result_digest"]})
    assert (again["status"], again["revision"], again["task_id"], again["result"]) == ("approved", 1,
                                                                                       blocked["task_id"], None)
    assert _card(blocked["task_id"]).status == "ready"
    assert _listed(home, blocked["id"])["delivery_state"] == "queued"
    assert len(_cards(created_by="oma-publications")) == 1
    # A second click is stale: the card no longer waits for the owner.
    with pytest.raises(WorkspaceError, match="no longer waiting") as stale:
        campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="retry",
                              request={"revision": 1, "approver": "owner", "result_digest": blocked["result_digest"]})
    assert stale.value.status == 409
    task, token = _running_claim(home, again)
    assert task == blocked["task_id"] and token
    assert publications.finish_publication(home, "demo", PUBLISHER, blocked["id"], 1, token,
                                           {"provider_id": "1"})["status"] == "published"


def test_trying_again_at_a_time_holds_the_same_card_until_then(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    retry = (home, "demo", blocked["id"], 1, "owner", blocked["result_digest"])
    with pytest.raises(publications.PublicationError, match="future time"):
        publication_retry.retry_blocked_publication(*retry, "2034-12-31T00:00:00+00:00")
    again = publication_retry.retry_blocked_publication(*retry, "2035-01-01T09:30:00+05:45")
    assert (again["status"], again["revision"], again["task_id"]) == ("approved", 1, blocked["task_id"])
    assert again["scheduled_at"] == "2035-01-01T03:45:00+00:00"
    assert again["schedule_version"] == blocked["schedule_version"] + 1
    assert _card(blocked["task_id"]).status == "scheduled"
    held = _listed(home, blocked["id"])
    assert (held["delivery_state"], held["scheduled_hold"]) == ("held", True)
    assert _calendar(home, blocked["id"])["calendar_at"] == "2035-01-01T03:45:00+00:00"
    with pytest.raises(publications.PublicationError, match="no longer waiting"):
        publication_retry.retry_blocked_publication(*retry)
    # Before its time the board keeps it held, and nothing can claim it.
    with connect_closing(board=BOARD) as conn:
        dispatch_once(conn, board=BOARD, spawn_fn=lambda *_, **__: None)
    assert _card(blocked["task_id"]).status == "scheduled"
    with pytest.raises(publications.PublicationError, match="not available"):
        publications.claim_publication(home, "demo", PUBLISHER, blocked["id"], 1)
    clock[0] += timedelta(hours=4)
    task, token = _running_claim(home, again)
    assert task == blocked["task_id"] and token
    assert len(_cards(created_by="oma-publications")) == 1


def test_a_retry_the_owner_set_for_later_can_be_moved_or_sent_now(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    publication_retry.retry_blocked_publication(home, "demo", blocked["id"], 1, "owner", blocked["result_digest"],
                                                "2035-01-01T03:00:00+00:00")
    held = _listed(home, blocked["id"])
    assert held["schedule_editable"] and held["can_post_now"] and _calendar(home, blocked["id"])["schedule_editable"]
    moved = campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="schedule", request={
        "revision": 1, "schedule_version": held["schedule_version"], "status": "approved",
        "scheduled_at": "2035-01-01T09:00:00+00:00"})
    assert moved["scheduled_at"] == "2035-01-01T09:00:00+00:00" and _card(blocked["task_id"]).status == "scheduled"
    now = campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="post-now", request={
        "revision": 1, "schedule_version": moved["schedule_version"], "status": "approved", "approver": "owner"})
    task, token = _running_claim(home, now)
    assert task == blocked["task_id"] and len(_cards(created_by="oma-publications")) == 1
    # It is being sent: the owner's stale view can't move or release it again.
    for operation, fields in (("schedule", {"scheduled_at": "2035-01-01T10:00:00+00:00"}),
                              ("post-now", {"approver": "owner"})):
        with pytest.raises(WorkspaceError, match="no longer"):
            campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation=operation, request={
                "revision": 1, "schedule_version": now["schedule_version"], "status": "approved", **fields})
    assert publications.finish_publication(home, "demo", PUBLISHER, blocked["id"], 1, token,
                                           {"provider_id": "1"})["status"] == "published"


def test_dropping_makes_it_final_and_lets_the_follow_up_fill_the_slot(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    dropped = campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="drop",
                                    request={"revision": 1, "approver": "owner",
                                             "result_digest": blocked["result_digest"]})
    assert dropped["status"] == "failed" and dropped["result"]["dropped_by"] == "owner"
    assert dropped["result"]["error"] == ERROR
    assert _card(blocked["task_id"]).status == "done"
    assert _cards(created_by="oma-completion-follow-up")
    assert "delivery_state" not in _listed(home, blocked["id"])


def test_stale_or_unblocked_actions_are_refused(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    for action in (publication_retry.retry_blocked_publication, publication_retry.drop_blocked_publication):
        with pytest.raises(publications.PublicationError, match="changed") as stale:
            action(home, "demo", blocked["id"], 1, "owner", "0" * 64)
        assert stale.value.status == 409
        with pytest.raises(publications.PublicationError, match="revision"):
            action(home, "demo", blocked["id"], 2, "owner", blocked["result_digest"])
    other = _approved(home)
    with pytest.raises(publications.PublicationError, match="no longer waiting"):
        publication_retry.retry_blocked_publication(home, "demo", other["id"], 1, "owner", "0" * 64)
    _, token = _running_claim(home, other)
    for status in ("publishing", "published"):
        if status == "published":
            publications.finish_publication(home, "demo", PUBLISHER, other["id"], 1, token, {"provider_id": "1"})
        with pytest.raises(publications.PublicationError, match="no longer waiting"):
            publication_retry.drop_blocked_publication(home, "demo", other["id"], 1, "owner", "0" * 64)
    publication_retry.drop_blocked_publication(home, "demo", blocked["id"], 1, "owner", blocked["result_digest"])
    with pytest.raises(publications.PublicationError, match="no longer waiting"):
        publication_retry.retry_blocked_publication(home, "demo", blocked["id"], 1, "owner", blocked["result_digest"])
    assert "blocked" not in _statuses(home)


def test_unblocking_the_card_from_an_alert_tries_the_same_card_again(bundle, clock):
    home = _campaign(bundle)
    blocked = _blocked(home)
    with connect_closing(board=BOARD) as conn:
        event = kanban_db.latest_block_event(conn, blocked["task_id"])
    done = oma_alert_actions._task(home, {"key": (BOARD, blocked["task_id"], event["id"])}, "Owner", "unblock", "")
    assert done.ok and _card(blocked["task_id"]).status == "ready"
    task, _token = _running_claim(home, _listed(home, blocked["id"]))
    assert task == blocked["task_id"] and _listed(home, blocked["id"])["result"] is None


def test_a_claim_whose_card_closed_fails_and_a_running_one_is_left_alone(bundle, clock):
    home = _campaign(bundle)
    approved = _approved(home)
    task, _token = _running_claim(home, approved)
    recover_publication_handoffs(home)
    assert publications.get_publication(home, "demo", AUTHOR, approved["id"])["status"] == "publishing"
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.reclaim_task(conn, task, reason="worker exited", signal_fn=lambda *_: None)
    # A post whose run stopped keeps its claim while its card is open, so it is never sent twice.
    assert publication_retry.recover_orphaned_claims(home, "demo") == {"failed": [], "released": []}
    stuck = _listed(home, approved["id"])
    assert (stuck["status"], stuck["delivery_state"]) == ("publishing", "queued")
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.complete_task(conn, task, summary="Run ended.")
    recover_publication_handoffs(home)
    stopped = publications.get_publication(home, "demo", AUTHOR, approved["id"])
    assert stopped["status"] == "failed" and stopped["result"] == {"error": publication_retry.STOPPED}
    assert "delivery_state" not in _listed(home, approved["id"])


def test_an_expired_release_time_is_reported_by_every_approval_surface(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1"}})
    clock[0] += timedelta(hours=1)
    alert = oma_alert_actions._approve(home, {"key": ("demo", saved["id"], 1), "schedule_version": 1}, "Owner")
    assert not alert.ok and alert.final and "has passed" in alert.message and "Approvals" in alert.message
    with pytest.raises(WorkspaceError) as refused:
        campaign_publications(home / "oma", "demo", publication_id=saved["id"], operation="approve",
                              request={"revision": 1, "approver": "owner", "schedule_version": 1})
    assert (refused.value.status, refused.value.code) == (409, "schedule_expired")
    chat = ChannelActions(home)
    review = chat.approval(("telegram", "owner"), ["review", f"demo/{saved['id']}"], "")
    code = review.rsplit("/approval confirm ", 1)[1].split()[0]
    with pytest.raises(publications.PublicationError, match="has passed"):
        chat.approval(("telegram", "owner"), ["confirm", code], "")
    assert not _cards()
    now = publications.post_publication_now(home, "demo", saved["id"], 1, 1, "pending_approval", "owner")
    assert now["status"] == "approved" and now["scheduled_at"] is None and _card(now["task_id"]).status == "ready"


def test_a_database_from_the_unreleased_blocked_status_is_settled(tmp_path):
    schema = storage._PUBLICATIONS.replace("'failed')", "'failed', 'blocked')")
    assert "'blocked'" in schema
    with sqlite3.connect(tmp_path / "data.sqlite3") as conn:
        conn.executescript(schema + storage._REVISIONS)
        conn.execute("ALTER TABLE publications ADD COLUMN scheduled_at TEXT")
        conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at, scheduled_at) "
                     "VALUES ('a', 1, 'blocked', 't', 't', 's')")
        conn.execute("INSERT INTO publication_revisions VALUES ('a', 1, '{}')")
    with storage.connect_campaign_data(tmp_path, write=True):
        pass
    with storage.connect_campaign_data(tmp_path) as conn:
        assert tuple(conn.execute("SELECT status, scheduled_at FROM publications").fetchone()) == ("failed", "s")
    assert "'blocked'" not in storage._PUBLICATIONS  # a new database never stores it


def test_an_error_whose_card_the_publisher_never_blocked_is_settled_by_recovery(bundle, clock):
    home = _campaign(bundle)

    def errored() -> tuple[dict, str]:
        approved = _approved(home)
        task, token = _running_claim(home, approved)
        publications.finish_publication(home, "demo", PUBLISHER, approved["id"], 1, token,
                                        {"error": ERROR, "next_step": "manual"})
        return approved, task

    first, task = errored()
    # While the run is still going, its own kanban_block is on the way: recovery leaves the card to it.
    assert publication_retry.block_unblocked_errors(home, "demo") == {"blocked": [], "failed": []}
    # The run ended without blocking (the card is ready again): recovery blocks it for the owner.
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.reclaim_task(conn, task, reason="worker exited", signal_fn=lambda *_: None)
    recover_publication_handoffs(home)
    assert (_card(task).status, _card(task).block_kind) == ("blocked", "needs_input")
    blocked = _listed(home, first["id"])
    assert (blocked["status"], blocked["delivery_state"], blocked["blocked_reason"]) == ("approved", "blocked", ERROR)
    # A publisher that completed its card instead leaves nothing to try again on: the error is final.
    second, task = errored()
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.complete_task(conn, task, summary="Done.")
    assert publication_retry.block_unblocked_errors(home, "demo") == {"blocked": [], "failed": [second["id"]]}
    closed = publications.get_publication(home, "demo", AUTHOR, second["id"])
    assert closed["status"] == "failed" and closed["result"] == {"error": ERROR, "next_step": "manual"}
    assert publication_retry.block_unblocked_errors(home, "demo") == {"blocked": [], "failed": []}


def _asked_and_answered(home, answer: str | None) -> tuple[dict, str]:
    """The publisher holds its claim and asks the owner on its own card (a page it can't change, say); the owner
    answers in Approvals, which records their answer as a comment signed with their email and continues the card."""
    from hermes_cli.oma_workspace.blocked_tasks import answer_blocked_task

    approved = _approved(home)
    task, token = _running_claim(home, approved)
    card = _card(task)
    with connect_closing(board=BOARD) as conn:
        assert kanban_db.block_task(conn, task, kind="needs_input", reason="The page is built with Elementor.",
                                    expected_run_id=card.current_run_id,
                                    options=["Turn on Elementor editing", "Keep the page as it is — skip this update"])
        if answer:
            event = kanban_db.latest_block_event(conn, task)
            answer_blocked_task(conn, task, {"action": "answer", "author": "owner@example.com", "body": answer,
                                             "blockEvent": event["id"]})
    return approved, token


def test_the_owners_skip_on_the_card_is_their_drop_not_a_failure(bundle, clock):
    home = _campaign(bundle)
    approved, token = _asked_and_answered(home, "Keep the page as it is — skip this update.")
    skip = {"error": "Skipped by the owner: keep the page as it is.", "dropped": True}
    finish = (home, "demo", PUBLISHER, approved["id"], 1, token)
    finished = publications.finish_publication(*finish, skip)
    assert finished["status"] == "failed" and "block_card" not in finished
    assert finished["result"] == {"error": skip["error"], "dropped_by": "owner@example.com",
                                  "dropped_at": "2035-01-01T00:00:00+00:00"}
    # Nothing waits for the owner any more: the Console shows a failure only when nobody dropped it.
    assert not publications._awaits_owner(finished["status"], finished["result"])
    assert _listed(home, approved["id"])["result"]["dropped_by"] == "owner@example.com"
    # A replay of the same skip is idempotent; another result for the claim is refused.
    assert publications.finish_publication(*finish, skip) == finished
    with pytest.raises(publications.PublicationError, match="different result"):
        publications.finish_publication(*finish, {"error": "Something else.", "dropped": True})


def test_only_an_answer_from_the_owner_lets_the_publisher_drop_it(bundle, clock):
    home = _campaign(bundle)
    approved, token = _asked_and_answered(home, None)
    finish = (home, "demo", PUBLISHER, approved["id"], 1, token)
    with pytest.raises(publications.PublicationError, match="Nobody answered on this card") as unasked:
        publications.finish_publication(*finish, {"error": "Skipped.", "dropped": True})
    assert unasked.value.status == 409
    with pytest.raises(publications.PublicationError, match="dropped must be true"):
        publications.finish_publication(*finish, {"error": "Skipped.", "dropped": "yes"})
    with pytest.raises(publications.PublicationError, match="provider receipt or a definitive error"):
        publications.finish_publication(*finish, {"error": "Skipped.", "next_step": "manual", "dropped": True})
    # Refused tries change nothing: the claim still records a plain error, which waits for the owner.
    failed = publications.finish_publication(*finish, {"error": "Skipped."})
    assert failed["status"] == "failed" and publications._awaits_owner(failed["status"], failed["result"])


def _open_question(task: str) -> int:
    with connect_closing(board=BOARD) as conn:
        event = kanban_db.latest_block_event(conn, task)
    return event["id"] if event else 0


def test_the_owner_drops_a_card_that_asks_them_whatever_answers_it_offers(bundle, clock):
    home = _campaign(bundle)
    approved, token = _asked_and_answered(home, None)
    task = approved["task_id"]
    drop = {"revision": 1, "approver": "owner@example.com", "block_event": _open_question(task)}
    dropped = campaign_publications(home / "oma", "demo", publication_id=approved["id"], operation="drop", request=drop)
    assert dropped["status"] == "failed"
    assert dropped["result"] == {"error": "The page is built with Elementor.", "dropped_by": "owner@example.com",
                                 "dropped_at": "2035-01-01T00:00:00+00:00"}
    assert not publications._awaits_owner(dropped["status"], dropped["result"])
    assert _card(task).status == "done"
    assert "delivery_state" not in _listed(home, approved["id"])
    # The claim is released: the stopped run can record nothing more, and a second click is refused.
    with pytest.raises(publications.PublicationError, match="does not own"):
        publications.finish_publication(home, "demo", PUBLISHER, approved["id"], 1, token, {"provider_id": "1"})
    with pytest.raises(WorkspaceError, match="no longer waiting"):
        campaign_publications(home / "oma", "demo", publication_id=approved["id"], operation="drop", request=drop)


def test_a_drop_by_question_needs_the_open_question_of_a_card_that_still_holds_its_claim(bundle, clock):
    home = _campaign(bundle)
    approved, _token = _asked_and_answered(home, None)
    event = _open_question(approved["task_id"])
    request = {"revision": 1, "approver": "owner"}
    with pytest.raises(WorkspaceError, match="no longer waiting"):
        campaign_publications(home / "oma", "demo", publication_id=approved["id"], operation="drop",
                              request={**request, "block_event": event + 1})
    for both in ({}, {"block_event": event, "result_digest": "0" * 64}):
        with pytest.raises(WorkspaceError, match="result_digest or by its card's block_event"):
            campaign_publications(home / "oma", "demo", publication_id=approved["id"], operation="drop",
                                  request={**request, **both})
    # A delivery that stopped on an error is still dropped by that error's digest, not by its card's question.
    blocked = _blocked(home)
    with pytest.raises(WorkspaceError, match="no longer waiting"):
        campaign_publications(home / "oma", "demo", publication_id=blocked["id"], operation="drop",
                              request={**request, "block_event": _open_question(blocked["task_id"])})
    # A card that runs again (the owner answered) has no open question to drop it by.
    answered, _token = _asked_and_answered(home, "Turn on Elementor editing")
    with pytest.raises(WorkspaceError, match="no longer waiting"):
        campaign_publications(home / "oma", "demo", publication_id=answered["id"], operation="drop",
                              request={**request, "block_event": _open_question(answered["task_id"])})
    assert _listed(home, approved["id"])["status"] == "publishing"
