"""Tell the owner, once, that the AI model account has no money left for campaign work.

A Kanban worker that stops on the model provider's spending or credit limit exits
``KANBAN_BILLING_EXIT_CODE``; the dispatcher books the run ``rate_limited`` with
``provider_billing`` in its metadata and requeues the card (``kanban_db_dispatch``).

Nothing is stored here: the notice is read from those runs. An episode is open while some board
has such a run that ended after the start of the newest run that finished its work: a run that
began after the limit was hit and then finished proves the account works again, so the notice
clears by itself. The episode's key is its first hit, so a chat gets one alert per episode, not
one per run. Runs older than ``EPISODE_WINDOW_SECONDS`` are ignored, so a notice cannot outlive
the work that raised it.
"""

from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
import sqlite3
import time

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_dispatch import PROVIDER_BILLING_MARKER
from hermes_cli.sqlite_safe_read import connect_tracked

# A claimed run (a worker ran it) that ends with one of these outcomes used the model: the account
# works. Runs Kanban writes for a card nobody claimed (an owner's block or done) carry no claim.
_WORKED_OUTCOMES = ("completed", "review_requested", "changes_requested", "blocked")
# A hit older than this no longer opens a notice: no card has tried since.
EPISODE_WINDOW_SECONDS = 3 * 24 * 3600


@dataclass(frozen=True)
class ModelBudget:
    """An open episode: the model provider refused campaign work for want of money."""

    since: int
    """When the first refused run of this episode ended (epoch seconds); the episode's key."""
    last_seen: int
    """When the newest refused run ended."""
    cards: int
    """How many cards were held back in this episode."""
    provider: str = ""
    """The provider's name ("OpenRouter"), or ``""`` when the configured provider is not known."""

    @property
    def text(self) -> str:
        return notice_text(self.provider)


def notice_text(provider: str = "") -> str:
    """The owner's words: what happened, what it stops, what to do. No ids, logs or links."""
    account = f"Your AI model account ({provider})" if provider else "Your AI model account"
    return (f"{account} reached its spending limit, so campaign work is paused. "
            "Raise the limit or add credits with your model provider. OMA tries again by itself.")


def _board_runs(path: Path, after: int) -> tuple[list[tuple[int, str]], int]:
    """``(hits, worked)`` on one board: ``(ended_at, task_id)`` of each refused run that ended after
    ``after``, and the start of the newest run that finished its work (0 when none)."""
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")  # both reads from one snapshot
        hits = [
            (int(row["ended_at"]), row["task_id"])
            for row in conn.execute(
                "SELECT task_id, ended_at, metadata FROM task_runs "
                "WHERE outcome = 'rate_limited' AND ended_at > ?", (after,),
            )
            if kanban_db._json_dict(row["metadata"]).get(PROVIDER_BILLING_MARKER) and row["ended_at"] is not None
        ]
        marks = ",".join("?" * len(_WORKED_OUTCOMES))
        worked = conn.execute(
            f"SELECT MAX(started_at) FROM task_runs WHERE outcome IN ({marks}) AND claim_lock IS NOT NULL",
            _WORKED_OUTCOMES,
        ).fetchone()[0]
    return hits, int(worked or 0)


def _provider_label() -> str:
    """The configured provider's name, when it is one OMA knows (never a URL or a key)."""
    try:
        from agent.billing_links import build_billing_block
        from hermes_cli.config import load_config_readonly

        model = load_config_readonly().get("model")
        if not isinstance(model, dict):
            return ""
        block = build_billing_block(provider=str(model.get("provider") or ""),
                                    base_url=str(model.get("base_url") or ""), model="")
        return block.provider_label if (block.billing_url or block.is_nous) else ""
    except Exception:
        return ""


def read_model_budget(home: Path, *, now: float | None = None) -> tuple[ModelBudget | None, bool]:
    """The open episode or ``None``, and whether a board could not be read."""
    now = int(time.time() if now is None else now)
    hits: list[tuple[int, tuple[str, str]]] = []
    worked = 0
    partial = False
    with bind_profile_scope(home, hydrate_secrets=False):
        for board in kanban_db.list_boards(include_archived=False):
            path = Path(board["db_path"])
            if not path.is_file():
                continue
            try:
                board_hits, board_worked = _board_runs(path, now - EPISODE_WINDOW_SECONDS)
            except (OSError, sqlite3.Error, ValueError):
                partial = True
                continue
            hits.extend((ended, (board["slug"], task)) for ended, task in board_hits)
            worked = max(worked, board_worked)
        open_hits = [(ended, task) for ended, task in hits if ended > worked]
        if not open_hits:
            return None, partial
        provider = _provider_label()
    return ModelBudget(
        since=min(ended for ended, _ in open_hits), last_seen=max(ended for ended, _ in open_hits),
        cards=len({task for _, task in open_hits}), provider=provider,
    ), partial


def projection(home: Path) -> dict | None:
    """The open episode for the Console (``modelBudget`` on a campaign's progress), or ``None``.

    Best effort: a board that cannot be read never hides the campaign's own progress."""
    try:
        budget, _ = read_model_budget(home)
    except (OSError, sqlite3.Error, ValueError):
        return None
    if budget is None:
        return None
    return {"text": budget.text, "provider": budget.provider, "since": budget.since,
            "lastSeen": budget.last_seen, "cards": budget.cards}
