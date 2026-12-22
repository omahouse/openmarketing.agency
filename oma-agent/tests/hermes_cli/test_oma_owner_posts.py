"""The owner changes posts from the chat: what can be taken back happens at once, and what sends a post out waits for
their tap on a card made for that exact version."""

import io
import json

import pytest

from gateway import oma_alert_actions as actions
from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import owner_posts, publications
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace.attention import read_attention
from tests import oma_campaign_fixtures
from tests.hermes_cli.test_oma_blocked_publications import _approved, _blocked, _card, _listed, clock
from tests.hermes_cli.test_oma_social_publishing import AUTHOR, _campaign, _post

bundle = oma_campaign_fixtures.bundle
LATER = "2035-01-05T09:00:00+00:00"


@pytest.fixture
def home(bundle, clock, monkeypatch):
    home = _campaign(bundle)
    config = home / "config.yaml"
    atomic_config_write(config, {**(read_mapping(config) if config.exists() else {}), "timezone": "Asia/Kathmandu"})
    for key, value in {"PLATFORM": "telegram", "CHAT_ID": "42", "ACTOR_NAME": "Ana"}.items():
        monkeypatch.setenv(f"HERMES_SESSION_{key}", value)
    return home


@pytest.fixture
def say(bundle, home, capsys, monkeypatch):
    _, _, cli = bundle

    def run(*args, text="", ok=True):
        monkeypatch.setattr("sys.stdin", io.StringIO(text))
        capsys.readouterr()
        assert (cli(list(args)) == 0) is ok
        output = capsys.readouterr()
        return json.loads(output.out) if ok else output.err

    return run


def _draft(home, text="Exact words.", at=LATER) -> str:
    return publications.save_publication(home, "demo", AUTHOR, {**_post("x", text), "account": {"id": "1"},
                                                                "scheduled_at": at})["id"]


def _tap(home, item) -> actions.ActionResult:
    record = {"kind": "post_card", "key": json.loads(json.dumps(item.key)), "schedule_version": item.schedule_version}
    return actions._apply(home, record, "Ana (telegram)", "post", "")


def _cards(home) -> list:
    return read_attention(home, "post_card")[0]


def test_move_uses_the_owners_clock_and_brings_a_new_card(home, say):
    ident = _draft(home)
    moved = say("post", "move", "demo", ident, "--to", "2035-01-07T09:00")
    assert _listed(home, ident)["scheduled_at"] == "2035-01-07T03:15:00+00:00"
    assert "09:00 (Asia/Kathmandu)" in moved["post"]["goes_out"] and _listed(home, ident)["status"] == "pending_approval"
    [card] = _cards(home)
    assert card.key[3] == "approve" and card.chat == ("telegram", "42")
    assert "future" in say("post", "move", "demo", ident, "--to", "2034-01-07T09:00", ok=False)
    assert "Give the time" in say("post", "move", "demo", ident, "--to", "monday", ok=False)


def test_an_approved_post_moves_and_stays_approved(home, say):
    ident = _approved(home, LATER)["id"]
    say("post", "move", "demo", ident, "--to", "2035-01-08T09:00+00:00")
    item = _listed(home, ident)
    assert (item["status"], item["scheduled_at"]) == ("approved", "2035-01-08T09:00:00+00:00") and not _cards(home)


@pytest.mark.parametrize("approved", [False, True])
def test_a_cancelled_post_comes_back_and_waits_for_approval(home, say, approved):
    ident = _approved(home, LATER)["id"] if approved else _draft(home)
    say("post", "cancel", "demo", ident, "--reason", "Wrong week")
    [stopped] = say("posts")["stopped"]
    assert (stopped["id"], stopped["by"], stopped["why"].strip("“”")) == (
        ident, "Ana (telegram)", "Wrong week")
    assert say("posts", "demo")["open"] == []
    say("post", "restore", "demo", ident)
    assert _listed(home, ident)["status"] == "pending_approval" and len(_cards(home)) == 1


def test_edit_and_undo_leave_the_post_waiting(home, say):
    ident = _draft(home)
    say("post", "edit", "demo", ident, text="Shorter; $(words) stay text.")
    item = _listed(home, ident)
    assert (item["status"], item["revision"], item["content"]["text"]) == (
        "pending_approval", 2, "Shorter; $(words) stay text.")
    approved = _approved(home, LATER)["id"]
    say("post", "undo-approval", "demo", approved)
    assert _listed(home, approved)["status"] == "pending_approval"


@pytest.mark.parametrize("what", ["approve", "now"])
def test_only_the_tap_sends_a_post(home, say, what):
    ident = _draft(home)
    say("post", "ask", "demo", ident, what)
    assert _listed(home, ident)["status"] == "pending_approval"
    [card] = _cards(home)
    alert = actions.build_alert("post_card", card, "")
    assert "Exact words." in alert.text and [button.action for button in alert.buttons] == ["post"]
    result = _tap(home, card)
    item = _listed(home, ident)
    assert result.ok and item["status"] == "approved" and item["approval"]["by"] == "Ana (telegram)"
    assert item["scheduled_at"] == (LATER if what == "approve" else None)
    assert not _tap(home, card).ok


@pytest.mark.parametrize("change", ["words", "time"])
def test_a_card_of_an_older_version_is_dead(home, say, change):
    ident = _draft(home)
    say("post", "ask", "demo", ident, "now")
    [card] = _cards(home)
    if change == "words":
        say("post", "edit", "demo", ident, text="Other words.")
    else:
        say("post", "move", "demo", ident, "--to", "2035-01-09T09:00")
    result = _tap(home, card)
    assert not result.ok and "new card" in result.message and _listed(home, ident)["status"] == "pending_approval"
    assert [item.key[3] for item in _cards(home)] == ["approve"]


def test_a_stopped_post_is_tried_again_by_tap_only(home, say):
    item = _blocked(home)
    assert "can't be sent now" in say("post", "ask", "demo", item["id"], "now", ok=False)
    say("post", "ask", "demo", item["id"], "retry")
    assert _card(item["task_id"]).status == "blocked"
    [card] = _cards(home)
    assert _tap(home, card).ok and _card(item["task_id"]).status == "ready"
    assert not _tap(home, card).ok


def test_only_the_owners_chat_may(home, say, monkeypatch):
    ident = _draft(home)
    for name in ("HERMES_KANBAN_TASK", "HERMES_CRON_SESSION"):
        with monkeypatch.context() as run:
            run.setenv(name, "1")
            for command in (["posts"], ["post", "cancel", "demo", ident], ["post", "ask", "demo", ident, "now"]):
                assert "Only the default agent" in say(*command, ok=False)
    with monkeypatch.context() as run:
        run.setenv("HERMES_HOME", str(home / "profiles" / "demo__worker"))
        with pytest.raises(ValueError, match="Only the default agent"):
            owner_posts.owner_chat_actor()
    assert _listed(home, ident)["status"] == "pending_approval" and not _cards(home)


def test_a_console_chat_gets_the_link_and_an_old_request_no_card(home, say, monkeypatch):
    ident = _draft(home)
    say("post", "ask", "demo", ident, "approve")
    now = owner_posts.time.time()
    monkeypatch.setattr(owner_posts.time, "time", lambda: now + owner_posts.CARD_LIFE)
    assert not _cards(home)
    monkeypatch.setenv("HERMES_SESSION_PLATFORM", "api_server")
    assert f"/approvals/demo/{ident}" in say("post", "ask", "demo", ident, "approve")["card"]
    assert not _cards(home)
