"""The owner's skip of a draft that waits for their OK, and what the campaign learns from it.

A skip is the owner's no to a draft: the post leaves the campaign the way a rejected one does
(``publications.delete_publication``), History shows "You skipped …", and Put back restores it. Only the owner skips:
the Workspace API (the Console) is its one caller, and no agent command can skip, reject or delete a draft.

The owner may say why, with a few fixed reasons and their own words, or not at all:

- ``parse_skip`` reads the Console's ``skip`` field: ``{"why": [reason keys], "note": "their words"}``, both optional.
- ``tell_team_lead`` gives the reason to the campaign's team lead at once, as a card on the campaign board (the way OMA
  hands it a finished task or another campaign's message), or adds it to such a card that hasn't started, so a run of
  skips makes one run of the team lead.
- ``owner_skips`` lists the skips since a time and counts how often each reason came back. The day's learn step and
  the team lead's ``skips`` command read it, so a reason that repeats becomes a change of plan.

Every skip, also of a "you post" publication the owner chose not to post ("Skip: no time"), is a line in ``SKIPS`` too,
which plays read for their own reviews.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
import json
import logging
from pathlib import Path
import re
import sqlite3

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
from hermes_cli.oma_campaigns.storage import connect_campaign_data

# Every skip, one JSON line each, in the campaign folder: what the owner skipped and why, never its text.
SKIPS = "skipped-publications.jsonl"
# The reasons the Console offers, by key, in its order; the words are what History and the team lead read.
REASONS = {
    "off_brand": "Off-brand",
    "weak_facts": "Wrong or weak facts",
    "weak_media": "The picture or video is weak",
    "wrong_place": "Not for this network",
    "bad_timing": "Bad timing",
    "too_salesy": "Too salesy",
    "other": "Other",
}
MAX_NOTE = 500
AUTHOR = "oma-skip-note"
CLI = "hermes --run-module hermes_cli.oma_campaigns"
TITLE = "Use the owner's reason for a skipped draft"
_SUMMARY = "The owner skipped a draft and said why. Pass it on so the next drafts change."
# A card in one of these hasn't started: it reads every skip added to it when it does.
_NOT_STARTED = ("triage", "todo", "scheduled", "ready")
_EXCERPT = 800
_LISTED_EXCERPT = 200
_LISTED = 50
_SPACE = re.compile(r"\s+")
_LOG = logging.getLogger(__name__)

_STEPS = (
    "Make the drafts still to come avoid this, whatever the work is: a post, a reply, a listing or a page change. Tell "
    "the teammates who make this kind of draft: add a short comment to each of their open cards for it, saying in "
    "plain words what to change, and say it again in the next card you queue for that work. Keep to what the owner "
    "said and to the work it is about: a LinkedIn post skipped as badly timed says nothing about the blog.\n\n"
    "For example, the owner skipped a LinkedIn post as \"Too salesy\" and wrote \"Feels like an ad\". You comment on "
    "the writer's open LinkedIn card: \"The owner skipped the last LinkedIn post as too salesy ('feels like an ad'). "
    "Lead with the reader's problem, name the product once at the end, and leave out discounts.\"\n\n"
    "Don't redraft the skipped post or ask the owner about it: they can put it back from History. Never skip, reject "
    "or delete a draft yourself; only the owner does. One skip doesn't change the goals or plan: the daily review "
    "weighs the skips that repeat."
)


@dataclass(frozen=True)
class Skip:
    """The owner's reasons (keys of ``REASONS``, in its order) and their own words; both may be empty."""

    why: tuple[str, ...] = ()
    note: str | None = None

    @property
    def said(self) -> bool:
        return bool(self.why or self.note)

    def labels(self) -> list[str]:
        return [REASONS[key] for key in self.why]

    def words(self) -> str | None:
        """The line History shows under "You skipped …": the reasons, then the owner's words ("Other" gives way to
        them)."""
        parts = [REASONS[key] for key in self.why if not (key == "other" and self.note)]
        return " · ".join([*parts, *([f"“{self.note}”"] if self.note else [])]) or None

    def record(self) -> str:
        return json.dumps({"why": list(self.why), **({"note": self.note} if self.note else {})}, ensure_ascii=False)


def parse_skip(value: object) -> Skip:
    """The Console's ``skip`` field as a ``Skip``; ``ValueError`` says what to fix."""
    if not isinstance(value, dict) or set(value) - {"why", "note"}:
        raise ValueError('Send the skip as {"why": [...], "note": "..."}; both are optional.')
    why, note = value.get("why", []), value.get("note")
    if not isinstance(why, list) or any(not isinstance(key, str) or key not in REASONS for key in why):
        raise ValueError(f"Pick the reasons from {', '.join(REASONS)}.")
    if note is not None and not isinstance(note, str):
        raise ValueError("Say why in plain words.")
    note = _SPACE.sub(" ", "".join(ch for ch in note if ch.isprintable() or ch.isspace())).strip() if note else ""
    if len(note) > MAX_NOTE:
        raise ValueError(f"Say why in at most {MAX_NOTE} characters.")
    return Skip(tuple(key for key in REASONS if key in why), note or None)


def stored_skip(row: sqlite3.Row) -> Skip | None:
    """The owner's skip saved with a stopped publication; None for a rejection or a cancel, and for a skip of a "you
    post" publication, whose reason ("Skip: no time") stays its own text."""
    raw = row["skip"] if "skip" in row.keys() else None
    if not raw:
        return None
    saved = json.loads(raw)
    return Skip(tuple(key for key in REASONS if key in saved.get("why", [])), saved.get("note") or None)


def stop_kind(status: str, reason: str | None, skip: Skip | None = None) -> str:
    """How History names a stop: ``skipped`` (the owner skipped a draft, or one they were to post), ``rejected``
    (before it was approved) or ``cancelled`` (after)."""
    if skip is not None or (reason and reason.strip().lower().startswith("skip:")):
        return "skipped"
    return "rejected" if status in ("draft", "pending_approval") else "cancelled"


def log_skip(directory: Path, view: dict, reason: str | None, approver: str, at: str, skip: Skip | None = None) -> None:
    """One line per skipped publication in ``SKIPS``: where it would have gone and why (for a skipped draft, the
    reasons the owner picked and their words), never its text."""
    target = view.get("target") or {}
    entry = {"at": at, "id": view["id"], "kind": view.get("kind"), "platform": view.get("platform"),
             "delivery": view.get("delivery", "oma"), "community": target.get("community"), "url": target.get("url"),
             "reason": reason, "by": approver, **({"why": list(skip.why), "note": skip.note} if skip else {})}
    try:
        with (directory / SKIPS).open("a", encoding="utf-8") as log:
            log.write(json.dumps({key: value for key, value in entry.items() if value is not None}) + "\n")
    except OSError:
        _LOG.warning("Could not log the skip of publication %s.", view["id"])


def skipped_publications(home: Path, campaign_id: str, *, limit: int = 200) -> list[dict]:
    """The latest lines of the skip log, newest first."""
    try:
        lines = (_campaign_config_path(_campaigns_dir(home), campaign_id).parent / SKIPS).read_text(
            encoding="utf-8").splitlines()
    except OSError:
        return []
    out = []
    for line in reversed(lines):
        try:
            out.append(json.loads(line))
        except ValueError:
            continue
        if len(out) >= limit:
            break
    return out


def _quoted(text: str) -> str:
    return "\n".join(f"> {line}" if line else ">" for line in text.splitlines())


def _excerpt(draft: dict, limit: int) -> str:
    content = draft.get("content") if isinstance(draft.get("content"), dict) else {}
    text = "\n".join(str(part).strip() for part in (content.get("title"), content.get("text")) if part)
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def _note(view: dict, skip: Skip) -> str:
    """The skipped draft and the owner's reason, as the team lead reads it."""
    what = f"a {view.get('kind') or 'post'}" + (f" for {view['platform']}" if view.get("platform") else "")
    lines = [f"The owner skipped {what} that waited for their OK. It won't go out."]
    if view.get("author"):
        lines.append(f"{view['author']} wrote it.")
    if excerpt := _excerpt(view, _EXCERPT):
        lines.append(f"It read:\n{_quoted(excerpt)}")
    if skip.why:
        lines.append(f"Why: {', '.join(skip.labels())}.")
    if skip.note:
        lines.append(f"Their words:\n{_quoted(skip.note)}")
    return "\n\n".join(lines)


def tell_team_lead(home: Path, config: dict, view: dict, skip: Skip, key: str) -> str | None:
    """The card that carries the owner's reason to the team lead: a new one, or one of these that hasn't started yet.
    None when the owner gave no reason or the campaign has no board. A failure is logged and nothing more: the skip is
    saved, and the day's learn step still reads it."""
    board, lead = config.get("kanban_board"), config.get("orchestrator")
    if not skip.said or not board or not lead:
        return None
    note = _note(view, skip)
    try:
        with bind_profile_scope(home, hydrate_secrets=False), connect_closing(board=board) as conn:
            waiting = conn.execute(
                f"SELECT id FROM tasks WHERE assignee = ? AND created_by = ? AND status IN "
                f"({', '.join('?' for _ in _NOT_STARTED)}) ORDER BY created_at, id LIMIT 1",
                (lead, AUTHOR, *_NOT_STARTED)).fetchone()
            if waiting is not None:
                kanban_db.add_comment(conn, waiting["id"], AUTHOR,
                                      f"The owner skipped another draft before this card started. Use it too.\n\n{note}")
                return waiting["id"]
            return kanban_db.create_task(
                conn, title=TITLE, body=f"{note}\n\n{_STEPS}", user_summary=_SUMMARY, assignee=lead,
                created_by=AUTHOR, workspace_kind="scratch", idempotency_key=f"{AUTHOR}:{key}")
    except (OSError, sqlite3.Error):
        _LOG.warning("Could not tell the team lead of campaign %s about a skipped draft.", config.get("id"),
                     exc_info=True)
        return None


def _instant(value: object) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return parsed.astimezone(UTC) if parsed.tzinfo else None


def since_time(value: str | None) -> datetime | None:
    """``--since`` as an aware time; ``ValueError`` names the format."""
    if value is None:
        return None
    at = _instant(value)
    if at is None:
        raise ValueError("--since takes a time with its offset, such as 2035-01-01T00:00:00+00:00, as the learn step "
                         "gives it.")
    return at


def owner_skips(directory: Path, since: datetime | None = None, *, limit: int = _LISTED) -> dict:
    """The owner's skips after *since* (all of them when None), newest first, at most *limit*.

    ``reasons`` counts each reason over the skips that still stand (a draft put back no longer counts against it), and
    ``without_reason`` the ones the owner gave no reason for."""
    with connect_campaign_data(directory) as conn:
        rows = (conn.execute("SELECT * FROM stopped_publications ORDER BY seq DESC").fetchall()
                if conn is not None and conn.execute(
                    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone()
                else [])
    found = []
    for row in rows:
        try:
            at, skip, draft = _instant(row["stopped_at"]), stored_skip(row), json.loads(row["draft"])
        except ValueError:
            continue  # An unreadable row; History leaves it out the same way.
        if at is None or (since is not None and at <= since) or stop_kind(row["status"], row["reason"], skip) != "skipped":
            continue
        legacy = (row["reason"] or "").split(":", 1)[-1].strip() if skip is None else None
        found.append({
            "at": at.isoformat(timespec="seconds"), "kind": draft.get("kind"), "platform": draft.get("platform"),
            "excerpt": _excerpt(draft, _LISTED_EXCERPT) or None, "why": skip.labels() if skip else [],
            "words": skip.note if skip else legacy or None, "put_back": row["restored_at"] is not None,
        })
    standing = [skip for skip in found if not skip["put_back"]]
    reasons = Counter(label for skip in standing for label in skip["why"])
    return {"since": since.isoformat(timespec="seconds") if since else None, "count": len(found),
            "reasons": dict(reasons.most_common()),
            "without_reason": sum(not skip["why"] and not skip["words"] for skip in standing),
            "skips": found[:limit]}


def learn_line(directory: Path, since: str | None) -> str:
    """One sentence for the day's learn step when the owner skipped drafts since it last learned; empty otherwise."""
    try:
        skipped = owner_skips(directory, _instant(since) if since else None, limit=0)
    except (OSError, sqlite3.Error, ValueError):
        _LOG.warning("Could not count the owner's skips in %s", directory, exc_info=True)
        return ""
    if not skipped["count"]:
        return ""
    counts = [f"{label} {count}" for label, count in skipped["reasons"].items()]
    if skipped["without_reason"]:
        counts.append(f"no reason {skipped['without_reason']}")
    drafts = "1 draft" if skipped["count"] == 1 else f"{skipped['count']} drafts"
    detail = f" ({', '.join(counts)})" if counts else ""
    command = f"`{CLI} skips --since {since}`" if since else f"`{CLI} skips`"
    return f"The owner skipped {drafts} since then{detail}: read them with {command} and weigh the reasons that repeat."
