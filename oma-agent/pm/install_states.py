"""Reclaim per-checkout dependency state whose checkout is gone.

Dependency state lives under ``<home>/installs/<install_key>`` where the key hashes the
checkout path (:func:`pm.environments.install_key`). Every ``hermes -w`` worktree, review tree
or scratch clone that boots the agent therefore commits a full environment (venv, test venv,
PM runtime, ~200 MB each), and nothing removed it when the tree was deleted: one developer
host carried 402 such orphans (80 GB) after a fortnight of worktree campaigns.

The state dir records the checkout it belongs to in ``inputs/.project-root`` (written by every
sync and PM pin, :func:`pm.environments.record_install_owner`). A state from before every sync
wrote it has no record; it is left alone unless its own environments prove that it belongs to a
removed OMA release (``_release_checkout``). A missing path alone does not prove the
checkout is gone: a data root shared with a container (``-v ~/.hermes:/opt/data``) or an
unmounted volume records paths this process cannot see. So a dir is an orphan only when its
checkout sat where this process can see that it was deleted -- under the data root that owns
``installs/`` (scratch clones, the runtime checkout), directly in a ``.worktrees/`` dir that
still exists, or in a removed OMA release next to the data root (``_removed_release``). Removal
still fails closed on anything a live process could hold: the install lock, or a dependency /
PM runtime generation lease.

A checkout elsewhere (``~/.cache/review-1/head``, a scratch clone outside the data root) can never
be proved deleted, so its missing checkout alone would keep the state forever. It is reclaimed
once the state has also gone unused for ``worktrees.install_state_retention_days``: every sync
moves ``inputs/`` and every launch takes a generation lease (moving its
dir under ``leases/``), so a checkout that still exists behind a mount boundary and is used at all
keeps its state. One unused for longer is rebuilt by ``hermes pm repair`` / the next activation.
"""

from __future__ import annotations

import contextlib
import logging
import os
import shutil
import time
from pathlib import Path

from pm.environments import install_key, record_install_owner
from pm.filesystem import long_root

logger = logging.getLogger(__name__)


def _provably_deleted(root: Path, data_root: Path) -> bool:
    if root.exists():
        return False
    return (root.is_relative_to(data_root) or (root.parent.name == ".worktrees" and root.parent.is_dir())
            or _removed_release(root, data_root))


def _removed_release(root: Path, data_root: Path) -> bool:
    """A checkout inside an OMA release whose release folder was removed.

    OMA runs Hermes from ``.oma/agent-runtime/releases/<release>/oma-agent`` with the data root
    ``.oma/agent`` beside it. Once a stack update has removed the old release, the state keyed by
    its path is never used again. The releases folder is still there, so this process can see that
    the release is gone."""
    releases = data_root.parent / "agent-runtime" / "releases"
    return root.parent.parent == releases and releases.is_dir() and not root.parent.exists()


def _last_used(state: Path) -> float:
    """Newest mtime among what a sync (``inputs/`` is recreated, ``facts.json`` rewritten) or a
    launch (a generation's lease dir, under ``leases/`` or an earlier release's ``.leases``)
    moves. Not the state dir itself: a part-way removal moves it, and that must not restart the
    clock for the retry."""
    paths = [state / "inputs", state / "facts.json", *state.glob("leases/*/*")]
    for generations in (state / "environments", state / "pm-runtime" / "generations"):
        if generations.is_dir():
            paths += [generation / ".leases" for generation in generations.iterdir()]
    mtimes = [0.0]
    for path in paths:
        with contextlib.suppress(OSError):
            mtimes.append(path.lstat().st_mtime)
    return max(mtimes)


def _retention_seconds(data_root: Path) -> float | None:
    """The store-wide retention, from the config of the data root that owns ``installs/``.
    Every profile of that root shares the store, so the active profile's config must not decide
    for the others: a named profile without the key would apply the default to a state the root
    opted out of reclaiming."""
    from hermes_cli.config import cfg_get, load_config_readonly
    from hermes_constants import reset_hermes_home_override, set_hermes_home_override

    token = set_hermes_home_override(data_root)
    try:
        days = cfg_get(load_config_readonly(), "worktrees", "install_state_retention_days", default=14)
    finally:
        reset_hermes_home_override(token)
    return days * 86400 if isinstance(days, (int, float)) and days > 0 else None


# The checkout folder names a native OMA release may use (scripts.bundles.native_prepared).
_RELEASE_REPO_NAMES = ("oma-agent", "hermes-agent")


def _venv_home(config: Path) -> Path | None:
    """The base interpreter folder a venv's ``pyvenv.cfg`` names."""
    try:
        lines = config.read_text(encoding="utf-8-sig").splitlines()
    except (OSError, ValueError):
        return None
    for line in lines:
        key, _, value = line.partition("=")
        if key.strip() == "home" and value.strip():
            return Path(value.strip())
    return None


def _release_checkout(state: Path, data_root: Path) -> Path | None:
    """The OMA release checkout a state with no record belongs to, or ``None`` without proof.

    A release builds its environments on its own Python, so their ``pyvenv.cfg`` names
    ``releases/<release>/tools/...``. The checkout in that release folder owns the state only
    when its install key is the state's name: the key hashes the checkout path, so a match proves
    it. A state whose environments name anything else stays unclaimed."""
    releases = data_root.parent / "agent-runtime" / "releases"
    generations = state / "environments"
    if not releases.is_dir() or not generations.is_dir():
        return None
    releases = releases.resolve()
    for generation in sorted(generations.iterdir()):
        home = _venv_home(generation / "venv" / "pyvenv.cfg")
        if home is None or not home.is_absolute():
            continue
        home = home.resolve()
        if not home.is_relative_to(releases) or home == releases:
            continue
        release = releases / home.relative_to(releases).parts[0]
        for name in _RELEASE_REPO_NAMES:
            if install_key(release / name) == state.name:
                return release / name
    return None


def _owner(state: Path, data_root: Path) -> Path | None:
    """The checkout *state* belongs to: its record, else a removed-release proof."""
    record = state / "inputs" / ".project-root"
    if not record.is_file():
        return _release_checkout(state, data_root)
    try:
        root = record.read_text(encoding="utf-8-sig").strip()
    except OSError:
        return None
    return Path(root) if root else None


def _orphan_root(state: Path, data_root: Path, retention: float | None) -> Path | None:
    """The missing checkout that makes *state* an orphan, or ``None`` when it is not one."""
    if not state.is_dir():
        return None
    root = _owner(state, data_root)
    if root is None or root.exists():
        return None
    if _provably_deleted(root, data_root) or (
            retention is not None and time.time() - _last_used(state) > retention):
        return root
    return None


def orphan_install_states(installs: Path) -> list[Path]:
    """State dirs whose recorded checkout is provably deleted, or missing and unused past the
    retention period. Dirs whose checkout exists, and dirs without a record that are not proved to
    belong to a removed OMA release, are left alone."""
    if not installs.is_dir():
        return []
    data_root = installs.resolve().parent
    retention = _retention_seconds(installs.parent)
    return [state for state in sorted(installs.iterdir()) if _orphan_root(state, data_root, retention) is not None]


@contextlib.contextmanager
def _install_lock(state: Path):
    """Hold the state's install lock (``runtime_lock``'s) without waiting: yields False while
    another process holds it, or when it cannot even be opened."""
    from hermes_cli.runtime_state import install_lock_paths
    from pm.filesystem import moved_lock

    with contextlib.ExitStack() as stack:
        try:
            held = stack.enter_context(moved_lock(*install_lock_paths(state), timeout=0))
        except OSError:
            held = False
        yield held


def _leased(state: Path) -> bool:
    """True while a generation lease (dependency env or PM runtime) is held."""
    from hermes_cli.runtime_state import leases_held

    for generations in (state / "environments", state / "pm-runtime" / "generations"):
        if generations.is_dir():
            for generation in generations.iterdir():
                if generation.is_dir() and leases_held(generation):
                    return True
    return False


_KEPT_UNTIL_LAST = frozenset({"inputs", ".install.lock", "locks"})


def _unlink_locks(state: Path) -> None:
    for lock in (state / ".install.lock", *(state / "locks").glob("*")):
        with contextlib.suppress(OSError):
            lock.unlink()
    with contextlib.suppress(OSError):
        (state / "locks").rmdir()


def _remove_contents(state: Path) -> bool:
    """Remove everything but the record and the held lock; True when nothing else is left.
    The record goes last, and only once everything else is gone: the startup prune runs on a
    daemon thread and a removal can fail part-way (an open file on Windows, a read-only dir), and
    a dir that lost its record first would never be recognised again."""
    for child in state.iterdir():
        if child.name in _KEPT_UNTIL_LAST:
            continue
        if child.is_dir() and not child.is_symlink():
            shutil.rmtree(long_root(child), ignore_errors=True)
        else:
            with contextlib.suppress(OSError):
                child.unlink()
    return not any(child.name not in _KEPT_UNTIL_LAST for child in state.iterdir())


def _keeps_record(state: Path, root: Path) -> bool:
    """Give a state proved by its environments the record they prove, before they are removed:
    a removal that stops part-way may take the proof with it. A record already there is left
    untouched (moving it would restart the retention clock for the retry)."""
    if (state / "inputs" / ".project-root").is_file():
        return True
    try:
        record_install_owner(state, root)
    except OSError:
        return False
    return True


def collect_orphan_install_states(installs: Path) -> list[Path]:
    """Remove every unheld orphan state dir under *installs*; returns what was removed.

    Each candidate is re-checked under its install lock right before removal: removing a large
    orphan takes long enough for another state to be synced or launched (lease taken and
    released) since the candidates were listed, and that use must keep it."""
    if not installs.is_dir():
        return []
    data_root = installs.resolve().parent
    retention = _retention_seconds(installs.parent)
    removed: list[Path] = []
    for state in [s for s in sorted(installs.iterdir()) if _orphan_root(s, data_root, retention) is not None]:
        with _install_lock(state) as locked:
            root = _orphan_root(state, data_root, retention) if locked else None
            if root is None or _leased(state):
                logger.debug("orphan install state %s is held or back in use; skipped", state.name)
                continue
            if not _keeps_record(state, root):
                logger.debug("orphan install state %s cannot take its record; skipped", state.name)
                continue
            emptied = _remove_contents(state)
            if emptied:  # still under the lock: only the record is left, so it goes last
                shutil.rmtree(long_root(state / "inputs"), ignore_errors=True)
                # POSIX: unlink while still holding it. A launcher already waiting on this file
                # then sees it gone once it gets the lock and retries on a fresh one (lock_path);
                # unlinked after release, the path could be a file that launcher just made.
                if os.name != "nt":
                    _unlink_locks(state)
        if not emptied:
            logger.debug("orphan install state %s only partly removed; retried next pass", state.name)
            continue
        # Non-recursive: a launch from a checkout recreated at the same path may have taken the
        # lock the moment it was released and written here; its files make rmdir fail, not vanish.
        if os.name == "nt":  # an open file cannot be unlinked: a waiting launcher keeps it
            _unlink_locks(state)
        with contextlib.suppress(OSError):
            state.rmdir()
        if not state.exists():
            removed.append(state)
    return removed
