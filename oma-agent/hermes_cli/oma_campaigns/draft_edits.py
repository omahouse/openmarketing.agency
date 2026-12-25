"""What the owner changed in the words of a draft, so the next drafts are written their way.

An owner's edit (``publications.edit_publication``: Approvals, or their chat) becomes the draft's next revision, beside
the words its agent wrote. ``record_edit`` notes that this revision is the owner's, and ``owner_edits`` pairs the two:
the lines as the agent wrote them and as the owner left them. A campaign's agents read them with ``publications edits``
before they write again; no card or model runs for an edit.

An edit counts while its publication stands. A draft the owner skipped is no example of their words (``skips``).
"""

from __future__ import annotations

from datetime import datetime
from difflib import SequenceMatcher
import json
from pathlib import Path
import sqlite3

from hermes_cli.oma_campaigns.launch_catalog import SUBMISSION_KINDS
from hermes_cli.oma_campaigns.storage import connect_campaign_data

_TABLE = """CREATE TABLE IF NOT EXISTS owner_draft_edits (
    publication_id TEXT NOT NULL, revision INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (publication_id, revision))"""
# Their text holds a form's fields, not sentences somebody wrote.
_FORMS = SUBMISSION_KINDS | {"profile-update"}
_MAX_TEXT = 4000  # A LinkedIn post has 3,000 at most; of an article, the changed lines say enough.
_MAX_CHANGES = 20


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
    found = []
    for first, last in _runs(rows):
        before = drafts.get((first["publication_id"], first["revision"] - 1))
        after = drafts.get((last["publication_id"], last["revision"]))
        # Put back from History, a draft keeps only the revision it was stopped at.
        if before is None or after is None or after.get("kind") in _FORMS:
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
