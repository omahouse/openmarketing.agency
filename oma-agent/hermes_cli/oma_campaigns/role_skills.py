"""Materialize and prune standalone profiles' OMA skill packages."""

from contextlib import contextmanager
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

from agent.skill_selection import (
    OMA_DEFAULT_STARTER_SKILLS, OMA_MAINTENANCE_ONLY_SKILLS,
    OMA_SKILL_INVENTORY, profile_excluded_skills,
)
from hermes_cli.oma_campaigns.bundle import OMA_SKILL_CATEGORY, bundle_dir, same_package
from hermes_cli.oma_campaigns.source import _member, _skill_index, resolve_skills
from hermes_constants import PROFILE_ID_RE
from utils import atomic_write_text


def _read_inventory(path: Path) -> tuple[dict[str, str], set[str]]:
    if not path.exists():
        return {}, set()
    inventory = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(inventory, dict):
        raise ValueError("Invalid OMA managed skill inventory")
    data, pruned = inventory.get("owned"), inventory.get("pruned")
    if (not isinstance(data, dict) or not isinstance(pruned, list)
            or not all(isinstance(name, str) and PROFILE_ID_RE.fullmatch(name) for name in pruned)):
        raise ValueError("Invalid OMA managed skill inventory")
    for name, relative in data.items():
        if (not PROFILE_ID_RE.fullmatch(name) or not isinstance(relative, str)
                or any(not PROFILE_ID_RE.fullmatch(p) for p in relative.split("/"))):
            raise ValueError("Invalid OMA managed skill inventory")
    if len(set(data.values())) != len(data):
        raise ValueError("Duplicate OMA managed skill paths")
    return data, set(pruned)


def _destination(root: Path, relative: str) -> Path:
    current = root
    for part in relative.split("/"):
        current = _member(current, part)
    if current.exists() and not current.is_dir():
        raise ValueError("An OMA skill destination is not a package directory")
    return current


def _plan(home: Path, profile: Path, root: Path, names: list[str], owned: dict[str, str],
          bundled: dict[str, list[Path]]) -> tuple[dict, dict]:
    selected = resolve_skills(names, profile.name, bundled,
                              excluded=profile_excluded_skills(profile, include_pruned=False))
    local = _skill_index(root) if selected or owned else {}
    installs = {}
    next_owned = {}
    for name, package in selected.items():
        copies = local.get(name, [])
        if len(copies) > 1:
            raise ValueError(f"Ambiguous local skill: {name}")
        # The default profile's OMA skills keep their category folder; helpers and Workspace find them there.
        fresh = f"{OMA_SKILL_CATEGORY}/{name}" if name in OMA_DEFAULT_STARTER_SKILLS and name.startswith("oma-") else name
        relative = owned.get(name, copies[0].relative_to(root).as_posix() if copies else fresh)
        # Validate adopted paths before saving them as removal targets.
        if not all(PROFILE_ID_RE.fullmatch(part) for part in relative.split("/")):
            raise ValueError(f"Unsupported local skill path: {name}")
        target = _destination(root, relative)
        if target.exists() and target not in copies:
            raise ValueError(f"OMA skill destination conflicts with local files: {name}")
        next_owned[name] = relative
        if not same_package(package, target):
            installs[target] = package
    removals = {}
    for name in owned.keys() - selected.keys():
        target = _destination(root, owned[name])
        if target.exists() and target not in local.get(name, ()):
            raise ValueError(f"Managed skill {name} no longer matches its package")
        if target.exists():
            removals[target] = None
    for target in (*removals, *installs):
        if any(target in path.parents for copies in local.values() for path in copies):
            raise ValueError("OMA skill package overlaps another local skill")
    return next_owned, {**removals, **installs}


def write_skill_inventory(root: Path, owned: dict[str, str]) -> None:
    atomic_write_text(root / OMA_SKILL_INVENTORY, json.dumps({"owned": owned, "pruned": []}, sort_keys=True), mode=0o600)


def _bundled(home: Path) -> dict[str, list[Path]]:
    return _skill_index(_member(bundle_dir(home), "skills"))


def default_skills(home: Path, profile: Path, bundled: dict[str, list[Path]] | None = None) -> list[str]:
    """The OMA skills the default profile always gets: every starter the bundle ships."""
    if profile != home:
        return []
    bundled = _bundled(home) if bundled is None else bundled
    return sorted(OMA_DEFAULT_STARTER_SKILLS & bundled.keys())


def plan_role_skills(home: Path, profile: Path, names: list[str] | None):
    if names is None:
        return None
    root = _member(profile, "skills")
    inventory = _member(root, OMA_SKILL_INVENTORY)
    owned, pruned = _read_inventory(inventory)
    bundled = _bundled(home)
    pinned = default_skills(home, profile, bundled)
    # Maintenance gets these from its profile template, not from the bundle.
    template = OMA_MAINTENANCE_ONLY_SKILLS | {"omactl"} if profile.name == "maintenance" else frozenset()
    names = [*pinned, *(name for name in names if name not in pinned and name not in template)]
    # Starter claims are re-derived from disk, so a legacy inventory entry can't move or hide them.
    unmanaged = template | (OMA_DEFAULT_STARTER_SKILLS if profile == home else frozenset())
    extras_owned = {name: path for name, path in owned.items() if name not in unmanaged}
    next_owned, changes = _plan(home, profile, root, names, extras_owned, bundled)
    next_pruned = (pruned | extras_owned.keys()) - next_owned.keys() - unmanaged
    if not changes and owned == next_owned and pruned == next_pruned:
        return None
    return root, inventory, changes, {"owned": next_owned, "pruned": sorted(next_pruned)}


def plan_refresh_role_skills(home: Path, profile: Path):
    """Bring the copies a profile's inventory owns up to the bundle, choosing no skill and dropping none.

    Skills a role made itself are not in the inventory and stay as they are. A managed copy follows
    the bundle, as a full sync makes it; a skill the bundle no longer ships keeps its copy until sync.
    """
    root = _member(profile, "skills")
    inventory = _member(root, OMA_SKILL_INVENTORY)
    owned, pruned = _read_inventory(inventory)
    if not owned:
        return None
    bundled = _bundled(home)
    changes = {}
    for name, relative in owned.items():
        packages = bundled.get(name, [])
        if len(packages) != 1:
            continue
        if any(path.is_symlink() or not (path.is_file() or path.is_dir()) for path in packages[0].rglob("*")):
            continue
        target = _destination(root, relative)
        if target.is_dir() and not same_package(packages[0], target):
            changes[target] = packages[0]
    if not changes:
        return None
    return root, inventory, changes, {"owned": owned, "pruned": sorted(pruned)}


def plan_initial_role_skill(home: Path, profile: Path, name: str) -> tuple[bool, tuple | None]:
    """Seed a new record only when it would not claim or prune existing local state."""
    root = _member(profile, "skills")
    owned, pruned = _read_inventory(_member(root, OMA_SKILL_INVENTORY))
    starters = set(default_skills(home, profile))
    owned = {skill: path for skill, path in owned.items() if skill not in starters}
    if owned or pruned:
        # A setup interrupted after publishing the inventory can still finish the record.
        return owned == {name: name} and not pruned, None
    target = root / name
    if target.exists() or target.is_symlink() or name in _skill_index(root):
        return False, None
    if name not in _bundled(home):
        return False, None
    return True, plan_role_skills(home, profile, [name])


def plan_default_skills(home: Path, profile: Path):
    """Bring only the default starters up to the bundle; leave every other managed skill to sync."""
    bundled = _bundled(home)
    starters = default_skills(home, profile, bundled)
    if not starters:
        return None
    root = _member(profile, "skills")
    inventory = _member(root, OMA_SKILL_INVENTORY)
    owned, pruned = _read_inventory(inventory)
    claimed, changes = _plan(home, profile, root, starters, {}, bundled)
    next_owned = {**{name: path for name, path in owned.items() if name not in OMA_DEFAULT_STARTER_SKILLS}, **claimed}
    next_pruned = pruned - OMA_DEFAULT_STARTER_SKILLS
    if not changes and owned == next_owned and pruned == next_pruned:
        return None
    return root, inventory, changes, {"owned": next_owned, "pruned": sorted(next_pruned)}


def initial_role_skills(home: Path, profile: Path, extra: str) -> tuple[list[str], tuple | None]:
    """A new standalone record's ``oma_skills`` and the plan that installs them."""
    selected, plan = plan_initial_role_skill(home, profile, extra)
    starters = default_skills(home, profile)
    if not starters:
        return ([extra] if selected else []), plan
    names = with_default_skills(home, profile, [extra] if selected else None)
    return names, plan_role_skills(home, profile, names)


def with_default_skills(home: Path, profile: Path, names: list[str] | None) -> list[str]:
    """*names* with the default starters first; ``None`` keeps the extras the profile inventory owns."""
    if names is None:
        owned, _ = _read_inventory(_member(_member(profile, "skills"), OMA_SKILL_INVENTORY))
        names = [name for name in owned if name not in OMA_DEFAULT_STARTER_SKILLS]
    return list(dict.fromkeys([*default_skills(home, profile), *names]))


@contextmanager
def apply_role_skills(plan):
    """Stage all copies before mutating the profile; roll back on a failed profile write."""
    if plan is None:
        yield False
        return
    root, inventory, changes, data = plan
    root.mkdir(mode=0o700, exist_ok=True)
    with TemporaryDirectory(prefix=".oma-sync-", dir=root) as staging:
        stage = Path(staging)
        prepared = {}
        for index, (target, package) in enumerate(changes.items()):
            prepared[target] = (stage / f"before-{index}", stage / f"after-{index}")
            if package is not None:
                shutil.copytree(package, prepared[target][1])
        prepared[inventory] = (stage / "old-inventory", stage / "new-inventory")
        prepared[inventory][1].write_text(json.dumps(data, sort_keys=True), encoding="utf-8")
        touched = []
        try:
            for target, (backup, replacement) in prepared.items():
                if target.exists():
                    target.rename(backup)
                touched.append((target, backup, replacement))
                if replacement.exists():
                    target.parent.mkdir(mode=0o700, exist_ok=True)
                    replacement.rename(target)
            yield True
        except BaseException:
            for target, backup, replacement in reversed(touched):
                if target.exists():
                    target.rename(replacement)
                if backup.exists():
                    backup.rename(target)
            raise
