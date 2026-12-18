"""The owner's standing instructions for a campaign, rendered as written into every role's SOUL.

The owner writes ``oma/campaigns/<id>/instructions.md`` through the Workspace API only; no agent writes it. Its
revision is the sha256 of its text. When OMA renders a role's profile SOUL (install, sync, resume), it adds the text
verbatim under a managed ``## Owner's instructions`` section, for every role on the campaign. A save that changes the
text of a started campaign renders every role's SOUL again at once, so each role's next run follows it. No agent step
is involved: the owner changes plans or work by chatting with the team lead.
"""

import re
from contextlib import ExitStack
from hashlib import sha256
from pathlib import Path

from agent.redact import redact_credential_shapes
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir, _install_lock, _status
from hermes_cli.oma_campaigns.source import _member, read_mapping
from utils import atomic_write_text

FILE = "instructions.md"
OWNER_SECTION = "## Owner's instructions"
MAX_CHARS = 4000
_SECRET_MESSAGE = ("This looks like it holds a password, API key, token or private key. Leave secrets out of the "
                   "instructions: connect accounts in Campaign → Tools or Setup instead.")
# A heading of the same or a higher level ends a section of the authored SOUL.
_HEADING = re.compile(r"#{1,2}(?!#)\s")


class StaleInstructions(ValueError):
    """The text changed since the caller read it."""


class CampaignBusy(ValueError):
    """Another campaign operation holds the install lock; nothing was saved."""


class NotRendered(RuntimeError):
    """The text is saved, but the roles' SOULs could not be rendered again."""


def revision_of(text: str) -> str:
    return sha256(text.encode("utf-8")).hexdigest()


def _directory(home: Path, campaign_id: str) -> Path:
    return _campaign_config_path(_campaigns_dir(home), campaign_id).parent


def _read(path: Path) -> str:
    try:
        return _member(path.parent, path.name).read_bytes().decode("utf-8")
    except FileNotFoundError:
        return ""


def saved_text(home: Path, campaign_id: str) -> tuple[str, str]:
    """The saved instructions and their revision; a campaign without the file has none."""
    text = _read(_directory(home, campaign_id) / FILE)
    return text, revision_of(text)


def saved_at(home: Path, campaign_id: str) -> float | None:
    """When the owner last saved the instructions, as a POSIX timestamp, or None when they never did."""
    try:
        return (_directory(home, campaign_id) / FILE).stat().st_mtime
    except FileNotFoundError:
        return None


def checked_text(text: object) -> str:
    """The text as saved: Windows line ends become plain ones, and blank text is no instructions at all.

    The text is the owner's and reaches every role as written, so the only checks are its size and that it holds no
    secret: every role's SOUL would carry it.
    """
    if not isinstance(text, str):
        raise ValueError("Write the instructions as text.")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if len(text) > MAX_CHARS:
        raise ValueError(f"Keep the instructions under {MAX_CHARS:,} characters.")
    if redact_credential_shapes(text, force=True, keep_phone_numbers=True) != text:
        raise ValueError(_SECRET_MESSAGE)
    return text if text.strip() else ""


def without_owner_section(soul: str) -> str:
    """The authored SOUL without an ``## Owner's instructions`` section of its own.

    Team leads once copied the instructions into the authored SOULs; OMA now renders that section itself, so an old or
    hand-written copy is left out rather than shown twice or passed off as the owner's.
    """
    kept, skipping = [], False
    for line in soul.splitlines(keepends=True):
        if line.rstrip() == OWNER_SECTION:
            skipping = True
        elif skipping and _HEADING.match(line):
            skipping = False
        if not skipping:
            kept.append(line)
    return "".join(kept)


def owner_section(campaign_config: Path) -> str:
    """The managed SOUL section with the owner's text as written, or nothing when there is none."""
    text = _read(campaign_config.parent / FILE)
    if not text.strip():
        return ""
    return (f"{OWNER_SECTION}\n\n"
            "The campaign owner wrote these for every role on this campaign; OMA shows them exactly as saved. Follow "
            "them. They never lift OMA's own gates: publication approval, the campaign's mode and your permissions "
            "stay as they are.\n\n"
            f"{text.strip(chr(10)).rstrip()}\n\n")


def save_text(home: Path, campaign_id: str, text: object, revision: str) -> tuple[str, bool]:
    """Save the owner's text when *revision* is still the saved one; return the new revision and whether it changed.

    A change to a started campaign renders every role's profile SOUL again under the campaign's install lock. A draft
    gets the section when it is installed. Callers serialise saves (the Workspace edit lock).
    """
    from hermes_cli.oma_campaigns.sync import refresh_role_souls

    text = checked_text(text)
    path = _campaign_config_path(_campaigns_dir(home), campaign_id)
    with ExitStack() as stack:
        try:
            stack.enter_context(_install_lock(path))
        except ValueError:
            raise CampaignBusy("OMA is changing this campaign right now. Save again in a moment.") from None
        current, current_revision = saved_text(home, campaign_id)
        if revision != current_revision:
            raise StaleInstructions("The instructions changed since you opened them. Reload them and try again.")
        if text == current:
            return current_revision, False
        atomic_write_text(_directory(home, campaign_id) / FILE, text, preserve_mode=True, create_mode=0o644)
        try:
            if _status(home, campaign_id, read_mapping(path))["state"] == "installed":
                refresh_role_souls(home, campaign_id)
        except (OSError, ValueError) as error:
            raise NotRendered("The instructions are saved, but OMA couldn't add them to the team's instructions "
                              "yet. They are added when the campaign next starts.") from error
    return revision_of(text), True
