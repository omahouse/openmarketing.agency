"""Locate the shared OMA skill bundle and seed packages during setup."""

import os
import shutil
import stat
import tempfile
from contextlib import suppress
from pathlib import Path

from agent.skill_selection import OMA_ANALYST_SKILLS, OMA_LEAD_SKILLS
from hermes_cli._startup_fast import project_root_str
from hermes_constants import get_default_hermes_root, get_hermes_home
from tools.skill_usage import read_skill_name, skill_file_lock

HUMANIZER_SKILL = "humanizer"
CINETIC_SKILL = "cinetic"
CINETIC_STUDIO_SKILL = "cinetic-studio"
OPENUI_SKILL = "openui"
OPENSCREEN_SKILLS = ("openscreen-demo", "openscreen-capture")
# Bundle category of the default profile's OMA skills; also their folder in that profile.
OMA_SKILL_CATEGORY = "oma"
# Bundle category of the plays' pinned function skills; OMA owns them as it owns skills/oma/.
FUNCTION_SKILL_CATEGORY = "functions"
_HUMANIZER_PACKAGE = Path("writing") / HUMANIZER_SKILL
# Packages added to existing bundles on upgrade, by path under skills/.
SHARED_PACKAGES = (
    _HUMANIZER_PACKAGE, Path("video") / CINETIC_SKILL, Path("video") / CINETIC_STUDIO_SKILL, Path("ui") / OPENUI_SKILL,
    *(Path("video") / name for name in OPENSCREEN_SKILLS),
)


def shared_skill_dir() -> Path | None:
    """Read-only discovery root shared by profiles of the same Hermes home."""
    root = get_default_hermes_root(home=get_hermes_home()).resolve()
    bundle = root / "oma-bundle"
    skills = bundle / "skills"
    if not bundle.is_symlink() and not skills.is_symlink() and skills.is_dir():
        return skills
    return None


def bundle_dir(home: Path) -> Path:
    path = home / "oma-bundle"
    if path.is_symlink():
        raise ValueError(f"Symlinked OMA bundle is not supported: {path}")
    return path


def _copy_skill_state(source: Path, target: Path) -> None:
    """Copy immutable templates into private state, keeping only file executability."""
    shutil.copytree(source, target, symlinks=True)
    for directory, _, files in os.walk(target):
        path = Path(directory)
        path.chmod(0o700)
        for name in files:
            item = path / name
            mode = item.lstat().st_mode
            if stat.S_ISREG(mode):
                item.chmod(0o700 if mode & 0o111 else 0o600)


def _seed_package(source: Path, package: Path) -> None:
    if package.exists() or package.is_symlink():
        return
    package.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".role-skill-", dir=package.parent) as staging:
        staged = Path(staging) / package.name
        _copy_skill_state(source, staged)
        if not package.exists() and not package.is_symlink():
            staged.rename(package)


def _seed_shared_package(source: Path, bundle: Path, relative: Path) -> None:
    """Add one shared package unless any skill with its name already exists."""
    package = source / "skills" / relative
    name = relative.name
    if not (package / "SKILL.md").is_file():
        return
    skills = bundle / "skills"
    destination = skills / relative
    if skills.is_symlink() or destination.parent.is_symlink():
        return  # Keep operator-managed directories outside this additive seed.
    if destination.exists() or destination.is_symlink():
        return
    # Preserve legacy and operator-supplied copies; duplicate IDs break resolution.
    for skill in skills.rglob("SKILL.md"):
        if skill.is_symlink() or any(part.startswith(".") for part in skill.relative_to(skills).parts):
            continue
        if read_skill_name(skill, "") == name:
            return
    _seed_package(package, destination)


def _seed_shared_packages(source: Path, bundle: Path) -> None:
    for relative in SHARED_PACKAGES:
        _seed_shared_package(source, bundle, relative)


def seed_humanizer(home: Path) -> None:
    """Make the package available when provisioning against an older shared bundle."""
    _seed_shared_package(Path(project_root_str()) / "oma-bundle", bundle_dir(home), _HUMANIZER_PACKAGE)


def seed_lead_skills(home: Path) -> None:
    """Bring the team lead's OMA skills into the shared bundle before provisioning or syncing an orchestrator."""
    shipped = Path(project_root_str()) / "oma-bundle" / "skills" / OMA_SKILL_CATEGORY
    packages = [shipped / name for name in sorted(OMA_LEAD_SKILLS) if (shipped / name / "SKILL.md").is_file()]
    refresh_oma_skills(home, packages)


def seed_bundle(source: Path, home: Path) -> None:
    """Publish shared skill packages without replacing operator-owned data."""
    destination = bundle_dir(home)
    if destination.exists():
        _seed_shared_packages(source, destination)
        seed_analytics_skills(source, home)
        seed_seo_skills(source, home)
        refresh_oma_skills(home, shipped_oma_skills(source))
        refresh_function_skills(source, home)
        return
    # Stage on the home filesystem so a failed copy never leaves a partial bundle.
    with tempfile.TemporaryDirectory(prefix=".oma-bundle-", dir=home) as staging:
        staged = Path(staging) / destination.name
        _copy_skill_state(source / "skills", staged / "skills")
        for filename in ("LICENSE", "README.md"):
            if (source / filename).is_file():
                shutil.copy2(source / filename, staged / filename)
        if not bundle_dir(home).exists():
            staged.rename(destination)
        else:
            _seed_shared_packages(source, destination)
            seed_analytics_skills(source, home)
            seed_seo_skills(source, home)
            refresh_oma_skills(home, shipped_oma_skills(source))
            refresh_function_skills(source, home)


def seed_analytics_skills(source: Path, home: Path) -> None:
    """Add the managed Analyst packages without replacing existing skill copies."""
    skills = bundle_dir(home) / "skills"
    destination = skills / "analytics"
    if skills.is_symlink() or destination.is_symlink():
        raise ValueError("Refusing a symlinked OMA analytics skill destination")
    for name in sorted(OMA_ANALYST_SKILLS):
        package = source / "skills" / "analytics" / name
        if (package / "SKILL.md").is_file():
            _seed_package(package, destination / name)


def seed_seo_skills(source: Path, home: Path) -> None:
    """Add shipped SEO packages without replacing existing packages or duplicate IDs."""
    collection = source / "skills" / "seo"
    if not collection.is_dir():
        return
    bundle = bundle_dir(home)
    skills = bundle / "skills"
    destination = skills / "seo"
    if skills.is_symlink() or destination.is_symlink():
        raise ValueError("Refusing a symlinked OMA SEO skill destination")
    lock = bundle / ".seo-seed.lock"
    if lock.is_symlink():
        raise ValueError("Refusing a symlinked OMA SEO skill lock")
    with skill_file_lock(lock):
        names = {
            read_skill_name(path, "") for path in skills.rglob("SKILL.md")
            if path.is_file() and not path.is_symlink()
            and not any(part.startswith(".") for part in path.relative_to(skills).parts)
        }
        for path in sorted(collection.glob("*/SKILL.md")):
            name = read_skill_name(path, "")
            if name and name not in names:
                _seed_package(path.parent, destination / path.parent.name)
                names.add(name)
        license_file = collection / "LICENSE"
        target = destination / license_file.name
        if destination.is_dir() and license_file.is_file() and not target.exists() and not target.is_symlink():
            # Publish the collection license without overwriting an operator's copy.
            with tempfile.TemporaryDirectory(prefix=".seo-license-", dir=destination) as staging:
                staged = Path(staging) / license_file.name
                shutil.copyfile(license_file, staged)
                with suppress(FileExistsError):
                    os.link(staged, target)


def same_package(source: Path, target: Path) -> bool:
    """True when *target* holds exactly *source*'s files and bytes (no symlinks)."""
    if not target.is_dir():
        return False
    files = {item.relative_to(source) for item in source.rglob("*")}
    if files != {item.relative_to(target) for item in target.rglob("*")}:
        return False
    for relative in files:
        a, b = source / relative, target / relative
        if a.is_symlink() or b.is_symlink() or (a.is_dir() and not b.is_dir()):
            return False
        if a.is_file() and (not b.is_file() or a.read_bytes() != b.read_bytes()):
            return False
    return True


def shipped_oma_skills(source: Path, category: str = OMA_SKILL_CATEGORY) -> list[Path]:
    """The OMA-owned packages a bundle source ships under ``skills/<category>/``."""
    shipped = source / "skills" / category
    return sorted(p for p in shipped.iterdir() if (p / "SKILL.md").is_file()) if shipped.is_dir() else []


def refresh_function_skills(source: Path, home: Path) -> None:
    """Add and update the plays' function skills; a new one waits while another bundle skill has its name."""
    skills = bundle_dir(home) / "skills"
    if skills.is_symlink():
        raise ValueError("Refusing a symlinked OMA skill destination")
    destination = skills / FUNCTION_SKILL_CATEGORY
    taken = {
        read_skill_name(path, "") for path in skills.rglob("SKILL.md")
        if path.is_file() and not path.is_symlink() and destination not in path.parents
        and not any(part.startswith(".") for part in path.relative_to(skills).parts)
    } if skills.is_dir() else set()
    packages = [package for package in shipped_oma_skills(source, FUNCTION_SKILL_CATEGORY)
                if (destination / package.name).exists() or read_skill_name(package / "SKILL.md", "") not in taken]
    refresh_oma_skills(home, packages, category=FUNCTION_SKILL_CATEGORY)


def refresh_oma_skills(home: Path, packages: list[Path], *, category: str = OMA_SKILL_CATEGORY) -> None:
    """Make the bundle's OMA-owned packages match this install: they change with every release."""
    if not packages:
        return
    destination = bundle_dir(home) / "skills" / category
    if destination.is_symlink() or destination.parent.is_symlink():
        raise ValueError("Refusing a symlinked OMA skill destination")
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)
    for package in packages:
        target = destination / package.name
        if target.is_symlink() or (target.exists() and not target.is_dir()):
            raise ValueError(f"Refusing to replace a non-package OMA skill path: {target}")
        if same_package(package, target):
            continue
        # Stage beside the target, then swap, so a failed copy never leaves half a package.
        with tempfile.TemporaryDirectory(prefix=".oma-skill-", dir=destination) as staging:
            staged, retired = Path(staging) / "next", Path(staging) / "previous"
            _copy_skill_state(package, staged)
            if target.exists():
                target.rename(retired)
            staged.rename(target)
