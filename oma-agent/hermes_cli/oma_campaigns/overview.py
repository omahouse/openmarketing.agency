"""Every installed campaign at a glance, in one call: what it waits for from its owner, what its team is doing and has
just done, and its publications (counts by status and the latest ones).

The chat answers "what's running?", "what needs me?" and "how many drafts wait for me?" from this alone, instead of
loading skills and reading each campaign's records and board in turn.
"""

from __future__ import annotations

from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

from hermes_cli.oma_campaigns.install import installed
from hermes_cli.oma_campaigns.waiting import _approvals, _questions, your_steps

ACTIVE = ("running", "review", "ready", "todo", "scheduled", "triage")
_ACTIVE_SHOWN, _DONE_SHOWN, _PUBLICATIONS_SHOWN, _TEXT, _QUESTION = 8, 5, 10, 100, 300


def _when(stamp: int | None) -> str | None:
    return datetime.fromtimestamp(stamp, UTC).isoformat(timespec="seconds") if stamp else None


def _role(assignee: str | None) -> str | None:
    return assignee.split("__", 1)[1] if assignee and "__" in assignee else assignee


def _work(home: Path, board: str, campaign_id: str) -> dict:
    from hermes_cli import kanban_db
    from hermes_cli.kanban_db_connect import connect_closing
    from hermes_cli.oma_workspace.links import campaign_path, link

    with connect_closing(board=board) as conn:
        tasks = kanban_db.list_tasks(conn)
    order = {status: index for index, status in enumerate(ACTIVE)}
    active = sorted((task for task in tasks if task.status in order),
                    key=lambda task: (order[task.status], task.created_at or 0))
    done = sorted((task for task in tasks if task.status == "done"), key=lambda task: task.completed_at or 0,
                  reverse=True)
    return {
        "counts": dict(Counter(task.status for task in tasks)),
        "active": [{"status": task.status, "role": _role(task.assignee), "title": task.title,
                    "url": link(campaign_path(campaign_id, "tasks"), home)} for task in active[:_ACTIVE_SHOWN]],
        "done_recently": [{"role": _role(task.assignee), "title": task.title, "at": _when(task.completed_at)}
                          for task in done[:_DONE_SHOWN]],
    }


def _publications(home: Path, campaign_id: str) -> dict:
    from hermes_cli.oma_campaigns.analytics import campaign_dir
    from hermes_cli.oma_campaigns.publications import metric_records

    records = metric_records(campaign_dir(home, campaign_id))
    keys = ("status", "platform", "kind", "scheduled_at", "published_at", "url")
    return {"counts": dict(Counter(record["status"] for record in records)),
            "recent": [{key: record[key] for key in keys if record.get(key)} for record in records[:_PUBLICATIONS_SHOWN]]}


def overview(home: Path) -> dict:
    from hermes_cli.oma_workspace.links import approvals_path, campaign_path, link

    campaigns, totals = [], Counter()
    for item in installed(home):
        campaign_id, board = item["id"], item.get("kanban_board")
        approvals = [{**approval, "text": approval["text"][:_TEXT]} for approval in _approvals(home, campaign_id)]
        steps = [{**step, "text": step["text"][:_TEXT]} for step in your_steps(home, campaign_id)]
        questions = [{"id": question["id"], "question_id": question["question_id"], "title": question["title"],
                      "question": question["question"][:_QUESTION], "url": question["url"]}
                     for question in (_questions(home, board) if board else [])]
        work = _work(home, board, campaign_id) if board else {"counts": {}, "active": [], "done_recently": []}
        totals.update(approvals=len(approvals), your_steps=len(steps),
                      late_steps=sum(step["late"] for step in steps), questions=len(questions),
                      running=work["counts"].get("running", 0))
        campaigns.append({
            "id": campaign_id, "name": item.get("kanban_board_name") or item.get("name") or campaign_id,
            "lifecycle_state": item.get("lifecycle_state"), "mode": item.get("mode"),
            "url": link(campaign_path(campaign_id, "progress"), home),
            "needs_you": {"approvals": approvals, "your_steps": steps, "questions": questions,
                          "approvals_url": link(approvals_path(campaign_id), home)},
            "work": work,
            "publications": _publications(home, campaign_id),
        })
    return {"as_of": datetime.now(UTC).isoformat(timespec="seconds"), "totals": dict(totals), "campaigns": campaigns}
