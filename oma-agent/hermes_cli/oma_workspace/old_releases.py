"""Which old OMA releases the Agent's data still uses. ``oma upgrade`` asks before it removes them.

Releases live side by side in ``.oma/agent-runtime/releases/<version>``, and some saved data names the one it was made
with: the commands in an onboarding card, a Python environment that a skill built, the tool paths of a video kit. That
name is the release's own folder or its dependency state in ``installs/<key>``, which goes once the release is gone.

Run as ``hermes --run-module hermes_cli.oma_workspace.old_releases <version>...``; prints ``{version: what uses it}``.
Data that can't be read ends it with an error, and the caller then removes nothing.
"""

from __future__ import annotations

from contextlib import closing
import json
import os
from pathlib import Path
import sys

from hermes_cli.kanban_db_workspace import _TERMINAL_STATUSES_SQL
from pm.environments import install_key

from .task_trace import _read_only

# Files that keep absolute paths to the tools or the interpreter they were set up with.
_NAMES = frozenset({"kit.env.json", "pyvenv.cfg", "config.yaml", "jobs.json", ".env"})
_MAX_BYTES = 8 * 1024 * 1024
_OPEN_TASKS = f"""
    SELECT 1 FROM tasks t WHERE t.status NOT IN {_TERMINAL_STATUSES_SQL} AND (instr(coalesce(t.body, ''), :marker)
      OR EXISTS (SELECT 1 FROM task_comments c WHERE c.task_id = t.id AND instr(c.body, :marker))) LIMIT 1"""


def _markers(repo: Path, version: str) -> tuple[str, str]:
    """What a path into this release contains: its folder, or its dependency state."""
    releases = repo.parent.parent
    return (f"/{releases.parent.name}/{releases.name}/{version}/",
            f"/installs/{install_key(releases / version / repo.name)}/")


def _saved_paths(home: Path):
    """Every link target, tool path file and script's first line in the Agent's data, with the file it is in."""
    def unreadable(error: OSError) -> None:
        if not isinstance(error, FileNotFoundError):  # the Agent runs meanwhile, so a folder can go
            raise error

    # A release's own dependency state doesn't keep it, and uv makes its cached environments again.
    skipped = {home / "installs", home / "cache" / "uv"}
    for folder, folders, files in os.walk(home, onerror=unreadable):
        here = Path(folder)
        for path in (here / name for name in [*folders, *files]):
            try:
                if path.is_symlink():
                    yield path, os.readlink(path)
                elif (path.name in _NAMES or here.name == "bin") and path.is_file():
                    with path.open("rb") as stream:
                        data = stream.read(_MAX_BYTES) if path.name in _NAMES else stream.readline(4096)
                    if path.name in _NAMES or data.startswith(b"#!"):
                        yield path, data.decode("utf-8", "replace")
            except FileNotFoundError:
                continue
        folders[:] = [name for name in folders if name != "node_modules" and here / name not in skipped]


def releases_in_use(home: Path, repo: Path, versions: list[str]) -> dict[str, str]:
    """The *versions* that something still uses, each with what uses it. *repo* is the running release's own code."""
    markers = {version: _markers(repo, version) for version in versions}
    used: dict[str, str] = {}
    for board in [home / "kanban.db", *sorted((home / "kanban" / "boards").glob("*/kanban.db"))]:
        if not board.is_file():
            continue
        with closing(_read_only(board)) as conn:
            for version, names in markers.items():
                if any(conn.execute(_OPEN_TASKS, {"marker": marker}).fetchone() for marker in names):
                    used.setdefault(version, "an unfinished task")
    for path, text in _saved_paths(home):
        for version, names in markers.items():
            if version not in used and any(marker in f"{text}/" for marker in names):
                used[version] = str(path.relative_to(home))
        if len(used) == len(markers):
            break
    return used


def main(argv: list[str]) -> int:
    from hermes_constants import get_hermes_home
    from pm.paths import repo_root

    print(json.dumps(releases_in_use(get_hermes_home(), repo_root(), argv)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
