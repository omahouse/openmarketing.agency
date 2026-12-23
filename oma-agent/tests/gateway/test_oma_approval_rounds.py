"""Drafts reach the owner together at their approval time; replies and what can't wait come as they are."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from zoneinfo import ZoneInfo

import pytest

from gateway import oma_chat_arrival
from gateway.config import GatewayConfig, Platform, PlatformConfig
from gateway.oma_alert_actions import act
from gateway.oma_notifications import OmaNotifications
from gateway.platforms.base import SendResult
from hermes_cli.config import atomic_config_replace
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import planned_posts, publications
from hermes_cli.oma_workspace import approval_rounds, preferences
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
USER, CHAT, WRITER = "123456789", "telegram:123456789", "demo__worker"
# Monday 1 January 2035, 11:00 in Kathmandu (UTC+05:45): the day's approval time, 10:00, has passed.
MONDAY = datetime(2035, 1, 1, 5, 15, tzinfo=UTC)


class Desk:
    """A workspace, its clock and the owner's Telegram chat."""

    def __init__(self, home, monkeypatch):
        self.home, self.at, self.sent, self.fails = home, MONDAY, [], False
        monkeypatch.setattr(publications, "_now", lambda: self.at.isoformat())
        monkeypatch.setattr(preferences, "owner_now", lambda _home: self.at.astimezone(ZoneInfo("Asia/Kathmandu")))

        async def alert(chat, alert, metadata=None):
            if self.fails:
                return SendResult(success=False)
            self.sent.append(alert)
            return SendResult(success=True, message_id=str(len(self.sent)))

        adapter = SimpleNamespace(send=AsyncMock(return_value=SendResult(success=True, message_id="t")), send_oma_alert=alert)
        self.runner = SimpleNamespace(
            config=GatewayConfig(platforms={Platform.TELEGRAM: PlatformConfig(enabled=True)}),
            adapters={Platform.TELEGRAM: adapter}, _thread_metadata_for_target=lambda *_a, **_k: None)

    def go(self, day, clock):
        """To a time on the owner's clock in January 2035."""
        self.at = datetime.fromisoformat(f"2035-01-{day:02}T{clock}:00+05:45").astimezone(UTC)

    async def tick(self):
        before = len(self.sent)
        await OmaNotifications(self.home).tick(self.runner)
        return self.sent[before:]

    def save(self, when, text, planned=None, **fields):
        return publications.save_publication(self.home, "demo", WRITER, {
            "kind": "post", "platform": "x", "account": {"id": "fixture"}, "content": {"text": text},
            "scheduled_at": when, **fields}, planned=planned)

    def plan(self, *times):
        revision = planned_posts.list_planned(self.home, "demo")["revision"]
        listed = planned_posts.add_planned(self.home, "demo", revision, [
            {"go_live_at": at, "platform": "x", "account": {"id": "fixture"}} for at in times])
        return {item["go_live_at"][:16]: item["id"] for item in listed["posts"]}

    def draft(self, post, when, text):
        return self.save(when, text, planned=post)

    def of(self, publication):
        return publications.list_publications(self.home, "demo", id=publication["id"])["publications"][0]


@pytest.fixture
def desk(bundle, monkeypatch):
    home, _source, cli = bundle
    atomic_config_replace(home / "config.yaml", {
        "timezone": "Asia/Kathmandu", "model": "provider/test-model",
        "gateway": {"oma_notifications": {"console_url": "https://oma.example.test", "destinations": [
            {"platform": "telegram", "chat_id": USER, "user_id": USER, "allow_actions": True}]}}})
    assert cli(["install", "demo"]) == 0 and cli(["lifecycle", "demo", "resumed"]) == 0
    oma_chat_arrival.visit(home, "telegram", USER)
    oma_chat_arrival.settled(home, "telegram", USER)
    desk = Desk(home, monkeypatch)
    assert approval_rounds.due(home, CHAT, quiet=False) is None  # a chat's first round is the next one
    return desk


TUESDAY_NOON, TUESDAY_LATE = "2035-01-02T12:00:00+05:45", "2035-01-02T18:00:00+05:45"


async def _two_drafts(desk):
    posts = desk.plan(TUESDAY_NOON, TUESDAY_LATE)
    return (desk.draft(posts["2035-01-02T12:00"], TUESDAY_NOON, "First post"),
            desk.draft(posts["2035-01-02T18:00"], TUESDAY_LATE, "Second post"))


@pytest.mark.asyncio
async def test_a_days_drafts_come_in_one_message_and_one_tap_approves_them(desk):
    first, second = await _two_drafts(desk)
    assert await desk.tick() == []
    desk.go(2, "09:59")
    assert await desk.tick() == []
    desk.go(2, "10:00")
    [message] = await desk.tick()
    assert message.text.startswith("📝 2 things for your OK\n\n1. X · Tue 12:00 · Demo\nFirst post\n\n2. X · Tue 18:00")
    assert [button.label for button in message.buttons] == ["Approve all 2", "Show one by one"]
    assert await desk.tick() == []
    done = await act("telegram", USER, "Ana", "approve", message.code)
    assert done.ok and "2 approved by Ana" in done.message
    assert [desk.of(item)["status"] for item in (first, second)] == ["approved", "approved"]


@pytest.mark.asyncio
async def test_approve_all_covers_only_what_the_message_showed(desk):
    first, second = await _two_drafts(desk)
    desk.go(2, "10:00")
    [message] = await desk.tick()
    publications.edit_publication(desk.home, "demo", second["id"], 1, "owner", "Other words")
    done = await act("telegram", USER, "Ana", "approve", message.code)
    assert "1 approved" in done.message and "Still waiting for you" in done.message
    assert (desk.of(first)["status"], desk.of(second)["status"]) == ("approved", "pending_approval")


@pytest.mark.asyncio
async def test_show_one_by_one_sends_each_with_its_own_button(desk):
    await _two_drafts(desk)
    desk.go(2, "10:00")
    [message] = await desk.tick()
    assert (await act("telegram", USER, "Ana", "each", message.code)).ok
    assert [alert.kind for alert in await desk.tick()] == ["approval", "approval"]
    assert await desk.tick() == []


@pytest.mark.asyncio
async def test_replies_and_posts_that_cannot_wait_come_at_once(desk):
    desk.save(desk.at.isoformat(), "Thanks!", kind="reply", target={"id": "9", "url": "https://x.com/a/status/9", "text": "Hi"})
    desk.save("2035-01-01T18:00:00+05:45", "The owner asked for this tonight")
    desk.save("2035-01-04T18:00:00+05:45", "This one can wait")
    assert len(await desk.tick()) == 2
    desk.go(2, "10:00")
    [message] = await desk.tick()
    assert "This one can wait" in message.text


@pytest.mark.asyncio
async def test_a_draft_its_round_showed_does_not_come_again_on_its_day(desk):
    desk.save("2035-01-04T18:00:00+05:45", "Nobody planned this one")
    desk.go(2, "10:00")
    assert len(await desk.tick()) == 1
    desk.go(4, "10:30")
    assert await desk.tick() == []


@pytest.mark.asyncio
async def test_the_message_waits_up_to_an_hour_for_a_draft_still_being_made(desk):
    posts = desk.plan(TUESDAY_NOON, TUESDAY_LATE)
    desk.go(1, "16:00")
    with connect_closing(board="campaign-demo") as conn:
        assert planned_posts.queue_due_planning(conn)
    desk.draft(posts["2035-01-02T12:00"], TUESDAY_NOON, "First post")
    desk.go(2, "10:00")
    assert await desk.tick() == []
    desk.go(2, "11:00")
    [message] = await desk.tick()
    assert "1 thing for your OK" in message.text
    assert (await act("telegram", USER, "Ana", "approve", message.code)).ok
    # The late one is not asked for by itself. It moves to its account's next free day and comes with the next round.
    late = desk.draft(posts["2035-01-02T18:00"], TUESDAY_LATE, "Second post")
    desk.go(2, "12:00")
    assert await desk.tick() == []
    desk.go(3, "10:00")
    [message] = await desk.tick()
    assert "X · Wed 18:00 · Demo\nSecond post" in message.text
    assert datetime.fromisoformat(desk.of(late)["scheduled_at"]) == datetime.fromisoformat("2035-01-03T18:00:00+05:45")


@pytest.mark.asyncio
async def test_an_unanswered_round_is_not_repeated_until_something_new_comes(desk):
    first, _second = await _two_drafts(desk)
    desk.go(2, "10:00")
    [message] = await desk.tick()
    for day in (3, 4):
        desk.go(day, "10:00")
        assert await desk.tick() == []
    # Approved late, a post whose time went by goes out on the next free day instead of being refused.
    desk.go(4, "13:00")
    done = await act("telegram", USER, "Ana", "approve", message.code)
    assert "2 approved" in done.message and "go out later" in done.message
    assert datetime.fromisoformat(desk.of(first)["scheduled_at"]) > desk.at


@pytest.mark.asyncio
async def test_a_failed_round_is_sent_again(desk):
    await _two_drafts(desk)
    desk.go(2, "10:00")
    desk.fails = True
    assert await desk.tick() == []
    desk.fails = False
    assert len(await desk.tick()) == 1


@pytest.mark.asyncio
async def test_the_owner_can_have_each_draft_as_it_comes(desk):
    preferences.set_approvals(desk.home, ["each"])
    desk.save(TUESDAY_NOON, "First post")
    assert [alert.kind for alert in await desk.tick()] == ["approval"]


@pytest.mark.parametrize(("words", "saved"), [
    (["9:00", "17:00"], {"times": ["09:00", "17:00"]}), (["Monday", "thu", "10:00"], {"times": ["10:00"], "days": ["mon", "thu"]}),
    (["each"], "each"), (["default"], {"times": ["10:00"]})])
def test_the_owner_chooses_when_drafts_come(desk, words, saved):
    preferences.set_approvals(desk.home, words)
    assert preferences.read(desk.home)["approvals"] == saved


@pytest.mark.parametrize("words", [["soon"], ["25:00"], ["mon"], ["default", "10:00"], ["1:00", "2:00", "3:00", "4:00", "5:00"]])
def test_a_time_that_makes_no_sense_is_refused(desk, words):
    with pytest.raises(ValueError):
        preferences.set_approvals(desk.home, words)


def test_the_message_never_offers_to_approve_a_draft_it_does_not_show(desk, monkeypatch):
    from hermes_cli.oma_workspace.attention import read_attention

    words = ("clog", "charm", "sole", "strap", "lace", "heel", "toe", "sock", "boot", "sandal", "loafer", "slipper")
    for hour, word in enumerate(words):
        desk.save(f"2035-01-02T{hour + 12}:00:00+05:45", f"{word} " * 50)
    desk.go(2, "10:00")
    items = read_attention(desk.home, "approval")[0]
    message = approval_rounds.compose(desk.home, "discord:1", desk.at, items)
    shown = len(message.key) - 3
    assert 0 < shown < 12 and len(message.text) < 1700 and f"{12 - shown} more wait in Approvals" in message.text
    approval_rounds.close(desk.home, "discord:1", desk.at, message)
    rest = approval_rounds.compose(desk.home, "discord:1", desk.at + timedelta(days=1), items)
    seen = {entry[1] for entry in message.key[3:]}
    new = [entry[1] not in seen for entry in rest.key[3:]]
    assert new[0] and new == sorted(new, reverse=True)  # what the owner has not seen comes first
    # Once each was shown, nothing is news, however many messages that took.
    for day in range(1, 12):
        if (message := approval_rounds.compose(desk.home, "discord:1", desk.at + timedelta(days=day), items)) is None:
            break
        approval_rounds.close(desk.home, "discord:1", desk.at, message)
    assert message is None
