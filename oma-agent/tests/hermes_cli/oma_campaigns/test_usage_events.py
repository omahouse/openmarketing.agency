"""Usage events for what the owner does and what the agents finish: counted once, and never with content."""

from __future__ import annotations

from contextlib import closing
from datetime import UTC, datetime
import json
import sqlite3
import threading
from threading import Thread
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

from hermes_cli import kanban_db
from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import product_analytics, publications
from hermes_cli.oma_campaigns.delete import delete_campaign
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import owner_events, usage_worker
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer
from tests.oma_campaign_fixtures import bundle

INSTALL_ID = "0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11"
KEY = "d" * 64
WRITER = "demo__worker"
POST = {"kind": "post", "platform": "x", "account": {"id": "acme-handle"}, "content": {"text": "Acme's secret launch copy"},
        "scheduled_at": "2099-01-01T00:00:00Z"}


@pytest.fixture
def sent(monkeypatch):
    """Events sent to PostHog by an installation that allows it, captured instead of sent."""
    events: list[dict] = []
    monkeypatch.setattr(product_analytics, "install_id", lambda _home: INSTALL_ID)
    monkeypatch.setattr(product_analytics, "_post", lambda _url, body: events.extend(body["batch"]))
    return events


def drain() -> None:
    for thread in threading.enumerate():
        if thread.name == "oma-product-analytics":
            thread.join(5)


def named(events: list[dict], name: str) -> list[dict]:
    drain()
    common = {"oma_surface", "install_id", "oma_version", "oma_environment", "$lib"}
    return [{key: value for key, value in event["properties"].items() if key not in common}
            for event in events if event["event"] == name]


# What each route is counted as. Every free-text field holds the brand's name, which no event may carry.
ROUTES = [
    ("POST", "/workspace/agents/model", {"provider": "custom", "modelId": "acme-llm", "baseUrl": "https://ai.acme.example",
                                         "setModelKey": True, "reasoningEffort": "high", "speed": ""},
     ("model_selected", {"provider": "custom", "model": "other", "scope": "workspace", "new_key": True, "own_endpoint": True,
                         "reasoning_effort": "high", "speed": "standard", "outcome": "success", "status": 200})),
    ("POST", "/workspace/agents/provider-auth", {"action": "start", "provider": "acme-sso"},
     ("provider_sign_in_started", {"provider": "custom", "outcome": "success", "status": 200})),
    ("PUT", "/workspace/channels", {"kind": "connection", "platform": "slack", "values": {"botToken": "xoxb-acme"}},
     ("channel_connected", {"channel": "slack", "outcome": "success", "status": 200})),
    ("PUT", "/workspace/channels", {"kind": "connection", "platform": "acme-chat"},
     ("channel_connected", {"channel": None, "outcome": "success", "status": 200})),
    ("PUT", "/workspace/channels", {"kind": "route", "platform": "telegram", "chatId": "42", "profile": "acme__orchestrator"},
     ("channel_chat_assigned", {"channel": "telegram", "assigned": True})),
    ("POST", "/workspace/channels/whatsapp", {"action": "status", "pairingId": "acme"}, None),
    ("POST", "/workspace/campaigns/acme/integrations", {"integration_id": "gmail", "action": "add"},
     ("tool_added", {"tool": "gmail", "play": None, "outcome": "success", "status": 200})),
    ("POST", "/workspace/campaigns/acme/integration-connection",
     {"integration_id": "acme-crm", "binding": {"source": "external-mcp", "endpoint_id": "acme"}},
     ("tool_connected", {"tool": "other", "source": "external-mcp", "play": None, "outcome": "success", "status": 200})),
    ("POST", "/workspace/external-mcps", {"action": "register", "name": "Acme", "url": "https://mcp.acme.example", "auth": "oauth"},
     ("external_mcp_added", {"auth": "oauth", "outcome": "success", "status": 200})),
    ("POST", "/workspace/external-mcps", {"action": "test", "id": "acme"}, None),
    ("PUT", "/workspace/campaigns/acme/instructions", {"text": "Say Acme often"},
     ("campaign_instructions_changed", {"action": "saved", "play": None})),
    ("POST", "/workspace/campaigns/acme/instructions/undo", {"version": 2},
     ("campaign_instructions_changed", {"action": "undone", "play": None})),
    ("PATCH", "/workspace/campaigns/acme/jobs/acme__acme-writer/acme-job", {"schedule": "Acme", "timezone": None},
     ("agent_schedule_changed", {"role": "other", "play": None})),
    ("POST", "/workspace/campaigns/acme/app-login", {"url": "https://acme.example", "identifier": "a@acme.example", "password": "acme"},
     ("app_login_changed", {"action": "saved", "play": None})),
    ("POST", "/workspace/tasks/campaign-acme/t_acme", {"action": "answer", "author": "a@acme.example", "body": "Acme"},
     ("task_answered", {"action": "answer", "board": "campaign"})),
    ("POST", "/workspace/tasks/oma-onboarding/t_1", {"action": "stop", "author": "a@acme.example"},
     ("task_changed", {"action": "stop", "board": "onboarding"})),
    ("PUT", "/workspace/brands/acme/knowledge", {"text": "Acme"}, ("record_edited", {"record": "brand", "knowledge": True})),
    ("POST", "/workspace/chat-files", {"name": "acme.pdf", "content": "acme"}, ("file_uploaded", {"area": "chat"})),
    ("POST", "/workspace/onboarding/steer", {"text": "Acme"}, ("onboarding_plan_steered", {})),
    ("POST", "/workspace/campaigns/acme/analytics/refresh", None, None),
    ("PUT", "/workspace/acme/acme", {"text": "Acme"}, None),
]


@pytest.mark.parametrize(("method", "path", "body", "expected"), ROUTES, ids=[f"{row[0]} {row[1]}" for row in ROUTES])
def test_each_route_is_counted_by_kind_and_never_names_the_brand(tmp_path, method, path, body, expected):
    found = owner_events.event_for(tmp_path, method, path, body, 200, {"name": "Acme"})
    assert found == expected, "The route is counted as something else."
    assert "acme" not in json.dumps(found).lower()


def test_a_refused_change_is_counted_only_where_owners_get_stuck(tmp_path):
    refused = {"message": "Acme's key was refused."}
    name, properties = owner_events.event_for(
        tmp_path, "PUT", "/workspace/channels", {"kind": "connection", "platform": "telegram"}, 422, refused)
    assert (name, properties) == ("channel_connected", {"channel": "telegram", "outcome": "failure", "status": 422})
    assert owner_events.event_for(tmp_path, "PUT", "/workspace/brands/acme/knowledge", {}, 409, refused) is None
    # A start is counted where the campaign starts, so only a refused one is counted here.
    lifecycle = ("PUT", "/workspace/campaigns/demo/lifecycle", {"state": "resumed"})
    assert owner_events.event_for(tmp_path, *lifecycle, 200, {"state": "resumed"}) is None
    assert owner_events.event_for(tmp_path, *lifecycle, 409, {"missing_model": True}) == (
        "campaign_start_refused", {"missing_model": True, "play": None, "outcome": "failure", "status": 409})


def test_only_public_provider_and_model_names_are_sent():
    from hermes_cli.models import static_catalog

    known = static_catalog("anthropic")[0]
    assert product_analytics.provider_and_model("anthropic", known) == {"provider": "anthropic", "model": known}
    # A fine-tune's name holds the organisation's.
    assert product_analytics.provider_and_model("anthropic", "ft:claude:acme::x1") == {"provider": "anthropic", "model": "other"}
    assert product_analytics.provider_and_model("acme-gateway", known) == {"provider": "custom", "model": "other"}
    assert product_analytics.provider_and_model("", "") == {"provider": None, "model": None}


def test_a_place_to_publish_is_named_only_when_it_is_on_omas_lists():
    for name in ("x", "linkedin", "wordpress", "github", "google-com", "product-hunt", "newsletter"):
        assert product_analytics.platform_of(name) == name
    assert product_analytics.platform_of("acme-blog") == "other"
    assert product_analytics.platform_of(None) is None


def test_the_service_counts_a_drafts_way_to_the_owner_and_back(bundle, sent):
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    draft = publications.save_publication(home, "demo", WRITER, POST)
    assert named(sent, "publication_drafted") == [
        {"kind": "post", "platform": "x", "status": "pending_approval", "revision": 1, "remake": False, "planned": False,
         "role": "other"}]

    server = WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", KEY)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()

    def post(operation: str, body: dict, key: str = KEY) -> int:
        return send(f"publications/{draft['id']}/{operation}", body, key)[0]

    def send(path: str, body: dict, key: str = KEY) -> tuple[int, dict]:
        request = Request(f"http://127.0.0.1:{server.server_port}/workspace/campaigns/demo/{path}",
                          data=json.dumps(body).encode(), method="POST",
                          headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=10) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            with error:
                return error.code, {}

    try:
        assert post("edit", {"revision": 1, "approver": "owner@acme.example", "text": "Acme, reworded"}) == 200
        assert post("edit", {"revision": 1, "approver": "owner@acme.example", "text": "Stale"}) == 409
        assert post("delete", {"revision": 2, "approver": "owner@acme.example",
                               "skip": {"why": ["too_salesy", "off_brand"], "note": "Acme never shouts", "remake": True}}) == 200
        assert post("restore", {"approver": "owner@acme.example"}, key="0" * 64) == 401
        assert post("restore", {"approver": "owner@acme.example"}) == 200

        status, planned = send("planned-posts", {"go_live_at": "2098-01-01T09:00:00Z", "platform": "acme-blog",
                                                 "topic": "Acme's new pricing", "note": "Ask Acme's CEO"})
        assert status == 200
        change = f"planned-posts/{planned['id']}"
        status, moved = send(f"{change}/update", {"version": planned["version"], "go_live_at": "2098-01-02T09:00:00Z"})
        assert status == 200
        assert send(f"{change}/remove", {"version": planned["version"]})[0] == 409, "Someone else changed it."
        assert usage_worker._active(home, {"demo": read_mapping(path)})["posts_planned"] == 1
        assert send(f"{change}/remove", {"version": moved["version"], "reason": "Acme changed its mind"})[0] == 200
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
    facts = {"kind": "post", "platform": "x", "hours_since_draft": 0.0, "play": None}
    assert named(sent, "publication_edited") == [facts]
    assert named(sent, "publication_skipped") == [
        {**facts, "stopped": "skipped", "reasons": ["off_brand", "too_salesy"], "has_note": True, "remake": True}]
    assert named(sent, "publication_restored") == [facts]
    place = {"kind": "post", "platform": "other", "play": None}
    assert named(sent, "planned_post_added") == [{**place, "has_topic": True}]
    assert named(sent, "planned_post_changed") == [{**place, "moved": True}]
    assert named(sent, "planned_post_removed") == [{**place, "has_reason": True}]

    assert cli(["lifecycle", "demo", "paused"]) == 0
    delete_campaign(home, "demo")
    assert named(sent, "campaign_deleted") == [{"play": None}]
    assert "acme" not in json.dumps(sent).lower()


def _finished_run(board: str, home, *, profile: str, session: str, ended: int, model: str = "") -> str:
    """A task whose agent finished it, with the session that did it in the agent's own database."""
    from persistence_assembly import open_persistence, profile_scope

    if not kanban_db.board_exists(board):
        kanban_db.create_board(board)
    with connect_closing(board=board) as conn:
        task = kanban_db.create_task(conn, title="Write Acme's launch post", assignee=profile, board=board)
        conn.execute("INSERT INTO task_runs (task_id, profile, status, outcome, started_at, ended_at, metadata) "
                     "VALUES (?, ?, 'done', 'completed', ?, ?, ?)",
                     (task, profile, ended - 90, ended, json.dumps({"worker_session_id": session})))
        conn.commit()
    folder = home / "profiles" / profile
    folder.mkdir(parents=True, exist_ok=True)
    open_persistence(profile_scope(home=folder), eager=True).close()  # an agent's real, empty session database
    with closing(sqlite3.connect(folder / "state.db")) as conn:
        for ident, parent in ((session, None), (f"{session}-helper", session)):
            conn.execute("INSERT INTO sessions (id, source, started_at, parent_session_id) VALUES (?, 'kanban', ?, ?)",
                         (ident, ended - 90, parent))
            conn.execute("INSERT INTO session_model_usage (session_id, model, billing_provider, api_call_count, input_tokens, "
                         "output_tokens, estimated_cost_usd) VALUES (?, ?, 'anthropic', 2, 1000, 50, 0.012)", (ident, model))
        conn.commit()
    return task


def test_the_worker_counts_each_finished_task_once_with_its_model_and_cost(bundle, sent):
    from hermes_cli.models import static_catalog

    home, _, _ = bundle
    model, now = static_catalog("anthropic")[0], int(time.time())
    _finished_run("campaign-acme", home, profile="acme__writer", session="s-old", ended=now - 86_400, model=model)
    usage_worker.look(home, now)
    # The first look starts the count from now: older work isn't sent, the day's sign of life is.
    assert named(sent, "agent_task_finished") == [] and len(named(sent, "installation_active")) == 1
    assert named(sent, "ai_usage_daily") == []

    _finished_run("campaign-acme", home, profile="acme__writer", session="s-new", ended=now + 10, model=model)
    usage_worker.look(home, now + 20)  # still settling: its last tokens may not be saved yet
    assert named(sent, "agent_task_finished") == []
    for later in (300, 360):
        usage_worker.look(home, now + later)
    assert named(sent, "agent_task_finished") == [{
        "board": "campaign", "step": None, "role": "writer", "play": None, "outcome": "completed", "duration_s": 90,
        "provider": "anthropic", "model": model, "models": 1, "input_tokens": 2000, "output_tokens": 100, "cache_read_tokens": 0,
        "cache_write_tokens": 0, "reasoning_tokens": 0, "api_calls": 4, "cost_usd": 0.024}]
    [event] = [item for item in sent if item["event"] == "agent_task_finished"]
    assert datetime.fromisoformat(event["timestamp"]) == datetime.fromtimestamp(now + 10, UTC)

    usage_worker.look(home, now + 90_000)
    assert len(named(sent, "installation_active")) == 2
    [daily] = named(sent, "ai_usage_daily")
    assert (daily["provider"], daily["model"], daily["api_calls"], daily["cost_usd"]) == ("anthropic", model, 4, 0.024)
    assert "acme" not in json.dumps(sent).lower()


def test_what_happens_while_analytics_is_off_is_never_sent(bundle, sent, monkeypatch):
    home, _, _ = bundle
    now = int(time.time())
    usage_worker.look(home, now)
    assert (home / "oma" / usage_worker.STATE).is_file()
    monkeypatch.setattr(product_analytics, "install_id", lambda _home: None)
    _finished_run("campaign-acme", home, profile="acme__writer", session="s-off", ended=now + 10)
    usage_worker.look(home, now + 600)
    assert not (home / "oma" / usage_worker.STATE).exists()
    monkeypatch.setattr(product_analytics, "install_id", lambda _home: INSTALL_ID)
    for later in (700, 90_000):
        usage_worker.look(home, now + later)
    assert named(sent, "agent_task_finished") == [] and named(sent, "ai_usage_daily") == []


def test_onboardings_stages_are_counted_once(bundle, sent, monkeypatch):
    home, _, _ = bundle
    now = int(time.time())
    progress = {"cards": [], "campaignIds": [], "setup": [], "provisioningComplete": False, "provisioningFailed": False}
    monkeypatch.setattr(usage_worker, "onboarding_progress", lambda _home: progress)
    usage_worker.look(home, now)
    progress["cards"] = [{"key": key, "status": "done"} for key in (*usage_worker.RESEARCH, "plan-revision-1")]
    progress["campaignIds"] = ["acme-launch", "acme-blog"]
    for later in (60, 120):
        usage_worker.look(home, now + later)
    assert named(sent, "onboarding_research_finished") == [{"campaigns": 2}] and named(sent, "onboarding_finished") == []
    progress["setup"] = [{"campaignId": "acme-blog", "card": "campaign-1", "state": "failed"}]
    progress["provisioningFailed"] = True
    for later in (180, 240):
        usage_worker.look(home, now + later)
    progress.update(provisioningFailed=False, provisioningComplete=True)
    for later in (300, 360):
        usage_worker.look(home, now + later)
    # Only the campaigns the user picked were set up; the plan's others are still ideas.
    assert named(sent, "onboarding_finished") == [{"campaigns": 1, "outcome": outcome, "revisions": 1}
                                                  for outcome in ("failure", "success")]
    assert "acme" not in json.dumps(sent).lower()
