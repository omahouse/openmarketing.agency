"""The owner's skip of a draft that waits for their OK, and what the campaign learns from it.

A skip is the owner's no to a draft: the post leaves the campaign the way a rejected one does
(``publications.delete_publication``), History shows "You skipped …", and Put back restores it. Only the owner skips:
the Workspace API (the Console) is its one caller, and no agent command can skip, reject or delete a draft.

The owner may say why, with a few fixed reasons and their own words, or not at all:

- ``parse_skip`` reads the Console's ``skip`` field: ``{"why": [reason keys], "note": "their words", "remake": true}``,
  all optional. ``remake`` is the owner's "Make a better one": with a reason or their words, the team lead has the
  same work made again once, fixing what they said, and the new draft waits for their OK like any other. It links back
  with ``remake_of`` (``publications.save_publication``), and OMA refuses a second remake of the same draft. A remake
  the owner skips too is never made again: the idea is left out. The launch film is the exception: a launch has one,
  so it is made again each time the owner says what to change.
- ``tell_team_lead`` gives the reason to the campaign's team lead at once, as a card on the campaign board (the way OMA
  hands it a finished task or another campaign's message), or adds it to such a card that hasn't started, so a run of
  skips makes one run of the team lead. A skipped launch film is always told, since the launch page waits for it.
- ``owner_skips`` lists the skips since a time and counts how often each reason came back, and how many remakes the
  owner skipped too. The day's learn step and the team lead's ``skips`` command read it, so a reason that repeats
  becomes a change of plan.

Every skip, also of a "you post" publication the owner chose not to post ("Skip: no time"), is a line in ``SKIPS`` too,
which plays read for their own reviews.
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace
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
PUBLICATIONS = f"{CLI}.publications"
TITLE = "Use the owner's reason for a skipped draft"
_SUMMARY = "The owner skipped a draft. Pass on why, so the next drafts change, and have it made again if they asked."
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
    "When the owner asked for a better one, have the skipped draft made again, once. Queue one card for the teammate "
    "who makes this kind of work. Give it the skipped draft's ID and what to fix: the owner's words first, then the "
    "reasons. What to make depends on the reasons:\n"
    "- Off-brand, Wrong or weak facts, The picture or video is weak, Too salesy: the same idea for the same network "
    "and account, at the same time or the next free one, with what the owner named fixed.\n"
    "- Not for this network: the same idea made for another network that the plan already uses and where it fits "
    "better. When no such network fits, don't make it again.\n"
    "- Bad timing: the same draft, unchanged, at the next good time. When it is tied to a date or an event that has "
    "passed, don't make it again.\n"
    "- Other, or only their words: make it again when the words are about how it was made (the tone, a fact, the "
    "picture, the length). Don't when they say the idea or the topic is unwanted.\n"
    f"The teammate reads the skipped draft with `{PUBLICATIONS} show <ID>` and saves the new one with "
    f"`{PUBLICATIONS} save --remake-of <ID>`. It waits for the owner's OK like any draft. OMA makes a skipped draft "
    "again only once and refuses a second one.\n\n"
    "When the owner didn't ask for a better one, don't make it again. When the skipped draft was already made again "
    "after an earlier skip, leave the idea out: don't queue it again, and add one line to `learnings.md` (its path is "
    "`learnings_path` in `plan-tools`) that names the idea and the owner's reasons.\n\n"
    "For example, the owner skipped a LinkedIn post as \"Too salesy\", wrote \"Feels like an ad\" and asked for a "
    "better one. You queue the writer a card: \"Make the skipped LinkedIn post 3f9c… again. The owner said 'Feels "
    "like an ad' (Too salesy). Keep the idea, the account and the Tuesday 09:00 slot. Lead with the reader's problem "
    "and name the product once, at the end. Read it with `publications show 3f9c…` and save the new draft with "
    "`publications save --remake-of 3f9c…`.\" You also comment on the writer's other open LinkedIn cards: \"The owner "
    "skipped a LinkedIn post as too salesy ('feels like an ad'). Lead with the reader's problem, name the product once "
    "at the end, and leave out discounts.\"\n\n"
    "Never skip, reject or delete a draft yourself; only the owner does. Don't ask the owner about the skip: they can "
    "put it back from History. One skip doesn't change the goals or plan: the daily review weighs the skips that repeat."
)
# The launch film's skip carries its own steps: two teammates make it again, and the launch page waits for its link.
_FILM_AGAIN = (
    "This is the launch film, and the owner wants it changed. Queue the video maker first: give it the owner's words, "
    "have it change what they said, keep the rest and publish the `launch-film` preview again. Then the writer saves the "
    f"upload of the new preview with `{PUBLICATIONS} save --remake-of %s`, and the owner is asked again. The film is made "
    "again each time the owner says what to change, so \"only once\" below is not about it. When their words say they want "
    "no film at all, don't make it again: have the writer save the launch page with `without_video: true`."
)
_NO_FILM = (
    "This is the launch film, and the owner didn't ask for another one: the launch goes without a film. Have the writer "
    "save the launch page with `without_video: true`, so it stops waiting for the film's link. Make no other film, and "
    "don't ask the owner to upload one or for a link."
)


@dataclass(frozen=True)
class Skip:
    """The owner's reasons (keys of ``REASONS``, in its order) and their own words; both may be empty. ``remake``: the
    owner asked for a better one, and the team has it made again once."""

    why: tuple[str, ...] = ()
    note: str | None = None
    remake: bool = False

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
        return json.dumps({"why": list(self.why), **({"note": self.note} if self.note else {}),
                           **({"remake": True} if self.remake else {})}, ensure_ascii=False)


def parse_skip(value: object) -> Skip:
    """The Console's ``skip`` field as a ``Skip``; ``ValueError`` says what to fix. Without ``remake`` (a Console from
    before "Make a better one"), nothing is made again."""
    if not isinstance(value, dict) or set(value) - {"why", "note", "remake"}:
        raise ValueError('Send the skip as {"why": [...], "note": "...", "remake": true}; all are optional.')
    why, note, remake = value.get("why", []), value.get("note"), value.get("remake", False)
    if not isinstance(why, list) or any(not isinstance(key, str) or key not in REASONS for key in why):
        raise ValueError(f"Pick the reasons from {', '.join(REASONS)}.")
    if note is not None and not isinstance(note, str):
        raise ValueError("Say why in plain words.")
    if not isinstance(remake, bool):
        raise ValueError("Send remake as true or false.")
    note = _SPACE.sub(" ", "".join(ch for ch in note if ch.isprintable() or ch.isspace())).strip() if note else ""
    if len(note) > MAX_NOTE:
        raise ValueError(f"Say why in at most {MAX_NOTE} characters.")
    return Skip(tuple(key for key in REASONS if key in why), note or None, remake)


def remake_wanted(skip: Skip, remake_of: str | None, *, film: bool = False) -> Skip:
    """The skip as OMA acts on it: a remake only when the owner asked for one and said why, and never of a draft that
    was itself made again after a skip (its idea is left out). A launch has one ``film``, so saying what to change is
    asking for it again, from whichever screen they said it and as often as they do."""
    if film:
        return replace(skip, remake=skip.said)
    return replace(skip, remake=False) if skip.remake and (not skip.said or remake_of) else skip


def stored_skip(row: sqlite3.Row) -> Skip | None:
    """The owner's skip saved with a stopped publication; None for a rejection or a cancel, and for a skip of a "you
    post" publication, whose reason ("Skip: no time") stays its own text."""
    raw = row["skip"] if "skip" in row.keys() else None
    return skip_from(json.loads(raw)) if raw else None


def skip_from(saved: dict) -> Skip:
    """A ``Skip.record`` read back."""
    return Skip(tuple(key for key in REASONS if key in saved.get("why", [])), saved.get("note") or None,
                saved.get("remake") is True)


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
             "reason": reason, "by": approver,
             **({"why": list(skip.why), "note": skip.note, "remake": skip.remake or None} if skip else {})}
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
    """The skipped draft, the owner's reason and whether to make it again, as the team lead reads it."""
    what = f"a {view.get('kind') or 'post'}" + (f" for {view['platform']}" if view.get("platform") else "")
    account = view.get("account") if isinstance(view.get("account"), dict) else {}
    where = account.get("name") or account.get("handle")
    lines = [f"The owner skipped {what} that waited for their OK. It won't go out.",
             f"Its ID is {view['id']}." + (f" It went to {where}." if where else "")
             + (f" It was set for {view['scheduled_at']}." if view.get("scheduled_at") else "")]
    if view.get("author"):
        lines.append(f"{view['author']} wrote it.")
    if excerpt := _excerpt(view, _EXCERPT):
        lines.append(f"It read:\n{_quoted(excerpt)}")
    if skip.why:
        lines.append(f"Why: {', '.join(skip.labels())}.")
    elif not skip.note:
        lines.append("Why: they didn't say.")
    if skip.note:
        lines.append(f"Their words:\n{_quoted(skip.note)}")
    if view.get("launch_film"):
        lines.append(_FILM_AGAIN % view["id"] if skip.remake else _NO_FILM)
    elif view.get("remake_of"):
        earlier = skip_from(view.get("remade_after") or {}).words()
        lines.append("It was already made again once, after an earlier skip" + (f" ({earlier})" if earlier else "")
                     + ". Leave the idea out: don't make it again.")
    elif skip.remake:
        lines.append("The owner asked for a better one: have it made again, once.")
    else:
        lines.append("The owner didn't ask for a new one: don't make it again.")
    return "\n\n".join(lines)


def tell_team_lead(home: Path, config: dict, view: dict, skip: Skip, key: str) -> str | None:
    """The card that carries the owner's reason to the team lead: a new one, or one of these that hasn't started yet.
    None when the owner gave no reason (unless the draft was already made again once, so its idea is left out, or it is
    the launch film, which the launch page waits for) or the campaign has no board. A failure is logged and nothing
    more: the skip is saved, and the day's learn step still reads it."""
    board, lead = config.get("kanban_board"), config.get("orchestrator")
    if not (skip.said or view.get("remake_of") or view.get("launch_film")) or not board or not lead:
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

    ``reasons`` counts each reason over the skips that still stand (a draft put back no longer counts against it),
    ``without_reason`` the ones the owner gave no reason for, and ``remakes_skipped`` the drafts that were already made
    again after a skip and that the owner skipped too: the idea itself is unwanted. ``remake`` says the owner asked for
    a better one."""
    with connect_campaign_data(directory) as conn:
        rows = (conn.execute("SELECT * FROM stopped_publications ORDER BY seq DESC").fetchall()
                if conn is not None and conn.execute(
                    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone()
                else [])
    found = []
    for row in rows:
        try:
            at, skip, draft = _instant(row["stopped_at"]), stored_skip(row), json.loads(row["draft"])
            was_remake = bool(json.loads(row["publication"]).get("remake_of"))
        except ValueError:
            continue  # An unreadable row; History leaves it out the same way.
        if at is None or (since is not None and at <= since) or stop_kind(row["status"], row["reason"], skip) != "skipped":
            continue
        legacy = (row["reason"] or "").split(":", 1)[-1].strip() if skip is None else None
        found.append({
            "at": at.isoformat(timespec="seconds"), "kind": draft.get("kind"), "platform": draft.get("platform"),
            "excerpt": _excerpt(draft, _LISTED_EXCERPT) or None, "why": skip.labels() if skip else [],
            "words": skip.note if skip else legacy or None, "remake": bool(skip and skip.remake),
            "was_remake": was_remake, "put_back": row["restored_at"] is not None,
        })
    standing = [skip for skip in found if not skip["put_back"]]
    reasons = Counter(label for skip in standing for label in skip["why"])
    return {"since": since.isoformat(timespec="seconds") if since else None, "count": len(found),
            "reasons": dict(reasons.most_common()),
            "without_reason": sum(not skip["why"] and not skip["words"] for skip in standing),
            "remakes_skipped": sum(skip["was_remake"] for skip in standing), "skips": found[:limit]}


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
    line = f"The owner skipped {drafts} since then{detail}: read them with {command} and weigh the reasons that repeat."
    if remakes := skipped["remakes_skipped"]:
        which = "1 of them was a draft" if remakes == 1 else f"{remakes} of them were drafts"
        line += (f" {which} already made again after an earlier skip (`was_remake`): a strong sign the idea itself is "
                 "unwanted, so keep it out of the plan.")
    return line
