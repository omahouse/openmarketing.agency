"""Product analytics from the agent: sent only for an OMA installation that allows it, and never with content."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import threading

import pytest

from hermes_cli.oma_campaigns import product_analytics

INSTALL_ID = "0c9b0d42-8f3e-4a51-9c55-0b0b7f2b6a11"


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, dict]]:
    """Events posted to PostHog, captured instead of sent."""
    calls: list[tuple[str, dict]] = []
    for name in ("DO_NOT_TRACK", "OMA_ANALYTICS", "OMA_POSTHOG_KEY", "OMA_POSTHOG_HOST"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(product_analytics, "_post", lambda url, body: calls.append((url, body)))
    return calls


def _installation(tmp_path: Path, setting: dict | None) -> Path:
    """An OMA installation's agent home (``.oma/agent``) with the host's analytics setting beside it."""
    home = tmp_path / ".oma" / "agent"
    home.mkdir(parents=True)
    if setting is not None:
        (tmp_path / ".oma" / "analytics.json").write_text(json.dumps(setting), encoding="utf-8")
    return home


def _drain() -> None:
    for thread in threading.enumerate():
        if thread.name == "oma-product-analytics":
            thread.join(5)


def _join(thread) -> None:
    assert thread is not None
    thread.join(5)


def test_an_installation_that_allows_it_sends_labelled_events_as_the_installation(tmp_path, sent):
    home = _installation(tmp_path, {"enabled": True, "installId": INSTALL_ID})
    _join(product_analytics.capture(home, "campaign_started", {"first_start": True}))
    [(url, body)] = sent
    assert url == "https://us.i.posthog.com/batch/"
    assert body["api_key"].startswith("phc_")
    [event] = body["batch"]
    assert event["event"] == "campaign_started"
    assert event["distinct_id"] == INSTALL_ID
    assert event["properties"] == {"first_start": True, "oma_surface": "agent", "install_id": INSTALL_ID,
                                   "oma_version": "source", "oma_environment": "development", "$lib": "oma-agent"}


@pytest.mark.parametrize("setting", [None, {"enabled": False, "installId": INSTALL_ID}, {"enabled": True, "installId": "x"},
                                     {"enabled": "yes", "installId": INSTALL_ID}])
def test_no_setting_a_disabled_one_or_an_invalid_one_sends_nothing(tmp_path, sent, setting):
    home = _installation(tmp_path, setting)
    assert product_analytics.capture(home, "campaign_started") is None
    assert sent == []


def test_plain_hermes_outside_an_oma_installation_never_sends(tmp_path, sent):
    home = tmp_path / "hermes"
    home.mkdir()
    (tmp_path / "analytics.json").write_text(json.dumps({"enabled": True, "installId": INSTALL_ID}), encoding="utf-8")
    assert product_analytics.capture(home, "campaign_started") is None
    assert sent == []


@pytest.mark.parametrize(("name", "value"), [("DO_NOT_TRACK", "1"), ("OMA_ANALYTICS", "0")])
def test_the_operator_environment_opts_out(tmp_path, sent, monkeypatch, name, value):
    home = _installation(tmp_path, {"enabled": True, "installId": INSTALL_ID})
    monkeypatch.setenv(name, value)
    assert product_analytics.capture(home, "campaign_started") is None
    assert sent == []


def test_a_campaign_names_only_a_play_oma_ships(tmp_path, sent):
    home = _installation(tmp_path, {"enabled": True, "installId": INSTALL_ID})
    shipped = home / "oma-bundle" / "skills" / "oma" / "oma-campaigns" / "plays" / "directory-listings"
    shipped.mkdir(parents=True)
    (shipped / "play.yaml").write_text("id: directory-listings\n", encoding="utf-8")
    own = home / "oma" / "plays" / "acme-spring-sale"
    own.mkdir(parents=True)
    (own / "play.yaml").write_text("id: acme-spring-sale\n", encoding="utf-8")
    assert product_analytics.bundled_play(home, {"id": "directory-listings-2"}) == "directory-listings"
    assert product_analytics.bundled_play(home, {"id": "acme-spring-sale"}) is None
    product_analytics.campaign_created(home, {"id": "acme-spring-sale", "mode": "approve", "agents": ["a", "b"],
                                             "integrations": ["x"], "name": "Acme spring sale", "goals": ["secret"]})
    _drain()
    [(_, body)] = sent
    properties = body["batch"][0]["properties"]
    assert {key: properties[key] for key in ("play", "mode", "roles", "tools")} == \
        {"play": None, "mode": "approve", "roles": 2, "tools": 1}
    assert "Acme" not in json.dumps(body) and "secret" not in json.dumps(body)


def test_an_approval_is_counted_once_and_a_publisher_result_by_outcome(tmp_path, sent):
    home = _installation(tmp_path, {"enabled": True, "installId": INSTALL_ID})
    now = datetime.now(UTC).isoformat()
    approved = {"status": "approved", "kind": "social-post", "platform": "linkedin", "text": "Our launch copy",
                "approval": {"by": "owner@example.com", "at": now}}
    assert product_analytics.publication_approved(home, approved, "owner@example.com") is approved
    earlier = {**approved, "approval": {"by": "owner@example.com", "at": (datetime.now(UTC) - timedelta(hours=1)).isoformat()}}
    product_analytics.publication_approved(home, earlier, "owner@example.com")  # a replay of an old approval
    for status, outcome in (("published", "published"), ("failed", "failed"), ("approved", "held")):
        product_analytics.publication_finished(home, {**approved, "status": status})
    _drain()
    events = sorted((body["batch"][0]["event"], body["batch"][0]["properties"].get("outcome")) for _, body in sent)
    assert events == [("publication_approved", None), ("publication_finished", "failed"),
                      ("publication_finished", "held"), ("publication_finished", "published")]
    assert all("Our launch copy" not in json.dumps(body) and "owner@" not in json.dumps(body) for _, body in sent)
