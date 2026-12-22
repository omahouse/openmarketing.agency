"""Tell the owner, once, that the AI model account has no money left for campaign work, or that
its plan reached a usage limit that resets at a known time.

A Kanban worker that stops on the model provider's spending or credit limit exits
``KANBAN_BILLING_EXIT_CODE``; the dispatcher books the run ``rate_limited`` with
``provider_billing`` in its metadata and requeues the card (``kanban_db_dispatch``). A worker
that stops on a usage limit with a reset time is booked ``rate_limited`` with
``usage_resets_at``; its episode also ends when that time passes.

Nothing is stored here: the notice is read from those runs. An episode is open while some board
has such a run that ended after the start of the newest run that finished its work: a run that
began after the limit was hit and then finished proves the account works again, so the notice
clears by itself. The episode's key is its first hit, however long ago, so a chat gets one alert
per episode, not one per run. An episode ends when no run was refused for
``EPISODE_WINDOW_SECONDS``, so a notice cannot outlive the work that raised it.
"""

from __future__ import annotations

from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
import sqlite3
import time

from agent.runtime_scope import bind_profile_scope
from hermes_cli import kanban_db
from hermes_cli.kanban_db_dispatch import (
    _USAGE_RESET_MARGIN_SECONDS, _USAGE_WAIT_MAX_SECONDS, ACCOUNT_WORKED_OUTCOMES, PROVIDER_BILLING_MARKER, USAGE_RESETS_AT,
)
from hermes_cli.sqlite_safe_read import connect_tracked

# A claimed run (a worker ran it) that ends with one of these outcomes used the model: the account
# works. Runs Kanban writes for a card nobody claimed (an owner's block or done) carry no claim.
_WORKED_OUTCOMES = ACCOUNT_WORKED_OUTCOMES
# When the newest hit is older than this, the notice is gone: no card has tried since.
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
    resets_at: int | None = None
    """For a usage limit: when the newest refusal said it resets (epoch seconds). ``None`` for money."""

    @property
    def kind(self) -> str:
        return "provider-billing" if self.resets_at is None else "usage-limit"

    @property
    def text(self) -> str:
        return notice_text(self.provider) if self.resets_at is None else usage_notice_text(self.provider, self.resets_at)


def notice_text(provider: str = "") -> str:
    """The owner's words: what happened, what it stops, what to do. No ids, logs or links."""
    account = f"Your AI model account ({provider})" if provider else "Your AI model account"
    return (f"{account} reached its spending limit, so campaign work is paused. "
            "Raise the limit or add credits with your model provider. OMA tries again by itself.")


def usage_notice_text(provider: str, resets_at: int, *, now: float | None = None) -> str:
    """The owner's words for a plan's usage limit: what happened, that OMA goes on by itself and
    about when, and how to go on sooner. No ids, logs or links."""
    plan = f"Your AI model plan ({provider})" if provider else "Your AI model plan"
    minutes = max(1, -(-(int(resets_at) - int(time.time() if now is None else now)) // 60))
    if minutes < 60:
        wait = f"{minutes} minute" + ("" if minutes == 1 else "s")
    else:
        hours = -(-minutes // 60)
        wait = f"{hours} hour" + ("" if hours == 1 else "s")
    return (f"{plan} reached its usage limit, so campaign work is paused. OMA starts again by itself "
            f"when the limit resets, in about {wait}. To go on sooner, choose another model.")


def _board_runs(path: Path) -> tuple[list[tuple[int, str]], int, list[tuple[int, str, int]]]:
    """``(hits, worked, usage)`` on one board: ``(ended_at, task_id)`` of each run refused for money
    that ended after ``worked``, the start of the newest run that finished its work (0 when none),
    and ``(ended_at, task_id, resets_at)`` of each run refused since then on a usage limit with a reset time."""
    with closing(connect_tracked(path.as_uri() + "?mode=ro", uri=True, timeout=0.25, tracking_path=path)) as conn:
        conn.row_factory = sqlite3.Row
        conn.execute("BEGIN")  # both reads from one snapshot
        marks = ",".join("?" * len(_WORKED_OUTCOMES))
        worked = int(conn.execute(
            f"SELECT MAX(started_at) FROM task_runs WHERE outcome IN ({marks}) AND claim_lock IS NOT NULL",
            _WORKED_OUTCOMES,
        ).fetchone()[0] or 0)
        hits, usage = [], []
        for row in conn.execute(
            "SELECT task_id, ended_at, metadata FROM task_runs "
            "WHERE outcome = 'rate_limited' AND ended_at > ?", (worked,),
        ):
            if row["ended_at"] is None:
                continue
            metadata = kanban_db._json_dict(row["metadata"])
            resets_at = metadata.get(USAGE_RESETS_AT)
            if metadata.get(PROVIDER_BILLING_MARKER):
                hits.append((int(row["ended_at"]), row["task_id"]))
            elif isinstance(resets_at, int) and not isinstance(resets_at, bool):
                usage.append((int(row["ended_at"]), row["task_id"], resets_at))
    return hits, worked, usage


def _episode_start(ended: list[int]) -> int:
    """When the newest of these refusals' episode began: it goes back over every refusal that came
    within ``EPISODE_WINDOW_SECONDS`` of the next one."""
    start = max(ended)
    for at in sorted(ended, reverse=True):
        if start - at > EPISODE_WINDOW_SECONDS:
            break
        start = at
    return start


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
    usage: list[tuple[int, tuple[str, str], int]] = []
    worked = 0
    partial = False
    with bind_profile_scope(home, hydrate_secrets=False):
        for board in kanban_db.list_boards(include_archived=False):
            path = Path(board["db_path"])
            if not path.is_file():
                continue
            try:
                board_hits, board_worked, board_usage = _board_runs(path)
            except (OSError, sqlite3.Error, ValueError):
                partial = True
                continue
            hits.extend((ended, (board["slug"], task)) for ended, task in board_hits)
            usage.extend((ended, (board["slug"], task), resets) for ended, task, resets in board_usage)
            worked = max(worked, board_worked)
        open_hits = [(ended, task) for ended, task in hits if ended > worked]
        if open_hits and max(open_hits)[0] <= now - EPISODE_WINDOW_SECONDS:
            open_hits = []
        # A usage limit also ends when it resets. The notice clears with the dispatcher's wait, which can be
        # sooner; a try that the same limit then refuses goes on with its episode.
        same_limit = [(ended, task, resets) for ended, task, resets in usage
                      if ended > worked and now < resets + _USAGE_RESET_MARGIN_SECONDS]
        open_usage = [hit for hit in same_limit if now < hit[0] + _USAGE_WAIT_MAX_SECONDS]
        if not open_hits and not open_usage:
            return None, partial
        provider = _provider_label()
    if open_hits:  # money first: only the owner can fix it
        since = _episode_start([ended for ended, _ in open_hits])
        return ModelBudget(
            since=since, last_seen=max(ended for ended, _ in open_hits),
            cards=len({task for ended, task in open_hits if ended >= since}), provider=provider,
        ), partial
    newest = max(open_usage)
    return ModelBudget(
        since=_episode_start([ended for ended, _, _ in same_limit]), last_seen=newest[0],
        cards=len({task for _, task, _ in open_usage}), provider=provider, resets_at=newest[2],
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
            "lastSeen": budget.last_seen, "cards": budget.cards,
            **({"resetsAt": budget.resets_at} if budget.resets_at is not None else {})}
