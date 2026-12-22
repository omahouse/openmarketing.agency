"""Someone who comes back to a chat gets one short hello, not the pile; the agent knows what waits."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from gateway import oma_chat_arrival, oma_chat_notes
from gateway.config import GatewayConfig, Platform, PlatformConfig
from gateway.oma_notifications import OmaNotifications
from gateway.platforms.base import SendResult
from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_replace
from hermes_cli.kanban_db_connect import connect_closing
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
USER, BOARD = "123456789", "campaign-demo"


@pytest.fixture
def chat(bundle):
    home, _, main = bundle
    assert main(["install", "demo"]) == 0
    atomic_config_replace(home / "config.yaml", {"gateway": {"oma_notifications": {"destinations": [
        {"platform": "telegram", "chat_id": USER, "user_id": USER, "allow_actions": True}]}}})
    send = AsyncMock(return_value=SendResult(success=True, message_id="m1"))
    runner = SimpleNamespace(
        config=GatewayConfig(platforms={Platform.TELEGRAM: PlatformConfig(enabled=True)}),
        adapters={Platform.TELEGRAM: SimpleNamespace(send=send)},
        _thread_metadata_for_target=lambda *_args, **_kwargs: None)
    return home, runner, send


def ask(count: int) -> None:
    with connect_closing(board=BOARD) as conn:
        for number in range(count):
            task = kanban_db.create_task(conn, title=f"Pick store {number}", assignee="demo__worker")
            assert kanban_db.block_task(conn, task, kind="needs_input", reason="Oslo or Bergen?")


def texts(send) -> list[str]:
    return [call.args[1] for call in send.await_args_list]


@pytest.mark.asyncio
async def test_a_pile_becomes_one_hello_and_never_comes_back(chat):
    home, runner, send = chat
    ask(12)
    notifications = OmaNotifications(home)
    # Nobody opened the bot yet: one try per pass, and the pile is not spent.
    send.return_value = SendResult(success=False)
    await notifications.tick(runner)
    assert send.await_count == 1
    send.reset_mock()
    send.return_value = SendResult(success=True, message_id="m1")
    await notifications.tick(runner)
    [hello] = texts(send)
    assert hello == ("👋 Hi, it's OMA, your marketing teammate. 12 questions wait for you.\n\n"
                     "👉 Shall we start with the most urgent one?")
    assert [note["content"] for note in oma_chat_notes.take(home, "telegram", USER)] == [hello]
    await notifications.tick(runner)
    assert send.await_count == 1
    # New work after it goes out as usual.
    ask(1)
    await notifications.tick(runner)
    assert any("A task is blocked" in text for text in texts(send)[1:])


@pytest.mark.asyncio
async def test_someone_who_is_here_or_has_little_waiting_gets_the_alerts(chat):
    home, runner, send = chat
    ask(3)
    await OmaNotifications(home).tick(runner)
    assert not any("👋" in text for text in texts(send))
    oma_chat_arrival.visit(home, "telegram", USER)
    oma_chat_arrival.settled(home, "telegram", USER)
    ask(5)
    await OmaNotifications(home).tick(runner)
    assert not any("👋" in text for text in texts(send)) and sum("blocked" in text for text in texts(send)) >= 8


@pytest.mark.asyncio
async def test_start_always_gets_a_hello_also_at_night(chat, monkeypatch):
    home, runner, send = chat
    monkeypatch.setattr("hermes_cli.oma_workspace.preferences.AlertPolicy.holds",
                        lambda self, kind, *, direct_chat: direct_chat)
    ask(6)
    await OmaNotifications(home).tick(runner)
    send.assert_not_awaited()
    oma_chat_arrival.visit(home, "telegram", USER, started=True)
    await OmaNotifications(home).tick(runner)
    await OmaNotifications(home).tick(runner)
    assert len(texts(send)) == 1 and "6 questions wait for you" in texts(send)[0]


def test_writing_after_days_away_still_owes_the_hello(chat):
    home, _, _ = chat

    def due(pile: int, now: float) -> str:
        return oma_chat_arrival.hello_due(home, "telegram", USER, pile, now=now)

    oma_chat_arrival.visit(home, "telegram", USER, now=1000)
    oma_chat_arrival.settled(home, "telegram", USER)
    assert due(9, 1000 + 3600) == "" and due(9, 1000 + 90000) == "back" and due(2, 1000 + 90000) == ""
    oma_chat_arrival.visit(home, "telegram", USER, now=1000 + 90000)
    assert due(9, 1000 + 90001) == "back"
    assert oma_chat_arrival.hello(home, "telegram", USER, {"approval": 14, "blocker": 1, "launch": 2}) == (
        "👋 Welcome back! 14 drafts and 1 question wait for you.\n\n👉 Shall we start with the most urgent one?")
    assert "Nothing needs you" in oma_chat_arrival.hello(home, "telegram", USER, {})


@pytest.mark.asyncio
async def test_the_agent_gets_a_small_note_only_when_it_changed(chat, monkeypatch):
    home, _, _ = chat
    monkeypatch.setattr(oma_chat_notes, "alert_home", lambda _source: home)
    source = SimpleNamespace(platform=Platform.TELEGRAM, chat_id=USER)
    assert await oma_chat_arrival.context_note(source, "s1") == ""
    ask(12)
    note = await oma_chat_arrival.context_note(source, "s1")
    assert "Open questions: 12." in note and note.count("\n- demo t_") == 5 and len(note) < 1800
    assert await oma_chat_arrival.context_note(source, "s1") == ""
    assert await oma_chat_arrival.context_note(source, "s2") == note
