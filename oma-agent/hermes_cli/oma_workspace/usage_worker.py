"""Product analytics for the work nobody clicks: finished agent tasks, onboarding's stages, AI usage and a daily sign of life.

A worker in the workspace service looks once a minute. ``STATE`` in the OMA folder says what it has counted, so nothing is
counted twice or lost over a restart. An installation without that file starts from now, without its history: one that
is older than this worker, or that had product analytics off, when the file is deleted.

- ``agent_task_finished``: one run of a task by an agent, with its role, how it ended, how long it took, and the model,
  tokens and cost of the session that did it.
- ``onboarding_research_finished``, ``onboarding_finished``: the plan is ready to read; the campaigns are set up.
- ``installation_active``: once a day (UTC) while OMA runs: how many campaigns, drafts and channels there are.
- ``ai_usage_daily``: once a day for each model used since the last one, chats and scheduled jobs included.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime
import json
import logging
import os
from pathlib import Path
import re
import sqlite3
from threading import Event, Thread
import time

from hermes_cli import kanban_db
from hermes_cli.oma_campaigns import planned_posts, product_analytics
from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
from hermes_cli.oma_campaigns.source import DEFAULT_CAMPAIGN_MODE, read_mapping
from hermes_cli.oma_campaigns.storage import campaign_data_exists, connect_campaign_data

from .errors import WorkspaceError
from .onboarding import BOARD, KEY, RESEARCH, REVISION, onboarding_progress
from .task_trace import _read_only, _session_for

logger = logging.getLogger(__name__)

STATE = "product-analytics.json"
_LOOK_SECONDS = 60
# A worker saves its last tokens just after it closes its card.
_SETTLE_SECONDS = 120
_RUNS_PER_LOOK = 200
_PROFILE = re.compile(r"[a-z0-9][a-z0-9_-]{0,127}")
_OUTCOMES = frozenset({"completed", "blocked", "crashed", "timed_out", "spawn_failed", "gave_up", "reclaimed"})
_TOKENS = ("input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens", "reasoning_tokens", "api_call_count")
_SUMS = ", ".join(f"COALESCE(SUM({name}), 0)" for name in _TOKENS)
# What the provider charged when it says so, else Hermes's own estimate.
_COST = "COALESCE(SUM(CASE WHEN actual_cost_usd > 0 THEN actual_cost_usd ELSE estimated_cost_usd END), 0)"
_USAGE = tuple(name.replace("api_call_count", "api_calls") for name in _TOKENS) + ("cost_usd",)

Counted = tuple[str, dict, datetime | None]


def _load(home: Path) -> dict:
    try:
        state = json.loads((home / "oma" / STATE).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return {}
    return state if isinstance(state, dict) else {}


def _save(home: Path, state: dict) -> None:
    path = home / "oma" / STATE
    staged = path.with_name(f".{STATE}.tmp")
    staged.write_text(json.dumps(state), encoding="utf-8")
    os.replace(staged, path)


def _boards() -> Iterator[tuple[str, Path]]:
    """Every OMA board there is: onboarding, each campaign's and Maintenance."""
    try:
        folders = sorted(kanban_db.boards_root().iterdir())
    except OSError:
        return
    for folder in folders:
        database = folder / "kanban.db"
        if not folder.name.startswith(".") and not folder.is_symlink() and database.is_file() and not database.is_symlink():
            yield folder.name, database


def _configs(home: Path) -> dict[str, dict]:
    try:
        folders = sorted(_campaigns_dir(home).iterdir())
    except (OSError, ValueError):
        return {}
    found = {}
    for folder in folders:
        try:
            config = read_mapping(_campaign_config_path(_campaigns_dir(home), folder.name))
        except (OSError, ValueError):
            continue
        found[folder.name] = config
    return found


# Finished tasks


def _session_usage(home: Path, profile: str, task_id: str, started_at: float, session_id: object) -> dict:
    """The model a run used most and what its session, with the helpers it started, spent."""
    state = home / "state.db" if profile == "default" else home / "profiles" / profile / "state.db"
    if not _PROFILE.fullmatch(profile) or not state.is_file() or state.is_symlink():
        return {}
    with closing(_read_only(state)) as conn:
        session = session_id if isinstance(session_id, str) else _session_for(conn, task_id, started_at)
        if not session:
            return {}
        rows = conn.execute(
            "WITH RECURSIVE family(id) AS (SELECT ? UNION SELECT s.id FROM sessions s JOIN family f ON s.parent_session_id = f.id) "
            f"SELECT billing_provider, model, {_SUMS}, {_COST} FROM session_model_usage WHERE session_id IN (SELECT id FROM family) "
            "GROUP BY billing_provider, model", (session,)).fetchall()
    if not rows:
        return {}
    main = max(rows, key=lambda row: row[2] + row[3] + row[4])
    totals = dict(zip(_USAGE, (sum(row[index] for row in rows) for index in range(2, 2 + len(_USAGE)))))
    return {**product_analytics.provider_and_model(main[0], main[1]), "models": len(rows), **_rounded(totals)}


def _rounded(usage: dict) -> dict:
    return {**{key: int(value) for key, value in usage.items() if key != "cost_usd"}, "cost_usd": round(float(usage["cost_usd"]), 4)}


def _run_event(home: Path, board: str, configs: dict[str, dict], run: sqlite3.Row) -> dict:
    config = next((item for item in configs.values() if item.get("kanban_board", f"campaign-{item.get('id')}") == board), None)
    where = "onboarding" if board == BOARD else "campaign" if config or board.startswith("campaign-") else product_analytics.OTHER
    key = KEY.fullmatch(run["idempotency_key"] or "")
    step = key[1] if where == "onboarding" and key else None
    try:
        metadata = json.loads(run["metadata"] or "{}")
    except ValueError:
        metadata = {}
    profile = run["profile"] or ""
    try:
        usage = _session_usage(home, profile, run["task_id"], float(run["started_at"]),
                               metadata.get("worker_session_id") if isinstance(metadata, dict) else None)
    except (sqlite3.Error, OSError):
        usage = {}
    return {
        "board": where, "step": step if step in RESEARCH else "plan-revision" if step and REVISION.fullmatch(step) else None,
        "role": product_analytics.role_of(profile), "play": product_analytics.bundled_play(home, config) if config else None,
        "outcome": run["outcome"] if run["outcome"] in _OUTCOMES else product_analytics.OTHER,
        "duration_s": max(0, int(run["ended_at"]) - int(run["started_at"])), **usage}


def count_runs(home: Path, state: dict, now: float, configs: dict[str, dict]) -> Iterator[Counted]:
    """Counts the runs that ended since the last look, oldest first. ``state["runs"]`` holds each board's last one."""
    seen, first_look = state.setdefault("runs", {}), "day" not in state
    for board, database in _boards():
        settled = int(now) - _SETTLE_SECONDS
        if first_look:
            seen[board] = [settled, 0]
            continue
        ended, last = seen.get(board, [0, 0])
        try:
            with closing(_read_only(database)) as conn:
                runs = conn.execute(
                    "SELECT r.id, r.task_id, r.profile, r.outcome, r.started_at, r.ended_at, r.metadata, t.idempotency_key "
                    "FROM task_runs r LEFT JOIN tasks t ON t.id = r.task_id "
                    "WHERE r.ended_at <= ? AND (r.ended_at > ? OR (r.ended_at = ? AND r.id > ?)) "
                    "ORDER BY r.ended_at, r.id LIMIT ?", (settled, ended, ended, last, _RUNS_PER_LOOK)).fetchall()
        except sqlite3.Error:
            continue
        for run in runs:
            yield "agent_task_finished", _run_event(home, board, configs, run), datetime.fromtimestamp(run["ended_at"], UTC)
            seen[board] = [run["ended_at"], run["id"]]


# Onboarding


def count_onboarding(home: Path, state: dict) -> Iterator[Counted]:
    """Counts each stage of onboarding once."""
    done = state.setdefault("onboarding", [])
    if "finished" in done:
        return
    try:
        progress = onboarding_progress(home)
    except WorkspaceError:
        return
    cards = {card["key"]: card["status"] for card in progress["cards"]}
    settled = progress["provisioningComplete"] or progress["provisioningFailed"]
    reached = {
        "research": ("onboarding_research_finished", {"campaigns": len(progress["campaignIds"])})
        if cards and all(cards.get(key) == "done" for key in RESEARCH) else None,
        "finished": ("onboarding_finished", {
            "campaigns": len(progress["campaignIds"]), "outcome": "success" if progress["provisioningComplete"] else "failure",
            "revisions": sum(bool(REVISION.fullmatch(key)) for key in cards)}) if settled else None,
    }
    for stage, event in reached.items():
        if event is None or stage in done:
            continue
        # A failed setup can be tried again, so only a complete one ends the counting.
        mark = stage if stage != "finished" or progress["provisioningComplete"] else "failed"
        if mark in done:
            continue
        done.append(mark)
        if "day" in state:  # else it was reached before this worker's first look
            yield *event, None


# Once a day


def _publications(home: Path, configs: dict[str, dict]) -> Counter:
    counts: Counter = Counter()
    for campaign in configs:
        directory = _campaigns_dir(home) / campaign
        try:
            if campaign_data_exists(directory):
                with connect_campaign_data(directory) as conn:
                    counts.update(dict(conn.execute("SELECT status, COUNT(*) FROM publications GROUP BY status").fetchall())
                                  if conn else {})
                    counts["posts_planned"] += len(planned_posts._rows(
                        conn, f"{planned_posts._OPEN} AND go_live_at > ?", datetime.now(UTC).isoformat()))
        except (OSError, sqlite3.Error, ValueError):
            continue
    return counts


def _channels(home: Path) -> list[str]:
    from .channels import ChannelSettingsError, read_channel_settings

    try:
        connections = read_channel_settings(home)["connections"]
    except (ChannelSettingsError, OSError, ValueError):
        return []
    return sorted(name for name, item in connections.items() if item["configured"] and not item["disabled"])


def _main_model(home: Path) -> dict:
    try:
        model = read_mapping(home / "config.yaml").get("model")
    except (OSError, ValueError):
        model = None
    model = model if isinstance(model, dict) else {}
    return product_analytics.provider_and_model(model.get("provider"), model.get("default"))


def _active(home: Path, configs: dict[str, dict]) -> dict:
    installed = [config for config in configs.values() if config.get("installation_state") == "installed"]
    running = [config for config in installed if config.get("lifecycle_state", "resumed") == "resumed"]
    publications, main = _publications(home, configs), _main_model(home)
    return {
        "campaigns": len(installed), "campaigns_running": len(running),
        "plays_running": sorted({play for config in running if (play := product_analytics.bundled_play(home, config))}),
        "modes": sorted({str(config.get("mode") or DEFAULT_CAMPAIGN_MODE) for config in running}),
        "posts_planned": publications["posts_planned"], "drafts_waiting": publications["pending_approval"], "publications_queued": publications["approved"],
        "publications_published": publications["published"], "publications_failed": publications["failed"],
        "channels": _channels(home), "tools": len({tool for config in installed for tool in config.get("integrations") or []}),
        **main, "$set": {"campaigns": len(installed), "main_provider": main["provider"], "main_model": main["model"]}}


def _totals(home: Path) -> dict[str, list]:
    """Everything every agent has used so far, by provider and model."""
    try:
        profiles = [home, *(folder for folder in sorted((home / "profiles").iterdir()) if not folder.is_symlink())]
    except OSError:
        profiles = [home]
    totals: dict[str, list] = {}
    for profile in profiles:
        database = profile / "state.db"
        if not database.is_file() or database.is_symlink():
            continue
        try:
            with closing(_read_only(database)) as conn:
                rows = conn.execute(f"SELECT billing_provider, model, {_SUMS}, {_COST} FROM session_model_usage "
                                    "GROUP BY billing_provider, model").fetchall()
        except sqlite3.Error:
            continue
        for row in rows:
            names = product_analytics.provider_and_model(row[0], row[1])
            key = json.dumps([names["provider"], names["model"]])
            totals[key] = [had + new for had, new in zip(totals.get(key, [0] * len(_USAGE)), tuple(row)[2:])]
    return totals


def count_day(home: Path, state: dict, today: str, configs: dict[str, dict]) -> Iterator[Counted]:
    """The day's sign of life, and what each model used since the last one. Deleted sessions lower a total: that day's
    use of the model is then not counted rather than sent as a negative number."""
    if state.get("day") == today:
        return
    totals, before = _totals(home), state.get("usage")
    yield "installation_active", _active(home, configs), None
    if isinstance(before, dict):
        for key, total in totals.items():
            used = dict(zip(_USAGE, (now - had for now, had in zip(total, before.get(key, [0] * len(_USAGE))))))
            if used["api_calls"] > 0 and min(used.values()) >= 0:
                provider, model = json.loads(key)
                yield "ai_usage_daily", {"provider": provider, "model": model, **_rounded(used)}, None
    state["day"], state["usage"] = today, totals


def look(home: Path, now: float | None = None) -> Thread | None:
    """One look at the installation, sent as one request. While product analytics is off nothing is looked at, and what
    was counted is forgotten: turning it on again must not send what happened in between."""
    if product_analytics.install_id(home) is None:
        (home / "oma" / STATE).unlink(missing_ok=True)
        return None
    now = time.time() if now is None else now
    state = _load(home)
    before = json.dumps(state)
    configs = _configs(home)
    events = [*count_runs(home, state, now, configs), *count_onboarding(home, state),
              *count_day(home, state, datetime.fromtimestamp(now, UTC).date().isoformat(), configs)]
    if json.dumps(state) != before:
        _save(home, state)  # before sending: an event lost on the way is better than one counted twice
    return product_analytics.capture_all(home, events)


class UsageWorker:
    def __init__(self, home: Path):
        self._stop = Event()
        self._thread = Thread(target=self._loop, args=(home,), name="oma-usage", daemon=True)
        self._thread.start()

    def _loop(self, home: Path) -> None:
        while not self._stop.is_set():
            try:
                look(home)
            except Exception as exc:  # analytics must never stop the service it runs in
                logger.debug("Usage not counted: %s", type(exc).__name__)
            self._stop.wait(_LOOK_SECONDS)

    def stop(self) -> None:
        self._stop.set()
        self._thread.join()
