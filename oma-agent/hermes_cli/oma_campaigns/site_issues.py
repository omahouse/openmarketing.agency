"""A Technical SEO campaign's problem list, read for its collectors and for the owner's Results tab.

The pinned site-health function keeps the list in `site-health/ISSUES.json` in the campaign folder. Each issue
moves found → proposed → applied → live → confirmed, or to accepted when the owner keeps it as it is, and its
`history` says when; `runs` lists each watch and full crawl. An agent's script writes the file, so a file that
can't be read counts as no list, and an entry that isn't an issue is skipped.
"""

from datetime import UTC, datetime
import json
from pathlib import Path

from hermes_cli.oma_campaigns.source import _member

STATES = ("found", "proposed", "applied", "live", "confirmed", "accepted")
OPEN = ("found", "proposed", "applied")
MAX_BYTES = 16 * 1024 * 1024
MAX_ISSUES, MAX_URLS = 1000, 200


def load(directory: Path) -> dict | None:
    """{issues, runs} with only well-formed entries, or None when the campaign keeps no readable list."""
    try:
        path = _member(_member(directory, "site-health"), "ISSUES.json")
        with path.open("rb") as handle:
            raw = handle.read(MAX_BYTES + 1)
        data = json.loads(raw) if len(raw) <= MAX_BYTES else None
    except (OSError, ValueError, RecursionError):
        return None
    if not isinstance(data, dict) or not isinstance(data.get("issues"), list):
        return None
    issues = [issue for issue in data["issues"] if isinstance(issue, dict) and issue.get("state") in STATES
              and isinstance(issue.get("id"), str)][:MAX_ISSUES]
    runs = [run for run in data.get("runs") or [] if isinstance(run, dict) and moment(run.get("at"))]
    return {"issues": issues, "runs": runs}


def moment(value) -> str | None:
    """An ISO time with its zone, in UTC; None for anything else."""
    if not isinstance(value, str) or len(value) > 40:
        return None
    try:
        point = datetime.fromisoformat(value)
    except ValueError:
        return None
    return point.astimezone(UTC).isoformat(timespec="seconds") if point.tzinfo else None


def reached(issue: dict, state: str) -> str | None:
    """When the issue last moved to this state."""
    times = [moment(entry.get("at")) for entry in issue.get("history") or []
             if isinstance(entry, dict) and entry.get("state") == state]
    return max(filter(None, times), default=None)


def text(issue: dict, key: str) -> str:
    value = issue.get(key)
    return value if isinstance(value, str) else ""


def urls(issue: dict) -> list[str]:
    return [url for url in issue.get("urls") or [] if isinstance(url, str)]


def pages(issue: dict) -> int:
    count = issue.get("count")
    return count if type(count) is int and count >= 0 else len(urls(issue))


def records(directory: Path) -> list[dict]:
    """The issues a collector reads with ctx.issues(): no examples, notes or card references."""
    data = load(directory)
    return [{
        "id": issue["id"], "check": text(issue, "check"), "priority": text(issue, "priority"),
        "state": issue["state"], "scope": text(issue, "scope"), "what": text(issue, "what"),
        "pages": pages(issue), "urls": urls(issue)[:MAX_URLS],
        "first_seen": moment(issue.get("first_seen")) or reached(issue, "found"),
        "last_seen": moment(issue.get("last_seen")),
        "live_at": reached(issue, "live"), "confirmed_at": reached(issue, "confirmed"),
    } for issue in (data or {}).get("issues", [])]
