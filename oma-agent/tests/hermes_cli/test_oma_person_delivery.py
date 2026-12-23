"""A "you post" publication: OMA shows it for approval, the owner posts it from their own account, and OMA records it.
OMA never posts it."""

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import runpy

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import platform_rules, publications, skips
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import server
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"
# A reply in someone else's X thread: X keeps that from apps, so the owner posts it even with X connected.
THREAD = {"id": "1789", "url": "https://x.com/jane_k/status/1789", "type": "post", "elsewhere": True,
          "author_handle": "jane_k", "text": "Two of us, weekly client decks. What do you use?"}


def _reply(**extra) -> dict:
    return {"kind": "reply", "platform": "x", "delivery": "person", "target": THREAD,
            "content": {"text": "At your size you don't need a full suite. Slotbox does this (full disclosure, it's mine)."},
            "post_by": "2035-01-02T00:00:00+00:00", "scheduled_at": publications._now(), **extra}


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2035, 1, 1, tzinfo=UTC)]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())
    return now


def _campaign(bundle, mode: str = "approve") -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": mode})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


def _cards() -> list:
    with connect_closing(board="campaign-demo") as conn:
        return kanban_db.list_tasks(conn)


def test_a_person_delivery_needs_no_connected_account_and_never_reaches_the_publisher(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    assert saved["status"] == "pending_approval" and saved["delivery"] == "person" and "account" not in saved
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    assert approved["status"] == "approved" and approved["task_id"] is None
    assert [card for card in _cards() if card.assignee == PUBLISHER] == []


def test_yolo_approves_it_at_once_but_still_waits_for_the_person(bundle, clock):
    home = _campaign(bundle, "yolo")
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    assert saved["status"] == "approved" and saved["task_id"] is None


def test_a_reply_the_api_cannot_send_is_fine_when_a_person_posts_it():
    draft = {"kind": "reply", "platform": "tiktok", "content": {"text": "Thanks!"}, "target": {"id": "c1"}}
    assert any("doesn't let OMA send this reply through its API" in error for error in platform_rules.check(draft)[0])
    assert platform_rules.check({**draft, "delivery": "person"}) == ([], [])


def test_post_by_belongs_only_to_a_person_delivery(bundle, clock):
    home = _campaign(bundle)
    with pytest.raises(ValueError):
        publications.save_publication(home, "demo", AUTHOR, {**_reply(), "delivery": "oma", "account": {"id": "1"}})


def test_the_person_can_correct_the_words_after_approval_until_they_post(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    edited = publications.edit_publication(home, "demo", saved["id"], 1, "operator", "Shorter answer, still mine.")
    assert edited["status"] == "approved" and edited["revision"] == 2
    assert edited["content"]["text"] == "Shorter answer, still mine."
    posted = publications.person_posted(home, "demo", saved["id"], 2, "operator",
                                        url="https://x.com/demo/status/1801")
    assert posted["status"] == "published" and posted["result"]["posted_by"] == "person"
    assert posted["result"]["url"].endswith("/1801")
    with pytest.raises(publications.PublicationError, match="no longer awaiting approval"):
        publications.edit_publication(home, "demo", saved["id"], 2, "operator", "Too late.")
    with pytest.raises(publications.PublicationError, match="already recorded"):
        publications.person_posted(home, "demo", saved["id"], 2, "operator")


def test_posted_without_a_link_asks_the_publisher_to_find_it(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    with pytest.raises(publications.PublicationError, match="Approve it before"):
        publications.person_posted(home, "demo", saved["id"], 1, "operator")
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    posted = publications.person_posted(home, "demo", saved["id"], 1, "operator")
    assert "url" not in posted["result"]
    cards = [card for card in _cards() if card.assignee == PUBLISHER]
    assert len(cards) == 1 and cards[0].title == f"Find the post {saved['id']}"
    assert "Never post" in cards[0].body
    with pytest.raises(publications.PublicationError):
        publications.record_found_link(home, "demo", AUTHOR, saved["id"], 1, "https://x.com/demo/status/1")
    found = publications.record_found_link(home, "demo", PUBLISHER, saved["id"], 1,
                                           "https://x.com/demo/status/1802")
    assert found["result"]["url"].endswith("/1802")
    assert publications.metric_records(home / "oma/campaigns/demo")[0]["url"].endswith("/1802")


def test_a_bad_link_is_refused_in_plain_words(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    with pytest.raises(publications.PublicationError, match="starts with https://"):
        publications.person_posted(home, "demo", saved["id"], 1, "operator", url="javascript:alert(1)")


def test_an_oma_delivery_is_not_marked_posted_by_a_person(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "content": {"text": "Hi"}, "account": {"id": "1"},
        "scheduled_at": publications._now()})
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    with pytest.raises(publications.PublicationError, match="OMA posts this one"):
        publications.person_posted(home, "demo", saved["id"], 1, "operator")


def test_a_skip_keeps_its_reason_for_the_learn_step_but_not_the_text(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    publications.delete_publication(home, "demo", saved["id"], 1, "operator", reason="Skip: no time")
    assert publications.list_publications(home, "demo")["publications"] == []
    (skip,) = skips.skipped_publications(home, "demo")
    assert skip["reason"] == "Skip: no time" and skip["delivery"] == "person"
    assert "Slotbox" not in json.dumps(skip)
    with pytest.raises(publications.PublicationError, match="at most 200"):
        other = publications.save_publication(home, "demo", AUTHOR, _reply())
        publications.delete_publication(home, "demo", other["id"], 1, "operator", reason="x" * 201)


def test_the_console_operations_reach_posted_and_skip(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, _reply())
    root = home / "oma"
    server.campaign_publications(root, "demo", publication_id=saved["id"], operation="approve",
                                 request={"revision": 1, "approver": "operator", "schedule_version": 1})
    posted = server.campaign_publications(root, "demo", publication_id=saved["id"], operation="posted",
                                          request={"revision": 1, "approver": "operator",
                                                   "url": "https://x.com/demo/status/1803"})
    assert posted["status"] == "published"
    other = publications.save_publication(home, "demo", AUTHOR, _reply())
    gone = server.campaign_publications(root, "demo", publication_id=other["id"], operation="delete",
                                        request={"revision": 1, "approver": "operator", "reason": "Skip: not a good fit"})
    assert gone["deleted"] is True


def test_the_calendar_marks_it_as_one_the_person_posts(bundle, clock):
    home = _campaign(bundle)
    mine = publications.save_publication(home, "demo", AUTHOR, _reply())
    ours = publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "account": {"id": "fixture", "name": "Demo"}, "content": {"text": "Exact copy"},
        "scheduled_at": publications._now()})
    items = {item["id"]: item for item in publications.calendar_publications(
        home, "2034-12-31T00:00:00Z", "2035-01-31T00:00:00Z")["publications"]}
    assert items[mine["id"]]["delivery"] == "person" and items[mine["id"]]["post_by"] == "2035-01-02T00:00:00+00:00"
    assert "delivery" not in items[ours["id"]] and "post_by" not in items[ours["id"]]


def _connect(home: Path, *platforms: str) -> None:
    path = home / "oma/campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "integration_connections": {
        "composio": {"source": "composio", "integrations": list(platforms)}}})


def test_every_platform_marks_who_sends_each_action():
    actions = {"post", "reply", "reply_elsewhere", "message", "profile", "connect"}
    for platform, rule in platform_rules.rules().items():
        assert set(rule["who_posts"]) == actions, platform
    reply = {"kind": "reply", "platform": "x", "target": {"id": "1"}}
    assert platform_rules.action(reply) == "reply" and not platform_rules.person_only(reply)
    elsewhere = {**reply, "target": {"id": "1", "elsewhere": True}}
    assert platform_rules.action(elsewhere) == "reply_elsewhere" and platform_rules.person_only(elsewhere)
    assert platform_rules.person_only({"kind": "reply", "platform": "linkedin", "target": {"id": "1", "type": "message"}})
    assert platform_rules.connect_route("x") == "own_app" and platform_rules.connect_route("linkedin") == "composio"


def test_a_post_waits_for_its_platform_connection_before_it_can_be_approved(bundle, clock):
    home = _campaign(bundle)
    _connect(home, "linkedin")
    post = {"kind": "post", "platform": "x", "account": {"id": "1"}, "content": {"text": "Exact copy"},
            "scheduled_at": publications._now()}
    saved = publications.save_publication(home, "demo", AUTHOR, post)
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["needs_connection"] == {"platform": "x", "connect": "own_app"} and "person_reason" not in listed
    with pytest.raises(publications.PublicationError, match="X isn't connected. Connect it in the campaign's Tools"):
        publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)

    _connect(home, "linkedin", "x")
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert "needs_connection" not in listed
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    assert approved["task_id"] and [card.assignee for card in _cards() if card.id == approved["task_id"]] == [PUBLISHER]


def test_a_missing_connection_never_makes_a_post_the_owners_job(bundle, clock):
    home = _campaign(bundle)
    _connect(home, "linkedin")
    publications.save_publication(home, "demo", AUTHOR, _reply(target={**THREAD, "elsewhere": False}))
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["delivery"] == "oma" and "post_by" not in listed and listed["needs_connection"]["platform"] == "x"
    assert not publications.person_sends({"integration_connections": {}}, listed)


def test_yolo_does_not_approve_what_waits_for_a_connection(bundle, clock):
    home = _campaign(bundle, "yolo")
    _connect(home, "linkedin")
    saved = publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": "x", "account": {"id": "1"}, "content": {"text": "Exact copy"},
        "scheduled_at": publications._now()})
    assert saved["status"] == "pending_approval" and saved["task_id"] is None


def test_a_reply_the_platform_forbids_stays_with_the_person_even_when_connected(bundle, clock):
    home = _campaign(bundle)
    _connect(home, "x")
    draft = {"kind": "reply", "platform": "x", "delivery": "person", "scheduled_at": publications._now(),
             "target": {"id": "1", "url": "https://x.com/jane/status/1", "type": "post", "elsewhere": True},
             "content": {"text": "We had the same problem; here is what worked."}}
    saved = publications.save_publication(home, "demo", AUTHOR, draft)
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["delivery"] == "person" and listed["person_reason"] == "platform"
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    assert approved["task_id"] is None


def _answer(venue: str, delivery: dict | None = None) -> dict:
    """What answer-write's script saves for an answer in a thread on *venue*."""
    script = Path(__file__).parents[2] / "oma-bundle/skills/functions/answer-write/scripts/answer_publication.py"
    thread = {"venue": venue, "id": "1abcde", "url": "https://example.com/t/1abcde", "title": "Which one?",
              "body": "What do you use for client decks?", "author": "jane_k"}
    venues = {"delivery": {"reddit": "oma", "default": "person"}, "listen": {"owner": {"delivery": delivery or {}}}}
    return runpy.run_path(str(script))["build"](
        thread, {"ask": "Asks for a tool."}, {"mode": "help"},
        {"status": "ok", "text": "At your size a shared template does it."}, publications._now(), venues=venues,
        account="ana_pg")


@pytest.mark.parametrize("mode", ["approve", "yolo"])
@pytest.mark.parametrize("connected", [True, False])
@pytest.mark.parametrize("venue, platform, delivery", [
    ("x", "x", None), ("threads", "threads", None), ("facebook:group:12", "facebook", None),
    ("reddit", "reddit", {"reddit": "person"})])
def test_an_answer_the_owner_posts_is_never_sent_by_oma(bundle, clock, mode, connected, venue, platform, delivery):
    home = _campaign(bundle, mode)
    if connected:
        _connect(home, platform)
    draft = _answer(venue, delivery)
    assert draft["delivery"] == "person" and "You post it from your account" in draft["checks"]
    saved = publications.save_publication(home, "demo", AUTHOR, draft)
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["delivery"] == "person" and "needs_connection" not in listed
    # The Console says why: the platform keeps it from apps, or (no reason given) the owner chose to post it.
    assert listed.get("person_reason") == ("platform" if platform in ("x", "facebook") else None)
    if mode == "approve":
        saved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                 schedule_version=saved["schedule_version"])
    assert saved["status"] == "approved" and saved["task_id"] is None
    assert [card for card in _cards() if card.assignee == PUBLISHER] == []


def test_oma_still_sends_the_answers_it_was_given(bundle, clock):
    home = _campaign(bundle, "yolo")
    _connect(home, "reddit")
    draft = _answer("reddit")
    assert "delivery" not in draft and "OMA posts it" in draft["checks"]
    saved = publications.save_publication(home, "demo", AUTHOR, draft)
    assert saved["status"] == "approved" and saved["task_id"]


def _profile(**extra) -> dict:
    return {"kind": "profile-update", "platform": "x", "delivery": "person", "scheduled_at": publications._now(),
            "target": {"id": "presentonai", "url": "https://x.com/settings/profile"},
            "content": {"text": "Your X bio says 'AI decks'. This one names self-hosting, which your posts are about.",
                        "fields": [{"label": "Bio", "value": "Open-source AI decks you can self-host.", "current": "AI decks"},
                                   {"label": "Website", "value": "https://presenton.ai/?utm_campaign=founder-posts"}]},
            **extra}


def test_a_profile_change_is_approved_like_a_post_and_the_owner_makes_it(bundle, clock):
    home = _campaign(bundle)
    _connect(home, "x")
    with pytest.raises(publications.PublicationError, match="doesn't let OMA change the profile"):
        publications.save_publication(home, "demo", AUTHOR, {**_profile(), "delivery": "oma", "account": {"id": "1"}})
    saved = publications.save_publication(home, "demo", AUTHOR, _profile())
    assert saved["status"] == "pending_approval" and saved["content"]["fields"][0]["current"] == "AI decks"
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["delivery"] == "person" and listed["person_reason"] == "platform"
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    assert approved["status"] == "approved" and approved["task_id"] is None
    done = publications.person_posted(home, "demo", saved["id"], 1, "operator")
    assert done["status"] == "published" and done["result"]["posted_by"] == "person"
    assert [card for card in _cards() if card.assignee == PUBLISHER] == []


@pytest.mark.parametrize("platform", ["x", "linkedin"])
def test_a_profile_link_fits_the_platforms_field(platform):
    def draft(link):
        return {**_profile(), "platform": platform, "content": {"text": "Adds the link.", "fields": [
            {"label": "Bio", "value": "Open-source AI decks. " * 6}, {"label": "Website", "value": link}]}}

    tags = "utm_campaign=founder-posts&utm_content=profile"
    long = f"https://presenton.ai/?utm_source={platform}&utm_medium=founder-social&{tags}"
    for link in (long, long.removeprefix("https://")[:101].ljust(101, "x")):
        with pytest.raises(ValueError, match="at most 100 characters"):
            publications._prepare_draft(draft(link))
    for link in (f"https://presenton.ai/?utm_source={platform}&{tags}", "https://presenton.ai/".ljust(100, "x")):
        publications._prepare_draft(draft(link))


def test_a_profile_change_has_no_time_to_miss(bundle, clock):
    # The owner makes it themselves, so a day in Approvals never asks them to pick a new time first.
    home = _campaign(bundle)
    _connect(home, "x")
    change = publications.save_publication(home, "demo", AUTHOR, _profile())
    post = publications.save_publication(home, "demo", AUTHOR, {"kind": "post", "platform": "x", "account": {"id": "1"},
                                                                "content": {"text": "Hi"}, "scheduled_at": publications._now()})
    clock[0] += timedelta(days=1)
    approved = publications.approve_publication(home, "demo", change["id"], 1, "operator",
                                                schedule_version=change["schedule_version"])
    assert approved["status"] == "approved" and approved["task_id"] is None
    with pytest.raises(publications.PublicationError, match="new time"):
        publications.approve_publication(home, "demo", post["id"], 1, "operator", schedule_version=post["schedule_version"])


def test_only_a_profile_change_or_a_blog_article_carries_fields():
    with pytest.raises(ValueError):
        publications._draft_json({"kind": "post", "platform": "x", "content": {"text": "Hi", "fields": [{"label": "Bio", "value": "x"}]}})
    with pytest.raises(ValueError):
        publications._draft_json({"kind": "post", "content": {"text": "Hi", "fields": [{"label": "Slug", "value": "x"}]}})
    article = {"kind": "post", "platform": "wordpress", "account": {"id": "blog.example.com"},
               "content": {"title": "How many slides for a 10-minute talk?", "text": "Plan 6 to 10 slides.",
                           "fields": [{"label": "Slug", "value": "slides-10-minute-talk"},
                                      {"label": "Description", "value": "Plan 6 to 10 slides.", "current": "Old text"}]}}
    assert json.loads(publications._draft_json(article))["content"]["fields"][1]["current"] == "Old text"
    with pytest.raises(ValueError):
        publications._draft_json({"kind": "profile-update", "platform": "x", "delivery": "person", "content": {"text": "Nothing to change"}})


def test_a_campaign_can_plan_a_platform_the_brand_connects_with_its_own_app():
    from hermes_cli.oma_campaigns import install

    plan = {"integrations": ["x", "linkedin", "tiktok"]}
    assert install._unconnectable_tools(plan) == [], "X and TikTok are connected later in Campaign → Tools"
    assert "telegram" in install._unconnectable_tools({"integrations": ["telegram"]})


def _x_post(**extra) -> dict:
    return {"kind": "post", "platform": "x", "account": {"id": "1"}, "content": {"text": "Exact copy"},
            "scheduled_at": publications._now(), **extra}


def test_a_post_yolo_held_for_its_connection_goes_out_once_connected(bundle, clock):
    from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs

    home = _campaign(bundle, "yolo")
    _connect(home, "linkedin")
    now = publications.save_publication(home, "demo", AUTHOR, _x_post())
    later = publications.save_publication(home, "demo", AUTHOR, _x_post(
        content={"text": "Another copy for tomorrow"}, scheduled_at="2035-01-02T09:00:00+00:00"))
    recover_publication_handoffs(home)
    assert {item["status"] for item in publications.list_publications(home, "demo")["publications"]} == {"pending_approval"}

    clock[0] = datetime(2035, 1, 1, 12, tzinfo=UTC)  # the release time of the first one has passed
    _connect(home, "linkedin", "x")
    recover_publication_handoffs(home)
    items = {item["id"]: item for item in publications.list_publications(home, "demo")["publications"]}
    assert items[now["id"]]["status"] == items[later["id"]]["status"] == "approved"
    assert items[now["id"]]["approval"]["source"] == "automatic"
    cards = {card.id: card for card in _cards() if card.assignee == PUBLISHER}
    assert cards[items[now["id"]]["task_id"]].status == "ready", "its time passed: it goes out at once"
    assert cards[items[later["id"]]["task_id"]].status == "scheduled", "it waits for its own time"

    recover_publication_handoffs(home)
    assert len([card for card in _cards() if card.assignee == PUBLISHER]) == 2, "never queued twice"


def test_a_connection_never_approves_what_a_person_must_approve(bundle, clock):
    from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs

    home = _campaign(bundle)
    _connect(home, "linkedin")
    saved = publications.save_publication(home, "demo", AUTHOR, _x_post())
    _connect(home, "linkedin", "x")
    recover_publication_handoffs(home)
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["status"] == "pending_approval" and listed["approval"] is None

    # A yolo hold whose campaign moved to approve mode waits for the person too.
    path = home / "oma/campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "mode": "yolo"})
    _connect(home, "linkedin")
    held = publications.save_publication(home, "demo", AUTHOR, _x_post(content={"text": "Held copy"}))
    atomic_config_write(path, {**read_mapping(path), "mode": "approve"})
    _connect(home, "linkedin", "x")
    recover_publication_handoffs(home)
    statuses = {item["id"]: item["status"] for item in publications.list_publications(home, "demo")["publications"]}
    assert statuses == {saved["id"]: "pending_approval", held["id"]: "pending_approval"}


def test_a_post_approved_before_its_connection_goes_out_once_connected(bundle, clock):
    from hermes_cli.oma_campaigns.storage import connect_campaign_data
    from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs

    home = _campaign(bundle)
    _connect(home, "linkedin")
    saved = publications.save_publication(home, "demo", AUTHOR, _x_post())
    # Approved by an older OMA, before approval waited for the connection.
    with connect_campaign_data(home / "oma/campaigns/demo", write=True) as conn:
        conn.execute("UPDATE publications SET status = 'approved', approved_by = 'operator', approved_at = ? "
                     "WHERE id = ?", (publications._now(), saved["id"]))
    recover_publication_handoffs(home)
    assert [card for card in _cards() if card.assignee == PUBLISHER] == []
    _connect(home, "linkedin", "x")
    recover_publication_handoffs(home)
    [card] = [card for card in _cards() if card.assignee == PUBLISHER]
    assert card.title == f"Publish publication {saved['id']}"
