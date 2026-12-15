"""Let the default agent and campaign team leads see what the other campaigns are doing and know.

Each team lead keeps its campaign's ``state.yaml`` current in the learn step: what the team did recently (``done``),
is doing now (``doing``) and will do next (``next``), checked by ``schemas/state.schema.json``. OMA's own facts
(lifecycle, mode, goals, plan, tools) are read live from the campaign config, so they never go stale in that file.
``campaigns``, ``campaign-state`` and ``campaign-learnings`` are the reads; the command layer allows them only from
the default profile or a campaign's orchestrator.
"""

from datetime import UTC, datetime
from pathlib import Path

import hermes_yaml as yaml
from hermes_cli.oma_campaigns.connection_state import effective_sources
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _installation_recorded
from hermes_cli.oma_campaigns.integrations import integration_catalog
from hermes_cli.oma_campaigns.learning import LEARNINGS_FILE, learnings
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import DEFAULT_CAMPAIGN_MODE, _member, campaign_fields, read_mapping

STATE_FILE = "state.yaml"
_MAX_STATE = 16 * 1024
STATE_SECTIONS = ("done", "doing", "next")


def read_state(directory: Path) -> tuple[dict | None, str | None]:
    """(the campaign's state, why it can't be read); both None while the team lead hasn't written one."""
    try:
        raw = _member(directory, STATE_FILE).read_bytes()
    except FileNotFoundError:
        return None, None
    return parse_state(raw)


def parse_state(raw: bytes) -> tuple[dict | None, str | None]:
    """A state.yaml's ``done``, ``doing`` and ``next`` lists, or why the file doesn't hold them."""
    if len(raw) > _MAX_STATE:
        return None, f"{STATE_FILE} is larger than {_MAX_STATE // 1024} KiB."
    try:
        data = yaml.safe_load(raw.decode("utf-8-sig"))
    except (UnicodeDecodeError, yaml.YAMLError):
        return None, f"{STATE_FILE} is not valid YAML."
    if not isinstance(data, dict):
        return None, f"{STATE_FILE} must be a mapping with done, doing and next."
    try:
        validate_record("state", data, STATE_FILE)
    except ValueError as exc:
        return None, str(exc)
    return {name: data[name] for name in STATE_SECTIONS}, None


def _changed_at(directory: Path, name: str) -> str | None:
    try:
        stamp = _member(directory, name).stat().st_mtime
    except FileNotFoundError:
        return None
    return datetime.fromtimestamp(stamp, UTC).isoformat(timespec="seconds")


def _installed(home: Path, campaign_id: str) -> tuple[Path, dict]:
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    try:
        config = read_mapping(path)
    except FileNotFoundError:
        raise ValueError(f"No campaign {campaign_id!r}; run `campaigns` for the installed ones.") from None
    if not _installation_recorded(config):
        raise ValueError(f"Campaign {campaign_id!r} is not installed.")
    validate_record("campaign", config, path)
    return path.parent, config


def _summary(directory: Path, config: dict) -> dict:
    fields = campaign_fields(config, directory.name)
    return {
        "id": fields["id"], "name": fields["name"], "description": fields["description"],
        "lifecycle_state": config.get("lifecycle_state", "resumed"), "mode": config.get("mode", DEFAULT_CAMPAIGN_MODE),
        "goals": config.get("goals", []),
        "state_updated_at": _changed_at(directory, STATE_FILE),
        "learnings_updated_at": _changed_at(directory, LEARNINGS_FILE),
    }


def list_campaigns(home: Path, own: str | None) -> dict:
    campaigns = _campaigns_dir(home)
    records = []
    for directory in sorted(campaigns.iterdir()) if campaigns.is_dir() else ():
        if directory.name.startswith(".") or not directory.is_dir():
            continue
        try:
            _, config = _installed(home, directory.name)
            records.append(_summary(directory, config))
        except (ValueError, OSError):
            continue  # Drafts, half-written and unreadable records are not campaigns to read from.
    return {"you": own, "campaigns": records}


def campaign_state(home: Path, campaign_id: str) -> dict:
    directory, config = _installed(home, campaign_id)
    names = integration_catalog()
    state, problem = read_state(directory)
    return {
        **_summary(directory, config),
        "plans": config.get("plans", []),
        "tools": [{"id": key, "name": names.get(key, {}).get("name", key), "connected": source is not None}
                  for key, source in effective_sources(config).items()],
        "state": state,
        **({"state_error": problem} if problem else {}),
    }


def campaign_learnings(home: Path, campaign_id: str) -> dict:
    directory, config = _installed(home, campaign_id)
    return {"id": campaign_id, "name": config.get("name"), "learnings": learnings(directory),
            "learnings_updated_at": _changed_at(directory, LEARNINGS_FILE)}
