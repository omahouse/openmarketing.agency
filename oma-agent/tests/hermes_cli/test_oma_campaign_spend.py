"""The campaign spend ledger keeps paid tool calls in the campaign data store, apart from play files."""

import json

import pytest

from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def campaign(bundle, capsys, monkeypatch):
    home, source, main = bundle
    assert main(["install", "demo"]) == 0, capsys.readouterr().err
    capsys.readouterr()
    monkeypatch.setenv("HERMES_HOME", str(home / "profiles/demo__worker"))
    return home, source, main


def _run(main, capsys, *argv):
    assert main(list(argv)) == 0, capsys.readouterr().err
    return json.loads(capsys.readouterr().out)


def test_paid_calls_add_up_and_a_retry_counts_once(campaign, capsys):
    _, _, main = campaign
    first = _run(main, capsys, "spend-record", "GETANYAPI_FACEBOOK_SEARCH_POSTS", "0.0104", "--key", "fb-1")
    assert first["recorded"] is True and first["lifetime"] == "0.010400" and first["calls"] == 1
    again = _run(main, capsys, "spend-record", "GETANYAPI_FACEBOOK_SEARCH_POSTS", "0.0104", "--key", "fb-1")
    assert again["recorded"] is False and again["lifetime"] == "0.010400"
    _run(main, capsys, "spend-record", "GETANYAPI_THREADS_SEARCH", "0.0012", "--note", "Threads search")

    totals = _run(main, capsys, "spend")
    assert (totals["today"], totals["this_month"], totals["lifetime"], totals["calls"]) == (
        "0.011600", "0.011600", "0.011600", 2)
    only = _run(main, capsys, "spend", "--tool", "GETANYAPI_THREADS_SEARCH")
    assert only["lifetime"] == "0.001200" and only["tools"] == ["GETANYAPI_THREADS_SEARCH"]



def test_old_entries_count_in_lifetime_only(campaign, capsys):
    from hermes_cli.oma_campaigns.analytics import campaign_dir
    from hermes_cli.oma_campaigns.spend import record_spend, spend_totals
    from hermes_cli.oma_campaigns.storage import connect_campaign_data

    home, _, _ = campaign
    record_spend(home, "demo", "demo__worker", "GETANYAPI_TWITTER_SEARCH", "0.53")
    with connect_campaign_data(campaign_dir(home, "demo"), write=True) as conn:
        conn.execute("UPDATE paid_calls SET at = '2020-01-01T00:00:00+00:00'")
    record_spend(home, "demo", "demo__worker", "GETANYAPI_TWITTER_SEARCH", "0.04")
    totals = spend_totals(home, "demo")
    assert (totals["today"], totals["this_month"], totals["lifetime"]) == ("0.040000", "0.040000", "0.570000")


def test_reading_an_empty_ledger_writes_nothing(campaign, capsys):
    _, source, main = campaign
    before = sorted(path.name for path in (source / "campaigns/demo").iterdir())
    totals = _run(main, capsys, "spend")
    assert (totals["lifetime"], totals["calls"]) == ("0.000000", 0)
    assert sorted(path.name for path in (source / "campaigns/demo").iterdir()) == before


@pytest.mark.parametrize("argv, message", [
    (["spend-record", "GETANYAPI_X", "-1"], "cost in US dollars"),
    (["spend-record", "GETANYAPI_X", "lots"], "cost in US dollars"),
    (["spend-record", "GETANYAPI_X", "0.01", "--key", "a b"], "call key"),
    (["spend-record", "bad tool", "0.01"], "Name the paid tool"),
])
def test_bad_entries_are_refused(campaign, capsys, argv, message):
    _, _, main = campaign
    assert main(argv) == 1
    assert message in capsys.readouterr().err


def test_default_agent_reads_a_named_campaign_but_does_not_record(campaign, capsys, monkeypatch):
    home, _, main = campaign
    _run(main, capsys, "spend-record", "GETANYAPI_THREADS_SEARCH", "0.0012")
    monkeypatch.setenv("HERMES_HOME", str(home))
    assert _run(main, capsys, "spend", "demo")["lifetime"] == "0.001200"
    assert main(["spend-record", "GETANYAPI_THREADS_SEARCH", "0.0012"]) == 1
    assert "campaign agent profile" in capsys.readouterr().err
