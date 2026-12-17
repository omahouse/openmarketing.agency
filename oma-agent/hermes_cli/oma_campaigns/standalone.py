"""Seed built-in OMA agent records or sync any installed OMA agent."""

import argparse
from contextlib import suppress
import json
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory

from agent.runtime_scope import bind_profile_scope
from agent.skill_selection import OMA_MAINTENANCE_ONLY_SKILLS
from hermes_cli.active_sessions import _FileLock
from hermes_cli.config import atomic_config_replace, cfg_get, require_readable_config_before_write
from hermes_cli.config_backend import config_version, supports_file_tooling
from hermes_cli.oma_campaigns.bundle import HUMANIZER_SKILL, refresh_oma_skills, seed_bundle
from hermes_cli.oma_campaigns.credentials import read_sync_env
from hermes_cli.oma_campaigns.install import default_home
from hermes_cli.oma_campaigns.role_skills import (
    apply_role_skills, initial_role_skills, plan_default_skills, with_default_skills,
)
from hermes_cli.oma_campaigns.settings import ENV_REFERENCE, enforce_toolset_baseline
from hermes_cli.oma_campaigns.source import _member, read_mapping
from hermes_cli.oma_campaigns.sync import StaleRecord, profile_dir, record_dir, sync_agent

_AGENTS = {
    "default": ("Default", "Set up the brand, strategy, and campaigns."),
    "maintenance": ("Maintenance", "Diagnose and maintain this OMA workspace."),
}
_IDENTIFIER = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9_./:@+\-]{0,199}")

_MISSING = object()
# Copy only the requested settings, not entire native sections that may contain
# credentials, plugin-specific options, or machine-local data.
_SEED_FIELDS = (
    ("agent", "reasoning_effort"),
    ("agent", "service_tier"),
    ("agent", "enabled_toolsets"),
    ("agent", "disabled_toolsets"),
    ("tools", "tool_search", "enabled"),
    ("tools", "tool_search", "eager_toolsets"),
    ("tools", "tool_search", "defer_toolsets"),
    ("tools", "tool_search", "listing"),
    ("skills", "disabled"),
    ("approvals", "mode"),
    ("approvals", "timeout"),
    ("approvals", "cron_mode"),
    ("approvals", "single_query_mode"),
    ("approvals", "unattended_mode"),
    ("approvals", "approvers"),
    ("approvals", "mcp_reload_confirm"),
    ("approvals", "destructive_slash_confirm"),
    ("approvals", "deny"),
    ("_config_version",),
    ("kanban", "orchestrator_profile"),
    ("plugins", "enabled"),
    ("plugins", "disabled"),
    ("_default_plugins_installed",),
)


def _existing_model(value):
    # Only adopt a complete, recognizable selection. Copying partial native blocks
    # would change routing on first sync; arbitrary URLs/options can contain secrets.
    if isinstance(value, str) and _IDENTIFIER.fullmatch(value):
        return value
    if not isinstance(value, dict) or not value or set(value) - {"default", "provider", "context_length", "api_key"}:
        return None
    if not all(isinstance(value[key], str) and _IDENTIFIER.fullmatch(value[key]) for key in value.keys() & {"default", "provider"}):
        return None
    if "context_length" in value and type(value["context_length"]) is not int:
        return None
    if "api_key" in value and not (isinstance(value["api_key"], str) and ENV_REFERENCE.fullmatch(value["api_key"])):
        return None
    return dict(value)


def _seed_settings(native: dict) -> dict:
    settings: dict = {}
    for path in _SEED_FIELDS:
        value = cfg_get(native, *path, default=_MISSING)
        if value is _MISSING:
            continue
        node = settings
        for key in path[:-1]:
            node = node.setdefault(key, {})
        node[path[-1]] = value
    return settings


_BASELINE_FIELDS = (("agent", "enabled_toolsets"), ("tools", "tool_search", "eager_toolsets"))


def _seed_toolset_baseline(settings: dict, native: dict, agent_id: str) -> None:
    """Fill the toolset lists the native profile lacks with what sync would enforce for this agent.

    A native config written by the installer before Hermes' starter has no toolset lists, so the
    record would otherwise show none. Authored native values were already copied and win. MCP
    server toolsets stay out of the record: sync derives them from the live MCP map on every run.
    """
    missing = [path for path in _BASELINE_FIELDS if cfg_get(native, *path, default=_MISSING) is _MISSING]
    if not missing:
        return
    try:
        # Standalone agents are never a campaign's orchestrator (see sync's apply_profile_settings call).
        enforced = enforce_toolset_baseline(
            {key: value for key, value in native.items() if key != "mcp_servers"}, agent_id,
        )
    except ValueError:
        return  # The profile conflicts with the OMA floor; sync reports it, seeding must not fail.
    for path in missing:
        node = settings
        for key in path[:-1]:
            node = node.setdefault(key, {})
        node[path[-1]] = list(cfg_get(enforced, *path))


def _seed_record(home: Path, agent_id: str) -> bool:
    directory = record_dir(home, agent_id)
    target = _member(directory, "config.yaml")
    persona = _member(directory, "SOUL.md")
    if target.exists() and persona.exists():  # config-reader: ok — authored OMA record, not native config
        return False
    name, description = _AGENTS[agent_id]
    try:
        profile = profile_dir(home, agent_id)
        native = _member(profile, "config.yaml")
        with bind_profile_scope(profile, hydrate_secrets=False):
            config_version(native)  # Do not adopt an absent profile configuration.
            saved = require_readable_config_before_write(native)
    except FileNotFoundError:
        return False
    record = {"id": agent_id, "name": name, "description": description, "campaign_id": None}
    model = _existing_model(saved.get("model"))
    if model is not None:
        record["model"] = model
    settings = _seed_settings(saved)
    _seed_toolset_baseline(settings, saved, agent_id)
    record.update(settings)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    seeded = False
    with _FileLock(_member(directory, ".sync.lock"), timeout=10), TemporaryDirectory(prefix=".seed-", dir=directory) as tmp:
        staging = Path(tmp)
        if not persona.exists():
            with suppress(FileNotFoundError):
                (staging / persona.name).write_bytes(_member(profile, persona.name).read_bytes())
            with suppress(FileExistsError):
                if (staging / persona.name).exists():
                    os.link(staging / persona.name, persona)
                    seeded = True
        if not target.exists():  # config-reader: ok — authored OMA record, not native config
            names, plan = initial_role_skills(home, profile, HUMANIZER_SKILL)
            if names:
                record["oma_skills"] = names
            atomic_config_replace(staging / target.name, record)
            # Publish the config last, rolling back skill writes if an editor won the race
            # or publication failed. Setup can then retry without applying an authored record.
            with suppress(FileExistsError), apply_role_skills(plan):
                os.link(staging / target.name, target)
                seeded = True
    return seeded


def _refresh_default_skills(home: Path) -> bool:
    """Bring the default profile's OMA starters up to the bundle and list them in its record.

    Seed runs on every native start and source update, so an upgrade reaches the profile without a
    Console save. Other managed skills and the rest of the record still wait for sync.
    """
    directory = record_dir(home, "default")
    target = _member(directory, "config.yaml")
    if not target.exists():  # config-reader: ok — authored OMA record, not native config
        return False
    with _FileLock(_member(directory, ".sync.lock"), timeout=10), bind_profile_scope(home, hydrate_secrets=False):
        record = read_mapping(target)
        names = with_default_skills(home, home, record.get("oma_skills"))
        with apply_role_skills(plan_default_skills(home, home)) as changed:
            if names != record.get("oma_skills"):
                atomic_config_replace(target, {**record, "oma_skills": names})
        return changed


def seed_standalone_agents(home: Path, *, install_dir: Path | None = None) -> dict:
    if not supports_file_tooling():
        return {"seeded": []}
    records = _member(_member(home, "oma"), "agents")
    records.mkdir(mode=0o700, parents=True, exist_ok=True)
    if install_dir is not None:
        seed_bundle(install_dir / "oma-bundle", home)
        # Existing maintenance profiles keep the template copy they started with; the bundle's stays current.
        maintenance = install_dir / "hermes_cli" / "data" / "profiles" / "maintenance" / "skills"
        refresh_oma_skills(home, [maintenance / name for name in sorted(OMA_MAINTENANCE_ONLY_SKILLS)
                                  if (maintenance / name / "SKILL.md").is_file()])
    seeded = []
    for agent_id in _AGENTS:
        if _seed_record(home, agent_id):
            seeded.append(agent_id)
    result = {"seeded": seeded}
    if install_dir is not None:
        _refresh_default_skills(home)
        from hermes_cli.oma_campaigns.sync import refresh_role_skills

        # Campaign roles keep their own skill copies; an update must reach them without a Console save.
        try:
            refreshed = refresh_role_skills(home)
        except (ValueError, OSError) as exc:
            refreshed = {"error": str(exc)}
        if refreshed != {"updated": {}, "skipped": {}}:
            result["role_skills"] = refreshed
    return result


def sync_standalone_agent(
    home: Path, agent_id: str, *, revision: str | None = None, env: dict[str, str] | None = None,
) -> dict:
    if agent_id not in _AGENTS:
        raise ValueError("Only default and maintenance are standalone OMA agents")
    return sync_agent(home, agent_id, revision=revision, env=env)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="action", required=True)
    seed = commands.add_parser("seed", help="Create missing standalone records and provision their initial skills")
    seed.add_argument("--install-dir", type=Path)
    seed.add_argument("--ensure-maintenance", action="store_true", help="Seed the native starter if missing")
    sync = commands.add_parser("sync", help="Apply saved settings, persona, skills, and schedules to one OMA profile")
    sync.add_argument("id", metavar="AGENT_ID")
    sync.add_argument("--revision")
    sync.add_argument("--env-stdin", action="store_true", help="Read a JSON map of credential values from stdin")
    args = parser.parse_args(argv)
    try:
        home = default_home()
        if args.action == "seed" and args.ensure_maintenance and supports_file_tooling():
            from hermes_cli.config_home import _seed_maintenance_profile

            with bind_profile_scope(home, hydrate_secrets=False):
                _seed_maintenance_profile(home)
        result = (seed_standalone_agents(home, install_dir=args.install_dir) if args.action == "seed"
                  else sync_agent(home, args.id, revision=args.revision,
                                  env=read_sync_env() if args.env_stdin else None))
        print(json.dumps(result))
        return 0
    except StaleRecord:
        print("OMA agent: source or native profile changed; reload and retry", file=sys.stderr)
        return 3
    except FileNotFoundError:
        print("OMA agent: record or profile is missing", file=sys.stderr)
        return 4
    except (OSError, ValueError, RuntimeError):
        print("OMA agent: could not read or apply settings; check the saved record and profile", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
