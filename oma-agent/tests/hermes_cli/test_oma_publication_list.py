"""The publications list is a page of the newest, and its first page never leaves out an older one that still waits."""

import json
from pathlib import Path

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import publications, waiting
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle


@pytest.fixture
def home(bundle) -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


def _save(home: Path, number: int, status: str = "pending_approval") -> str:
    saved = publications.save_publication(home, "demo", "demo__worker", {
        "kind": "post", "platform": "x", "account": {"id": "1", "handle": "@demo"},
        "content": {"text": f"Post number {number} is about topic {number}."},
        "scheduled_at": "2035-01-02T09:00:00+00:00"})["id"]
    if status != "pending_approval":
        with connect_campaign_data(home / "oma/campaigns/demo", write=True) as conn:
            conn.execute("UPDATE publications SET status = ? WHERE id = ?", (status, saved))
    return saved


def test_the_first_page_keeps_older_publications_that_still_wait(home):
    waits, settled = _save(home, 1), _save(home, 2, "published")
    newer = [_save(home, number, "published") for number in range(3, 7)]
    page = publications.list_publications(home, "demo", limit=3)
    assert [item["id"] for item in page["publications"]] == [*reversed(newer[1:]), waits]

    # Paging is unchanged: every publication is on exactly one of the pages the cursor walks.
    older = publications.list_publications(home, "demo", limit=3, before=page["next_cursor"])
    assert [item["id"] for item in older["publications"]] == [newer[0], settled, waits]
    assert older["next_cursor"] is None


def test_the_first_page_keeps_an_older_failure_until_the_owner_drops_it(home):
    stopped, dropped, listed = (_save(home, number, "failed") for number in range(1, 4))
    newer = [_save(home, number, "published") for number in range(4, 7)]
    error = {"error": "The delivery stopped before it finished."}
    with connect_campaign_data(home / "oma/campaigns/demo", write=True) as conn:
        for item, result in ((stopped, error), (dropped, {**error, "dropped_by": "user-1"}),
                             (listed, {**error, "next_step": "already_listed"})):
            conn.execute("UPDATE publications SET result = ? WHERE id = ?", (json.dumps(result), item))
    page = publications.list_publications(home, "demo", limit=2)
    assert [item["id"] for item in page["publications"]] == [*reversed(newer[1:]), stopped]


def test_a_waiting_publication_on_the_first_page_is_listed_once(home):
    ids = [_save(home, number) for number in range(1, 4)]
    page = publications.list_publications(home, "demo", limit=2)
    assert [item["id"] for item in page["publications"]] == list(reversed(ids))


def test_the_chat_names_an_old_draft_behind_many_newer_posts(home, monkeypatch):
    waits = _save(home, 1)
    for number in range(2, 5):
        _save(home, number, "published")
    monkeypatch.setattr(waiting, "_PAGE", 2)
    assert [item["id"] for item in waiting.waiting(home, "demo")["approvals"]] == [waits]
