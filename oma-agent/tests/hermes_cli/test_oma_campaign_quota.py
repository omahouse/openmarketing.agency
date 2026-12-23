"""A play's pace counts the drafts that wait for the owner plus the ones approved in the pace window, one slot per
publication; the owner's no and a draft whose time passed free the slot."""

from datetime import UTC, datetime, timedelta
import json
from uuid import uuid4

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.quota import Pace, campaign_items, count_pace, play_paces
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
NOW = datetime(2035, 3, 10, 12, 0, tzinfo=UTC)
WEEK, MONTH = timedelta(days=7), timedelta(days=30)
ARTICLES = Pace("max_new_pages_per_week", 2, WEEK, ("article",))
REFRESHES = Pace("max_refreshes_per_month", 4, MONTH, ("refresh",))


def _draft(deliverable: str | None, kind: str = "post") -> dict:
    return {"kind": kind, "platform": "wordpress", "account": {"id": "blog.example.com"},
            "content": {"title": f"A {deliverable} page", "text": "Body"},
            **({"deliverable": deliverable} if deliverable else {})}


def _add(conn, deliverable: str | None = "article", status: str = "pending_approval", *, approved=None,
         created=NOW - timedelta(hours=1), scheduled=NOW + timedelta(days=10), revisions: int = 1, result=None,
         kind: str = "post", waits: int = 0, item: str | None = None) -> str:
    item = item or uuid4().hex
    conn.execute(
        "INSERT INTO publications (id, revision, status, created_at, updated_at, approved_by, approved_at, result, "
        "scheduled_at, delivery_attempts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (item, revisions, status, created.isoformat(), created.isoformat(), "owner" if approved else None,
         approved.isoformat() if approved else None, json.dumps(result) if result else None,
         scheduled.isoformat() if scheduled else None, waits))
    for revision in range(1, revisions + 1):
        conn.execute("INSERT INTO publication_revisions VALUES (?, ?, ?)",
                     (item, revision, json.dumps(_draft(deliverable, kind))))
    return item


def _stop(conn, deliverable: str = "article", status: str = "pending_approval", *, at=NOW - timedelta(days=1),
          reason=None, skip=None, restored=None, item: str | None = None) -> str:
    item = item or uuid4().hex
    conn.execute(
        "INSERT INTO stopped_publications (id, revision, status, stopped_at, stopped_by, reason, publication, draft, "
        "skip, restored_at) VALUES (?, 1, ?, ?, 'owner', ?, '{}', ?, ?, ?)",
        (item, status, at.isoformat(), reason, json.dumps(_draft(deliverable)), json.dumps(skip) if skip else None,
         restored.isoformat() if restored else None))
    return item


@pytest.fixture
def data(tmp_path):
    def write():
        return connect_campaign_data(tmp_path, write=True)

    def count(pace=ARTICLES, now=NOW):
        return count_pace(campaign_items(tmp_path, now), pace, now)

    return write, count


def test_drafts_waiting_and_approvals_in_the_window_use_the_pace(data):
    write, count = data
    with write() as conn:
        _add(conn)
        approved = NOW - timedelta(days=2)
        _add(conn, status="published", approved=approved)
    quota = count()
    assert (quota["limit"], quota["used"], quota["pending"], quota["approved_in_window"], quota["free"]) == (
        2, 2, 1, 1, 0)
    # Approved today for a page that goes live weeks later still takes its slot from the day it was approved.
    assert quota["next_free_at"] == (approved + WEEK).isoformat()
    assert [entry["state"] for entry in quota["counted"]] == ["waiting", "approved"]


def test_an_approval_older_than_the_window_frees_its_slot(data):
    write, count = data
    with write() as conn:
        _add(conn, status="published", approved=NOW - timedelta(days=8))
        _add(conn)
    quota = count()
    assert (quota["used"], quota["approved_in_window"], quota["free"]) == (1, 0, 1)
    assert quota["next_free_at"] == NOW.isoformat()


def test_the_owners_no_and_an_expired_draft_free_the_slot_and_keep_why(data):
    write, count = data
    with write() as conn:
        rejected = _stop(conn, reason="Too close to the pricing page")
        skipped = _stop(conn, skip={"why": ["weak_facts"], "note": "Old prices"})
        cancelled = _stop(conn, status="approved")
        dropped = _add(conn, status="failed", approved=NOW - timedelta(days=2),
                       result={"error": "The blog refused the post.", "dropped_by": "owner",
                               "dropped_at": (NOW - timedelta(hours=3)).isoformat()})
        expired = _add(conn, scheduled=NOW - timedelta(days=1))
        _stop(conn, reason="Long ago", at=NOW - timedelta(days=40))  # stopped before the window: not listed
        # A delivery OMA could not finish still counts: the owner approved it.
        failed = _add(conn, status="failed", approved=NOW - timedelta(days=1), result={"error": "Timed out."})
    quota = count()
    assert (quota["used"], quota["pending"], quota["approved_in_window"], quota["free"]) == (1, 0, 1, 1)
    assert [entry["id"] for entry in quota["counted"]] == [failed]
    stopped = {entry["id"]: (entry["how"], entry.get("why")) for entry in quota["stopped"]}
    assert stopped == {
        rejected: ("rejected", "Too close to the pricing page"),
        skipped: ("skipped", "Wrong or weak facts · “Old prices”"),
        cancelled: ("cancelled", None),
        dropped: ("dropped", "The blog refused the post."),
        expired: ("expired", "Its time passed while it waited for the owner."),
    }


def test_a_draft_takes_one_slot_through_its_revisions_waits_and_put_backs(data):
    write, count = data
    with write() as conn:
        _add(conn, revisions=3)  # the writer's revisions and the owner's edits
        _add(conn, revisions=2, waits=1)  # a platform wait sent it back to the owner
        put_back = _stop(conn, restored=NOW - timedelta(hours=2))
        _add(conn, item=put_back, revisions=1)
    quota = count(Pace("max_new_pages_per_week", 5, WEEK, ("article",)))
    assert (quota["used"], quota["pending"], quota["free"]) == (3, 3, 2)
    assert len({entry["id"] for entry in quota["counted"]}) == 3 and quota["stopped"] == []


def test_no_next_free_time_while_drafts_waiting_for_the_owner_hold_the_slots(data):
    write, count = data
    with write() as conn:
        _add(conn)
        _add(conn)
        _add(conn, status="approved", approved=NOW - timedelta(days=1))
    quota = count()
    assert (quota["used"], quota["free"], quota["next_free_at"]) == (3, 0, None)
    assert "rejects or skips" in quota["note"]


def test_the_next_free_slot_waits_for_enough_approvals_to_leave_the_window(data):
    write, count = data
    with write() as conn:
        for days in (1, 3, 5):
            _add(conn, status="published", approved=NOW - timedelta(days=days))
    quota = count()
    # 3 used of 2: the two oldest approvals must leave the window before one slot is free.
    assert (quota["used"], quota["free"]) == (3, 0)
    assert quota["next_free_at"] == (NOW - timedelta(days=3) + WEEK).isoformat()


def test_each_pace_counts_only_its_own_deliverables_in_its_own_window(data):
    write, count = data
    with write() as conn:
        _add(conn, "refresh", status="published", approved=NOW - timedelta(days=20))
        _add(conn, "article", status="published", approved=NOW - timedelta(days=20))
        _add(conn, "refresh")
        _add(conn, None)  # saved before the play counted deliverables
    assert (count(ARTICLES)["used"], count(REFRESHES)["used"]) == (0, 2)
    shared = Pace("listings_per_day", 3, timedelta(days=1), ("listing", "badge"))
    with write() as conn:
        _add(conn, "listing")
        _add(conn, "badge", kind="pull-request", scheduled=NOW - timedelta(days=3))  # no release time to miss
        _add(conn, "listing", status="approved", approved=NOW - timedelta(hours=30))
    assert (count(shared)["used"], count(shared)["pending"]) == (2, 2)


def test_play_paces_take_whole_number_limits_per_day_week_or_month():
    play = {"limits": {"max_new_pages_per_week": 2, "listings_per_day": 3, "max_refreshes_per_month": 4,
                       "max_minutes": 5, "max_fixes_per_quarter": 1, "max_pages_per_week": 1.5,
                       "max_shared_per_week": True},
            "deliverables": [{"id": "article", "pace": "max_new_pages_per_week"},
                             {"id": "listing", "pace": "listings_per_day"},
                             {"id": "badge", "pace": "listings_per_day"},
                             {"id": "refresh", "pace": "max_refreshes_per_month"},
                             {"id": "film", "pace": "max_minutes"}, {"id": "fix", "pace": "max_fixes_per_quarter"},
                             {"id": "page", "pace": "max_pages_per_week"},
                             {"id": "shared", "pace": "max_shared_per_week"},
                             {"id": "missing", "pace": "max_posts_per_week"}, {"id": "plain"}]}
    assert play_paces(play) == [Pace("max_new_pages_per_week", 2, WEEK, ("article",)),
                                Pace("listings_per_day", 3, timedelta(days=1), ("listing", "badge")),
                                Pace("max_refreshes_per_month", 4, MONTH, ("refresh",))]
    assert play_paces({}) == []


PLAY = """id: paced-blog
deliverables:
  - {id: job, what: "The next job", cadence: per_event, owner: orchestrator, approval: none}
  - {id: article, what: "A new page", cadence: 2/week, owner: writer, approval: per_item, pace: max_new_pages_per_week}
  - {id: refresh, what: "A refresh", cadence: per_event, owner: writer, approval: per_item, pace: max_refreshes_per_month}
limits: {max_new_pages_per_week: 2, max_refreshes_per_month: 1, max_jobs_waiting_for_approval: 3}
"""


@pytest.fixture
def campaign(bundle, capsys, monkeypatch):
    home, source, main = bundle
    (source / "plays/paced-blog").mkdir(parents=True)
    (source / "plays/paced-blog/play.yaml").write_text(PLAY, encoding="utf-8")
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve",
                               "play": "paced-blog"})
    assert main(["install", "demo"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    return home, main


def _page(deliverable: str | None, text: str) -> dict:
    return {**_draft(deliverable), "content": {"title": text, "text": text},
            "scheduled_at": (datetime.now(UTC) + timedelta(days=3)).isoformat()}


def _quota(main, capsys, *argv) -> dict:
    assert main(["quota", *argv]) == 0, capsys.readouterr().err
    return json.loads(capsys.readouterr().out)


def test_a_paced_play_counts_its_drafts_and_refuses_one_that_names_no_deliverable(campaign, capsys, monkeypatch):
    home, main = campaign
    with pytest.raises(publications.PublicationError) as refused:
        publications.save_publication(home, "demo", "demo__worker", _page(None, "How to plan a rota"))
    assert refused.value.status == 422 and "Add deliverable" in str(refused.value)
    assert "(article or refresh)" in str(refused.value)  # never a deliverable the owner doesn't approve
    with pytest.raises(publications.PublicationError, match="Add deliverable"):
        publications.save_publication(home, "demo", "demo__worker", _page("job", "How to plan a rota"))

    first = publications.save_publication(home, "demo", "demo__worker", _page("article", "How to plan a rota"))
    second = publications.save_publication(home, "demo", "demo__worker", _page("article", "Rotas for two cafés"))
    refresh = publications.save_publication(home, "demo", "demo__worker", _page("refresh", "Shiftly's new price"))
    # A new revision of the same draft is the same item.
    first = publications.save_publication(home, "demo", "demo__worker",
                                          _page("article", "How to plan a rota, step by step"),
                                          publication_id=first["id"], revision=first["revision"])
    publications.approve_publication(home, "demo", first["id"], first["revision"], "owner",
                                     schedule_version=first["schedule_version"])
    publications.delete_publication(home, "demo", second["id"], second["revision"], "owner",
                                    reason="Another page already answers this")

    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__orchestrator"))
    quota = _quota(main, capsys)
    assert quota["play"] == "paced-blog" and quota["waiting"] == {
        "pending": 1, "limit_key": "max_jobs_waiting_for_approval", "limit": 3, "free": 2}
    articles, refreshes = quota["paces"]
    assert (articles["deliverables"], articles["limit"], articles["window_days"]) == (["article"], 2, 7)
    assert (articles["used"], articles["pending"], articles["approved_in_window"], articles["free"]) == (1, 0, 1, 1)
    assert articles["can_start"] is True
    assert [(entry["id"], entry["how"], entry["why"]) for entry in articles["stopped"]] == [
        (second["id"], "rejected", "Another page already answers this")]
    assert (refreshes["used"], refreshes["free"], refreshes["can_start"], refreshes["next_free_at"]) == (
        1, 0, False, None)
    assert [entry["id"] for entry in refreshes["counted"]] == [refresh["id"]]

    only = _quota(main, capsys, "--deliverable", "refresh")
    assert [pace["limit_key"] for pace in only["paces"]] == ["max_refreshes_per_month"]
    assert main(["quota", "--deliverable", "listing"]) == 1
    assert "no deliverable 'listing'" in capsys.readouterr().err
    assert main(["quota", "other"]) == 1
    assert "only its own campaign's quota" in capsys.readouterr().err

    monkeypatch.setenv("HERMES_HOME", str(home))
    assert _quota(main, capsys, "demo")["paces"][0]["used"] == 1
    assert main(["quota"]) == 1 and "Name the campaign" in capsys.readouterr().err


def test_an_expired_draft_takes_its_new_text_as_a_revision_and_stays_one_draft(campaign, capsys, monkeypatch):
    """The blog play's rule for a topic picked again: a second draft would leave the old one in Approvals beside it."""
    home, main = campaign
    draft = publications.save_publication(home, "demo", "demo__worker", _page("article", "How to plan a rota"))
    with connect_campaign_data(home / "oma/campaigns/demo", write=True) as conn:
        conn.execute("UPDATE publications SET scheduled_at = ? WHERE id = ?",
                     ((datetime.now(UTC) - timedelta(days=1)).isoformat(), draft["id"]))
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__orchestrator"))
    assert [entry["how"] for entry in _quota(main, capsys)["paces"][0]["stopped"]] == ["expired"]

    again = publications.save_publication(home, "demo", "demo__worker", _page("article", "Plan a rota in ten minutes"),
                                          publication_id=draft["id"], revision=draft["revision"])
    assert (again["id"], again["revision"], again["status"]) == (draft["id"], 2, "pending_approval")
    articles = _quota(main, capsys)["paces"][0]
    assert [entry["id"] for entry in articles["counted"]] == [draft["id"]] and articles["stopped"] == []


def test_the_waiting_cap_stops_every_pace(campaign, capsys, monkeypatch):
    home, main = campaign
    source = home / "oma/plays/paced-blog/play.yaml"
    source.write_text(PLAY.replace("max_jobs_waiting_for_approval: 3", "max_jobs_waiting_for_approval: 1"),
                      encoding="utf-8")
    publications.save_publication(home, "demo", "demo__worker", _page("refresh", "Shiftly's new price"))
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__worker"))
    articles = _quota(main, capsys)["paces"][0]
    assert (articles["free"], articles["can_start"]) == (2, False)
    assert "no job starts until the owner answers one" in articles["note"]


def test_a_play_without_a_pace_saves_drafts_as_before_and_counts_nothing(bundle, capsys, monkeypatch):
    home, source, main = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert main(["install", "demo"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    saved = publications.save_publication(home, "demo", "demo__worker", _page(None, "A post"))
    assert saved["status"] == "pending_approval"
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__orchestrator"))
    quota = _quota(main, capsys)
    assert quota["paces"] == [] and "sets no pace" in quota["note"] and quota["waiting"] == {"pending": 1}
