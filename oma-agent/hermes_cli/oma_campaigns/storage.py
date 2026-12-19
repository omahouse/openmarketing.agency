"""Campaign-local SQLite storage, shared by features that persist campaign data."""

from contextlib import AbstractContextManager, closing, contextmanager
import os
from pathlib import Path
import sqlite3
import stat
from tempfile import TemporaryDirectory
from typing import Literal, overload

from hermes_cli.oma_campaigns.source import _member

_DATA_NAME = "data.sqlite3"
_LEGACY_NAME = "publications.sqlite3"
_PUBLICATIONS = """
CREATE TABLE IF NOT EXISTS publications (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    revision INTEGER NOT NULL CHECK (revision > 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'pending_approval', 'approved', 'publishing', 'published', 'failed')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    approved_by TEXT,
    approved_at TEXT,
    task_id TEXT,
    claim_token TEXT,
    result TEXT
);
"""
_REVISIONS = """
CREATE TABLE IF NOT EXISTS publication_revisions (
    publication_id TEXT NOT NULL REFERENCES publications(id),
    revision INTEGER NOT NULL,
    draft TEXT NOT NULL,
    PRIMARY KEY (publication_id, revision)
);
"""
_INDEX = "CREATE INDEX IF NOT EXISTS idx_publications_task ON publications(task_id);"
# A publication a person rejected or cancelled before it went out. It leaves the publications table, so no queue,
# calendar or check sees it, but its row and stopped revision stay here for the History page and for putting it back.
_STOPPED = """
CREATE TABLE IF NOT EXISTS stopped_publications (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    stopped_at TEXT NOT NULL,
    stopped_by TEXT NOT NULL,
    reason TEXT,
    publication TEXT NOT NULL,
    draft TEXT NOT NULL,
    restored_at TEXT,
    restored_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_stopped_publications_id ON stopped_publications(id);
"""


def _existing_file(directory: Path, name: str) -> Path | None:
    path = _member(directory, name)
    try:
        mode = path.lstat().st_mode
    except FileNotFoundError:
        return None
    if not stat.S_ISREG(mode):
        raise OSError("Campaign data storage is not a regular file.")
    return path


def campaign_data_exists(directory: Path) -> bool:
    return bool(_existing_file(directory, _DATA_NAME) or _existing_file(directory, _LEGACY_NAME))


def _initialize(path: Path, legacy: Path | None) -> None:
    # Stage a private, complete database. Concurrent first writers must not replace the winner.
    with TemporaryDirectory(prefix=".campaign-data-", dir=path.parent) as tmp:
        staged = Path(tmp) / path.name
        staged.touch(mode=0o600, exist_ok=False)
        with closing(sqlite3.connect(staged)) as dest:
            if legacy is not None:
                with closing(sqlite3.connect(legacy.as_uri() + "?mode=ro", uri=True)) as source:
                    # Pin a read snapshot with SQLite's normal busy timeout before backup, which
                    # otherwise retries busy errors indefinitely. Include committed WAL contents.
                    source.execute("BEGIN")
                    source.execute("SELECT 1 FROM sqlite_schema LIMIT 1").fetchone()
                    source.backup(dest)
                dest.execute("PRAGMA journal_mode = DELETE")
            dest.executescript(_PUBLICATIONS + _REVISIONS + _INDEX)
        try:
            os.link(staged, path)
        except FileExistsError:
            if _existing_file(path.parent, path.name) is None:
                raise


def _enable_publication_drafts(conn: sqlite3.Connection) -> None:
    definition = conn.execute("SELECT sql FROM sqlite_schema WHERE name = 'publications' AND type = 'table'").fetchone()
    if "'blocked'" in definition[0]:
        # An unreleased build stored a delivery blocked on its owner as status `blocked`; where a delivery stands now
        # lives on its card only. Such a record is settled as failed (a person's answer still reopens it).
        conn.execute("UPDATE publications SET status = 'failed' WHERE status = 'blocked'")
    if "'draft'" in definition[0]:
        return
    # Rebuild only the publication tables to widen their CHECK constraint. The caller's
    # write transaction makes the migration atomic, including both sides of the foreign key.
    conn.execute("ALTER TABLE publication_revisions RENAME TO publication_revisions_previous")
    conn.execute("ALTER TABLE publications RENAME TO publications_previous")
    conn.execute(_PUBLICATIONS)
    conn.execute(_REVISIONS)
    conn.execute("INSERT INTO publications SELECT * FROM publications_previous")
    conn.execute("INSERT INTO publication_revisions SELECT * FROM publication_revisions_previous")
    conn.execute("DROP TABLE publication_revisions_previous")
    conn.execute("DROP TABLE publications_previous")
    conn.execute(_INDEX)


@overload
def connect_campaign_data(directory: Path, *, write: Literal[True]) -> AbstractContextManager[sqlite3.Connection]: ...


@overload
def connect_campaign_data(directory: Path, *, write: Literal[False] = False) -> AbstractContextManager[sqlite3.Connection | None]: ...


@contextmanager
def connect_campaign_data(directory: Path, *, write: bool = False):
    """Open campaign data; only writers initialize storage or import the legacy database."""
    path = _existing_file(directory, _DATA_NAME)
    if path is None:
        legacy = _existing_file(directory, _LEGACY_NAME)
        if write:
            path = directory / _DATA_NAME
            _initialize(path, legacy)
        else:
            path = _existing_file(directory, _DATA_NAME) or legacy
            if path is None:
                yield None
                return
    with closing(sqlite3.connect(path.as_uri() + ("?mode=rw" if write else "?mode=ro"), uri=True)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        if write:
            conn.execute("BEGIN IMMEDIATE")
        with conn:
            if write:
                _enable_publication_drafts(conn)
                columns = {entry[1] for entry in conn.execute("PRAGMA table_info(publications)")}
                if "scheduled_at" not in columns:
                    conn.execute("ALTER TABLE publications ADD COLUMN scheduled_at TEXT")
                    conn.execute("ALTER TABLE publications ADD COLUMN schedule_version INTEGER NOT NULL DEFAULT 0")
                if "chosen_account" not in columns:
                    # The account a reviewer picked among several connected ones, and platform-limit waits.
                    conn.execute("ALTER TABLE publications ADD COLUMN chosen_account TEXT")
                    conn.execute("ALTER TABLE publications ADD COLUMN delivery_attempts INTEGER NOT NULL DEFAULT 0")
                    conn.execute("ALTER TABLE publications ADD COLUMN retry_reason TEXT")
                if "person_step" not in columns:
                    # A step only a person can do (a CAPTCHA) on the publisher's open browser tab.
                    conn.execute("ALTER TABLE publications ADD COLUMN person_step TEXT")
                if "connection_hold" not in columns:
                    # The platform a draft OMA would approve itself waits for: once connected, OMA approves and sends it.
                    conn.execute("ALTER TABLE publications ADD COLUMN connection_hold TEXT")
                if "author" not in columns:
                    # The campaign agent that wrote the current revision, so a reviewer knows whom to ask.
                    conn.execute("ALTER TABLE publications ADD COLUMN author TEXT")
                if "remake_of" not in columns:
                    # A draft the owner skipped and asked to have made again: the skipped one's ID, and the reasons
                    # they gave then (skips.Skip.record), which the new draft shows.
                    conn.execute("ALTER TABLE publications ADD COLUMN remake_of TEXT")
                    conn.execute("ALTER TABLE publications ADD COLUMN remade_after TEXT")
                if not conn.execute("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'stopped_publications'").fetchone():
                    # One statement at a time: executescript would commit the open write transaction.
                    for statement in filter(str.strip, _STOPPED.split(";")):
                        conn.execute(statement)
                if "skip" not in {entry[1] for entry in conn.execute("PRAGMA table_info(stopped_publications)")}:
                    # The owner's skip of a draft: the reasons they picked and their words (skips.Skip.record).
                    conn.execute("ALTER TABLE stopped_publications ADD COLUMN skip TEXT")
            yield conn


# When the campaign last did something OMA paces (learned, updated its state), by name.
_MARKS = "CREATE TABLE IF NOT EXISTS campaign_marks (name TEXT PRIMARY KEY, at TEXT NOT NULL)"


def read_mark(directory: Path, name: str) -> str | None:
    """The ISO time the campaign last recorded *name*, or None before the first."""
    with connect_campaign_data(directory) as conn:
        if conn is None or not conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'campaign_marks'").fetchone():
            return None
        row = conn.execute("SELECT at FROM campaign_marks WHERE name = ?", (name,)).fetchone()
    return row[0] if row else None


def swap_mark(conn: sqlite3.Connection, name: str, at: str) -> str | None:
    """Record *name* at *at* inside the caller's write transaction; returns the time it replaced."""
    conn.execute(_MARKS)
    row = conn.execute("SELECT at FROM campaign_marks WHERE name = ?", (name,)).fetchone()
    conn.execute("INSERT OR REPLACE INTO campaign_marks VALUES (?, ?)", (name, at))
    return row[0] if row else None


def peek_mark(conn: sqlite3.Connection, name: str) -> str | None:
    """*name*'s time inside the caller's write transaction, without changing it."""
    conn.execute(_MARKS)
    row = conn.execute("SELECT at FROM campaign_marks WHERE name = ?", (name,)).fetchone()
    return row[0] if row else None
