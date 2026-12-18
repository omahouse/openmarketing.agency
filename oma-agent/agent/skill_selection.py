"""Skill allowlist policy, shared by discovery, prompts and explicit activation."""

from functools import lru_cache
import json
import logging
import os
from pathlib import Path
from typing import Any

from hermes_constants import get_default_hermes_root, get_hermes_home, PROFILE_ID_RE

logger = logging.getLogger(__name__)

# Old bundled copies can remain on disk after sync; never offer the retired workflow.
OMA_RETIRED_SKILLS = frozenset({"oma-brands", "oma-playbooks", "omactl"})
# Team-lead skills OMA no longer ships. Sync drops them from a team lead's ``oma_skills``; a copy left in a profile is
# never offered. ``oma-campaign-state`` kept a hand-written state file that OMA now reads live from the campaign's
# records (``oma_campaigns.campaign_status``). ``oma-campaign-instructions`` had the team lead copy the owner's
# instructions into its team's SOULs; OMA now renders them into every role's SOUL as written.
OMA_RETIRED_LEAD_SKILLS = frozenset({"oma-campaign-instructions", "oma-campaign-state"})
OMA_DEFAULT_STARTER_SKILLS = frozenset({
    "oma-agents", "oma-brand", "oma-campaign-comms", "oma-campaigns", "oma-competitors", "oma-creatives",
    "oma-onboarding", "oma-playbook",
    # Not an OMA skill: shipped at oma-bundle/skills/ui/openui and kept outside the oma/ folder.
    "openui",
})
OMA_DEFAULT_ONLY_SKILLS = OMA_RETIRED_SKILLS | OMA_RETIRED_LEAD_SKILLS | OMA_DEFAULT_STARTER_SKILLS
# Only a campaign's team lead learns, tunes its activity watchers and revises what its analytics measure; the default
# agent reads campaigns' state and learnings with oma-campaign-comms.
OMA_LEAD_ONLY_SKILLS = frozenset({
    "oma-activity-watchers", "oma-campaign-analytics", "oma-campaign-learning",
})
# What a campaign's team lead gets beyond its teammates: talking to other campaigns (which the default agent shares),
# learning, its activity watchers and its analytics.
OMA_LEAD_SKILLS = frozenset({"oma-campaign-comms"}) | OMA_LEAD_ONLY_SKILLS
OMA_MAINTENANCE_ONLY_SKILLS = frozenset({"oma-operations"})
OMA_ANALYST_SKILLS = frozenset({
    "analytics-dataset", "ga4-analytics", "google-search-analytics", "composio-analytics", "social-media-analytics",
})
OMA_SKILL_INVENTORY = ".oma-managed.json"
# Folders of a default-only skill every campaign profile may still read with skill_view: OMA's cards, personas and
# bundle skills point all roles at oma-campaigns' channel rules, references and plays. Campaign profiles read them
# from the shared bundle; the skill itself (SKILL.md, scripts) stays the default profile's.
OMA_SHARED_GUIDANCE = {"oma-campaigns": frozenset({"channels", "references", "plays"})}


@lru_cache(maxsize=16)
def _pruned_skills(path: Path, _version: tuple) -> frozenset[str]:
    try:
        pruned = json.loads(path.read_text(encoding="utf-8-sig")).get("pruned", [])
        if isinstance(pruned, list):
            return frozenset(name for name in pruned if isinstance(name, str) and PROFILE_ID_RE.fullmatch(name))
    except (AttributeError, OSError, ValueError, RecursionError):
        pass
    return frozenset()


def _profile_pruned_skills(home: Path) -> frozenset[str]:
    inventory = home / "skills" / OMA_SKILL_INVENTORY
    try:
        info = inventory.lstat()
    except OSError:
        return frozenset()
    if inventory.is_symlink() or not inventory.is_file() or info.st_size > 256 * 1024:
        return frozenset()
    return _pruned_skills(inventory, (info.st_ino, info.st_mtime_ns, info.st_size))


def profile_excluded_skills(home: Path | None = None, *, include_pruned: bool = True) -> frozenset[str]:
    """Reserve the built-in skills for their owning profiles."""
    home = get_hermes_home() if home is None else home
    root = get_default_hermes_root(home=home).resolve()
    resolved = home.resolve()
    if resolved == root:
        excluded = (OMA_RETIRED_SKILLS | OMA_RETIRED_LEAD_SKILLS | OMA_MAINTENANCE_ONLY_SKILLS | OMA_ANALYST_SKILLS
                    | OMA_LEAD_ONLY_SKILLS)
        starters = OMA_DEFAULT_STARTER_SKILLS
    elif resolved == root / "profiles" / "maintenance":
        excluded = OMA_DEFAULT_ONLY_SKILLS | OMA_ANALYST_SKILLS | OMA_LEAD_ONLY_SKILLS
        starters = OMA_MAINTENANCE_ONLY_SKILLS
    else:
        excluded = OMA_DEFAULT_ONLY_SKILLS | OMA_MAINTENANCE_ONLY_SKILLS | OMA_LEAD_ONLY_SKILLS
        if resolved.parent == root / "profiles" and resolved.name.endswith("__orchestrator"):
            excluded -= OMA_LEAD_SKILLS
        if resolved.name.endswith("__analyst"):
            from hermes_cli.oma_campaigns.analytics_cron import analyst_profile

            if analyst_profile(resolved):
                return excluded
        return excluded | OMA_ANALYST_SKILLS
    # Old sync inventories could hide starters that are now independent of extras.
    return excluded | (_profile_pruned_skills(home) - starters) if include_pruned else excluded


def _allowlist(value: Any, key: str) -> frozenset[str] | None:
    if value is None:
        return None
    if not isinstance(value, list) or any(not isinstance(name, str) for name in value):
        logger.warning("%s must be a list of skill names or null; excluding nonessential skills", key)
        return frozenset()
    # Names are exact identifiers, not patterns or values to repair/normalize.
    return frozenset(value)


def enabled_skill_names(skills_config: dict, platform: str | None = None) -> frozenset[str] | None:
    """Profile ceiling intersected with the platform allowlist; None means unrestricted.

    Empty or malformed lists select only the essential operating manual. Disabled lists,
    compatibility, plugin enablement and project trust remain separate, authoritative gates.
    """
    from agent.skill_utils import ESSENTIAL_SKILLS

    enabled = _allowlist(skills_config.get("enabled"), "skills.enabled")
    platforms = skills_config.get("platform_enabled")
    if platforms is not None and not isinstance(platforms, dict):
        logger.warning("skills.platform_enabled must be a mapping; excluding nonessential skills")
        return ESSENTIAL_SKILLS
    per_platform = _allowlist(
        platforms.get(platform), f"skills.platform_enabled.{platform}",
    ) if isinstance(platforms, dict) and platform else None
    if per_platform is not None:
        enabled = per_platform if enabled is None else enabled & per_platform
    return None if enabled is None else enabled | ESSENTIAL_SKILLS


def get_enabled_skill_names(platform: str | None = None) -> frozenset[str] | None:
    """Resolve the active profile and platform at call time, never at process import."""
    from agent.skill_utils import _skills_cfg
    from gateway.session_context import get_session_env

    platform = platform or os.getenv("HERMES_PLATFORM") or get_session_env("HERMES_SESSION_PLATFORM")
    return enabled_skill_names(_skills_cfg() or {}, platform)


def skill_is_selected(enabled: frozenset[str] | None, *names: str | None) -> bool:
    """Match the canonical skill name (or a duplicate's exact advertised load name)."""
    return enabled is None or not enabled.isdisjoint(names)


def is_enabled_entry(entry: dict, enabled: frozenset[str] | None) -> bool:
    return skill_is_selected(enabled, str(entry["name"]), entry.get("load_name"))
