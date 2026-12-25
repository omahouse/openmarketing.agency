"""What the owner changed in the words of a draft, so the next drafts are written their way.

An owner's edit (``publications.edit_publication``: Approvals, or their chat) becomes the draft's next revision, beside
the words its agent wrote. ``record_edit`` notes that this revision is the owner's, and ``owner_edits`` pairs the two:
the lines as the agent wrote them and as the owner left them. A campaign's agents read them before they write again,
with ``hermes --run-module hermes_cli.oma_campaigns.draft_edits``; no card or model runs for an edit.

An edit counts while its publication stands. A draft the owner skipped is no example of their words (``skips``).
"""

from __future__ import annotations

import argparse
from datetime import datetime
from difflib import SequenceMatcher
import json
from pathlib import Path
import sqlite3
import sys

from .launch_catalog import SUBMISSION_KINDS
from .media import edited_media
from .publications import PublicationError, _agent_campaign, _campaign, _check_revision, person_delivery
from .skips import since_time
from .storage import connect_campaign_data

_TABLE = """CREATE TABLE IF NOT EXISTS owner_draft_edits (
    publication_id TEXT NOT NULL, revision INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (publication_id, revision))"""
# Their text holds a form's fields, not sentences somebody wrote.
_FORMS = SUBMISSION_KINDS | {"profile-update"}
_MAX_TEXT = 4000  # A LinkedIn post has 3,000 at most; of an article, the changed lines say enough.
_MAX_CHANGES = 20


def edited_draft(row: sqlite3.Row, revision: int, text: str, title: str | None, media: list | None = None) -> dict:
    """The draft of *row* with the reviewer's wording and media, refused when it is stale, no longer pending or
    unchanged."""
    _check_revision(row, revision)
    draft = json.loads(row["draft"])
    # A person may still change their own words after approval, until they post it.
    if row["status"] != "pending_approval" and not (row["status"] == "approved" and person_delivery(draft)):
        raise PublicationError(409, "This publication is no longer awaiting approval.")
    content = {**draft["content"], "text": text.strip()}
    if title is not None:
        if title.strip():
            content["title"] = title.strip()
        elif draft["kind"] in SUBMISSION_KINDS:
            raise PublicationError(422, "Name the product before saving.")
        else:
            content.pop("title", None)
    if media is not None:
        content["media"] = edited_media(draft, media)
        if not content["media"] and not draft["content"].get("media"):
            content = {key: value for key, value in content.items() if key != "media" or key in draft["content"]}
    if content == draft["content"]:
        raise PublicationError(422, "Change the wording before saving." if media is None else "Change something before saving.")
    # The writer's checks were for their own words, not the reviewer's.
    return {**{key: value for key, value in draft.items() if key != "checks"}, "content": content}


def record_edit(conn: sqlite3.Connection, publication_id: str, revision: int, at: str) -> None:
    """Note, inside the caller's write transaction, that *revision* holds the owner's words."""
    conn.execute(_TABLE)
    conn.execute("INSERT OR REPLACE INTO owner_draft_edits VALUES (?, ?, ?)", (publication_id, revision, at))


def _words(draft: dict) -> str:
    content = draft.get("content") or {}
    return "\n".join(part for part in (content.get("title"), content.get("text")) if isinstance(part, str) and part)


def _cut(text: str) -> str:
    return text if len(text) <= _MAX_TEXT else text[:_MAX_TEXT - 1].rstrip() + "…"


def _changes(before: str, after: str) -> list[dict]:
    """Each passage the owner changed, as it was and as it is now; an empty side was added or taken out."""
    was, now = ([line.strip() for line in text.splitlines() if line.strip()] for text in (before, after))
    return [{"was": _cut("\n".join(was[a:b])), "now": _cut("\n".join(now[c:d]))}
            for tag, a, b, c, d in SequenceMatcher(None, was, now, autojunk=False).get_opcodes() if tag != "equal"]


def _runs(rows: list[sqlite3.Row]) -> list[tuple[sqlite3.Row, sqlite3.Row]]:
    """The first and last of the edits the owner made one after another, so a draft they saved three times is one edit."""
    runs: list[tuple[sqlite3.Row, sqlite3.Row]] = []
    for row in rows:
        if runs and (last := runs[-1][1])["publication_id"] == row["publication_id"] and last["revision"] + 1 == row["revision"]:
            runs[-1] = (runs[-1][0], row)
        else:
            runs.append((row, row))
    return runs


def owner_edits(directory: Path, since: datetime | None = None, *, limit: int = 10) -> dict:
    """The drafts whose words the owner changed after *since* (all when None), newest first, at most *limit*.

    ``changes`` are the passages they changed and ``text`` is the whole text as they left it."""
    with connect_campaign_data(directory) as conn:
        if conn is None or not conn.execute(
                "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'owner_draft_edits'").fetchone():
            return {"count": 0, "edits": []}
        rows = conn.execute("SELECT e.*, p.status FROM owner_draft_edits e JOIN publications p ON p.id = e.publication_id "
                            "ORDER BY e.publication_id, e.revision").fetchall()
        drafts = {(row["publication_id"], row["revision"]): json.loads(row["draft"]) for row in conn.execute(
            "SELECT * FROM publication_revisions WHERE publication_id IN (SELECT publication_id FROM owner_draft_edits)")}
    # Put back from History, a draft keeps only the revision it was stopped at: the edits before that have lost the
    # words they changed, and the next one starts from the words that came back.
    whole = [row for row in rows if {(row["publication_id"], row["revision"] - 1),
                                     (row["publication_id"], row["revision"])} <= drafts.keys()]
    found = []
    for first, last in _runs(whole):
        before = drafts[first["publication_id"], first["revision"] - 1]
        after = drafts[last["publication_id"], last["revision"]]
        if after.get("kind") in _FORMS:
            continue
        if since is not None and datetime.fromisoformat(last["at"]) <= since:
            continue
        if not (changes := _changes(_words(before), _words(after))):
            continue  # Only its pictures changed.
        found.append({"id": last["publication_id"], "at": last["at"], "kind": after.get("kind"),
                      "platform": after.get("platform"), "status": last["status"], "changes": changes[:_MAX_CHANGES],
                      "text": _cut(_words(after))})
    found.sort(key=lambda edit: edit["at"], reverse=True)
    return {"count": len(found), "edits": found[:limit]}


def read_edits(home: Path, campaign_id: str, agent_id: str, since: str | None = None, limit: int = 10) -> dict:
    """The campaign's ``owner_edits`` for one of its own agents."""
    directory, config = _campaign(home, campaign_id)
    if agent_id not in config["agents"]:
        raise PublicationError(403, "The agent does not belong to this campaign.")
    return owner_edits(directory, since_time(since), limit=limit)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Read what the owner changed in the words of your campaign's drafts, newest first: the passages as "
                    "they were and as they are now (changes), and the whole text as the owner left it (text).")
    parser.add_argument("--since", help="Only edits after this time, as an ISO-8601 timestamp with a UTC offset")
    parser.add_argument("--limit", type=int, default=10, choices=range(1, 51), metavar="1-50",
                        help="How many edits to read (default 10)")
    args = parser.parse_args(argv)
    try:
        result = read_edits(*_agent_campaign(), args.since, args.limit)
    except (ValueError, OSError, sqlite3.Error) as exc:
        print(f"OMA draft edits: {exc}", file=sys.stderr)
        return 1
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
