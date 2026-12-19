"""Collectors the analyst writes run without a model, reach out only through ctx.tool, and return the dashboard's rows."""

import json
from pathlib import Path

import pytest

from hermes_cli.oma_campaigns import collectors, monitoring
from hermes_cli.oma_campaigns.analytics import list_analytics
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from hermes_yaml import safe_dump

from tests.hermes_cli.test_campaign_monitoring import CONFIG, PLAN

GOOD = '''
from datetime import timedelta

def collect(ctx):
    day = ctx.now.date()
    return [{"source": "listmonk", "account": ctx.campaign_id, "metric": "open_rate", "unit": "ratio", "dimensions": {"issue": "3"},
             "period_start": (day - timedelta(days=1)).isoformat(), "period_end": day.isoformat(), "value": 0.42}]
'''


@pytest.fixture
def home(tmp_path: Path) -> Path:
    campaign = tmp_path / "oma/campaigns/news"
    campaign.mkdir(parents=True)
    (campaign / "config.yaml").write_text(safe_dump(CONFIG), encoding="utf-8")
    monitoring.save_plan(tmp_path, "news", PLAN, "abc")
    profile = tmp_path / "profiles/news__analyst"
    profile.mkdir(parents=True)
    (profile / "config.yaml").write_text(safe_dump({"mcp_servers": {}}), encoding="utf-8")
    return tmp_path


@pytest.mark.parametrize(("code", "problem"), [
    ("import os\ndef collect(ctx): return []", "Import `os`"),
    ("import subprocess\ndef collect(ctx): return []", "Import `subprocess`"),
    ("def collect(ctx): return open('/etc/passwd').read()", "`open`"),
    ("def collect(ctx): return ().__class__.__bases__", "Private attributes"),
    ("def collect(ctx): return eval('1')", "`eval`"),
    ("def other(ctx): return []", "def collect"),
    ("def collect(ctx) return []", "Line 1"),
])
def test_save_refuses_code_that_reaches_past_ctx_tool(home, code, problem):
    with pytest.raises(collectors.CollectorError, match=problem):
        collectors.save_collector(home, "news", "open-rate", code)


def test_rows_must_match_the_measure_and_schema():
    measure = PLAN["measures"][0]
    row = {"source": "listmonk", "account": "news", "metric": "open_rate", "unit": "ratio", "dimensions": {},
           "period_start": "2026-12-01", "period_end": "2026-12-02", "value": 0.5}
    assert collectors.validate_rows([row], measure, "news") == [row]
    for broken, problem in (({**row, "metric": "opens"}, "`metric` must be 'open_rate'"),
                            ({**row, "value": "0.5"}, "finite number"), ({**row, "value": True}, "finite number"),
                            ({**row, "period_end": "2026-12-01"}, "positive duration"),
                            ({**row, "account": "list-1"}, "`account` must be 'news'"),
                            ({key: value for key, value in row.items() if key != "unit"}, "exactly source")):
        with pytest.raises(collectors.CollectorError, match=problem):
            collectors.validate_rows([broken], measure, "news")


def test_only_tested_unchanged_code_runs_on_refresh(home):
    profile = home / "profiles/news__analyst"
    assert collectors.save_collector(home, "news", "open-rate", GOOD)["tested"] is False
    assert collectors.run_collectors(home, profile, "news") is None  # Saved but untested: nothing runs.

    passed = collectors.try_collector(home, profile, "news", "open-rate")
    assert passed["passed"] and passed["rows"][0]["value"] == 0.42
    assert list_analytics(home, "news")["observations"] == []  # A test saves no rows.

    result = collectors.run_collectors(home, profile, "news")
    assert result["results"][0] == {"measure": "open-rate", "saved": 1} and "open-rate" not in result["failed"]
    assert [row["value"] for row in list_analytics(home, "news")["observations"]] == [0.42]

    collectors.save_collector(home, "news", "open-rate", GOOD.replace("0.42", "0.9"))
    assert collectors.run_collectors(home, profile, "news") is None  # Changed code waits for a new test.


def test_a_planned_measure_without_a_passing_collector_is_reported(home):
    profile = home / "profiles/news__analyst"
    collectors.save_collector(home, "news", "open-rate", GOOD)
    collectors.try_collector(home, profile, "news", "open-rate")
    assert collectors.collector_status(home, "news")["missing"] == ["click-rate", "unsubscribes"]
    result = collectors.run_collectors(home, profile, "news")
    assert result["failed"] == ["click-rate", "unsubscribes"]
    assert [item["error"] for item in result["results"][1:]] == [collectors.MISSING] * 2


def test_a_failing_collector_reports_why(home):
    profile = home / "profiles/news__analyst"
    for code, problem in (("def collect(ctx):\n    return ctx.tool('listmonk', 'list_campaigns')", "No MCP route named 'listmonk'"),
                          ("def collect(ctx):\n    return {'rows': []}", "must return a list"),
                          ("def collect(ctx):\n    while True: pass", "didn't finish"),
                          ("import json\ndef collect(ctx):\n    return json.loads('{')", "JSONDecodeError")):
        collectors.save_collector(home, "news", "open-rate", code)
        if "while" in code:
            collectors.TIMEOUT, saved = 2, collectors.TIMEOUT
        try:
            result = collectors.try_collector(home, profile, "news", "open-rate")
        finally:
            if "while" in code:
                collectors.TIMEOUT = saved
        assert not result["passed"] and problem in result["error"]
    assert collectors.collector_status(home, "news")["collectors"][0]["tested"] is False


def test_analyst_cards_write_then_test(home):
    body, test = monitoring._task_body(PLAN, "news"), monitoring._test_body(PLAN, "news")
    assert "def collect(ctx):" in body and "analytics-collector-save news" in body and "`issues-sent`" not in body
    assert "analytics-collector-test news" in test and "analytics-collect news" in test
    assert "this campaign's own audience" in body and "`missing` list must be empty" in test
    # A measure out of reach only because its tool isn't connected is reported, never a blocked card for the person.
    assert "never block this card or open a card asking the person to connect it" in body
    assert "never blocks this card or asks the person to connect it" in test


CADENCE = '''
from collections import Counter
from datetime import date, timedelta

def collect(ctx):
    days = Counter(item["published_at"][:10] for item in ctx.publications() if item["status"] == "published")
    return [{"source": "oma-publications", "account": ctx.campaign_id, "metric": "published_per_day", "unit": "count",
             "dimensions": {}, "period_start": day, "value": total,
             "period_end": (date.fromisoformat(day) + timedelta(days=1)).isoformat()} for day, total in sorted(days.items())]
'''


def test_publication_measures_beyond_omas_counts_get_a_collector(home):
    """A collector reads the campaign's publications through ctx.publications(), without their content."""
    cadence = {**PLAN["measures"][3], "id": "cadence", "metric": "published_per_day", "window": "daily"}
    monitoring.save_plan(home, "news", {**PLAN, "measures": [*PLAN["measures"], cadence]}, "abc")
    with connect_campaign_data(home / "oma/campaigns/news", write=True) as conn:
        for key, status, day in (("a", "published", "2026-12-01"), ("b", "published", "2026-12-01"),
                                 ("c", "published", "2026-12-02"), ("d", "draft", None)):
            result = json.dumps({"published_at": f"{day}T09:00:00+00:00", "url": f"https://x.test/{key}"}) if day else None
            conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at, result) "
                         "VALUES (?, 1, ?, '2026-11-30T00:00:00+00:00', '2026-11-30T00:00:00+00:00', ?)",
                         (key, status, result))
            conn.execute("INSERT INTO publication_revisions VALUES (?, 1, ?)",
                         (key, json.dumps({"kind": "post", "platform": "linkedin", "content": {"text": "secret"}})))
    profile = home / "profiles/news__analyst"
    assert "cadence" in collectors.missing(home, "news") and "issues-sent" not in collectors.missing(home, "news")

    collectors.save_collector(home, "news", "cadence", CADENCE)
    passed = collectors.try_collector(home, profile, "news", "cadence")
    assert passed["passed"], passed
    assert [(row["period_start"], row["value"]) for row in passed["rows"]] == [("2026-12-01", 2), ("2026-12-02", 1)]
    assert "cadence" not in collectors.missing(home, "news")

    collectors.save_collector(home, "news", "cadence", "def collect(ctx):\n    raise ValueError(str(ctx.publications()))")
    leaked = collectors.try_collector(home, profile, "news", "cadence")
    assert "secret" not in leaked["error"] and "linkedin" in leaked["error"]


PLATFORM = '''
def collect(ctx):
    mine = [item for item in ctx.publications() if item["provider_id"] == "ig-1"]
    return [{"source": "listmonk", "account": ctx.campaign_id, "metric": "open_rate", "unit": "ratio", "dimensions": {},
             "period_start": "2026-12-01", "period_end": "2026-12-02",
             "value": mine[0]["media"]["video"] + mine[0]["media"]["image"] / 10}]
'''


def test_every_collector_reads_its_campaigns_publications_with_provider_ids_and_media(home):
    """A platform measure tells the campaign's posts from the rest of the account by their provider IDs."""
    with connect_campaign_data(home / "oma/campaigns/news", write=True) as conn:
        conn.execute("INSERT INTO publications (id, revision, status, created_at, updated_at, result) "
                     "VALUES ('a', 1, 'published', '2026-12-01T00:00:00+00:00', '2026-12-01T00:00:00+00:00', ?)",
                     (json.dumps({"provider_id": "ig-1", "url": "https://instagram.test/p/1",
                                  "published_at": "2026-12-01T09:00:00+00:00"}),))
        media = [{"asset_id": "v1", "kind": "video"}, {"asset_id": "i1", "kind": "image"}, {"asset_id": "i2", "kind": "image"}]
        conn.execute("INSERT INTO publication_revisions VALUES ('a', 1, ?)", (json.dumps(
            {"kind": "post", "platform": "instagram", "content": {"text": "secret", "media": media}}),))
    collectors.save_collector(home, "news", "open-rate", PLATFORM)
    result = collectors.try_collector(home, home / "profiles/news__analyst", "news", "open-rate")
    assert result["passed"], result
    assert result["rows"][0]["value"] == pytest.approx(1.2)


def test_sync_can_read_the_app_inventory_but_not_provision(home, monkeypatch, tmp_path_factory):
    """Without the inventory, sync drops API-app routes (Listmonk), so the analyst can't reach Listmonk."""
    from hashlib import sha256

    from hermes_cli.oma_workspace import server

    record = home / "oma/campaigns/news/config.yaml"
    record.write_text(safe_dump({**CONFIG, "lifecycle_state": "paused"}), encoding="utf-8")
    private = tmp_path_factory.mktemp("connector-private")
    private.chmod(0o700)
    for name, value in (("OMA_CONNECTOR_PRIVATE_DIR", str(private)), ("OMA_WORKSPACE_PORT", "18643"),
                        ("OMA_APP_MANAGER_URL", "http://127.0.0.1:8644"),
                        ("OMA_APP_MANAGER_INVENTORY_KEY_FILE", "/keys/inventory.key"),
                        ("OMA_APP_MANAGER_PROVISION_KEY_FILE", "/keys/provision.key")):
        monkeypatch.setenv(name, value)
    monkeypatch.setattr(server, "ensure_bundled_campaign_routing", lambda *args, **kwargs: True)
    seen = {}

    class Stop(Exception):
        pass

    def run(root, command, env, **kwargs):
        seen.update(env)
        raise Stop

    monkeypatch.setattr(server, "run_campaign_command", run)
    with pytest.raises(Stop):
        server.sync_campaign_configuration(home / "oma", "news", {"revision": sha256(record.read_bytes()).hexdigest(),
                                                                  "env": {}})
    assert seen["OMA_APP_MANAGER_URL"] == "http://127.0.0.1:8644"
    assert seen["OMA_APP_MANAGER_INVENTORY_KEY_FILE"] == "/keys/inventory.key"
    assert "OMA_APP_MANAGER_PROVISION_KEY_FILE" not in seen


def test_route_headers_use_the_profiles_own_key_over_the_gateways(home, monkeypatch):
    # The gateway runs scheduled collectors and watchers with the default agent's environment.
    profile = home / "profiles/news__analyst"
    (profile / "config.yaml").write_text(safe_dump({"mcp_servers": {"blog": {
        "url": "http://127.0.0.1:18643/mcp/news/blog/key",
        "headers": {"Authorization": "Bearer ${OMA_MCP_KEY}", "X-Api-Key": "${COMPOSIO_API_KEY}"}}}}),
        encoding="utf-8")
    (profile / ".env").write_text("OMA_MCP_KEY=campaign-key\n", encoding="utf-8")
    monkeypatch.setenv("OMA_MCP_KEY", "default-agent-key")
    monkeypatch.setenv("COMPOSIO_API_KEY", "shared-key")

    headers = collectors._servers(profile)["blog"]["headers"]

    assert headers == {"Authorization": "Bearer campaign-key", "X-Api-Key": "shared-key"}


ISSUES = '''
def collect(ctx):
    issues = ctx.issues()
    fixed = [item for item in issues if item["state"] == "applied"]
    extra = sorted({key for item in issues for key in item} - {
        "id", "check", "priority", "state", "scope", "what", "pages", "urls", "first_seen", "last_seen", "live_at",
        "confirmed_at"})
    if extra:
        raise ValueError(extra)
    value = fixed[0]["pages"] * 1000 + len(fixed[0]["urls"]) if fixed else len(issues)
    return [{"source": "listmonk", "account": ctx.campaign_id, "metric": "open_rate", "unit": "ratio", "dimensions": {},
             "period_start": "2026-12-01", "period_end": "2026-12-02", "value": value}]
'''


def test_a_collector_reads_the_pages_of_the_campaigns_site_problems(home):
    """A Search Console measure asks for the visits of the pages a Technical SEO campaign fixed."""
    from hermes_cli.oma_campaigns import site_issues

    profile = home / "profiles/news__analyst"
    collectors.save_collector(home, "news", "open-rate", ISSUES)
    result = collectors.try_collector(home, profile, "news", "open-rate")
    assert result["passed"] and result["rows"][0]["value"] == 0  # No problem list: no issues.

    data = json.loads((Path(__file__).parent / "fixtures/site_health_issues.json").read_text(encoding="utf-8"))
    applied = next(issue for issue in data["issues"] if issue["state"] == "applied")
    applied["urls"] = [f"https://docs.rotafox.ai/archive/{n}" for n in range(250)]
    folder = home / "oma/campaigns/news/site-health"
    folder.mkdir()
    (folder / "ISSUES.json").write_text(json.dumps(data), encoding="utf-8")
    result = collectors.try_collector(home, profile, "news", "open-rate")
    assert result["passed"], result
    assert result["rows"][0]["value"] == 163 * 1000 + 200  # Its page count, and at most 200 of its addresses.

    record = next(item for item in site_issues.records(folder.parent) if item["state"] == "applied")
    assert (record["first_seen"], record["live_at"], record["confirmed_at"]) == ("2026-12-17T12:20:41+00:00", None, None)
