"""Dependency state of a deleted checkout is reclaimed; state anything live could still read, or
whose checkout this process merely cannot see, is kept (``pm/install_states.py``)."""

from __future__ import annotations

import os
import subprocess
import time

import pm.environments
import pytest
from hermes_cli.worktree_ops import _prune_stale_worktrees
from pm.filesystem import lock_fd
from pm.install_states import collect_orphan_install_states, orphan_install_states


def _state(installs, key, project_root):
    state = installs / key
    (state / "inputs").mkdir(parents=True)
    (state / "inputs" / ".project-root").write_text(str(project_root), encoding="utf-8")
    (state / "environments" / "gen" / "venv").mkdir(parents=True)
    return state


def test_startup_prune_reclaims_only_provably_deleted_checkouts(tmp_path, monkeypatch):
    installs = tmp_path / "home" / "installs"
    repo = tmp_path / "repo"
    (repo / ".worktrees").mkdir(parents=True)
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    live_root = tmp_path / "home" / "hermes-agent"
    live_root.mkdir(parents=True)
    live = _state(installs, "aaaa", live_root)
    gone_scratch = _state(installs, "bbbb", tmp_path / "home" / "cache" / "scratch" / "clone")
    gone_worktree = _state(installs, "cccc", repo / ".worktrees" / "removed-by-hand")
    # Pre-record state (no .project-root) has no evidence either way: never touched.
    unknown = installs / "dddd"
    (unknown / "environments").mkdir(parents=True)
    # A data root shared across a mount boundary records checkouts this process cannot see:
    # a host install from inside a container, a container install from the host.
    host_install = _state(installs, "eeee", tmp_path / "other-host-home" / ".hermes" / "hermes-agent")
    container_install = _state(installs, "ffff", tmp_path / "opt-hermes")

    assert orphan_install_states(installs) == [gone_scratch, gone_worktree]
    monkeypatch.setattr(pm.environments, "installs_root", lambda: installs)
    # No tree under .worktrees/ is old enough to prune: the reclaim must still run.
    _prune_stale_worktrees(str(repo))
    assert not gone_scratch.exists() and not gone_worktree.exists()
    assert all(p.is_dir() for p in (live, unknown, host_install, container_install))


def test_held_orphan_is_kept(tmp_path):
    installs = tmp_path / "installs"
    locked = _state(installs, "dddd", tmp_path / "gone-a")
    leased = _state(installs, "eeee", tmp_path / "gone-b")
    runtime = _state(installs, "ffff", tmp_path / "gone-c")

    fds = [os.open(locked / ".install.lock", os.O_CREAT | os.O_RDWR, 0o600)]
    for lease_dir in (leased / "environments" / "gen" / ".leases",
                      runtime / "pm-runtime" / "generations" / "gen" / ".leases"):
        lease_dir.mkdir(parents=True)
        fds.append(os.open(lease_dir / "reader", os.O_CREAT | os.O_RDWR, 0o600))
    assert all(lock_fd(fd, wait=False) for fd in fds)
    try:
        assert collect_orphan_install_states(installs) == []
        assert locked.is_dir() and leased.is_dir() and runtime.is_dir()
    finally:
        for fd in fds:
            os.close(fd)
    # Locks released (owner exited): all are reclaimed on the next pass.
    assert sorted(p.name for p in collect_orphan_install_states(installs)) == ["dddd", "eeee", "ffff"]


@pytest.mark.platforms("posix")
@pytest.mark.skipif(getattr(os, "geteuid", lambda: 1)() == 0, reason="root ignores directory modes")
def test_partly_removed_orphan_keeps_its_record_until_retried(tmp_path):
    installs = tmp_path / "installs"
    state = _state(installs, "aaaa", tmp_path / "gone")
    stuck = state / "environments" / "gen" / "venv"
    (stuck / "pyvenv.cfg").write_text("", encoding="utf-8")
    stuck.chmod(0o500)  # its entries cannot be unlinked: the removal stops part-way
    try:
        assert collect_orphan_install_states(installs) == []
        assert orphan_install_states(installs) == [state]
    finally:
        stuck.chmod(0o700)
    assert collect_orphan_install_states(installs) == [state] and not state.exists()


def test_unprovable_missing_checkout_is_reclaimed_once_unused_past_retention(tmp_path):
    installs = tmp_path / "home" / "installs"
    present_root = tmp_path / "review" / "present"
    present_root.mkdir(parents=True)
    fresh = _state(installs, "aaaa", tmp_path / "review" / "fresh")
    idle = _state(installs, "bbbb", tmp_path / "review" / "idle")
    leased = _state(installs, "cccc", tmp_path / "review" / "leased")
    present = _state(installs, "dddd", present_root)
    lease_dir = leased / "environments" / "gen" / ".leases"
    lease_dir.mkdir()
    fd = os.open(lease_dir / "reader", os.O_CREAT | os.O_RDWR, 0o600)
    assert lock_fd(fd, wait=False)
    month_ago = time.time() - 30 * 86400
    for state in (idle, leased, present):
        for path in sorted(state.rglob("*"), reverse=True) + [state]:
            os.utime(path, (month_ago, month_ago), follow_symlinks=False)
    try:
        assert collect_orphan_install_states(installs) == [idle]
    finally:
        os.close(fd)
    assert all(p.is_dir() for p in (fresh, leased, present)) and not idle.exists()


@pytest.mark.parametrize(("days", "reclaimed"), [(0, False), (1, True), (None, False)])
def test_retention_days_from_config_yaml_decides_reclaim(tmp_path, days, reclaimed):
    """0 keeps an unprovable state forever; a custom value moves the cutoff (2 days idle: kept
    under the 14-day default, reclaimed under 1)."""
    if days is not None:
        (tmp_path / "home").mkdir()
        (tmp_path / "home" / "config.yaml").write_text(
            f"worktrees:\n  install_state_retention_days: {days}\n", encoding="utf-8")
    installs = tmp_path / "home" / "installs"
    state = _state(installs, "aaaa", tmp_path / "review" / "gone")
    two_days_ago = time.time() - 2 * 86400
    for path in sorted(state.rglob("*"), reverse=True) + [state]:
        os.utime(path, (two_days_ago, two_days_ago), follow_symlinks=False)
    assert (collect_orphan_install_states(installs) == [state]) is reclaimed
    assert state.exists() is not reclaimed


def _age(state, days):
    then = time.time() - days * 86400
    for path in sorted(state.rglob("*"), reverse=True) + [state]:
        os.utime(path, (then, then), follow_symlinks=False)


@pytest.mark.parametrize(("root_days", "profile_days", "reclaimed"), [(0, None, False), (None, 0, True)])
def test_retention_comes_from_the_store_owner_not_the_active_profile(tmp_path, root_days, profile_days, reclaimed):
    """Every profile of a root shares ``<root>/installs``: the root's setting decides for all of
    them, whichever profile runs the collection."""
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override

    root = tmp_path / ".hermes"
    named = root / "profiles" / "work"
    named.mkdir(parents=True)
    for home, days in ((root, root_days), (named, profile_days)):
        if days is not None:
            (home / "config.yaml").write_text(
                f"worktrees:\n  install_state_retention_days: {days}\n", encoding="utf-8")
    token = set_hermes_home_override(named)
    try:
        installs = pm.environments.installs_root()
        assert installs == root / "installs"
        state = _state(installs, "aaaa", tmp_path / "unmounted" / "checkout")
        _age(state, 30)
        assert (collect_orphan_install_states(installs) == [state]) is reclaimed
    finally:
        reset_hermes_home_override(token)
    assert state.exists() is not reclaimed


def test_symlinked_installs_reads_retention_from_the_home_not_the_link_target(tmp_path):
    """``installs/`` moved to another disk via a symlink: the opt-out in the home's config still
    applies, and the link target's parent is not turned into a Hermes home."""
    root = tmp_path / "home"
    root.mkdir()
    (root / "config.yaml").write_text("worktrees:\n  install_state_retention_days: 0\n", encoding="utf-8")
    target = tmp_path / "bigdisk" / "installs"
    target.mkdir(parents=True)
    (root / "installs").symlink_to(target, target_is_directory=True)
    state = _state(root / "installs", "aaaa", tmp_path / "unmounted" / "checkout")
    _age(state, 30)
    assert collect_orphan_install_states(root / "installs") == []
    assert state.exists() and sorted(p.name for p in target.parent.iterdir()) == ["installs"]


def test_state_used_while_another_orphan_is_removed_is_kept(tmp_path, monkeypatch):
    """Candidates are listed before any removal starts; a state launched (lease taken and
    released) while an earlier, large orphan is still being removed is back in use."""
    import pm.install_states
    from hermes_cli.runtime_state import lease_directory

    installs = tmp_path / "home" / "installs"
    deleted = _state(installs, "aaaa", tmp_path / "home" / "cache" / "scratch" / "gone")
    used = _state(installs, "bbbb", tmp_path / "unmounted" / "checkout")
    (used / "environments" / "gen" / ".lease-managed").touch()
    _age(used, 30)
    rmtree = pm.install_states.shutil.rmtree

    def remove_then_launch(path, *args, **kwargs):
        if path == deleted / "environments":
            release = lease_directory(used / "environments" / "gen")
            release()
        return rmtree(path, *args, **kwargs)

    monkeypatch.setattr(pm.install_states.shutil, "rmtree", remove_then_launch)
    assert collect_orphan_install_states(installs) == [deleted]
    assert (used / "environments" / "gen" / "venv").is_dir()


def test_state_of_a_removed_oma_release_is_reclaimed_at_once(tmp_path, monkeypatch):
    # OMA: data root .oma/agent, releases in .oma/agent-runtime/releases/<release>/oma-agent.
    oma = tmp_path / ".oma"
    installs = oma / "agent" / "installs"
    releases = oma / "agent-runtime" / "releases"
    current_root = releases / "dev-new" / "oma-agent"
    current_root.mkdir(parents=True)
    current = _state(installs, "aaaa", current_root)
    replaced = _state(installs, "bbbb", releases / "dev-old" / "oma-agent")
    # A release folder that is still there but lost its checkout is not provably a removed release.
    (releases / "dev-odd").mkdir()
    odd = _state(installs, "cccc", releases / "dev-odd" / "oma-agent")

    assert orphan_install_states(installs) == [replaced]
    monkeypatch.setattr(pm.environments, "installs_root", lambda: installs)
    monkeypatch.setattr(pm.environments, "named_install_state_dir", lambda: None)
    monkeypatch.setattr("pm.paths.repo_root", lambda: current_root)
    from hermes_cli.venv_sync import reclaim_unused_dependency_state

    reclaim_unused_dependency_state()  # the gateway's hourly cleanup
    assert not replaced.exists() and current.is_dir() and odd.is_dir()


def _unrecorded_release_state(installs, release_root, python_home):
    """A release state synced before every sync named its checkout: no ``inputs/``, and one
    environment built on *python_home*."""
    state = installs / pm.environments.install_key(release_root)
    venv = state / "environments" / "gen" / "venv"
    venv.mkdir(parents=True)
    (venv / "pyvenv.cfg").write_text(f"home = {python_home}\nrelocatable = true\n", encoding="utf-8")
    (state / "facts.json").write_text("{}", encoding="utf-8")
    return state


def test_unrecorded_state_of_a_removed_oma_release_is_reclaimed(tmp_path):
    oma = tmp_path / ".oma"
    installs = oma / "agent" / "installs"
    releases = oma / "agent-runtime" / "releases"
    live_root = releases / "dev-live" / "oma-agent"
    live_root.mkdir(parents=True)
    python = "tools/python-3.14.9/bin"
    live = _unrecorded_release_state(installs, live_root, releases / "dev-live" / python)
    removed = _unrecorded_release_state(installs, releases / "dev-gone" / "oma-agent", releases / "dev-gone" / python)
    # Built on a Python outside the releases: nothing proves which checkout it belongs to.
    elsewhere = _unrecorded_release_state(installs, releases / "dev-other" / "oma-agent", tmp_path / "python" / "bin")
    # Names a removed release, but its key is not that release's checkout: no proof either.
    foreign = _unrecorded_release_state(installs, tmp_path / "unmounted" / "checkout", releases / "dev-gone" / python)

    assert orphan_install_states(installs) == [removed]
    assert collect_orphan_install_states(installs) == [removed]
    assert not removed.exists() and all(p.is_dir() for p in (live, elsewhere, foreign))
    assert not (live / "inputs").exists()  # a live release's state is only read, never changed


@pytest.mark.platforms("posix")
@pytest.mark.skipif(getattr(os, "geteuid", lambda: 1)() == 0, reason="root ignores directory modes")
def test_unrecorded_release_state_takes_its_record_before_its_environments_go(tmp_path):
    """The proof lives in the environments the removal deletes: a removal that stops part-way
    must leave a record behind, or the rest of the state is never recognised again."""
    releases = tmp_path / ".oma" / "agent-runtime" / "releases"
    releases.mkdir(parents=True)
    installs = tmp_path / ".oma" / "agent" / "installs"
    root = releases / "dev-gone" / "oma-agent"
    state = _unrecorded_release_state(installs, root, releases / "dev-gone" / "tools" / "python" / "bin")
    stuck = state / "facts-dir"
    (stuck / "held").mkdir(parents=True)
    stuck.chmod(0o500)  # its entries cannot be unlinked: the removal stops part-way
    try:
        assert collect_orphan_install_states(installs) == []
        assert not (state / "environments").exists()
        assert (state / "inputs" / ".project-root").read_text(encoding="utf-8") == str(root.resolve())
        assert orphan_install_states(installs) == [state]
    finally:
        stuck.chmod(0o700)
    assert collect_orphan_install_states(installs) == [state] and not state.exists()


def test_every_sync_records_the_checkout_of_its_state(tmp_path, monkeypatch):
    """The OMA release refresh, a plugin's sync and a lazy extra all go through
    ``pm.install.sync_venv``: the state it builds names its checkout, so the sweep can tell once
    that release is removed. A later sync keeps the record and moves it (a use)."""
    from types import SimpleNamespace

    from pm import install, paths

    oma = tmp_path / ".oma"
    root = oma / "agent-runtime" / "releases" / "dev-new" / "oma-agent"
    root.mkdir(parents=True)
    monkeypatch.setenv("HERMES_HOME", str(oma / "agent"))
    monkeypatch.delenv("HERMES_INSTALL_STATE_DIR", raising=False)
    monkeypatch.setattr(paths, "repo_root", lambda: root)  # what the PM worker does for a release
    monkeypatch.setattr(install, "_feature_policy", lambda extras, *, repair: (None, None))
    package = SimpleNamespace(project_root=lambda: root, expected_stamp=lambda enabled, **_: "stamp",
                              apply=lambda enabled, **_: {})
    monkeypatch.setattr(install, "get_package", lambda name: package)

    install.sync_venv(explicit=True)
    state = oma / "agent" / "installs" / pm.environments.install_key(root)
    record = state / "inputs" / ".project-root"
    assert record.read_text(encoding="utf-8") == str(root.resolve())

    _age(state, 30)
    install.sync_venv(explicit=True)
    assert record.read_text(encoding="utf-8") == str(root.resolve())
    assert time.time() - (state / "inputs").stat().st_mtime < 3600
