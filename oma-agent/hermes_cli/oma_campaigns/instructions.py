"""The owner's standing instructions for a campaign, and the card that asks its team lead to apply them.

The owner writes ``oma/campaigns/<id>/instructions.md`` through the Workspace API only; no agent writes it. Its
revision is the sha256 of its text. OMA never pastes the text into prompts: a save that changes it queues one card
for the campaign's team lead, which rewrites the ``## Owner's instructions`` section of the affected roles' SOULs
(``soul-save``) and records what it applied in the campaign's ``instructions_applied`` (``instructions-applied``).
A campaign without a board yet (a draft) or one whose card never applied the text gets the card on its next start.
"""

from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _install_lock, _status
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import _member, read_mapping
from utils import atomic_write_text

FILE = "instructions.md"
APPLIED = "instructions_applied"
AUTHOR = "oma-instructions"
OWNER_SECTION = "## Owner's instructions"
MAX_CHARS = 8000
_MAX_SUMMARY = 1000
_MAX_SOUL = 32 * 1024
# A card in one of these hasn't started: it reads the current instructions when it does, so a save needs no other.
_NOT_STARTED = frozenset({"triage", "todo", "scheduled", "ready"})
_CLOSED = frozenset({"done", "archived"})
# Headings OMA adds when it renders a role's profile SOUL; an authored SOUL that has them was copied from a profile.
_MANAGED_HEADINGS = ("## Your campaign context", "## Campaign Kanban board")

CARD_TITLE = "Apply the owner's new instructions"
CARD_BODY = ("The owner changed this campaign's instructions. Load `oma-campaign-instructions` with `skill_view` "
             "and apply them.")


class StaleInstructions(ValueError):
    """The text or SOUL changed since the caller read it."""


def revision_of(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()


def _directory(home: Path, campaign_id: str) -> Path:
    return _campaign_config_path(_campaigns_dir(home), campaign_id).parent


def saved_text(home: Path, campaign_id: str) -> tuple[str, str]:
    """The saved instructions and their revision; a campaign without the file has none."""
    path = _directory(home, campaign_id) / FILE
    try:
        data = path.read_bytes()
    except FileNotFoundError:
        data = b""
    text = data.decode("utf-8")
    return text, revision_of(text)


def checked_text(text: object) -> str:
    """The text as saved: Windows line ends become plain ones, and blank text is no instructions at all."""
    if not isinstance(text, str):
        raise ValueError("Write the instructions as text.")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > MAX_CHARS:
        raise ValueError(f"Keep the instructions under {MAX_CHARS:,} characters.")
    return text if text.strip() else ""


def save_text(home: Path, campaign_id: str, text: object, revision: str) -> tuple[str, bool]:
    """Save the owner's text when *revision* is still the saved one; return the new revision and whether it changed.

    Callers serialise saves (the Workspace edit lock). The campaign lock isn't needed: nothing else writes this file,
    and ``mark_applied`` records only a revision it checked against the file.
    """
    text = checked_text(text)
    current, current_revision = saved_text(home, campaign_id)
    if revision != current_revision:
        raise StaleInstructions("The instructions changed since you opened them. Reload them and try again.")
    if text == current:
        return current_revision, False
    atomic_write_text(_directory(home, campaign_id) / FILE, text, preserve_mode=True, create_mode=0o644)
    return revision_of(text), True


def applied(campaign: dict) -> dict | None:
    record = campaign.get(APPLIED)
    return record if isinstance(record, dict) else None


def pending(campaign: dict, text: str, revision: str) -> bool:
    """Whether the team lead still has to apply the text; a campaign that never had instructions has nothing to do."""
    record = applied(campaign)
    return bool(text) if record is None else record.get("revision") != revision


def _card_key(campaign: dict, revision: str) -> str:
    # The applied revision is part of the key: Kanban returns any non-archived card with the same key, so an owner who
    # goes back to text applied before still gets a card, while repeated saves and resumes of one change get one.
    before = (applied(campaign) or {}).get("revision") or "none"
    return f"{AUTHOR}:{campaign['id']}:{before}:{revision}"


def queue_review(home: Path, campaign: dict, board: str) -> str | None:
    """Queue the team lead's card for the current text, unless a card that hasn't started yet will read it anyway.

    A card that is running, blocked or in review won't pick up the newer text, so another card is queued beside it.
    """
    _, revision = saved_text(home, campaign["id"])
    orchestrator = campaign["orchestrator"]
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        cards = [task for task in kanban_db.list_tasks(conn, assignee=orchestrator)
                 if task.created_by == AUTHOR and task.status not in _CLOSED]
        if any(task.status in _NOT_STARTED for task in cards):
            return None
        return kanban_db.create_task(
            conn, board=board, assignee=orchestrator, created_by=AUTHOR, title=CARD_TITLE, body=CARD_BODY,
            user_summary="Apply the owner's new campaign instructions to the team.", workspace_kind="scratch",
            idempotency_key=_card_key(campaign, revision))


def queue_if_pending(home: Path, campaign: dict, board: str) -> str | None:
    """On a start or resume: queue the card when the team lead hasn't applied the current text."""
    text, revision = saved_text(home, campaign["id"])
    return queue_review(home, campaign, board) if pending(campaign, text, revision) else None


def latest_card(home: Path, campaign: dict, board: str | None) -> dict | None:
    """The newest card that asks the team lead to apply the instructions, for the Console's status."""
    if not board or not kanban_db.board_exists(board):
        return None
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        cards = [task for task in kanban_db.list_tasks(conn, assignee=campaign["orchestrator"])
                 if task.created_by == AUTHOR]
    newest = max(cards, key=lambda task: task.created_at or 0, default=None)
    return {"id": newest.id, "status": newest.status} if newest else None


def _campaign(home: Path, campaign_id: str) -> tuple[Path, dict]:
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    config = read_mapping(path)
    validate_record("campaign", config, path)
    return path, config


def mark_applied(home: Path, campaign_id: str, revision: str, summary: str) -> dict:
    """Record that the team lead applied *revision*; refused once the owner saved newer text."""
    summary = (summary or "").strip()
    if not summary or len(summary) > _MAX_SUMMARY:
        raise ValueError(f'Say in --summary "..." what you changed, in under {_MAX_SUMMARY} characters.')
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        _, config = _campaign(home, campaign_id)
        _, current = saved_text(home, campaign_id)
        if revision != current:
            raise StaleInstructions("The owner changed the instructions since you read them. Run `instructions` "
                                    "again and apply the current text.")
        record = {"revision": revision, "at": datetime.now(UTC).isoformat(timespec="seconds"), "summary": summary}
        updated = {**config, APPLIED: record}
        validate_record("campaign", updated, path)
        atomic_config_write(path, updated)
    return {"campaign_id": campaign_id, APPLIED: record}


def _soul_path(home: Path, agent_id: str) -> Path:
    return _member(_member(_member(_member(home, "oma"), "agents"), agent_id), "SOUL.md")


def _soul(home: Path, agent_id: str) -> tuple[str | None, str]:
    try:
        data = _soul_path(home, agent_id).read_bytes()
    except FileNotFoundError:
        return None, sha256(b"").hexdigest()
    return data.decode("utf-8-sig"), sha256(data).hexdigest()


def instructions(home: Path, campaign_id: str) -> dict:
    """What the team lead reads to apply the instructions: the text, what it applied last, and each role's SOUL."""
    _, config = _campaign(home, campaign_id)
    text, revision = saved_text(home, campaign_id)
    roster = []
    for agent_id in config["agents"]:
        soul, soul_revision = _soul(home, agent_id)
        roster.append({"agent_id": agent_id, "team_lead": agent_id == config["orchestrator"],
                       "soul": soul, "soul_revision": soul_revision})
    return {"campaign_id": campaign_id, "instructions": text, "revision": revision,
            APPLIED: applied(config), "pending": pending(config, text, revision), "roster": roster}


def _checked_soul(soul: str) -> str:
    if len(soul.encode("utf-8")) > _MAX_SOUL:
        raise ValueError(f"Keep a SOUL under {_MAX_SOUL // 1024} KiB.")
    soul = soul.replace("\r\n", "\n")
    if not soul.strip():
        raise ValueError("Supply the role's whole SOUL on stdin; it can't be empty.")
    lines = [line.rstrip() for line in soul.splitlines()]
    if any(heading in lines for heading in _MANAGED_HEADINGS):
        raise ValueError("Save only the role's own SOUL from `instructions`; OMA adds the campaign sections "
                         "(\"## Your campaign context\" and after) itself.")
    if lines.count(OWNER_SECTION) > 1:
        raise ValueError(f"Keep the owner's instructions under one `{OWNER_SECTION}` heading.")
    return soul if soul.endswith("\n") else soul + "\n"


def save_soul(home: Path, campaign_id: str, agent_id: str, revision: str, soul: str) -> dict:
    """Write a role's authored SOUL and, for a started campaign, render it into the role's profile as sync does."""
    from hermes_cli.oma_campaigns.sync import refresh_role_souls

    soul = _checked_soul(soul)
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with _install_lock(path):
        _, config = _campaign(home, campaign_id)
        if agent_id not in config["agents"] or agent_id.partition("__")[0] != campaign_id:
            raise ValueError(f"{agent_id} is not on this campaign's team.")
        current, current_revision = _soul(home, agent_id)
        if revision != current_revision:
            raise StaleInstructions(f"{agent_id}'s SOUL changed since you read it. Run `instructions` again and "
                                    "redo the change.")
        changed = soul != current
        if changed:
            atomic_write_text(_soul_path(home, agent_id), soul, preserve_mode=True, create_mode=0o644)
        rendered = (_status(home, campaign_id, config)["state"] == "installed"
                    and agent_id in refresh_role_souls(home, campaign_id, [agent_id]))
    return {"agent_id": agent_id, "soul_revision": sha256(soul.encode("utf-8")).hexdigest(),
            "saved": changed, "profile_updated": rendered}
