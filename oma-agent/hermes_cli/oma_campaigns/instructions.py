"""The owner's standing instructions for a campaign, their versions, and the card that asks the team lead to apply them.

The owner writes ``oma/campaigns/<id>/instructions.md`` through the Workspace API only; no agent writes it. Its
revision is the sha256 of its text. When OMA renders the team lead's profile SOUL it adds the text verbatim inside
``<UserInstructions>`` under a managed ``## Owner's instructions`` section; other roles get no copy. Each save that
changes the text adds a version to ``instructions-history.json`` and queues one card for the team lead, which edits the
affected teammates' authored SOULs with ``soul-save`` and records the version with ``instructions-applied``. Every SOUL
edit is kept before and after, so the owner can see it, undo the version in effect, and apply a version again.
"""

from contextlib import ExitStack
from datetime import UTC, datetime
from hashlib import sha256
import json
from pathlib import Path
import re

from agent.redact import redact_credential_shapes
from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _install_lock, _status
from hermes_cli.oma_campaigns.plan_hold import INSTRUCTIONS_AUTHOR as AUTHOR
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import _member, read_mapping
from utils import atomic_write_text

FILE = "instructions.md"
HISTORY_FILE = "instructions-history.json"
OWNER_SECTION = "## Owner's instructions"
TAG = "UserInstructions"
MAX_CHARS = 4000
MAX_VERSIONS = 50
CARD_TITLE = "Apply the owner's new instructions"
CARD_BODY = ("The owner changed this campaign's instructions. Load `oma-campaign-instructions` with `skill_view` "
             "and apply them to the team.")
_MAX_SUMMARY = 1000
_MAX_SOUL = 32 * 1024
_SECRET_MESSAGE = ("This looks like it holds a password, API key, token or private key. Leave secrets out of the "
                   "instructions: connect accounts in Campaign → Tools or Setup instead.")
_TAGGED = re.compile(rf"<{TAG}\b[^>]*>.*?</{TAG}\s*>\n?", re.IGNORECASE | re.DOTALL)
_ANY_TAG = re.compile(rf"</?{TAG}\b", re.IGNORECASE)
# A card in one of these hasn't started: it reads the pending version when it does, so a save needs no other.
_NOT_STARTED = frozenset({"triage", "todo", "scheduled", "ready"})
# Headings OMA adds when it renders a role's profile SOUL; an authored SOUL that has them was copied from a profile.
_MANAGED_HEADINGS = ("## Your campaign context", "## Campaign Kanban board")


class StaleInstructions(ValueError):
    """The text or a SOUL changed since the caller read it."""


class CampaignBusy(ValueError):
    """Another campaign operation holds the install lock; nothing was saved."""


class NotRendered(ValueError):
    """The change is saved, but a SOUL or the card could not follow yet."""


class Conflict(ValueError):
    """The version can't be undone, applied or edited in its current state."""


class UnknownVersion(ValueError):
    """No such version in the campaign's history."""


def revision_of(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _directory(home: Path, campaign_id: str) -> Path:
    return _campaign_config_path(_campaigns_dir(home), campaign_id).parent


def _read(path: Path) -> str:
    try:
        return _member(path.parent, path.name).read_bytes().decode("utf-8")
    except FileNotFoundError:
        return ""


def saved_text(home: Path, campaign_id: str) -> tuple[str, str]:
    """The instructions in effect and their revision; a campaign without the file has none."""
    text = _read(_directory(home, campaign_id) / FILE)
    return text, revision_of(text)


def saved_at(home: Path, campaign_id: str) -> float | None:
    """When the instructions in effect were last written, as a POSIX timestamp, or None when they never were."""
    try:
        return (_directory(home, campaign_id) / FILE).stat().st_mtime
    except FileNotFoundError:
        return None


def checked_text(text: object) -> str:
    """The text as saved: Windows line ends become plain ones, and blank text is no instructions at all.

    The text is the owner's and reaches the team lead as written, so the only checks are its size and that it holds
    no secret.
    """
    if not isinstance(text, str):
        raise ValueError("Write the instructions as text.")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > MAX_CHARS:
        raise ValueError(f"Keep the instructions under {MAX_CHARS:,} characters.")
    if redact_credential_shapes(text, force=True, keep_phone_numbers=True) != text:
        raise ValueError(_SECRET_MESSAGE)
    return text if text.strip() else ""


# --- Rendering ------------------------------------------------------------------------------------------------------


def without_user_instructions(soul: str) -> str:
    """The authored SOUL without a ``<UserInstructions>`` block: only OMA renders the owner's words, so no SOUL can
    pass text off as theirs."""
    return _TAGGED.sub("", soul)


def owner_section(campaign_config: Path, team_lead: bool) -> str:
    """The team lead's managed SOUL section with the owner's text as written; nothing for other roles or no text."""
    text = _read(campaign_config.parent / FILE)
    if not team_lead or not text.strip():
        return ""
    return (f"{OWNER_SECTION}\n\n"
            "The campaign owner wrote the instructions below; OMA shows them exactly as saved. Follow them: they win "
            "over the play. When a card says they changed, load `oma-campaign-instructions` and bring the affected "
            "teammates' instructions in line. They never lift OMA's own gates: publication approval, the campaign's "
            "mode and your permissions stay as they are.\n\n"
            f"<{TAG}>\n{text.strip(chr(10)).rstrip()}\n</{TAG}>\n\n")


# --- History --------------------------------------------------------------------------------------------------------


def history(home: Path, campaign_id: str) -> dict:
    """``{"current": <version in effect or None>, "versions": [...oldest first]}``."""
    raw = _read(_directory(home, campaign_id) / HISTORY_FILE)
    data = json.loads(raw) if raw.strip() else {}
    if not isinstance(data, dict) or not isinstance(data.get("versions", []), list):
        raise ValueError(f"Invalid instructions history for {campaign_id}.")
    return {"current": data.get("current"), "versions": data.get("versions", [])}


def _write_history(home: Path, campaign_id: str, data: dict) -> None:
    versions = data["versions"]
    while len(versions) > MAX_VERSIONS:
        oldest = next(index for index, version in enumerate(versions) if version["version"] != data["current"])
        versions.pop(oldest)
    atomic_write_text(_directory(home, campaign_id) / HISTORY_FILE, json.dumps(data, ensure_ascii=False, indent=1),
                      preserve_mode=True, create_mode=0o644)


def find(data: dict, number: int) -> dict:
    for version in data["versions"]:
        if version["version"] == number:
            return version
    raise UnknownVersion(f"Version {number} isn't in this campaign's history.")


def _in_effect(data: dict) -> dict | None:
    return find(data, data["current"]) if data["current"] is not None else None


def _add_version(data: dict, text: str, *, source: str, restores: int | None) -> dict:
    """A new pending version in effect. A pending one it replaces is superseded and hands over its SOUL edits, so
    undoing the new version also reverts that partial work."""
    previous = _in_effect(data)
    base, base_text, edits = (data["current"], previous["text"] if previous else "", [])
    if previous and previous["state"] == "pending":
        previous["state"] = "superseded"
        base, base_text, edits = previous["base"], previous["base_text"], previous["edits"]
        previous["edits"] = []
    number = max((version["version"] for version in data["versions"]), default=0) + 1
    version = {"version": number, "saved_at": _now(), "source": source, "restores": restores, "text": text,
               "base": base, "base_text": base_text, "state": "pending", "card": None, "applied_at": None,
               "summary": None, "undone_at": None, "edits": edits}
    data["versions"].append(version)
    data["current"] = number
    return version


# --- SOULs ----------------------------------------------------------------------------------------------------------


def _soul_path(home: Path, agent_id: str) -> Path:
    return _member(_member(_member(_member(home, "oma"), "agents"), agent_id), "SOUL.md")


def authored_soul(home: Path, agent_id: str) -> str | None:
    try:
        return _soul_path(home, agent_id).read_bytes().decode("utf-8-sig")
    except FileNotFoundError:
        return None


def _write_soul(home: Path, agent_id: str, soul: str) -> None:
    atomic_write_text(_soul_path(home, agent_id), soul, preserve_mode=True, create_mode=0o644)


def _checked_soul(soul: str) -> str:
    if len(soul.encode("utf-8")) > _MAX_SOUL:
        raise ValueError(f"Keep a SOUL under {_MAX_SOUL // 1024} KiB.")
    soul = soul.replace("\r\n", "\n").replace("\r", "\n")
    if not soul.strip():
        raise ValueError("A SOUL can't be empty.")
    if _ANY_TAG.search(soul):
        raise ValueError(f"Leave <{TAG}> out of a teammate's SOUL: only OMA renders the owner's words, and only for "
                         "the team lead. Write what applies to the role in its `## Owner's instructions` section.")
    if any(heading in soul for heading in _MANAGED_HEADINGS):
        raise ValueError("Save the authored SOUL from `instructions`, not the profile copy: OMA adds its own sections.")
    return soul if soul.endswith("\n") else f"{soul}\n"


# --- Saving, the card, and rendering after a change -----------------------------------------------------------------


def _campaign(home: Path, campaign_id: str) -> tuple[Path, dict]:
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    config = read_mapping(path)
    validate_record("campaign", config, path)
    return path, config


def _locked(stack: ExitStack, path: Path) -> None:
    try:
        stack.enter_context(_install_lock(path))
    except ValueError:
        raise CampaignBusy("OMA is changing this campaign right now. Try again in a moment.") from None


def queue_card(home: Path, campaign: dict, board: str, version: int) -> str:
    """The team lead's card for the pending *version*: a card that hasn't started yet reads it when it does."""
    lead = campaign["orchestrator"]
    with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
        waiting = [task for task in kanban_db.list_tasks(conn, assignee=lead)
                   if task.created_by == AUTHOR and task.status in _NOT_STARTED]
        if waiting:
            return waiting[0].id
        return kanban_db.create_task(
            conn, board=board, assignee=lead, created_by=AUTHOR, title=CARD_TITLE, body=CARD_BODY,
            user_summary="Apply the owner's new campaign instructions to the team.", workspace_kind="scratch",
            idempotency_key=f"{AUTHOR}:{campaign['id']}:v{version}")


def queue_if_pending(home: Path, campaign: dict, board: str) -> str | None:
    """On a start or resume (the caller holds the install lock): queue the card for a version still pending, such as
    one a draft's owner saved before it had a board."""
    data = history(home, campaign["id"])
    version = _in_effect(data)
    if not version or version["state"] != "pending":
        return None
    version["card"] = queue_card(home, campaign, board, version["version"])
    _write_history(home, campaign["id"], data)
    return version["card"]


def _follow(home: Path, campaign_id: str, config: dict, agents: list[str], card_for: dict | None) -> None:
    """Render the changed roles' SOULs and queue the card for *card_for*; a draft does both when it starts."""
    from hermes_cli.oma_campaigns.sync import refresh_role_souls

    status = _status(home, campaign_id, config)
    if status["state"] != "installed":
        return
    try:
        refresh_role_souls(home, campaign_id, [config["orchestrator"], *agents])
        if card_for is not None:
            card_for["card"] = queue_card(home, {**config, "id": campaign_id}, status["kanban_board"],
                                          card_for["version"])
    except (OSError, ValueError) as error:
        raise NotRendered("The change is saved, but OMA couldn't pass it to the team lead yet. It does when the "
                          "campaign next starts.") from error


def save_text(home: Path, campaign_id: str, text: object, revision: str) -> tuple[str, bool]:
    """Save the owner's text when *revision* is still the one in effect; return the new revision and whether it changed.

    A change adds a pending version, renders the team lead's SOUL and queues its card. Callers serialise saves (the
    Workspace edit lock); the campaign's install lock keeps OMA's own operations out.
    """
    text = checked_text(text)
    with ExitStack() as stack:
        _locked(stack, _campaign_config_path(_campaigns_dir(home), campaign_id))
        current, current_revision = saved_text(home, campaign_id)
        if revision != current_revision:
            raise StaleInstructions("The instructions changed since you opened them. Reload them and try again.")
        if text == current:
            return current_revision, False
        _, config = _campaign(home, campaign_id)
        _commit(home, campaign_id, config, text, source="owner", restores=None)
    return revision_of(text), True


def _commit(home: Path, campaign_id: str, config: dict, text: str, *, source: str, restores: int | None) -> dict:
    data = history(home, campaign_id)
    version = _add_version(data, text, source=source, restores=restores)
    atomic_write_text(_directory(home, campaign_id) / FILE, text, preserve_mode=True, create_mode=0o644)
    _write_history(home, campaign_id, data)
    try:
        _follow(home, campaign_id, config, [], version)
    finally:
        _write_history(home, campaign_id, data)  # keeps the card id when one was queued
    return version


# --- Undo and apply -------------------------------------------------------------------------------------------------


def _drifted(home: Path, edits: list[dict], side: str) -> list[str]:
    return [edit["agent_id"] for edit in edits if authored_soul(home, edit["agent_id"]) != edit[side]]


def role_of(agent_id: str) -> str:
    return agent_id.partition("__")[2] or agent_id


def _drift_message(agents: list[str], verb: str) -> str:
    names = ", ".join(role_of(agent_id) for agent_id in agents)
    return (f"Can't {verb} this version: the instructions of {names} changed since. Save new instructions instead, "
            "and the team lead will bring them in line.")


def undo(home: Path, campaign_id: str, number: int) -> dict:
    """Undo the version in effect: its SOUL edits are reverted exactly and the text goes back to the one before it."""
    with ExitStack() as stack:
        _locked(stack, _campaign_config_path(_campaigns_dir(home), campaign_id))
        _, config = _campaign(home, campaign_id)
        data = history(home, campaign_id)
        version = find(data, number)
        if data["current"] != number:
            raise Conflict("Only the version in effect can be undone.")
        if drifted := _drifted(home, version["edits"], "after"):
            raise Conflict(_drift_message(drifted, "undo"))
        for edit in version["edits"]:
            _write_soul(home, edit["agent_id"], edit["before"])
        atomic_write_text(_directory(home, campaign_id) / FILE, version["base_text"], preserve_mode=True,
                          create_mode=0o644)
        version.update(state="undone", undone_at=_now())
        data["current"] = version["base"]
        _write_history(home, campaign_id, data)
        _follow(home, campaign_id, config, [edit["agent_id"] for edit in version["edits"]], None)
    return version


def redoable(home: Path, data: dict, version: dict) -> bool:
    """Whether *version* can be put back exactly: it was undone from the version now in effect and no SOUL it changed
    has moved since."""
    return (version["state"] == "undone" and version["base"] == data["current"]
            and not _drifted(home, version["edits"], "before"))


def apply(home: Path, campaign_id: str, number: int) -> dict:
    """Put *number* back in effect: replay its recorded edits exactly when possible, else save its text again as a
    new version for the team lead to apply."""
    with ExitStack() as stack:
        _locked(stack, _campaign_config_path(_campaigns_dir(home), campaign_id))
        _, config = _campaign(home, campaign_id)
        data = history(home, campaign_id)
        version = find(data, number)
        if data["current"] == number:
            raise Conflict("This version is already in effect.")
        if redoable(home, data, version):
            return _redo(home, campaign_id, config, data, version)
        if version["text"] == saved_text(home, campaign_id)[0]:
            raise Conflict("These instructions are already the ones in effect.")
        return _commit(home, campaign_id, config, version["text"], source="restore", restores=number)


def _redo(home: Path, campaign_id: str, config: dict, data: dict, version: dict) -> dict:
    for edit in version["edits"]:
        _write_soul(home, edit["agent_id"], edit["after"])
    atomic_write_text(_directory(home, campaign_id) / FILE, version["text"], preserve_mode=True, create_mode=0o644)
    version.update(state="applied" if version["applied_at"] else "pending", undone_at=None)
    data["current"] = version["version"]
    _write_history(home, campaign_id, data)
    try:
        _follow(home, campaign_id, config, [edit["agent_id"] for edit in version["edits"]],
                version if version["state"] == "pending" else None)
    finally:
        _write_history(home, campaign_id, data)
    return version


# --- The team lead's commands ---------------------------------------------------------------------------------------


def _pending(data: dict, number: int) -> dict:
    version = find(data, number)
    if data["current"] != number or version["state"] != "pending":
        raise StaleInstructions(f"Version {number} isn't waiting to be applied any more. Run `instructions` again.")
    return version


def lead_view(home: Path, campaign_id: str) -> dict:
    """What the team lead reads to apply the instructions: the text in effect, the pending version and what it changes,
    and each teammate's authored SOUL with its revision."""
    _, config = _campaign(home, campaign_id)
    data = history(home, campaign_id)
    text, _ = saved_text(home, campaign_id)
    version = _in_effect(data)
    pending = None
    if version and version["state"] == "pending":
        pending = {"version": version["version"], "text": version["text"], "previous_text": version["base_text"],
                   "edited": [edit["agent_id"] for edit in version["edits"]]}
    roster = []
    for agent_id in config["agents"]:
        if agent_id == config["orchestrator"]:
            continue
        soul = authored_soul(home, agent_id)
        roster.append({"agent_id": agent_id, "role": role_of(agent_id), "soul": soul,
                       "soul_revision": revision_of(soul or "")})
    return {"campaign_id": campaign_id, "instructions": text, "pending": pending, "roster": roster}


def save_soul(home: Path, campaign_id: str, agent_id: str, number: int, revision: str, soul: str) -> dict:
    """Write a teammate's authored SOUL for the pending *number*, record the edit, and render the role's profile."""
    soul = _checked_soul(soul)
    with ExitStack() as stack:
        _locked(stack, _campaign_config_path(_campaigns_dir(home), campaign_id))
        _, config = _campaign(home, campaign_id)
        if agent_id not in config["agents"] or agent_id == config["orchestrator"]:
            raise ValueError(f"{agent_id} isn't one of your teammates on this campaign.")
        data = history(home, campaign_id)
        version = _pending(data, number)
        current = authored_soul(home, agent_id)
        if current is None or not current.strip():
            raise ValueError(f"{agent_id} has no authored SOUL to edit. Sync the campaign first.")
        if revision != revision_of(current):
            raise StaleInstructions(f"{agent_id}'s SOUL changed since you read it. Run `instructions` again and redo "
                                    "the change.")
        edit = next((edit for edit in version["edits"] if edit["agent_id"] == agent_id), None)
        if edit is None:
            edit = {"agent_id": agent_id, "before": current}
            version["edits"].append(edit)
        edit.update(after=soul, at=_now())
        if edit["after"] == edit["before"]:
            version["edits"].remove(edit)
        _write_soul(home, agent_id, soul)
        _write_history(home, campaign_id, data)
        _follow(home, campaign_id, config, [agent_id], None)
    return {"agent_id": agent_id, "version": number, "soul_revision": revision_of(soul), "saved": True}


def mark_applied(home: Path, campaign_id: str, number: int, summary: str) -> dict:
    """Record that the team lead applied the pending *number*."""
    summary = (summary or "").strip()
    if not summary or len(summary) > _MAX_SUMMARY:
        raise ValueError(f'Say in --summary "..." what you changed, in under {_MAX_SUMMARY} characters.')
    with ExitStack() as stack:
        _locked(stack, _campaign_config_path(_campaigns_dir(home), campaign_id))
        data = history(home, campaign_id)
        version = _pending(data, number)
        version.update(state="applied", applied_at=_now(), summary=summary)
        _write_history(home, campaign_id, data)
    return {"campaign_id": campaign_id, "version": number, "state": "applied",
            "edited": [edit["agent_id"] for edit in version["edits"]]}
