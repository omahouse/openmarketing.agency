"""Blocked tasks go to the owner's chat agent as one group; code keeps the limits, the summary and the safety net."""

import asyncio
from datetime import datetime
import time

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
import pytest

from gateway import oma_chat_desk, session_automation
from gateway.config import Platform
from gateway.oma_chat_delivery import WAKE_TEXT
from gateway.oma_notifications import OmaNotifications
from gateway.platforms.base import SendResult
from gateway.platforms.event import MessageEvent
from gateway.session_context import _SESSION_TURN_EVENT, clear_session_vars, get_session_env, set_session_vars
from gateway.session_results import execution_result
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.owner_posts import owner_chat_actor
from hermes_cli.oma_workspace import chat_desk, preferences
from hermes_cli.oma_workspace.attention import read_attention
from persistence.core.errors import AuthorityRefusal
from tests.gateway.test_automation_notification_category import _native_owner
from tests.gateway.test_oma_notifications import (  # workspace and its bundle are fixtures
    USER, _telegram_runner, bundle, configure, workspace,
)
from tests.waiting import async_wait_until

__all__ = ["bundle", "workspace"]


@pytest.fixture
def desk(workspace, monkeypatch):
    """The owner's chat with a running conversation: what the agent was handed, what the chat got, and a clock."""
    home, _source, _task = workspace
    configure(home, allow_actions=True)
    monkeypatch.setattr(preferences, "owner_now", lambda _home: None)
    monkeypatch.setattr(oma_chat_desk, "owner_now", lambda _home: None)

    class Desk:
        turns: list = []
        texts: list = []
        cards: list = []
        take = True
        now = time.time()

        def tasks(self):
            return {ref: task["state"] for ref, task in chat_desk.load(home)["tasks"].items()}

        async def pass_(self, minutes=0):
            self.now += minutes * 60
            await OmaNotifications(home).tick(runner)

    state = Desk()
    state.home, state.turns, state.texts, state.cards = home, [], [], []

    async def send(chat, text, **kwargs):
        if chat == USER:
            state.texts.append(text)
        return SendResult(success=True)

    async def send_card(chat, alert, **kwargs):
        if chat == USER and alert.kind == "blocker":
            state.cards.append(alert)
        return SendResult(success=True, message_id="1")

    async def wake(_runner, _adapter, _source, text, producer):
        if isinstance(state.take, Exception):
            raise state.take
        if state.take:
            state.turns.append(text)
        return state.take

    runner = _telegram_runner(send=send, send_oma_alert=send_card)
    monkeypatch.setattr(oma_chat_desk.time, "time", lambda: state.now)
    monkeypatch.setattr(oma_chat_desk, "_conversation", lambda _runner, target: target.chat_id == USER or None)
    monkeypatch.setattr(session_automation, "admit_route_wake", wake)
    return state


def _block(title: str) -> str:
    with connect_closing(board="default") as conn:
        task = kanban_db.create_task(conn, title=title, assignee="worker")
        assert kanban_db.block_task(conn, task, kind="needs_input", reason=f"{title}?")
    return task


@pytest.mark.asyncio
async def test_new_blocks_go_to_the_agent_as_one_group_and_not_as_alerts(desk):
    _block("Pick a channel")
    await desk.pass_()
    await desk.pass_(1)
    [turn] = desk.turns
    assert "Pick a channel?" in turn and "Choose the correct account." in turn and not desk.cards
    assert set(desk.tasks().values()) == {"given"}
    _block("Pick a colour")
    await desk.pass_(1)
    assert len(desk.turns) == 1  # the next group waits
    await desk.pass_(20)
    assert len(desk.turns) == 2 and "Pick a colour?" in desk.turns[1] and "Pick a channel?" not in desk.turns[1]


@pytest.mark.asyncio
async def test_a_task_without_a_decision_still_comes_as_an_alert_once(desk):
    await desk.pass_()
    await desk.pass_(29)
    assert not desk.cards
    await desk.pass_(1)
    await desk.pass_(60)
    assert len(desk.cards) == 1 and list(desk.tasks().values()) == ["told"]


@pytest.mark.asyncio
@pytest.mark.parametrize(("take", "minutes"), [(False, 0), (AuthorityRefusal("queue_full"), 75)])
async def test_a_turn_that_cannot_run_leaves_the_plain_alert(desk, take, minutes):
    desk.take = take
    await desk.pass_()
    assert len(desk.cards) == (0 if minutes else 1)
    if minutes:
        await desk.pass_(minutes)
    await desk.pass_(1)
    assert len(desk.cards) == 1 and not desk.turns


@pytest.mark.asyncio
async def test_held_tasks_come_in_one_daily_summary_in_the_agents_words(desk):
    await desk.pass_()
    [ref] = desk.tasks()
    chat_desk.decide(desk.home, "hold", ref, "Choose the brand's account")
    before = len(desk.texts)
    await desk.pass_(60)
    assert len(desk.texts) == before
    desk.now = time.time() + 21 * 3600
    await desk.pass_()
    await desk.pass_(26 * 60)
    [text] = desk.texts[before:]
    assert "1. Choose the brand's account" in text and "draft" in text and not desk.cards


@pytest.mark.asyncio
async def test_a_solved_task_is_never_mentioned(desk, workspace):
    await desk.pass_()
    [ref] = desk.tasks()
    chat_desk.decide(desk.home, "hold", ref, "Choose the account")
    with connect_closing(board="default") as conn:
        assert kanban_db.unblock_task(conn, workspace[2])
    before = len(desk.texts)
    _block("Something else")
    await desk.pass_(30 * 60)
    assert ref not in desk.tasks() and not any("Choose the account" in text for text in desk.texts[before:])


@pytest.mark.asyncio
async def test_the_team_lead_looks_first_but_not_forever(desk, monkeypatch):
    monkeypatch.setattr(chat_desk, "lead_still_checks", lambda _key: True)
    await desk.pass_()
    await desk.pass_(44)
    assert not desk.turns and not desk.cards
    await desk.pass_(1)
    assert len(desk.turns) == 1


def test_two_questions_at_most_wait_between_summaries(workspace):
    home = workspace[0]
    for number in (1, 2):
        chat_desk.decide(home, "ask", f"board/task{number}/1", "Which one?", chat="telegram:1")
    with pytest.raises(ValueError, match="Hold this one"):
        chat_desk.decide(home, "ask", "board/task3/1", "Which one?", chat="telegram:1")
    chat_desk.decide(home, "hold", "board/task3/1", "Which one?", chat="telegram:1")
    chat_desk.decide(home, "ask", "board/task1/1", "Which one, again?", chat="telegram:1")
    for ref, say in (("board/task1", "x"), ("../x/1", "x"), ("board/task1/1", " ")):
        with pytest.raises(ValueError):
            chat_desk.decide(home, "hold", ref, say, chat="telegram:1")


@pytest.mark.parametrize(("local", "quiet", "last", "held", "due"), [
    ("10:00", {"from": "21:00", "to": "10:00"}, 24, 1, True), ("11:59", {"from": "21:00", "to": "10:00"}, 24, 1, True),
    ("14:00", {"from": "21:00", "to": "10:00"}, 24, 1, False), ("10:30", {"from": "21:00", "to": "10:00"}, 1, 1, False),
    ("14:00", {"from": "21:00", "to": "10:00"}, 48, 26, True), ("09:30", None, 24, 1, True),
    (None, None, 48, 19, False), (None, None, 48, 20, True),
])
def test_the_summary_comes_once_a_day_when_the_quiet_hours_end(local, quiet, last, held, due):
    now = 1_000_000.0
    at = datetime.fromisoformat(f"2035-01-02T{local}:00") if local else None
    assert chat_desk.summary_due({"summary_at": now - last * 3600}, now - held * 3600, now, at, quiet) is due


@pytest.mark.asyncio
async def test_the_group_joins_the_real_conversation_as_a_turn_nobody_wrote(tmp_path, monkeypatch, workspace):
    home = workspace[0]
    runner, authority, adapter, source, metadata = await _native_owner(tmp_path / "gateway", monkeypatch, "human-1")
    try:
        from gateway.oma_notifications import Destination

        target = Destination("discord", str(source.chat_id), user_id=str(source.user_id), automatic=True)
        found = oma_chat_desk._conversation(runner, target)
        assert found is not None and found.chat_id == source.chat_id
        items = read_attention(home, "blocker")[0]
        monkeypatch.setattr(chat_desk, "question", lambda _key: {"title": "Account", "reason": "Which?", "options": []})
        assert await oma_chat_desk._hand_over(runner, adapter, found, items) is True
        rows = authority.persistence.admissions.list(
            session_id=authority.logical_owner(metadata["gateway_session_id"]), pending_only=False)
        assert "Account. Which?" in rows[-1].payload["text"]
        assert "automation" in rows[-1].payload["native_text_v1"]
    finally:
        authority.runner.session_store.close_all_db_handles()


def test_a_turn_oma_started_has_no_owner_in_it(workspace, monkeypatch):
    for internal, expected in ((True, "1"), (False, "")):
        token = _SESSION_TURN_EVENT.set(MessageEvent(text="x", internal=internal))
        try:
            assert get_session_env("HERMES_SESSION_AUTOMATIC") == expected
        finally:
            _SESSION_TURN_EVENT.reset(token)
    owner_chat_actor()
    monkeypatch.setenv("HERMES_SESSION_AUTOMATIC", "1")
    with pytest.raises(ValueError, match="not the owner"):
        owner_chat_actor()
    assert preferences.main(["quiet", "off"]) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(("path", "headers", "body", "automatic"), [
    ("/v1/runs", {"X-OMA-Console-Run": "1"}, {"input": "make it short"}, ""),
    ("/v1/runs", {}, {"input": WAKE_TEXT}, "1"),
    ("/v1/chat/completions", {}, {"messages": [{"role": "user", "content": "[kanban] Board updated."}]}, "1"),
])
async def test_only_a_message_written_in_the_console_has_the_owner_in_it(api, owner, monkeypatch, path, headers, body,
                                                                         automatic):
    """Every turn of the API server runs ``internal``, so the Console's own mark tells a person from a wake."""
    api._api_key = "fixture-gateway-key"
    owner.runner.adapters = {Platform.API_SERVER: api}
    seen = []

    async def handle(event):
        tokens = set_session_vars(platform="api_server", turn_event=event)
        try:
            seen.append((event.internal, get_session_env("HERMES_SESSION_AUTOMATIC")))
        finally:
            clear_session_vars(tokens)
        execution_result.get()["result"] = {"final_response": "done"}
        return "done"

    owner.runner._handle_message = handle
    app = web.Application()
    app.router.add_post("/v1/runs", api._handle_runs)
    app.router.add_post("/v1/chat/completions", api._handle_chat_completions)
    async with TestClient(TestServer(app)) as client:
        response = await client.post(path, json=body, headers={"Authorization": "Bearer fixture-gateway-key", **headers})
        assert response.status in (200, 202), await response.text()
        await async_wait_until(lambda: seen, timeout=10, what="the turn to run")
        await asyncio.gather(*api._active_run_tasks.values())
    assert seen == [(True, automatic)]
