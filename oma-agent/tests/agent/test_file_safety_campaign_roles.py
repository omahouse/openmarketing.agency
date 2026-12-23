"""A campaign role's tools stay out of the owner's chats and memory and out of other campaigns' notes.

A role reads public pages all day. A page that tricks it into looking must find nothing private to repeat.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from agent.file_safety import get_read_block_error
from approval import context as approval_context
from approval import floors

OWNER = ("memories/USER.md", "memories", "state.db", "state.db-wal", "sessions/s1.json")
OTHERS = (
    "profiles/helper/memories/MEMORY.md", "profiles/helper/state.db",
    "profiles/blog__writer/memories/MEMORY.md", "profiles/blog__writer/state.db", "profiles/blog__writer/saves/note.md",
    "profiles/social__scout/state.db", "oma/agents/blog__writer/saves/note.md",
)
OWN = (
    "profiles/social__writer/memories/MEMORY.md", "profiles/social__writer/state.db", "profiles/social__writer/saves/note.md",
    "oma/agents/social__writer/saves/note.md", "oma/agents/social__scout/saves/note.md",
    "oma/brand/config.yaml", "oma/campaigns/blog/config.yaml", "oma/agents/blog__writer/config.yaml",
)


@pytest.fixture()
def home(tmp_path, monkeypatch):
    root = tmp_path / "oma-home"
    for name in (*OWNER, *OTHERS, *OWN):
        path = root / name
        if name != "memories":
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("x", encoding="utf-8")

    def act_as(profile: str) -> Path:
        monkeypatch.setenv("HERMES_HOME", str(root / "profiles" / profile if profile else root))
        return root
    return act_as


@pytest.mark.parametrize("name", [*OWNER, *OTHERS])
def test_a_campaign_role_reads_nobody_elses_private_data(home, name):
    assert "another agent" in get_read_block_error(str(home("social__writer") / name))


@pytest.mark.parametrize("name", OWN)
def test_a_campaign_role_still_reads_its_own_and_the_shared_records(home, name):
    assert get_read_block_error(str(home("social__writer") / name)) is None


@pytest.mark.parametrize("profile", ["", "helper"])
@pytest.mark.parametrize("name", [*OWNER, *OTHERS])
def test_other_profiles_read_as_before(home, profile, name):
    assert get_read_block_error(str(home(profile) / name)) is None


def test_a_campaign_roles_terminal_does_not_open_the_owners_chats_or_memory(home, monkeypatch):
    monkeypatch.setattr(approval_context, "_get_approval_config", dict)
    root = home("social__writer")
    for command in (f"cat {root}/memories/USER.md", f"sqlite3 {root}/state.db .dump", f"ls {root}/sessions"):
        rule = floors._match_user_deny_rule(command)
        assert rule and "owner's" in floors._user_deny_block_result(rule)["message"], command
    for command in (f"ls {root}/profiles/social__writer/memories", f"cat {root}/oma/campaigns/blog/config.yaml",
                    "hermes --run-module hermes_cli.oma_campaigns campaigns"):
        assert floors._match_user_deny_rule(command) is None, command
    home("")
    assert floors._match_user_deny_rule(f"cat {root}/memories/USER.md") is None
