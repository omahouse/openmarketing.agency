"""The owner changes how OMA talks to them by saying so: rules the alert loop keeps, and notes the agents read."""

from datetime import datetime
import io
import json

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import preferences
from hermes_cli.oma_workspace.preferences import AlertPolicy, in_quiet_hours, main, prompt_block, read
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def home(bundle, monkeypatch):
    home, _, campaigns = bundle
    assert campaigns(["install", "demo"]) == 0
    config = home / "config.yaml"
    atomic_config_write(config, {**(read_mapping(config) if config.exists() else {}), "timezone": "Europe/Oslo"})
    monkeypatch.setenv("HERMES_SESSION_PLATFORM", "telegram")
    return home


def _at(monkeypatch, clock: str):
    monkeypatch.setattr(preferences, "owner_now", lambda _home: datetime.fromisoformat(f"2035-01-02T{clock}:00+01:00"))


def _say(monkeypatch, text: str, *args: str) -> int:
    monkeypatch.setattr("sys.stdin", io.StringIO(text))
    return main(["note", *args])


@pytest.mark.parametrize(("quiet", "clock", "expected"), [
    ({"from": "21:00", "to": "10:00"}, "20:59", False), ({"from": "21:00", "to": "10:00"}, "21:00", True),
    ({"from": "21:00", "to": "10:00"}, "03:00", True), ({"from": "21:00", "to": "10:00"}, "10:00", False),
    ({"from": "12:00", "to": "14:00"}, "13:00", True), ({"from": "12:00", "to": "14:00"}, "14:00", False),
    (None, "03:00", False),
])
def test_quiet_hours_cross_midnight(quiet, clock, expected):
    assert in_quiet_hours({"quiet": quiet}, datetime.fromisoformat(f"2035-01-02T{clock}:00")) is expected


def test_the_night_is_quiet_by_default_and_the_owner_can_change_it(home, monkeypatch, capsys):
    _at(monkeypatch, "23:00")
    policy = AlertPolicy(home)
    assert policy.holds("approval", direct_chat=True) and policy.holds("blocker", direct_chat=True)
    # A team's group keeps its alerts; a spent model account and a waiting Console chat always reach the owner.
    assert not policy.holds("approval", direct_chat=False)
    assert not any(policy.holds(kind, direct_chat=True) for kind in ("model_budget", "console_input", "tool_approval"))

    assert main(["quiet", "00:00", "07:30"]) == 0 and not AlertPolicy(home).holds("approval", direct_chat=True)
    assert main(["quiet", "off"]) == 0 and read(home)["quiet"] is None
    assert main(["quiet", "default"]) == 0 and read(home)["quiet_is_default"] is True
    for wrong in (["9", "10"], ["09:00", "09:00"], ["25:00", "07:00"], ["later"]):
        assert main(["quiet", *wrong]) == 1
    assert read(home)["quiet"] == {"from": "21:00", "to": "10:00"}


def test_no_night_is_guessed_without_a_saved_time_zone(home, monkeypatch, capsys):
    monkeypatch.setattr(preferences, "owner_now", lambda _home: None)
    assert not AlertPolicy(home).holds("approval", direct_chat=True)
    assert main(["quiet", "22:00", "08:00"]) == 1 and "time zone" in capsys.readouterr().err


def test_a_muted_topic_stays_out_of_the_chat_for_all_or_for_one_campaign(home):
    assert main(["mute", "launches"]) == 0 and main(["mute", "questions", "--campaign", "demo"]) == 0
    policy = AlertPolicy(home)
    assert not policy.allows("launch", "other") and not policy.allows("blocker", "campaign-demo")
    assert policy.allows("blocker", "campaign-other") and policy.allows("approval", "demo")
    assert policy.allows("model_budget", "model")
    assert main(["unmute", "questions", "--campaign", "demo"]) == 0 and AlertPolicy(home).allows("blocker", "campaign-demo")
    assert main(["mute", "problems", "--campaign", "demo"]) == 1  # a machine problem belongs to no campaign
    assert main(["mute", "drafts", "--campaign", "unknown"]) == 1


def test_the_owners_words_reach_the_agents_they_are_for(home, monkeypatch, capsys):
    assert prompt_block(home) == ""
    assert _say(monkeypatch, "Keep messages\nto two lines.") == 0
    assert _say(monkeypatch, "Never ask me to edit the website.", "--campaign", "demo") == 0
    own = prompt_block(home)
    assert "- Keep messages to two lines." in own and "- For demo: Never ask me to edit the website." in own
    role, other = home / "profiles/demo__worker", home / "profiles/spring__writer"
    assert "- Never ask me to edit the website." in prompt_block(role)
    assert "two lines" in prompt_block(other) and "website" not in prompt_block(other)
    assert prompt_block(home / "profiles/maintenance") == ""

    capsys.readouterr()
    assert main(["show"]) == 0
    [note] = json.loads(capsys.readouterr().out)["notes"]
    assert (note["said"], note["from"]) == ("Keep messages to two lines.", "telegram")
    assert main(["forget", note["id"]]) == 0 and "two lines" not in prompt_block(home)
    assert main(["forget", note["id"]]) == 1 and _say(monkeypatch, " ") == 1


def test_only_the_owners_chat_changes_them(home, monkeypatch):
    monkeypatch.setenv("HERMES_KANBAN_TASK", "t_1")
    assert main(["mute", "drafts"]) == 1 and main(["show"]) == 0
    assert AlertPolicy(home).allows("approval", "demo")


@pytest.mark.parametrize("text", ["rules: [", "rules: {quiet: night}", "- a", "campaigns: {demo: {mute: [all]}}"])
def test_a_damaged_file_means_the_defaults_and_is_never_overwritten(home, monkeypatch, text):
    path = home / "oma/preferences.yaml"
    path.write_text(text, encoding="utf-8")
    preferences_now = read(home)
    assert preferences_now["damaged"] and preferences_now["quiet"] == preferences.DEFAULT_QUIET
    assert "damaged" in prompt_block(home)
    assert main(["mute", "drafts"]) == 1 and path.read_text(encoding="utf-8") == text
