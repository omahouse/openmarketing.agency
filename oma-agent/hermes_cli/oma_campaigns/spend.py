"""The campaign's ledger of paid tool calls: one row per call, kept in the campaign data store.

Plays rewrite and reset their own files; this ledger lives in ``data.sqlite3`` beside the publications,
so the totals a budget cap reads survive a play's reset. Rows are only added, never changed.
"""

from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re

from hermes_cli.oma_campaigns.analytics import campaign_dir
from hermes_cli.oma_campaigns.storage import connect_campaign_data

_SCHEMA = """
CREATE TABLE IF NOT EXISTS paid_calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    agent TEXT NOT NULL,
    tool TEXT NOT NULL,
    cost_micros INTEGER NOT NULL CHECK (cost_micros >= 0),
    call_key TEXT UNIQUE,
    note TEXT
)
"""
_TOOL = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}")
_KEY = re.compile(r"[A-Za-z0-9_-]{1,128}")
_MAX_USD = Decimal(100)


def _micros(cost_usd: str) -> int:
    try:
        cost = Decimal(cost_usd)
    except (InvalidOperation, TypeError):
        cost = Decimal("NaN")
    if not cost.is_finite() or not 0 <= cost <= _MAX_USD:
        raise ValueError(f"Give the call's cost in US dollars, from 0 to {_MAX_USD}, such as 0.0012.")
    return int((cost * 1_000_000).to_integral_value())


def _usd(micros: int) -> str:
    return f"{Decimal(micros) / 1_000_000:.6f}"


def spend_totals(home: Path, campaign_id: str, tools: list[str] | None = None) -> dict:
    """Paid calls today, this month (UTC) and since the campaign began; only *tools* when named."""
    now = datetime.now(UTC)
    day, month = now.strftime("%Y-%m-%d"), now.strftime("%Y-%m")
    where, args = ("", ()) if not tools else (f" WHERE tool IN ({', '.join('?' * len(tools))})", tuple(tools))
    row = None
    with connect_campaign_data(campaign_dir(home, campaign_id)) as conn:
        if conn and conn.execute("SELECT 1 FROM sqlite_schema WHERE name = 'paid_calls'").fetchone():
            row = conn.execute(
                "SELECT COUNT(*), COALESCE(SUM(cost_micros), 0),"
                " COALESCE(SUM(CASE WHEN substr(at, 1, 7) = ? THEN cost_micros END), 0),"
                " COALESCE(SUM(CASE WHEN substr(at, 1, 10) = ? THEN cost_micros END), 0)"
                f" FROM paid_calls{where}", (month, day, *args)).fetchone()
    calls, lifetime, this_month, today = row if row else (0, 0, 0, 0)
    result = {"campaign_id": campaign_id, "currency": "USD", "today": _usd(today), "this_month": _usd(this_month),
              "lifetime": _usd(lifetime), "calls": calls, "day": day, "month": month}
    if tools:
        result["tools"] = tools
    return result


def record_spend(home: Path, campaign_id: str, agent_id: str, tool: str, cost_usd: str, *,
                 call_key: str | None = None, note: str | None = None) -> dict:
    """Add one paid call; a repeated *call_key* is counted once. Answers with the new totals."""
    if not _TOOL.fullmatch(tool or ""):
        raise ValueError("Name the paid tool, such as GETANYAPI_FACEBOOK_SEARCH_POSTS.")
    if call_key is not None and not _KEY.fullmatch(call_key):
        raise ValueError("Use letters, digits, - and _ in the call key (at most 128).")
    if note is not None and (len(note) > 500 or not note.isprintable()):
        raise ValueError("Keep the note to one line of at most 500 characters.")
    micros = _micros(cost_usd)
    at = datetime.now(UTC).isoformat(timespec="seconds")
    with connect_campaign_data(campaign_dir(home, campaign_id), write=True) as conn:
        conn.execute(_SCHEMA)
        recorded = conn.execute(
            "INSERT INTO paid_calls (at, agent, tool, cost_micros, call_key, note) VALUES (?, ?, ?, ?, ?, ?)"
            " ON CONFLICT (call_key) DO NOTHING", (at, agent_id, tool, micros, call_key, note)).rowcount == 1
    return {"recorded": recorded, **spend_totals(home, campaign_id)}
