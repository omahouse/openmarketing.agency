"""An old release stays while the Agent's data still names it: its folder, or its dependency state in ``installs/``."""

import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys

import pytest

from hermes_cli.oma_workspace.old_releases import releases_in_use
from pm.environments import install_key

OLD = ["1.0.0", "1.1.0"]


@pytest.fixture
def install(tmp_path):
    """(the Agent's home, the running release's code, the folder that holds the releases)"""
    releases = tmp_path / ".oma" / "agent-runtime" / "releases"
    for version in [*OLD, "1.2.0"]:
        (releases / version / "oma-agent").mkdir(parents=True)
    home = tmp_path / ".oma" / "agent"
    home.mkdir()
    return home, releases / "1.2.0" / "oma-agent", releases


def _board(path: Path, status: str, body: str | None, comment: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.executescript("CREATE TABLE tasks (id TEXT PRIMARY KEY, status TEXT, body TEXT);"
                       "CREATE TABLE task_comments (task_id TEXT, body TEXT);")
    conn.execute("INSERT INTO tasks VALUES ('t_1', ?, ?)", (status, body))
    conn.execute("INSERT INTO task_comments VALUES ('t_1', ?)", (comment,))
    conn.commit()
    conn.close()


def test_nothing_uses_a_release_that_no_data_names(install):
    home, repo, releases = install
    _board(home / "kanban.db", "todo", f"Run {repo}/python and {releases}/11.0.0/oma-agent/python")
    (home / "bin").mkdir()
    (home / "bin" / "hermes").symlink_to(repo / "hermes")
    assert releases_in_use(home, repo, OLD) == {}


@pytest.mark.parametrize("status, used", [("todo", True), ("blocked", True), ("running", True),
                                          ("done", False), ("archived", False), ("failed", False)])
def test_an_unfinished_card_keeps_the_release_its_commands_name(install, status, used):
    home, repo, releases = install
    _board(home / "kanban" / "boards" / "oma-onboarding" / "kanban.db", status, f"Run `{releases}/1.0.0/oma-agent/python -m x`")
    assert releases_in_use(home, repo, OLD) == ({"1.0.0": "an unfinished task"} if used else {})


def test_a_card_that_names_the_dependency_state_counts_too(install):
    home, repo, releases = install
    state = home / "installs" / install_key(releases / "1.1.0" / "oma-agent")
    _board(home / "kanban.db", "ready", None, comment=f"Use {state}/environments/abc/bin/python")
    assert releases_in_use(home, repo, OLD) == {"1.1.0": "an unfinished task"}


def test_an_environment_or_tool_path_of_a_skill_keeps_its_release(install):
    home, repo, releases = install
    tools = home / "oma" / "campaigns" / "launch" / "work"
    (tools / ".venv" / "bin").mkdir(parents=True)
    (tools / ".venv" / "bin" / "python").symlink_to(releases / "1.0.0" / "tools" / "python")
    (tools / "kit.env.json").write_text(json.dumps({"FFMPEG": f"{releases}/1.1.0/tools/ffmpeg"}))
    assert releases_in_use(home, repo, OLD) == {
        "1.0.0": "oma/campaigns/launch/work/.venv/bin/python", "1.1.0": "oma/campaigns/launch/work/kit.env.json"}


def test_a_script_counts_by_its_first_line_and_plain_files_do_not_count(install):
    home, repo, releases = install
    (home / "bin").mkdir()
    (home / "bin" / "tool").write_text(f"#!{releases}/1.0.0/tools/python\n")
    (home / "notes.md").write_text(f"An old log said {releases}/1.1.0/oma-agent/run.py\n")
    assert releases_in_use(home, repo, OLD) == {"1.0.0": "bin/tool"}


def test_a_release_is_not_kept_by_its_own_dependency_state(install):
    home, repo, releases = install
    venv = home / "installs" / install_key(releases / "1.0.0" / "oma-agent") / "environments" / "abc" / "bin"
    venv.mkdir(parents=True)
    (venv / "python").symlink_to(releases / "1.0.0" / "tools" / "python")
    assert releases_in_use(home, repo, OLD) == {}


def test_a_board_that_cannot_be_read_is_an_error(install):
    home, repo, _releases = install
    (home / "kanban.db").write_text("not a database")
    with pytest.raises(sqlite3.DatabaseError):
        releases_in_use(home, repo, OLD)


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads every folder")
def test_a_folder_that_cannot_be_read_is_an_error(install):
    home, repo, _releases = install
    (home / "private").mkdir(mode=0)
    try:
        with pytest.raises(PermissionError):
            releases_in_use(home, repo, OLD)
    finally:
        (home / "private").chmod(0o700)


def test_the_command_prints_only_json(tmp_path):
    """``oma upgrade`` parses the output."""
    result = subprocess.run([sys.executable, "-m", "hermes_cli.oma_workspace.old_releases", "1.0.0"],
                            env={**os.environ, "HERMES_HOME": str(tmp_path)}, capture_output=True, text=True, check=True)
    assert json.loads(result.stdout) == {}
