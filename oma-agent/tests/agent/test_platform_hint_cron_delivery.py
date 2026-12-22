"""Reply notes (``PlatformEntry.reply_buttons`` / ``draft_pictures``) reach only the chat's own prompt.

A cron agent delivering to a chat carries that chat's platform hint, but its delivered report shows a
buttons line as plain text, so the notes about what the chat renders beyond text must stay out of it.
"""

import types

import pytest

from agent.system_prompt import platform_hint
from gateway import draft_pictures, reply_buttons
from gateway.platform_registry import platform_registry
from gateway.session_context import _VAR_MAP
from hermes_cli.plugins import discover_plugins


def _agent(platform):
    return types.SimpleNamespace(platform=platform, _platform_hint_overrides={})


@pytest.fixture
def deliver_to_telegram(monkeypatch):
    var = _VAR_MAP["HERMES_CRON_AUTO_DELIVER_PLATFORM"]
    token = var.set("telegram")
    monkeypatch.delenv("HERMES_DESKTOP_TERMINAL", raising=False)
    discover_plugins()  # messaging hints and reply capabilities ship on each plugin's PlatformEntry
    yield
    var.reset(token)


def test_reply_notes_stay_with_the_chat_not_its_cron_deliveries(deliver_to_telegram):
    notes = (reply_buttons.PROMPT_NOTE, draft_pictures.PROMPT_NOTE)
    delivered = platform_hint(_agent("cron"))
    assert platform_registry.get("telegram").platform_hint in delivered
    assert not any(note in delivered for note in notes)
    chat = platform_hint(_agent("telegram"))
    assert all(note in chat for note in notes)
