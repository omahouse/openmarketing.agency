"""A card that waits for the AI service reads in plain words on the campaign page."""

from hermes_cli.kanban_db import RATE_LIMITED_REQUEUE_ERROR
from hermes_cli.oma_workspace.kanban_projection import progress_task


def _task(error):
    return {"id": "t_1", "title": "Post the update", "status": "ready", "last_failure_error": error}


def test_a_waiting_card_reads_in_plain_words():
    # Cards that waited before this text existed still carry the old worker line.
    old = "pid 4242 exited rate-limited or on an unreachable service — requeued without counting a failure"
    # The dispatcher may add the owner's note on how the attempt ended.
    noted = RATE_LIMITED_REQUEUE_ERROR + " [owner admission settled failed]"
    for stored in (RATE_LIMITED_REQUEUE_ERROR, old, noted):
        row = progress_task(_task(stored))
        assert row["waiting"] is True
        assert row["failure"] == RATE_LIMITED_REQUEUE_ERROR


def test_other_failures_stay_as_they_are():
    row = progress_task(_task("The worker stopped: the page did not load."))
    assert row["waiting"] is False and row["failure"] == "The worker stopped: the page did not load."
    row = progress_task(_task(None))
    assert row["waiting"] is False and row["failure"] == ""
