"""Product analytics for what the owner does: one usage event per change made through the workspace service.

The Console and AI clients (MCP) change an installation through this service, so counting its answers counts each change
once, whichever of them asked. ``CountedRequests`` remembers a request's body and its answer; ``_ROUTES`` says
which event a route is. A change that was refused is counted only for the steps where owners get stuck (``_SETUP``:
choosing a model, signing in, connecting a tool or channel, starting a campaign), with ``outcome`` and the HTTP status.

Events carry kinds, counts and fixed words only. Everything an owner can type is left out or matched to a list OMA ships
(``_tool``, ``product_analytics.provider_and_model``), because a name could be the brand's.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
import json
import logging
from pathlib import Path
import re

from hermes_cli.oma_campaigns import product_analytics
from hermes_cli.oma_campaigns.integrations import canonical_integration_id, integration_catalog

logger = logging.getLogger(__name__)

_CHANNELS = frozenset({"telegram", "slack", "discord", "signal", "google_chat", "whatsapp_cloud", "whatsapp"})
_REASONING = frozenset({"none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"})
_SPEEDS = frozenset({"fast", "ultrafast", "auto", "cold"})
_SOURCES = frozenset({"oma-managed", "composio", "external-mcp"})
_MODES = frozenset({"yolo", "approve", "control"})
_TASK_ACTIONS = frozenset({"choose", "answer", "comment", "stop", "complete", "archive"})
_SIGN_IN_ENDS = frozenset({"approved", "denied", "expired", "error"})
_RECORDS = frozenset({"brands", "campaigns", "agents", "playbooks"})
_ONBOARDING_BOARD = "oma-onboarding"


@dataclass
class Change:
    """One answered request: the parts of its path, its JSON body and the answer's JSON body."""

    home: Path
    parts: tuple[str | None, ...]
    body: dict
    answer: dict
    ok: bool = True
    before: dict = field(default_factory=dict)

    def word(self, name: str, allowed: frozenset[str]) -> str | None:
        """A fixed word from the body, or None when the owner sent anything else."""
        value = self.body.get(name)
        return value if isinstance(value, str) and value in allowed else None


Event = tuple[str, dict]


def _tool(value: object) -> str | None:
    """A tool from OMA's catalog by its ID; ``other`` for one the owner added."""
    if not isinstance(value, str) or not value:
        return None
    key = canonical_integration_id(value)
    return key if key in integration_catalog() else product_analytics.OTHER


def _campaign(change: Change) -> dict:
    from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
    from hermes_cli.oma_campaigns.source import read_mapping

    try:
        return read_mapping(_campaign_config_path(_campaigns_dir(change.home), str(change.parts[0])))
    except (OSError, ValueError):
        return {}


def _play(change: Change) -> dict:
    config = _campaign(change)
    return {"play": product_analytics.bundled_play(change.home, config) if config else None}


# Publications


def _publication(change: Change) -> dict:
    """What kind of publication this is and how old, read from the campaign's data: a skipped one has left the queue."""
    from hermes_cli.oma_campaigns.install import _campaign_config_path, _campaigns_dir
    from hermes_cli.oma_campaigns.storage import connect_campaign_data

    campaign, publication = str(change.parts[0]), str(change.parts[1])
    directory = _campaign_config_path(_campaigns_dir(change.home), campaign).parent
    with connect_campaign_data(directory) as conn:
        row = conn.execute(
            "SELECT p.created_at, r.draft FROM publications p JOIN publication_revisions r "
            "ON r.publication_id = p.id AND r.revision = p.revision WHERE p.id = ?", (publication,)).fetchone() if conn else None
        created = row[0] if row else None
        if conn and row is None:
            row = conn.execute("SELECT publication, draft FROM stopped_publications WHERE id = ? ORDER BY seq DESC LIMIT 1",
                               (publication,)).fetchone()
            created = json.loads(row[0]).get("created_at") if row else None
    draft = json.loads(row[1]) if row else {}
    return {"kind": draft.get("kind"), "platform": product_analytics.platform_of(draft.get("platform")),
            "hours_since_draft": product_analytics.hours_since(created), **_play(change)}


def _skipped(change: Change) -> Event:
    from hermes_cli.oma_campaigns.skips import REASONS

    skip = change.body.get("skip")
    skip = skip if isinstance(skip, dict) else {}
    why = skip.get("why")
    stopped = change.answer.get("stopped")
    return "publication_skipped", {
        **_publication(change), "stopped": stopped if stopped in ("skipped", "rejected", "cancelled") else None,
        "reasons": [key for key in REASONS if key in why] if isinstance(why, list) else [],
        "has_note": bool(skip.get("note") or change.body.get("reason")), "remake": change.answer.get("remake") is True}


def _publication_changed(change: Change) -> Event | None:
    operation = str(change.parts[2])
    if operation == "delete":
        return _skipped(change)
    if operation == "posted":
        return "publication_posted_by_owner", {**_publication(change), "has_link": bool(change.body.get("url"))}
    name = {
        "edit": "publication_edited", "schedule": "publication_rescheduled", "post-now": "publication_sent_now",
        "unapprove": "publication_approval_undone", "restore": "publication_restored", "drop": "publication_dropped",
        "retry": "publication_retried", "answer": "publication_question_answered",
        "person-done": "publication_step_done",
    }.get(operation)
    return (name, _publication(change)) if name else None  # an approval is counted where it is recorded


def _planned_post(change: Change) -> Event:
    """A planned post on the calendar, before anyone has written it. Its topic, note and account are left out."""
    post = {"kind": change.answer.get("kind"), "platform": product_analytics.platform_of(change.answer.get("platform")),
            **_play(change)}
    if change.parts[1] == "update":
        return "planned_post_changed", {**post, "moved": "go_live_at" in change.body}
    if change.parts[1] == "remove":
        return "planned_post_removed", {**post, "has_reason": bool(change.body.get("reason"))}
    return "planned_post_added", {**post, "has_topic": bool(change.body.get("topic"))}


# Models and providers


def _model_selected(change: Change) -> Event:
    chosen = product_analytics.provider_and_model(change.body.get("provider"), change.body.get("modelId"))
    return "model_selected", {
        **chosen, "scope": "workspace", "new_key": change.body.get("setModelKey") is True,
        "own_endpoint": bool(change.body.get("baseUrl")), "reasoning_effort": change.word("reasoningEffort", _REASONING),
        "speed": "standard" if change.body.get("speed") == "" else change.word("speed", _SPEEDS)}


def _campaign_settings(change: Change) -> Event:
    chosen = product_analytics.provider_and_model(change.body.get("provider"), change.body.get("modelId"))
    return "model_selected", {**chosen, "scope": "campaign", "new_key": change.body.get("setModelKey") is True,
                              "own_endpoint": bool(change.body.get("baseUrl")), "reasoning_effort": None, "speed": None}


def _provider_sign_in(change: Change) -> Event | None:
    action = change.body.get("action")
    provider = {"provider": product_analytics.provider_and_model(change.body.get("provider"), None)["provider"]}
    if action == "start":
        return "provider_sign_in_started", provider
    if action == "disconnect":
        return "provider_signed_out", provider
    if action == "poll" and change.answer.get("status") in _SIGN_IN_ENDS:
        return "provider_sign_in_finished", {**provider, "result": change.answer["status"]}
    return None


# Channels and tools


def _channel(change: Change) -> Event | None:
    kind, channel = change.body.get("kind"), {"channel": change.word("platform", _CHANNELS)}
    if kind == "connection":
        return "channel_connected", channel
    if kind == "enabled":
        return "channel_switched", {**channel, "enabled": change.body.get("enabled") is True}
    if kind == "route":
        return "channel_chat_assigned", {**channel, "assigned": change.body.get("profile") is not None}
    return None


def _whatsapp(change: Change) -> Event | None:
    name = {"start": "channel_setup_started", "apply": "channel_connected"}.get(str(change.body.get("action")))
    return (name, {"channel": "whatsapp"}) if name else None


def _campaign_tool(change: Change) -> Event | None:
    name = {"add": "tool_added", "remove": "tool_removed"}.get(str(change.body.get("action")))
    return (name, {"tool": _tool(change.body.get("integration_id")), **_play(change)}) if name else None


def _tool_connected(change: Change) -> Event:
    binding = change.body.get("binding")
    source = binding.get("source") if isinstance(binding, dict) else None
    return "tool_connected" if binding else "tool_disconnected", {
        "tool": _tool(change.body.get("integration_id")), "source": source if source in _SOURCES else None, **_play(change)}


def _tool_sign_in(change: Change) -> Event:
    return "tool_sign_in_started", {"tool": _tool(change.body.get("integration_id")), **_play(change)}


def _default_tool(change: Change) -> Event:
    return "tool_connected" if change.body.get("connect") is True else "tool_disconnected", {
        "tool": _tool(change.body.get("id")), "source": "oma-managed", "play": None}


def _external_mcp(change: Change) -> Event | None:
    action = change.body.get("action")
    if action == "register":
        return "external_mcp_added", {"auth": "oauth" if change.body.get("auth") == "oauth" else "headers"}
    return ("external_mcp_removed", {}) if action == "revoke" else None


# Campaigns


def _mode(change: Change) -> Event | None:
    mode, previous = change.word("mode", _MODES), change.before.get("mode")
    if mode is None or mode == previous:
        return None
    return "campaign_mode_changed", {"mode": mode, "previous_mode": previous if previous in _MODES else None, **_play(change)}


def _lifecycle(change: Change) -> Event | None:
    # A start and a pause are counted where they happen; only a refused start is counted here.
    if change.ok or change.body.get("state") != "resumed":
        return None
    return "campaign_start_refused", {"missing_model": change.answer.get("missing_model") is True, **_play(change)}


def _instructions(change: Change) -> Event:
    action = {"/undo": "undone", "/apply": "applied_again"}.get(str(change.parts[1]), "saved")
    return "campaign_instructions_changed", {"action": action, **_play(change)}


def _schedule(change: Change) -> Event:
    return "agent_schedule_changed", {"role": product_analytics.role_of(change.parts[1]), **_play(change)}


def _app_login(change: Change) -> Event:
    action = "removed" if "remove" in change.body else "not_needed" if "no_sign_in" in change.body else "saved"
    return "app_login_changed", {"action": action, **_play(change)}


def _task(change: Change) -> Event | None:
    action, board = change.word("action", _TASK_ACTIONS), str(change.parts[0])
    if action is None:
        return None
    where = "onboarding" if board == _ONBOARDING_BOARD else "campaign" if board.startswith("campaign-") else product_analytics.OTHER
    return "task_answered" if action in ("choose", "answer") else "task_changed", {"action": action, "board": where}


def _record(change: Change) -> Event | None:
    collection = change.parts[0]
    return ("record_edited", {"record": collection.removesuffix("s"), "knowledge": bool(change.parts[1])}) \
        if collection in _RECORDS else None


def _play_only(name: str) -> Callable[[Change], Event]:
    return lambda change: (name, _play(change))


def _plain(name: str, **properties: object) -> Callable[[Change], Event]:
    return lambda _change: (name, dict(properties))


_ID = r"([a-z0-9][A-Za-z0-9_-]*)"
_CAMPAIGN = rf"/workspace/campaigns/{_ID}"
# (method, path) -> the event it is. The first match counts; a route that isn't here isn't counted.
_ROUTES: tuple[tuple[str, re.Pattern[str], Callable[[Change], Event | None]], ...] = tuple(
    (method, re.compile(path), build) for method, path, build in (
        ("POST", r"/workspace/agents/model", _model_selected),
        ("POST", r"/workspace/agents/provider-auth", _provider_sign_in),
        ("PUT", rf"{_CAMPAIGN}/config", _campaign_settings),
        ("PUT", r"/workspace/channels", _channel),
        ("POST", r"/workspace/channels/whatsapp", _whatsapp),
        ("POST", rf"{_CAMPAIGN}/integrations", _campaign_tool),
        ("POST", rf"{_CAMPAIGN}/integration-connection", _tool_connected),
        ("POST", rf"{_CAMPAIGN}/tool-sign-in", _tool_sign_in),
        ("POST", r"/workspace/agents/default/tools", _default_tool),
        ("POST", r"/workspace/external-mcps", _external_mcp),
        ("POST", rf"{_CAMPAIGN}/publications/([a-f0-9]+)/([a-z-]+)", _publication_changed),
        ("POST", rf"{_CAMPAIGN}/planned-posts(?:/[a-f0-9]{{32}}/(update|remove))?", _planned_post),
        ("PUT", rf"{_CAMPAIGN}/mode", _mode),
        ("PUT", rf"{_CAMPAIGN}/lifecycle", _lifecycle),
        ("PUT", rf"{_CAMPAIGN}/instructions(/undo|/apply)?", _instructions),
        ("POST", rf"{_CAMPAIGN}/instructions(/undo|/apply)", _instructions),
        ("PATCH", rf"{_CAMPAIGN}/jobs/([^/]+)/[^/]+", _schedule),
        ("POST", rf"{_CAMPAIGN}/app-login", _app_login),
        ("PUT", rf"{_CAMPAIGN}/plan", _play_only("campaign_plan_edited")),
        ("POST", rf"{_CAMPAIGN}/plan-chat", _play_only("campaign_plan_question_asked")),
        ("POST", rf"{_CAMPAIGN}/monitoring", _play_only("monitoring_plan_requested")),
        ("POST", r"/workspace/tasks/([a-z0-9_-]+)/[a-z0-9_-]+", _task),
        ("POST", r"/workspace/onboarding/steer", _plain("onboarding_plan_steered")),
        ("POST", r"/workspace/onboarding/files", _plain("file_uploaded", area="onboarding")),
        ("POST", r"/workspace/chat-files", _plain("file_uploaded", area="chat")),
        ("POST", r"/workspace/apps/wordpress/brand", _plain("wordpress_brand_applied")),
        ("POST", r"/workspace/previews/[a-z0-9-]+/[a-z0-9-]+", _plain("asset_deleted")),
        ("PUT", rf"/workspace/([a-z]+)/{_ID[1:-1]}(/knowledge)?", _record),
    ))
# Where owners get stuck: a refused try is counted too.
_SETUP = frozenset({"model_selected", "provider_sign_in_started", "channel_connected", "channel_setup_started", "tool_added",
                    "tool_connected", "tool_sign_in_started", "external_mcp_added", "campaign_start_refused"})


def event_for(home: Path, method: str, path: str, body: object, status: int, answer: object, before: dict | None = None) -> Event | None:
    """The usage event of one answered request, or None when it isn't counted."""
    ok = 200 <= status < 300
    for expected, pattern, build in _ROUTES:
        match = pattern.fullmatch(path) if method == expected else None
        if match is None:
            continue
        found = build(Change(home, match.groups(), body if isinstance(body, dict) else {},
                             answer if isinstance(answer, dict) else {}, ok, before or {}))
        if found is None or (not ok and found[0] not in _SETUP):
            return None
        name, properties = found
        if name in _SETUP:
            properties = {**properties, "outcome": "success" if ok else "failure", "status": status}
        return name, properties
    return None


class CountedRequests:
    """Mixed into the workspace service's handler, before it. Counting never changes or delays an answer: it happens
    after the reply is written, and only when the installation allows product analytics."""

    _asked: object = None
    _answered: tuple[int, object] | None = None

    def read_update(self, *args, **kwargs):
        self._asked = super().read_update(*args, **kwargs)  # type: ignore[misc]
        return self._asked

    def reply(self, status, body):
        super().reply(status, body)  # type: ignore[misc]
        self._answered = (status, body)

    def _counted(self, handle: Callable[[], None]) -> None:
        self._asked, self._answered, before = None, None, {}
        home = self.server.root.parent  # type: ignore[attr-defined]
        allowed = product_analytics.install_id(home) is not None
        if allowed and (mode := re.fullmatch(rf"{_CAMPAIGN}/mode", self.path)):  # type: ignore[attr-defined]
            before = {"mode": _campaign(Change(home, mode.groups(), {}, {})).get("mode")}
        handle()
        if not allowed or self._answered is None:
            return
        try:
            found = event_for(home, self.command, self.path, self._asked, *self._answered, before)  # type: ignore[attr-defined]
            if found:
                product_analytics.capture(home, *found)
        except Exception as exc:  # analytics must never fail the change it counts
            logger.debug("Owner action not counted: %s", type(exc).__name__)

    def do_POST(self):
        self._counted(super().do_POST)  # type: ignore[misc]

    def do_PUT(self):
        self._counted(super().do_PUT)  # type: ignore[misc]

    def do_PATCH(self):
        self._counted(super().do_PATCH)  # type: ignore[misc]
