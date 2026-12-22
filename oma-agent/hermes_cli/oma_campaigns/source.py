"""Resolve a campaign and exactly the OMA skills its agents declare."""

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import hermes_yaml as yaml
from agent.skill_selection import (
    OMA_ANALYST_SKILLS, OMA_DEFAULT_ONLY_SKILLS, OMA_LEAD_ONLY_SKILLS, OMA_LEAD_SKILLS, OMA_MAINTENANCE_ONLY_SKILLS,
    OMA_RETIRED_LEAD_SKILLS,
)
from hermes_constants import PROFILE_ID_RE
from hermes_cli.oma_campaigns.bundle import HUMANIZER_SKILL, bundle_dir
from hermes_cli.oma_campaigns.schema import validate_record
from tools.skill_usage import read_skill_name

DEFAULT_CAMPAIGN_MODE = "approve"
PUBLICATION_APPROVAL_GUIDANCE = (
    "OMA assigns delivery only after the exact revision is approved. Do not request another approval."
)
PUBLICATION_DELIVERY_GUIDANCE = (
    "After claiming the revision, verify only the platform, the campaign's connected account there, and the exact reply target "
    "if present. "
    "A reply's `target_type` says what it answers: comment on the post (`post`), reply under that comment (`comment`), "
    "answer the chat message (`message`) or the review (`review`). "
    "A post or reply goes out from the account connected to this campaign, whatever its name or handle: do not compare it "
    "with the brand or look for a better match. When the saved account is connected, use it. When it is not, use the "
    "connected one instead: this is the owner's rule, so do not ask, block or report an error for it. Add the account "
    "you used to the finish result as `account` (`id`, `name`, `handle`), so OMA shows the right one. Before you send "
    "from another account than the saved one, check that this account has not already posted the same text. "
    "If the campaign's authorized connector permits the action, publish the saved content "
    "immediately and unchanged, with its media. Do not review, fact-check, or edit the content. Skip any editorial checks suggested by "
    "older role notes, plays, or skills. If no account is connected on the platform, report the blocker without "
    "sending or substituting another platform, target, or browser write. Never drop media or post text alone where the "
    "platform needs media; report it instead. When the platform refuses the action for now, such as a closed messaging "
    "window, a reply already sent, or messages that are off, do not retry: finish with the error and its `next_step`. "
    "For an OMA-managed app, the connector is its "
    "API tool on the campaign's MCP route, for example `wordpress_api` or `listmonk_api`; use the app's API your own way "
    "to create, format and publish or send the content. Then read the item back and record its ID and public URL with "
    "finish; that receipt is what marks the publication published in OMA. "
    "When one way is refused, find out why and try the connector's other tools and abilities for the same "
    "destination before you report a blocker; report one only when no route is left, and ask the person only for "
    "what only they can give, such as a setting to turn on, a login or a yes. "
    "A `***` in text you read can be OMA's own secret mask, not the real text. Before you publish or report text "
    "with `***`, count `***` in the saved revision or the live page with a terminal command such as `grep -c`: "
    "counts are never masked. Where the real text has none, the mask hides words: find them the same way, by "
    "counting likely text (for example `Bearer ${API_KEY}` in a code sample), and publish and report the real "
    "words, never the mask."
)
_SOURCE_SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


@dataclass(frozen=True)
class Agent:
    id: str
    description: str
    config: dict
    soul: str
    skills: dict[str, Path]


@dataclass(frozen=True)
class Campaign:
    id: str
    name: str
    description: str
    orchestrator: str
    agents: tuple[Agent, ...]


def checked_id(value: str) -> str:
    if not isinstance(value, str) or not _SOURCE_SLUG.fullmatch(value):
        raise ValueError("Expected a lowercase campaign ID, e.g. social-media")
    return value


def campaign_role_id(campaign_id: str, role: Literal["orchestrator", "publisher", "analyst"]) -> str:
    """Return the canonical native profile ID for a campaign role."""
    return f"{campaign_id}__{role}"


def _member(parent: Path, name: str) -> Path:
    path = parent / name
    if path.is_symlink():
        raise ValueError(f"Symlinked source is not supported: {path}")
    return path


def read_mapping(path: Path) -> dict:
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    except yaml.YAMLError:
        raise ValueError(f"Invalid YAML in {path}") from None
    if not isinstance(data, dict) or any(not isinstance(key, str) for key in data):
        raise ValueError(f"Expected a YAML mapping with string keys in {path}")
    return data


def _text(data: dict, key: str, context: str) -> str:
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{context}: {key} must be a nonempty string")
    return value


def _names(value: object, context: str) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(n, str) or not n.strip() for n in value):
        raise ValueError(f"{context}: expected a list of names")
    if len(set(value)) != len(value):
        raise ValueError(f"{context}: duplicate names")
    return value


def campaign_fields(data: dict, campaign_id: str) -> dict:
    if data.get("id") != campaign_id:
        raise ValueError(f"{campaign_id}: manifest id does not match its directory")
    fields = {key: _text(data, key, campaign_id) for key in ("id", "name", "description", "orchestrator")}
    ids = _names(data.get("agents"), f"{campaign_id}.agents")
    orchestrator = campaign_role_id(campaign_id, "orchestrator")
    if fields["orchestrator"] != orchestrator or orchestrator not in ids:
        raise ValueError(f"{campaign_id}: roster must contain the canonical orchestrator {orchestrator}")
    prefix = f"{campaign_id}__"
    if any(not agent.startswith(prefix) or not _SOURCE_SLUG.fullmatch(agent[len(prefix):])
           or not PROFILE_ID_RE.fullmatch(agent) for agent in ids):
        raise ValueError(f"{campaign_id}: roster must use canonical campaign-prefixed IDs")
    kickoff = data.get("kickoff")
    for item in kickoff if isinstance(kickoff, list) else []:
        if isinstance(item, dict) and kickoff_owner(campaign_id, item.get("owner")) not in ids:
            raise ValueError(f"{campaign_id}: kickoff owner {item.get('owner')!r} is not an agent in the roster")
    return {**fields, "agents": ids}


def kickoff_owner(campaign_id: str, owner: object) -> str | None:
    """The agent ID a kickoff task names: a play role (``scout``) or the agent ID itself."""
    if not isinstance(owner, str) or not owner.strip():
        return None
    owner = owner.strip()
    return owner if "__" in owner else f"{campaign_id}__{owner}"


def _skill_index(*roots: Path) -> dict[str, list[Path]]:
    index: dict[str, list[Path]] = {}
    for root in roots:
        for path in sorted(root.rglob("SKILL.md")):
            if any(part.startswith(".") for part in path.relative_to(root).parts):
                continue
            if path.resolve() != path.absolute():
                raise ValueError(f"Symlinked skill source is not supported: {path}")
            name = read_skill_name(path, "")
            if name and path.is_file():
                index.setdefault(name, []).append(path.parent)
    return index


def resolve_skills(names: object, context: str, index: dict[str, list[Path]],
                   *, excluded: frozenset[str]) -> dict[str, Path]:
    selected = {}
    for name in _names(names, f"{context}.oma_skills"):
        paths = index.get(name, [])
        if name in excluded and name in OMA_ANALYST_SKILLS:
            raise ValueError(f"{context}: skill {name!r} belongs to the campaign analyst; remove it from this role")
        if len(paths) != 1 or not PROFILE_ID_RE.fullmatch(name) or name in excluded:
            raise ValueError(f"{context}: skill {name!r} must resolve to one eligible OMA package (found {len(paths)})")
        if any(path.is_symlink() or not (path.is_file() or path.is_dir()) for path in paths[0].rglob("*")):
            raise ValueError(f"{context}: skill {name!r} contains unsupported files or symlinks")
        selected[name] = paths[0]
    return selected


def _job_ids(value: object, context: str) -> list[str]:
    if not isinstance(value, list) or any(not isinstance(job, dict) for job in value):
        raise ValueError(f"{context}.jobs: expected a list of job mappings")
    return _names([job.get("id") for job in value], f"{context}.jobs")


def with_lead_skills(agent_id: str, names: list[str]) -> list[str]:
    """A team lead's ``oma_skills`` always include the skills for learning and other campaigns, and never one OMA
    retired (team leads installed before then still list it)."""
    if not agent_id.endswith("__orchestrator"):
        return names
    kept = [name for name in names if name not in OMA_RETIRED_LEAD_SKILLS]
    return [*kept, *(name for name in sorted(OMA_LEAD_SKILLS) if name not in kept)]


def without_lead_only_skills(names: list[str]) -> list[str]:
    """A standalone agent's ``oma_skills`` never list the team-lead-only skills; older default agents did."""
    return [name for name in names if name not in OMA_LEAD_ONLY_SKILLS | OMA_RETIRED_LEAD_SKILLS]


def keeps_own_words(package: Path) -> bool:
    """A skill whose finished output passed its own checks says ``humanize: false``; a rewrite would undo them."""
    try:
        text = (package / "SKILL.md").read_text(encoding="utf-8-sig")[:4000]
    except OSError:
        return False
    match = re.match(r"---\s*\n(.*?)\n---", text, re.DOTALL)
    try:
        front = yaml.safe_load(match.group(1)) if match else None
    except Exception:
        return False
    return isinstance(front, dict) and front.get("humanize") is False


def resolve_agent_skills(names: object, agent_id: str, index: dict[str, list[Path]],
                         *, defaults: tuple[str, ...] = ()) -> dict[str, Path]:
    authored = _names(names, f"{agent_id}.oma_skills")
    if HUMANIZER_SKILL in defaults and HUMANIZER_SKILL not in authored and any(
            len(index.get(name, [])) == 1 and keeps_own_words(index[name][0]) for name in authored):
        defaults = tuple(name for name in defaults if name != HUMANIZER_SKILL)
    # Sync reserves the analytics skills for the analyst profile; refuse them here too, before install.
    excluded = OMA_DEFAULT_ONLY_SKILLS | OMA_LEAD_ONLY_SKILLS | OMA_MAINTENANCE_ONLY_SKILLS
    if not agent_id.endswith("__analyst"):
        excluded |= OMA_ANALYST_SKILLS
    if agent_id.endswith("__orchestrator"):
        excluded -= OMA_LEAD_SKILLS
    selected = with_lead_skills(agent_id, [*authored, *(name for name in defaults if name not in authored)])
    return resolve_skills(selected, agent_id, index, excluded=excluded)


def _read_agent(root: Path, campaign_id: str, agent_id: str, index: dict[str, list[Path]],
                *, default_skills: tuple[str, ...]) -> Agent:
    path = _member(root, agent_id)
    config_path = _member(path, "config.yaml")
    data = read_mapping(config_path)
    if data.get("id") != agent_id:
        raise ValueError(f"{agent_id}: config id does not match the roster")
    if data.get("campaign_id") != campaign_id:
        raise ValueError(f"{agent_id}: campaign_id must match {campaign_id}")
    validate_record("agent", data, config_path)
    del data["id"], data["campaign_id"], data["name"]
    data.pop("version", None)  # Legacy template metadata is not a native setting.
    data.pop("effective", None)  # Materialized OMA view, not an authored override.
    data.pop("analytics_sources", None)  # Ignore retired analytics configuration during profile creation.
    # OMA credential metadata stays in the record, not the native profile.
    data.pop("all-keys", None)
    data.pop("available-keys", None)
    description = data.pop("description")
    soul = _member(path, "SOUL.md").read_text(encoding="utf-8-sig")
    if not soul.strip():
        raise ValueError(f"{agent_id}: SOUL.md is empty")
    skills = resolve_agent_skills(data.pop("oma_skills", []), agent_id, index, defaults=default_skills)
    _job_ids(data.pop("jobs", []), agent_id)
    return Agent(agent_id, description, data, soul, skills)


def resolve(home: Path, campaign_id: str, config: dict, *, default_skills: tuple[str, ...] = ()) -> Campaign:
    """Resolve authored campaign and agent records, not shipped templates."""
    oma = _member(home.resolve(), "oma")
    data = campaign_fields(config, checked_id(campaign_id))
    ids = data.pop("agents")
    publisher = campaign_role_id(campaign_id, "publisher")
    if publisher not in ids:
        raise ValueError(f"{campaign_id}: roster must contain the canonical publisher {publisher}")
    index = _skill_index(_member(bundle_dir(home.resolve()), "skills"))
    agents_root = _member(oma, "agents")
    agents = tuple(_read_agent(agents_root, campaign_id, agent, index, default_skills=default_skills) for agent in ids)
    return Campaign(**data, agents=agents)
