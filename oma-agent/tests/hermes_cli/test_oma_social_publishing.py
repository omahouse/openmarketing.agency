"""Social publications fit their platform, go out from the right connected account, and wait out platform limits."""

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import re
import sqlite3

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import platform_rules, publication_tasks, publications
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"
CHANNELS = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/channels"
IMAGE = {"asset_id": "hero", "kind": "image", "url": "https://cdn.example/hero.jpg", "alt_text": "A lime clog."}
VIDEO = {"asset_id": "reel", "kind": "video", "url": "https://cdn.example/reel.mp4"}
ACCOUNTS = [{"id": "1784", "name": "Shiva", "handle": "shiva.r"},
            {"id": "1785", "name": "Sneaker Lab", "handle": "sneakerlab"}]


def _post(platform: str, text: str = "New colours.", **content) -> dict:
    return {"kind": "post", "platform": platform, "content": {"text": text, **content},
            "scheduled_at": publications._now()}


@pytest.fixture
def clock(monkeypatch):
    now = [datetime(2035, 1, 1, tzinfo=UTC)]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())
    return now


def _campaign(bundle, mode: str = "approve", brand: dict | None = None) -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": mode})
    if brand is not None:
        atomic_config_write(home / "oma/brand/config.yaml", brand)
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


@pytest.mark.parametrize("draft, problem", [
    (_post("instagram"), "Instagram posts need an image or a video"),
    (_post("instagram", media=[{**IMAGE, "url": "http://cdn.example/a.jpg"}]), "public https `url`"),
    (_post("instagram", media=[{"asset_id": "deck", "kind": "document", "url": "https://cdn.example/a.pdf"}]),
     "not document"),
    (_post("instagram", " ".join(f"#tag{n}" for n in range(31)), media=[IMAGE]), "at most 30 hashtags"),
    (_post("youtube", media=[{"asset_id": "v", "kind": "video", "url": "https://cdn.example/v.mp4"}]), "need a title"),
    (_post("youtube", title="Launch", media=[IMAGE]), "YouTube posts take a video, not image"),
    (_post("tiktok", media=[{"asset_id": "v", "kind": "video", "url": "https://cdn.example/v.mp4"}, IMAGE]),
     "exactly one video"),
    (_post("telegram", "x" * 1100, media=[IMAGE]), "captions with media are at most 1,024"),
    ({"kind": "reply", "platform": "tiktok", "content": {"text": "Thanks!"}, "target": {"id": "c1"}},
     "doesn't let OMA send this reply through its API"),
])
def test_drafts_that_a_platform_would_refuse_are_named_before_review(draft, problem):
    errors, _ = platform_rules.check(draft)
    assert any(problem in error for error in errors), errors


def test_a_video_post_carries_its_cover_where_the_platform_shows_one():
    cover = {**IMAGE, "asset_id": "cover", "role": "cover"}
    # The cover isn't one of the post's media: a YouTube video stays its one video, a Reel stays a Reel.
    assert platform_rules.check(_post("instagram", media=[VIDEO, cover])) == ([], [])
    assert platform_rules.check(_post("youtube", title="Launch", media=[VIDEO, cover])) == ([], [])


def test_valid_and_unknown_platform_drafts_pass_with_advice_only():
    assert platform_rules.check(_post("instagram", media=[IMAGE])) == ([], [])
    assert platform_rules.check(_post("x", "y" * 300)) == ([], ["Over 280 characters needs X Premium on the connected account."])
    assert platform_rules.check(_post("wordpress")) == ([], [])
    assert platform_rules.check(_post("reddit", title="A question")) == ([], [])


def test_a_thread_is_checked_post_by_post():
    chain = "\n---\n".join(["z" * 400] * 3)
    assert platform_rules.check(_post("threads", chain)) == ([], [])
    errors, _ = platform_rules.check(_post("threads", "\n---\n".join(["z" * 400, "z" * 600])))
    assert errors == ["Threads posts are at most 500 characters; post 2 of the thread has 600."]
    assert platform_rules.check(_post("x", "\n---\n".join(["y" * 270] * 4))) == ([], [])
    # Platforms without threads still measure the whole text.
    errors, _ = platform_rules.check(_post("telegram", "\n---\n".join(["t" * 3000] * 2)))
    assert errors and "this has" in errors[0]


def test_every_platform_has_a_channel_file_that_covers_formats_refusals_and_public_questions():
    for platform, rule in platform_rules.rules().items():
        text = (CHANNELS / f"{rule['channel']}.md").read_text(encoding="utf-8")
        for section in ("## Formats and media", "## When the platform says no", "## Public questions"):
            assert section in text, (platform, section)
        assert re.search(r"^Checked \d{4}-\d{2}-\d{2}\.$", text, re.MULTILINE), platform


@pytest.mark.parametrize("mode", ["approve", "yolo"])
def test_agent_can_submit_separate_publications_to_two_explicit_accounts(bundle, clock, mode):
    home = _campaign(bundle, mode, {"id": "brand", "name": "Sneaker Lab", "description": "Clogs.",
                                    "channels": {"social": [{"platform": "instagram", "status": "verified",
                                                             "url": "https://www.instagram.com/sneakerlab/"}]}})
    draft = {**_post("instagram", media=[IMAGE]), "account_options": [*ACCOUNTS, ACCOUNTS[0]],
             "scheduled_at": "2035-01-01T01:00:00Z"}
    first = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": ACCOUNTS[0]})
    assert [item["account"] for item in publications.list_publications(home, "demo")["publications"]] == ACCOUNTS[:1]
    second = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": ACCOUNTS[1]})
    assert [first["account"], second["account"]] == ACCOUNTS
    assert first["id"] != second["id"]
    assert first["scheduled_at"] == second["scheduled_at"] == "2035-01-01T01:00:00+00:00"
    listed = publications.list_publications(home, "demo")["publications"]
    assert {item["id"]: item["account"] for item in listed} == {first["id"]: ACCOUNTS[0], second["id"]: ACCOUNTS[1]}
    if mode == "approve":
        assert first["status"] == second["status"] == "pending_approval"
        assert not first["task_id"] and not second["task_id"]
        first = publications.approve_publication(home, "demo", first["id"], 1, "operator", schedule_version=1)
        still_pending = publications.get_publication(home, "demo", AUTHOR, second["id"])
        assert still_pending["status"] == "pending_approval" and still_pending["task_id"] is None
        second = publications.approve_publication(home, "demo", second["id"], 1, "operator", schedule_version=1)
    assert first["task_id"] and second["task_id"] and first["task_id"] != second["task_id"]


@pytest.mark.parametrize("options", [ACCOUNTS[:1], ACCOUNTS])
@pytest.mark.parametrize("kind", ["post", "reply"])
def test_options_without_an_explicit_account_are_refused_until_one_is_chosen(bundle, clock, options, kind):
    home = _campaign(bundle, "yolo", {"id": "brand", "name": "Shiva", "description": "Clogs."})
    draft = {"kind": kind, "platform": "x", "content": {"text": "Thanks!"}, "account_options": options,
             "scheduled_at": publications._now()}
    if kind == "reply":
        draft["target"] = {"id": "original-comment"}
    with pytest.raises(publications.PublicationError, match="connected accounts") as refused:
        publications.save_publication(home, "demo", AUTHOR, draft)
    assert refused.value.status == 422
    assert publications.list_publications(home, "demo")["publications"] == []
    selected = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": options[-1]})
    assert selected["revision"] == 1 and selected["account"] == options[-1] and selected["task_id"]
    assert len(publications.list_publications(home, "demo")["publications"]) == 1


def test_save_command_returns_only_the_explicit_accounts_approval_link(bundle, clock, monkeypatch, capsys):
    home = _campaign(bundle)
    draft = {**_post("x"), "account_options": ACCOUNTS, "account": ACCOUNTS[0]}
    monkeypatch.setattr(publications, "_agent_campaign", lambda: (home, "demo", AUTHOR))
    monkeypatch.setattr(publications, "_input", lambda: draft)
    capsys.readouterr()
    assert publications.main(["save"]) == 0
    saved = json.loads(capsys.readouterr().out)
    assert saved["account"] == ACCOUNTS[0] and saved["id"] in saved["approval_url"]
    assert "publications" not in saved


def test_an_explicit_account_is_checked_against_options_when_provided(bundle, clock):
    home = _campaign(bundle, "yolo", {"id": "brand", "name": "Clozva", "description": "Clogs."})
    draft = {**_post("instagram", media=[IMAGE]), "account_options": ACCOUNTS}
    explicit = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": {"id": "1785"}})
    assert explicit["account"] == ACCOUNTS[1] and explicit["task_id"] and "publications" not in explicit
    with pytest.raises(ValueError, match="not in the campaign"):
        publications.save_publication(home, "demo", AUTHOR, {**draft, "account": {"id": "9999"}})
    # Only OMA sets account_choice; an agent's value is dropped.
    single = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account_choice": "choose",
                                                                   "account": {"id": "only"}})
    assert single["account"] == {"id": "only"} and "account_choice" not in single and single["task_id"]
    assert len(publications.list_publications(home, "demo")["publications"]) == 2


def test_a_text_only_instagram_post_is_refused_with_what_to_fix(bundle, clock):
    home = _campaign(bundle)
    with pytest.raises(publications.PublicationError, match="Add a compatible cleared or original asset") as refused:
        publications.save_publication(home, "demo", AUTHOR, {**_post("instagram"), "account": {"id": "1"}})
    assert refused.value.status == 422
    assert publications.list_publications(home, "demo")["publications"] == []
    media = {**IMAGE, "url": "https://cdn.example/illustrated-hero.jpg", "alt_text": "Illustration of a lime clog."}
    saved = publications.save_publication(home, "demo", AUTHOR, {
        **_post("instagram", media=[media]), "account": {"id": "1"},
    })
    assert saved["id"]
    advised = publications.save_publication(home, "demo", AUTHOR, {**_post("x", "z" * 300), "account": {"id": "1"}})
    assert advised["warnings"] == ["Over 280 characters needs X Premium on the connected account."]
    with pytest.raises(publications.PublicationError, match="already names its account"):
        publications.approve_publication(home, "demo", advised["id"], 1, "operator", account_id="1",
                                         schedule_version=advised["schedule_version"])


def _running_claim(home: Path, publication: dict) -> tuple[str, str]:
    with connect_closing(board="campaign-demo") as conn:
        spawned = []
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda card, *_, **__: spawned.append((card.id, card.assignee)))
        assert [card for card, assignee in spawned if assignee == PUBLISHER] == [publication["task_id"]]
    claim = publications.claim_publication(home, "demo", PUBLISHER, publication["id"], publication["revision"])
    return publication["task_id"], claim["claim_token"]


def _end_card(task: str) -> None:
    """The publisher completes its card after a wait; OMA queues a new card for the new revision."""
    with connect_closing(board="campaign-demo") as conn:
        card = kanban_db.get_task(conn, task)
        assert card is not None and card.status == "running"
        assert kanban_db.complete_task(conn, card.id, summary="Waiting for the platform.",
                                       expected_run_id=card.current_run_id)


def test_waiting_for_one_delivery_does_not_repeat_the_successful_account(bundle, clock):
    home = _campaign(bundle)
    first, second = [publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": account})
                     for account in ACCOUNTS]
    first = publications.approve_publication(home, "demo", first["id"], 1, "operator", schedule_version=1)
    _, first_token = _running_claim(home, first)
    done = publications.finish_publication(home, "demo", PUBLISHER, first["id"], 1, first_token,
                                           {"provider_id": "first-post-id"})
    assert done["status"] == "published"
    _end_card(first["task_id"])
    second = publications.approve_publication(home, "demo", second["id"], 1, "operator", schedule_version=1)
    task, second_token = _running_claim(home, second)
    waiting = publications.retry_publication(home, "demo", PUBLISHER, second["id"], 1, second_token,
                                             "2035-01-01T01:00:00Z", "X asked OMA to wait until 01:00.")
    assert waiting["delivery_waits"] == 1 and waiting["account"] == ACCOUNTS[1]
    _end_card(task)
    recover_publication_handoffs(home)
    clock[0] += timedelta(hours=2, minutes=1)
    waiting = publications.get_publication(home, "demo", AUTHOR, second["id"])
    _, token = _running_claim(home, waiting)
    publications.finish_publication(home, "demo", PUBLISHER, second["id"], waiting["revision"], token,
                                    {"provider_id": "second-post-id"})
    assert publications.get_publication(home, "demo", AUTHOR, first["id"]) == done


def test_a_post_that_went_out_from_the_connected_account_shows_that_account(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1", "handle": "rotafox"},
                                                                 "scheduled_at": publications._now()})
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=1)
    _task, token = _running_claim(home, approved)

    def finish(**result):
        return publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 1, token, result)

    used = {"id": "77", "handle": "inesduarte"}
    receipt = {"provider_id": "18", "url": "https://x.com/inesduarte/status/18"}
    for wrong in ({"error": "Refused", "account": used}, {**receipt, "account": "inesduarte"}, {**receipt, "account": {}}):
        with pytest.raises(publications.PublicationError):
            finish(**wrong)
    for _replay in range(2):
        done = finish(**receipt, account=used)
        assert done["status"] == "published" and done["account"] == used and "account" not in done["result"]
    [listed] = publications.list_publications(home, "demo")["publications"]
    assert listed["account"] == used
    with pytest.raises(publications.PublicationError, match="different result"):
        finish(**receipt)


def test_a_short_platform_wait_goes_out_again_by_itself_without_a_board_write(bundle, clock, monkeypatch):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1"}})
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    task, token = _running_claim(home, approved)
    for bad in ("2034-12-31T23:00:00Z", "2035-01-09T00:00:00Z"):
        with pytest.raises(publications.PublicationError, match="within 7 days"):
            publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 1, token, bad, "Rate limited.")
    with pytest.raises(publications.PublicationError, match="does not own"):
        publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 1, "0" * 32, "2035-01-01T01:00:00Z", "x")
    # The publisher runs this from its terminal, which may not write the board.
    with monkeypatch.context() as fenced:
        fenced.setenv("HERMES_DELEGATED_CHILD_CONTEXT", "1")
        waiting = publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 1, token,
                                                 "2035-01-01T01:00:00Z", "X returned 429; it resets at 01:00 UTC.")
    assert waiting["status"] == "approved" and waiting["revision"] == 2
    # OMA waits twice the hour X named: a try at the very minute often gets a longer wait.
    assert waiting["scheduled_at"] == "2035-01-01T02:00:00+00:00" and waiting["approval"]["by"] == "operator"
    assert waiting["delivery_waits"] == 1 and waiting["wait_reason"] == "X returned 429; it resets at 01:00 UTC."
    assert waiting["content"] == approved["content"] and waiting["task_id"] is None
    _end_card(task)
    recover_publication_handoffs(home)
    waiting = publications.get_publication(home, "demo", AUTHOR, saved["id"])
    assert waiting["task_id"] and waiting["task_id"] != task
    [preview] = publications.list_publications(home, "demo")["publications"]
    assert preview["scheduled_hold"]
    with connect_closing(board="campaign-demo") as conn:
        spawned = []
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda card, *_, **__: spawned.append(card.assignee))
        assert PUBLISHER not in spawned
    with pytest.raises(publications.PublicationError):
        publications.claim_publication(home, "demo", PUBLISHER, saved["id"], 2)
    clock[0] += timedelta(hours=2, minutes=1)
    task, token = _running_claim(home, waiting)
    data = home / "oma/campaigns/demo/data.sqlite3"
    with sqlite3.connect(data) as conn:
        conn.execute("UPDATE publications SET delivery_attempts = ? WHERE id = ?",
                     (publications.MAX_COOLDOWN_WAITS, saved["id"]))
    # After six short waits it asks the person instead of trying again by itself.
    asked = publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 2, token,
                                           "2035-01-01T02:30:00Z", "X asked OMA to wait again.")
    assert asked["status"] == "pending_approval" and asked["revision"] == 3 and asked["approval"] is None


@pytest.mark.parametrize("waits, named, expected", [
    (1, timedelta(minutes=8), timedelta(minutes=16)),    # twice the named break
    (2, timedelta(minutes=9), timedelta(minutes=30)),    # at least 15 minutes, doubled per earlier refusal
    (3, timedelta(minutes=17), timedelta(hours=1)),
    (6, timedelta(minutes=5), timedelta(hours=4)),       # never more than 4 hours past now
    (2, timedelta(minutes=50), timedelta(minutes=100)),  # a longer named break still doubles
])
def test_a_short_break_waits_longer_than_named_and_longer_after_each_refusal(waits, named, expected):
    now = datetime(2035, 1, 1, tzinfo=UTC)
    assert publications._cooldown_until(now, now + named, waits) == now + expected


def test_short_breaks_keep_the_approved_words_until_six_refusals(bundle, clock):
    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1"}})
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    publication, schedules = approved, []
    for named in (8, 9, 17, 8, 8, 8):
        task, token = _running_claim(home, publication)
        start = clock[0]
        waiting = publications.retry_publication(
            home, "demo", PUBLISHER, saved["id"], publication["revision"], token,
            (start + timedelta(minutes=named)).isoformat(), "X asked the account to take a short break.")
        assert waiting["status"] == "approved" and waiting["approval"]["by"] == "operator"
        schedules.append(datetime.fromisoformat(waiting["scheduled_at"]) - start)
        _end_card(task)
        recover_publication_handoffs(home)
        clock[0] = datetime.fromisoformat(waiting["scheduled_at"]) + timedelta(minutes=1)
        publication = publications.get_publication(home, "demo", AUTHOR, saved["id"])
    assert schedules == [timedelta(minutes=minutes) for minutes in (16, 30, 60, 120, 240, 240)]
    # The seventh short break sends the same words back to the person.
    task, token = _running_claim(home, publication)
    asked = publications.retry_publication(home, "demo", PUBLISHER, saved["id"], publication["revision"], token,
                                           (clock[0] + timedelta(minutes=8)).isoformat(), "X asked again.")
    assert asked["status"] == "pending_approval" and asked["approval"] is None
    assert asked["content"] == approved["content"]


def test_a_long_platform_wait_goes_back_to_approvals_with_its_reason_and_new_time(bundle, clock):
    from hermes_cli.oma_workspace.attention import _pending_approvals
    from gateway.oma_alert_actions import build_alert

    home = _campaign(bundle)
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("youtube", title="Launch", media=[VIDEO]),
                                                                 "account": {"id": "1"}})
    approved = publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                                schedule_version=saved["schedule_version"])
    task, token = _running_claim(home, approved)
    reason = "YouTube's daily upload limit for this account is used up; it resets at 13:45 your time."
    back = publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 1, token, "2035-01-01T08:00:00Z", reason)
    assert back["status"] == "pending_approval" and back["revision"] == 2 and back["approval"] is None
    assert back["scheduled_at"] == "2035-01-01T08:00:00+00:00" and back["schedule_editable"]
    assert back["delivery_waits"] == 1 and back["wait_reason"] == reason and back["task_id"] is None
    assert back["content"] == approved["content"]
    with pytest.raises(publications.PublicationError):
        publications.claim_publication(home, "demo", PUBLISHER, saved["id"], 1)
    _end_card(task)
    # Nothing goes out until the person says yes again.
    recover_publication_handoffs(home)
    assert publications.get_publication(home, "demo", AUTHOR, saved["id"])["task_id"] is None
    [item] = _pending_approvals(home, home / "oma/campaigns/demo")
    assert item.key[2] == 2 and item.reason.startswith("Not posted yet. " + reason)
    assert build_alert("approval", item, "https://oma.example/a").text.startswith("📝 Not posted yet")
    # The person may pick another time, then approve; it waits for that time.
    later = publications.change_publication_schedule(home, "demo", saved["id"], 2, back["schedule_version"],
                                                     "pending_approval", "2035-01-02T09:00:00Z")
    again = publications.approve_publication(home, "demo", saved["id"], 2, "operator",
                                             schedule_version=later["schedule_version"])
    assert again["status"] == "approved" and again["task_id"] and again["task_id"] != task
    assert again["scheduled_at"] == "2035-01-02T09:00:00+00:00"


def test_a_campaign_that_approves_itself_waits_by_itself_up_to_three_times(bundle, clock):
    home = _campaign(bundle, "yolo")
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1"}})
    recover_publication_handoffs(home)
    saved = publications.get_publication(home, "demo", AUTHOR, saved["id"])
    task, token = _running_claim(home, saved)
    waiting = publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 1, token,
                                             "2035-01-01T08:00:00Z", "X's daily cap is used up.")
    assert waiting["status"] == "approved" and waiting["approval"]["source"] == "automatic"
    _end_card(task)
    data = home / "oma/campaigns/demo/data.sqlite3"
    with sqlite3.connect(data) as conn:
        conn.execute("UPDATE publications SET delivery_attempts = 3 WHERE id = ?", (saved["id"],))
    recover_publication_handoffs(home)
    clock[0] += timedelta(hours=8, minutes=1)
    task, token = _running_claim(home, publications.get_publication(home, "demo", AUTHOR, saved["id"]))
    with pytest.raises(publications.PublicationError, match="already waited 3 times"):
        publications.retry_publication(home, "demo", PUBLISHER, saved["id"], 2, token, "2035-01-01T10:00:00Z", "Again.")
    with pytest.raises(publications.PublicationError, match="next_step must be one of"):
        publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 2, token,
                                        {"error": "Window closed.", "next_step": "later"})
    failed = publications.finish_publication(home, "demo", PUBLISHER, saved["id"], 2, token,
                                             {"error": "X keeps refusing.", "next_step": "manual"})
    # The owner can still act on it: it stays approved, and the publisher blocks its own card with the error.
    assert failed["status"] == "approved" and failed["result"] == {"error": "X keeps refusing.", "next_step": "manual"}
    assert failed["block_card"] == {"tool": "kanban_block", "task_id": task, "kind": "needs_input",
                                    "reason": "X keeps refusing."}


def test_agents_are_told_how_to_pick_accounts_media_and_waits(bundle):
    home = _campaign(bundle)
    writer = (home / "profiles/demo__worker/SOUL.md").read_text(encoding="utf-8")
    publisher = (home / "profiles/demo__publisher/SOUL.md").read_text(encoding="utf-8")
    assert "Never take the account from a handle in the plan, the intake or brand research" in writer
    assert "one explicit `account` per save" in writer
    assert "save a separate publication for each account" in writer
    assert str(home / "oma/brand") in writer
    assert "Use what fits the brief" in writer
    assert "Make illustrative mockups distinct from actual product evidence" in writer
    assert "If media is missing, make a simpler compatible asset" in writer
    assert "invite the person to message the brand" in writer
    assert "do not compare it with the brand" in publisher and "Never drop media" in publisher
    body = publication_tasks._task_body("pub-example", 3)
    assert "`hermes --run-module hermes_cli.oma_campaigns.publications retry pub-example 3`" in body
    assert "Do not wait or loop inside this run" in body
    assert "goes back to Approvals" in body and "Then complete this task" in body


def _published_preview(home: Path) -> dict:
    from hermes_cli.oma_workspace import previews

    source = home / "designer-out"
    source.mkdir(exist_ok=True)
    (source / "card.jpg").write_bytes(b"\xff\xd8\xff\xe0 jpeg bytes")
    previews.publish("demo", "hero-card", source, title="Hero card", entry="card.jpg", home=home)
    return {"name": "hero-card", "version": 1, "file": "card.jpg"}


def test_instagram_media_can_be_a_preview_file_reviewed_before_anything_is_public(bundle, clock):
    home = _campaign(bundle)
    media = {"asset_id": "hero", "kind": "image", "alt_text": "A lime clog.", "preview": _published_preview(home)}
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[media]),
                                                                  "account": {"id": "1"}})
    assert saved["content"]["media"][0]["preview"]["file"] == "card.jpg"
    missing = {**media, "preview": {**media["preview"], "file": "other.jpg"}}
    with pytest.raises(publications.PublicationError, match="isn't published for this campaign") as refused:
        publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[missing]),
                                                              "account": {"id": "1"}})
    assert refused.value.status == 422
    wrong_kind = {**media, "kind": "video"}
    with pytest.raises(publications.PublicationError, match="is image/jpeg, not video"):
        publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[wrong_kind]),
                                                              "account": {"id": "1"}})
    assert platform_rules.check(_post("threads", media=[media])) == ([], [])
    # TikTok only fetches from the app's verified domain, so a preview file can't stand in there.
    errors, _ = platform_rules.check(_post("tiktok", media=[{**media, "kind": "video"}]))
    assert errors == ["TikTok fetches media from a public link: give every media item a public https `url`."]


def test_the_publisher_uploads_preview_media_through_the_composio_sandbox(bundle, clock, monkeypatch):
    import base64

    import httpx2

    from hermes_cli.oma_campaigns import media as publication_media
    from hermes_cli.oma_workspace import composio_files

    home = _campaign(bundle)
    item = {"asset_id": "hero", "kind": "image", "alt_text": "A lime clog.", "preview": _published_preview(home)}
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[item]),
                                                                  "account": {"id": "1"}})
    monkeypatch.setattr(composio_files, "CHUNK", 8)
    cells = []

    def run_cells(_home, batch):
        cells.extend(batch)
        return ["OMA_OK"] * (len(batch) - 1) + ['OMA_UPLOAD {"s3key": "session_scope/p1/files/abc", '
                                                '"s3_url": "https://backend.composio.dev/api/v3/sl/xyz", "error": ""}']

    def handler(request):
        assert request.method == "HEAD" and str(request.url) == "https://backend.composio.dev/api/v3/sl/xyz"
        return httpx2.Response(302, headers={"location": "https://temp.example.r2.cloudflarestorage.com/f?X-Amz-Expires=3600"})

    with pytest.raises(publications.PublicationError, match="Only the campaign publisher"):
        publication_media.upload(home, "demo", AUTHOR, saved["id"], 1, run_cells=run_cells)
    with pytest.raises(publications.PublicationError, match="isn't approved yet"):
        publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=run_cells)
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=saved["schedule_version"])
    uploaded = publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=run_cells,
                                        transport=httpx2.MockTransport(handler))
    assert uploaded == [{"asset_id": "hero", "kind": "image",
                         "file": {"name": "card.jpg", "mimetype": "image/jpeg", "s3key": "session_scope/p1/files/abc"},
                         "url": "https://temp.example.r2.cloudflarestorage.com/f?X-Amz-Expires=3600"}]
    # The file goes over in small base64 cells that rebuild it exactly, then one checked upload cell.
    chunks = [base64.b64decode(re.search(r"b64decode\('([^']*)'\)", cell).group(1)) for cell in cells[:-1]]
    assert b"".join(chunks) == b"\xff\xd8\xff\xe0 jpeg bytes" and len(chunks) == 2
    assert "'wb'" in cells[0] and all("'ab'" in cell for cell in cells[1:-1])
    assert "hashlib.md5" in cells[-1] and "upload_local_file" in cells[-1]
    with pytest.raises(publications.PublicationError, match="arrived incomplete"):
        publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1,
                                 run_cells=lambda _home, batch: ["OMA_OK"] * (len(batch) - 1) + ["OMA_MISMATCH"])
    with pytest.raises(publications.PublicationError, match="didn't store media hero: quota"):
        publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=lambda _home, batch: [
            'OMA_UPLOAD {"s3key": null, "s3_url": null, "error": "quota"}'])
    with pytest.raises(publications.PublicationError, match="Composio isn't connected") as unconnected:
        publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1)
    assert unconnected.value.status == 409


def test_approved_preview_media_goes_out_from_the_consoles_public_files(bundle, clock, monkeypatch, tmp_path):
    from hermes_cli.oma_campaigns import media as publication_media

    static = tmp_path / "static"
    static.mkdir()
    monkeypatch.setenv("OMA_STATIC_DIR", str(static))
    monkeypatch.setenv("OMA_CONSOLE_URL", "https://oma.example.com")
    home = _campaign(bundle)
    item = {"asset_id": "hero", "kind": "image", "alt_text": "A lime clog.", "preview": _published_preview(home)}
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[item]),
                                                                  "account": {"id": "1"}})
    with pytest.raises(publications.PublicationError, match="isn't approved yet"):
        publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1)
    assert list(static.iterdir()) == []  # Nothing is public before approval.
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=saved["schedule_version"])

    def no_sandbox(_home, _batch):
        raise AssertionError("A public Console needs no Composio upload.")

    uploaded = publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=no_sandbox)
    [entry] = uploaded
    assert entry.keys() == {"asset_id", "kind", "url"}
    file_id = re.fullmatch(r"https://oma\.example\.com/static/([a-f0-9]{32})/card\.jpg", entry["url"]).group(1)
    assert (static / file_id / "card.jpg").read_bytes() == b"\xff\xd8\xff\xe0 jpeg bytes"
    # A retry reuses the same link rather than publishing another copy.
    assert publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=no_sandbox) == uploaded
    assert [path.name for path in static.iterdir()] == [file_id]
    # A cover keeps its role, so the publisher passes it as the cover and not as another picture.
    from hermes_cli.oma_workspace import previews

    (home / "reel-out").mkdir()
    (home / "reel-out/cover.jpg").write_bytes(b"\xff\xd8\xff\xe0 cover bytes")
    previews.publish("demo", "reel", home / "reel-out", title="Reel", entry="cover.jpg", home=home)
    cover = {"asset_id": "cover", "kind": "image", "role": "cover",
             "preview": {"name": "reel", "version": 1, "file": "cover.jpg"}}
    saved = publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[VIDEO, cover]),
                                                                  "account": {"id": "1"}})
    publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=saved["schedule_version"])
    [entry] = publication_media.upload(home, "demo", PUBLISHER, saved["id"], 1, run_cells=no_sandbox)
    assert entry["role"] == "cover" and entry["url"].endswith("/cover.jpg")


def test_replies_can_go_out_without_approval_while_posts_still_wait(bundle, clock):
    home = _campaign(bundle)
    _home, source, cli = bundle
    reply = {"kind": "reply", "platform": "x", "content": {"text": "Yes, the rule starts January 1."},
             "target": {"id": "1890"}, "account": {"id": "1"}, "scheduled_at": publications._now()}
    held = publications.save_publication(home, "demo", AUTHOR, reply)
    assert held["status"] == "pending_approval" and held["task_id"] is None
    assert cli(["replies", "demo", "auto"]) == 0
    assert read_mapping(source / "campaigns/demo/config.yaml")["replies"] == "auto"
    sent = publications.save_publication(home, "demo", AUTHOR, reply)
    assert sent["status"] == "approved" and sent["approval"]["source"] == "automatic" and sent["task_id"]
    post = publications.save_publication(home, "demo", AUTHOR, {**_post("x"), "account": {"id": "1"}})
    assert post["status"] == "pending_approval" and post["task_id"] is None
    # The publisher is admitted to the automatically approved reply and may claim it.
    config = read_mapping(source / "campaigns/demo/config.yaml")
    directory = source / "campaigns/demo"
    assert publications.linked_publication_task(directory, sent["task_id"], require_human=True, config=config)
    assert not publications.linked_publication_task(directory, sent["task_id"], require_human=True)
    _task, token = _running_claim(home, sent)
    assert token
    # Only approve mode, only replies, and never what a person must approve.
    auto = {"mode": "approve", "replies": "auto"}
    assert publications.automatic_approval(auto, {"kind": "reply"})
    assert not publications.automatic_approval(auto, {"kind": "post"})
    assert not publications.automatic_approval({**auto, "mode": "control"}, {"kind": "reply"})
    assert not publications.automatic_approval({"mode": "approve"}, {"kind": "reply"})
    with pytest.raises(publications.PublicationError, match="Choose approve or auto"):
        publications.set_reply_approval(home, "demo", "sometimes")


def test_the_console_saves_reply_approval_with_the_mode(bundle, monkeypatch):
    from hashlib import sha256

    from hermes_cli.oma_workspace import server

    _home, source, _cli = bundle
    record = source / "campaigns/demo/config.yaml"
    commands = []
    monkeypatch.setattr(server, "run_campaign_command", lambda root, command, env: commands.append(command[3:]))
    revision = sha256(record.read_bytes()).hexdigest()
    saved = server.update_campaign_mode(source, "demo", {"revision": revision, "mode": "approve", "replies": "auto"})
    assert commands == [["mode", "demo", "approve", "--replies=auto"]]
    assert saved["replies"] == "approve" and saved["captchas"] == "ask"  # The stubbed commands wrote nothing.
    commands.clear()
    server.update_campaign_mode(source, "demo", {"revision": revision, "mode": "approve", "captchas": "skip"})
    assert commands == [["mode", "demo", "approve", "--captcha-directories=skip"]]
    commands.clear()
    # The owner's badge choice, asked once before the first start, saves the same way.
    assert saved["badges"] is None and saved["asksBadges"] is False
    server.update_campaign_mode(source, "demo", {"revision": revision, "mode": "approve", "badges": "owner"})
    assert commands == [["mode", "demo", "approve", "--badge-directories=owner"]]
    listing = record.read_bytes().replace(b"id: demo", b"id: demo\nplay: directory-listings\nbadge_directories: skip", 1)
    assert server.campaign_configuration(listing)["asksBadges"] and server.campaign_configuration(listing)["badges"] == "skip"
    commands.clear()
    server.update_campaign_mode(source, "demo", {"revision": revision, "mode": "yolo"})
    assert commands == [["mode", "demo", "yolo"]]
    for bad in ({"revision": revision, "mode": "approve", "replies": "sometimes"},
                {"revision": revision, "mode": "approve", "replies": "auto", "posts": "auto"},
                {"revision": revision, "mode": "approve", "captchas": "always"},
                {"revision": revision, "mode": "approve", "badges": "sometimes"}):
        with pytest.raises(server.WorkspaceError):
            server.update_campaign_mode(source, "demo", bad)


def _console_mode_change(bundle, monkeypatch, after_command=lambda: None):
    """The Console's save of a stopped campaign's mode, its commands run in this process."""
    from hashlib import sha256
    import subprocess

    from hermes_cli.oma_workspace import server

    _campaign(bundle)
    _home, source, cli = bundle
    assert cli(["lifecycle", "demo", "paused"]) == 0
    record = source / "campaigns/demo/config.yaml"

    def run(root, command, env):
        status = cli(command[3:])
        after_command()
        if status:
            raise subprocess.CalledProcessError(status, command[0])

    monkeypatch.setattr(server, "run_campaign_command", run)

    def save(**update):
        return server.update_campaign_mode(source, "demo", {"revision": sha256(record.read_bytes()).hexdigest(), **update})

    return save, record


def test_a_mode_and_its_publishing_settings_are_saved_whole_or_not_at_all(bundle, clock, monkeypatch):
    from contextlib import ExitStack

    from hermes_cli.oma_campaigns.install import _install_lock
    from hermes_cli.oma_workspace.errors import WorkspaceError

    started = []

    def start_another_operation():
        """Another campaign operation starts as soon as the Console's command ends, and is still running."""
        if not started:
            started.append(True)
            running.enter_context(_install_lock(record))

    save, record = _console_mode_change(bundle, monkeypatch, start_another_operation)
    with ExitStack() as running:
        saved = save(mode="yolo", replies="auto", captchas="skip", badges="github")
        assert (saved["mode"], saved["replies"], saved["captchas"], saved["badges"]) == ("yolo", "auto", "skip", "github")
        assert "github" in read_mapping(record)["integrations"]

        before = record.read_bytes()
        with pytest.raises(WorkspaceError, match="Could not change the campaign mode") as refused:
            save(mode="approve", replies="approve", captchas="ask")
        assert refused.value.status == 412 and record.read_bytes() == before


@pytest.mark.parametrize("module, failing, update", [
    # Control is saved before its schedules are parked, and a restart parks the rest.
    ("lifecycle", "_control_cron", {"mode": "control"}),
    # Listings that stopped at a CAPTCHA are queued again after the choice is saved.
    ("directory_existing", "unskip", {"mode": "yolo", "captchas": "ask"}),
])
def test_a_mode_that_was_saved_before_its_command_failed_is_never_told_as_refused(
        bundle, clock, monkeypatch, module, failing, update):
    import importlib

    from hermes_cli.oma_workspace.errors import WorkspaceError

    save, record = _console_mode_change(bundle, monkeypatch)

    def fail(*args, **kwargs):
        raise OSError("No space left on device")

    monkeypatch.setattr(importlib.import_module(f"hermes_cli.oma_campaigns.{module}"), failing, fail)
    with pytest.raises(WorkspaceError, match="Could not confirm the campaign mode. Reload its settings.") as unsure:
        save(**update)
    assert unsure.value.status == 503 and read_mapping(record)["mode"] == update["mode"]


def test_a_post_carries_its_own_id_in_its_link(bundle, clock):
    home = _campaign(bundle, "yolo")
    text = "We cut the export to one click. https://clogs.example/?utm_content={publication_id}"
    draft = {**_post("threads", text, media=[IMAGE]), "scheduled_at": "2035-01-01T01:00:00Z"}
    first = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": ACCOUNTS[0]})
    # OMA approves this one at once, so the id is right in the very words that go out.
    assert first["status"] == "approved"
    assert first["content"]["text"].endswith("utm_content=" + first["id"])
    # The same post for a second account is still one post, though each link carries its own id.
    second = publications.save_publication(home, "demo", AUTHOR, {**draft, "account": ACCOUNTS[1]})
    assert second["content"]["text"].endswith("utm_content=" + second["id"]) and second["id"] != first["id"]


def test_a_writer_hears_that_readers_would_see_the_tracking_tags(bundle, clock):
    home = _campaign(bundle)
    def advice(link):
        saved = publications.save_publication(home, "demo", AUTHOR, {
            **_post("x", f"Clogs in lime are back.\n---\nSee them: {link}"), "account": {"id": "1"}})
        return [text for text in saved.get("warnings", []) if "Readers see the tracking tags" in text]

    assert advice("https://clogs.example/lime?utm_source=x&utm_content=9f2c") != []
    assert advice("https://clogs.example/lime?ref=lime-x") == []


@pytest.mark.parametrize("platform", sorted(platform_rules.rules()))
def test_every_platform_warns_of_tracking_tags_in_a_post(platform):
    def advice(link):
        draft = {"platform": platform, "kind": "post", "delivery": "person", "content": {"text": f"Clogs: {link}"}}
        return [text for text in platform_rules.check(draft)[1] if "Readers see the tracking tags" in text]

    assert advice("https://clogs.example/lime?utm_source=social") != []
    assert advice("https://clogs.example/lime?ref=lime") == []


def test_every_post_gets_its_own_image_or_video(bundle, clock):
    from hermes_cli.oma_workspace import previews

    home = _campaign(bundle)
    media = {"asset_id": "hero", "kind": "image", "alt_text": "A lime clog.", "preview": _published_preview(home)}
    first = publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[media]), "account": {"id": "1"}})
    # The same bytes under another preview name are the same picture.
    copy = home / "copy-out"
    copy.mkdir()
    (copy / "again.jpg").write_bytes(b"\xff\xd8\xff\xe0 jpeg bytes")
    previews.publish("demo", "hero-again", copy, title="Hero again", entry="again.jpg", home=home)
    again = {**media, "asset_id": "again", "preview": {"name": "hero-again", "version": 1, "file": "again.jpg"}}
    for reused in (media, again):
        with pytest.raises(publications.PublicationError, match=f"already used by publication {first['id']}") as refused:
            publications.save_publication(home, "demo", AUTHOR, {**_post("threads", "Another post", media=[reused]),
                                                                  "account": {"id": "1"}})
        assert refused.value.status == 422
    with pytest.raises(publications.PublicationError, match="same file as hero in this post"):
        publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", media=[media, again]), "account": {"id": "1"}})
    linked = {"asset_id": "web", "kind": "image", "alt_text": "Shot", "url": "https://cdn.example.com/shot.jpg"}
    publications.save_publication(home, "demo", AUTHOR, {**_post("threads", media=[linked]), "account": {"id": "1"}})
    with pytest.raises(publications.PublicationError, match="already used"):
        publications.save_publication(home, "demo", AUTHOR, {**_post("threads", "Another post", media=[linked]),
                                                             "account": {"id": "1"}})
    # The very same post saved for a second account is one post with two destinations.
    assert publications.save_publication(home, "demo", AUTHOR, {**_post("threads", media=[linked]), "account": {"id": "2"}})
    # A new revision of the same post keeps its media, and a deleted post frees it.
    publications.save_publication(home, "demo", AUTHOR, {**_post("instagram", text="New words", media=[media]),
                                                         "account": {"id": "1"}}, publication_id=first["id"], revision=1)
    publications.delete_publication(home, "demo", first["id"], 2, "operator")
    assert publications.save_publication(home, "demo", AUTHOR, {**_post("threads", "Another post", media=[media]),
                                                                "account": {"id": "1"}})
