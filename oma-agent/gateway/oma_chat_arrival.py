"""One short hello when a person comes to a direct chat after a while, instead of every alert that piled up.

``oma/chat-visits.json`` keeps when each direct chat last heard from its person. After ``AWAY``, or on ``/start``, the
alert loop sends one message with the counts and takes the pile as told; the work itself still waits in OMA. The
agent gets a few lines beside the person's message (``context_note``) and reads the rest only when it is asked.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
import hashlib
import json
import logging
from pathlib import Path
import threading
import time
from typing import Any

from utils import atomic_json_write

logger = logging.getLogger(__name__)
AWAY = 12 * 3600
PILE = 3  # up to this many alerts still go out one by one
_FIRST_LOOK = 7 * 24 * 3600  # how far back the first hello of a chat counts posts
_REPEAT = 6 * 3600  # an unchanged note is given again after this, as a long chat may have compressed it away
_QUESTIONS, _QUESTION = 5, 160
_LOCK = threading.Lock()
_WORDS = {"approval": ("draft", "drafts"), "blocker": ("question", "questions"), "incident": ("problem", "problems"),
          "input": ("plan to confirm", "plans to confirm")}


def _path(home: Path) -> Path:
    from hermes_cli.oma_workspace.paths import managed_path

    return managed_path(home, "oma", "chat-visits.json")


def _load(home: Path) -> dict:
    try:
        data = json.loads(_path(home).read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}
    return {key: row for key, row in data.items() if isinstance(row, dict)} if isinstance(data, dict) else {}


def _change(home: Path, platform: str, chat_id: str, change) -> None:
    with _LOCK:
        data = _load(home)
        change(data.setdefault(f"{platform}:{chat_id}", {}))
        atomic_json_write(_path(home), data, mode=0o600)


def visit(home: Path, platform: str, chat_id: str, *, started: bool = False, now: float | None = None) -> None:
    """The person wrote or tapped in this chat. Coming back after ``AWAY`` owes them a hello if alerts piled up;
    ``/start`` always gets one."""
    now = time.time() if now is None else now

    def change(row: dict) -> None:
        last = row.get("at")
        if started or last is None or now - last >= AWAY:
            row.setdefault("since", last)
            row["owed"] = "start" if started or row.get("owed") == "start" else "back"
        row["at"] = now

    _change(home, platform, chat_id, change)


def hello_due(home: Path, platform: str, chat_id: str, pile: int, *, now: float | None = None) -> str:
    """``start``, ``back`` or ``""``: whether this chat gets one hello now instead of ``pile`` alerts."""
    row, now = _load(home).get(f"{platform}:{chat_id}", {}), time.time() if now is None else now
    if row.get("owed") == "start":
        return "start"
    away = row.get("at") is None or now - row["at"] >= AWAY
    return "back" if pile > PILE and (row.get("owed") or away) else ""


def settled(home: Path, platform: str, chat_id: str) -> None:
    """The hello went out, or nothing had piled up for it."""
    def change(row: dict) -> None:
        row.pop("owed", None)
        row.pop("since", None)

    if _load(home).get(f"{platform}:{chat_id}", {}).get("owed"):
        _change(home, platform, chat_id, change)


def _posts_since(home: Path, since: float) -> int:
    from hermes_cli.oma_campaigns.analytics import campaign_dir
    from hermes_cli.oma_campaigns.install import installed
    from hermes_cli.oma_campaigns.publications import metric_records

    out = 0
    for item in installed(home):
        for record in metric_records(campaign_dir(home, item["id"])):
            try:
                at = datetime.fromisoformat(record["published_at"] or "")
            except ValueError:
                continue
            out += (at if at.tzinfo else at.replace(tzinfo=UTC)).timestamp() >= since
    return out


def _joined(parts: list[str]) -> str:
    return " and ".join([", ".join(parts[:-1]), parts[-1]]) if len(parts) > 1 else "".join(parts)


def hello(home: Path, platform: str, chat_id: str, counts: dict[str, int]) -> str:
    """The one message: what went out, what waits, and one question. ``counts`` is what waits, by alert kind."""
    row = _load(home).get(f"{platform}:{chat_id}", {})
    last = row.get("since", row.get("at"))
    posts = _posts_since(home, last if last is not None else time.time() - _FIRST_LOOK)
    lines = ["👋 Welcome back!" if last is not None else "👋 Hi, it's OMA, your marketing teammate."]
    if posts:
        when = "while you were away" if last is not None else "this week"
        lines.append(f"{posts} post{'s' if posts != 1 else ''} went out {when}.")
    waiting = [f"{count} {_WORDS[kind][count != 1]}" for kind, count in counts.items() if count and kind in _WORDS]
    total = sum(count for kind, count in counts.items() if kind in _WORDS)
    if waiting:
        lines.append(f"{_joined(waiting)} {'waits' if total == 1 else 'wait'} for you.")
    ask = "Shall we start with the most urgent one?" if total > 1 else \
        "Want to look at it now?" if total else "Nothing needs you right now. What would you like to work on?"
    return f"{' '.join(lines)}\n\n👉 {ask}"


def _note(home: Path) -> str:
    """What waits for the owner, in a few lines; empty when nothing does."""
    from hermes_cli.oma_campaigns.install import installed
    from hermes_cli.oma_campaigns.waiting import _approvals, _questions

    drafts, questions = 0, []
    for item in installed(home):
        drafts += len(_approvals(home, item["id"]))
        if board := item.get("kanban_board"):
            questions += [(item["id"], question) for question in _questions(home, board)]
    if not drafts and not questions:
        return ""
    lines = ["[OMA records, not from the person. Use them only if their message is about them; `overview` has the rest.",
             f"Drafts that wait for approval: {drafts}. Open questions: {len(questions)}."]
    for campaign_id, question in questions[:_QUESTIONS]:
        asked = " ".join(f"{question['title']}: {question['question']}".split())[:_QUESTION]
        options = f" (options: {' / '.join(question['options'])[:_QUESTION]})" if question.get("options") else ""
        lines.append(f"- {campaign_id} {question['id']} {question['question_id']}: {asked}{options}")
    if questions:
        lines.append("If their message answers one of these, in any words, record it before you reply: "
                     "`hermes --run-module hermes_cli.oma_campaigns answer <campaign> <task> <question id> <<'ANSWER'` "
                     "with the answer as its text. If it fits two with different answers, ask one short question. "
                     "A question or \"later\" is not an answer. For \"later\", keep it for the daily summary: "
                     "`hermes --run-module hermes_cli.oma_workspace.chat_desk hold campaign-<campaign>/<task>/<question id> "
                     "--say \"<what they have to do>\"`.")
    return "\n".join(lines) + "]"


async def context_note(source: Any, session_id: str) -> str:
    """Note the visit and give the agent what waits, when it changed since this conversation last had it."""
    from gateway.oma_chat_notes import alert_home

    home = alert_home(source)
    if home is None:
        return ""
    platform, chat_id = source.platform.value, str(source.chat_id)

    def prepare() -> str:
        visit(home, platform, chat_id)
        note, now = _note(home), time.time()
        given = [session_id, hashlib.sha256(note.encode()).hexdigest()]
        row = _load(home).get(f"{platform}:{chat_id}", {})
        if not note or (row.get("given") == given and now - row.get("given_at", 0) < _REPEAT):
            return ""
        _change(home, platform, chat_id, lambda kept: kept.update(given=given, given_at=now))
        return note

    try:
        return await asyncio.to_thread(prepare)
    except Exception:
        logger.warning("OMA could not add what waits to this chat's turn.", exc_info=True)
        return ""


async def arrived(source: Any, *, started: bool = False) -> None:
    """A message that no agent turn handles: ``/start``, or a reply to an alert."""
    from gateway.oma_chat_notes import alert_home

    home = alert_home(source)
    if home is None:
        return
    try:
        await asyncio.to_thread(visit, home, source.platform.value, str(source.chat_id), started=started)
    except Exception:
        logger.warning("OMA could not note a visit to this chat.", exc_info=True)
