"""The owner's question about a directory's mail, on a publisher card that delivers no listing (such as reading a form
behind a sign-in).

A listing's own card asks through its publication (``finish`` with ``sender_mismatch``). Any other card asks with
``kanban_block(mail={directory_id, email})``. OMA writes the question and its answers, not the agent, so every such card
reads the same and always offers what the owner may choose. The pick is saved here before the publisher runs again:
only the owner's own click lets ``directory-inbox`` return the mail.
"""

from datetime import datetime
from pathlib import Path
import sqlite3
from zoneinfo import ZoneInfo

from hermes_constants import get_default_hermes_root
from hermes_cli import kanban_db
from hermes_cli.oma_campaigns.board_team import board_team

from .directory_web import FAKE, NO_LINK, answer_mail, mail_question
from .launch_catalog import get_launch

AUTHOR = "oma-publications"
_NAME_LIMIT = 50

# What the owner's answer tells the publisher, on the card it resumes.
MAIL_ANSWERS = {
    "open": "The owner says the mail from {sender} is real. If that mail holds a sign-in code, ask the site for a new one "
            "first. Then run `directory-inbox` again: it returns the mail now. Use its link or code and carry on with "
            "this card.",
    "confirmed": "The owner confirmed the account themselves. Sign in and carry on with this card.",
}
_STOP = ("The owner does not want OMA to use {name}. Don't sign in there again. Record `directory-existing skip "
         "{directory} --reason not_a_fit --detail \"The owner stopped it\"`, say so on its listing card, and complete "
         "this card.")
_ORDER = {FAKE: ("stop", "confirmed"), NO_LINK: ("confirmed", "stop")}
_WORDS = {FAKE: "This mail looks fake. OMA did not open it. If you look at it, don't click anything in it.",
          NO_LINK: "OMA found no safe link in this mail. Open the mail and confirm the account yourself."}


def _name(directory_id: str) -> str:
    from .directory_catalog import get_directory

    entry = get_directory(directory_id) or get_launch(directory_id) or {}
    return " ".join(str(entry.get("name") or directory_id).split())[:_NAME_LIMIT]


def _when(home: Path, at: int) -> str:
    from .owner_timezone import saved_timezone

    local = datetime.fromtimestamp(at, ZoneInfo(saved_timezone(home) or "UTC"))
    return f"{local.day} {local:%B, %H:%M}"


def _find(mail: dict) -> str:
    """How the owner gets to the mail to look at it; nothing for one OMA kept without its inbox."""
    if link := mail.get("link"):
        return f"\n\n[See this mail in Gmail]({link})"
    return f"\n\nLook for it in {mail['inbox']}. Look in Spam too." if mail.get("inbox") else ""


def ask_about_mail(conn: sqlite3.Connection, task_id: str, value: object) -> dict:
    """The question for the mail ``directory-inbox`` left closed: ``reason``, ``options`` and the ``mail`` its answer
    settles. Raises ``ValueError`` for the worker when this card can't ask it."""
    from .publications import _publisher

    if (not isinstance(value, dict) or set(value) != {"directory_id", "email"}
            or not all(isinstance(item, str) and item.strip() for item in value.values())):
        raise ValueError("mail takes exactly {directory_id, email}, as you gave them to directory-inbox")
    home, team, task = get_default_hermes_root().resolve(), board_team(conn), kanban_db.get_task(conn, task_id)
    if team is None or task is None or task.assignee != _publisher(home, team.record)[0]:
        raise ValueError("only the campaign publisher's own card asks about a directory's mail")
    if task.created_by == "oma-publications":
        raise ValueError("this card delivers a listing: finish it with next_step sender_mismatch instead")
    directory, email = value["directory_id"].strip(), value["email"].strip().lower()
    mail = mail_question(home, directory, email)
    if mail is None:
        raise ValueError(f"directory-inbox left no mail closed for {directory} on {email}, so there is nothing to ask")
    name = _name(directory)
    answers = _ORDER.get(mail["why"], ("open", "stop", "confirmed"))
    labels = {"open": "Yes, open it", "stop": f"No, skip {name}", "confirmed": "I confirmed it myself"}
    title = f"Please confirm your {name} account." if mail["why"] == NO_LINK else f"Is this mail really from {name}?"
    words = _WORDS.get(mail["why"], "OMA is not sure who sent it, so OMA did not open it.")
    return {"reason": f"{title}\n\n{words}\n\nFrom {mail['from']}, {_when(home, mail['received_at'])}{_find(mail)}",
            "options": [labels[answer] for answer in answers],
            "mail": {**mail, "directory": directory, "email": email, "name": name, "answers": list(answers)}}


def asked_mail(payload: object) -> dict | None:
    """The mail an open block's event payload asks the owner about."""
    mail = payload.get("mail") if isinstance(payload, dict) else None
    return mail if isinstance(mail, dict) and isinstance(mail.get("answers"), list) else None


def settle_mail(mail: dict, option: int) -> str:
    """Save the owner's pick and say what the publisher does next."""
    answer = mail["answers"][option]
    if answer == "stop":
        return _STOP.format(name=mail["name"], directory=mail["directory"])
    question = {key: mail[key] for key in ("from", "received_at", "why", "inbox", "link") if key in mail}
    answer_mail(get_default_hermes_root().resolve(), mail["directory"], mail["email"], question, answer)
    return MAIL_ANSWERS[answer].format(sender=mail["from"])
