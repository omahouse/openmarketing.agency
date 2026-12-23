"""Approvals shows the posting account's own face: a draft without a picture gets the one saved for that account."""

from datetime import UTC, datetime

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
AUTHOR = "demo__worker"
PICTURE = "https://media.example.com/ines.jpg"


@pytest.fixture
def home(bundle, monkeypatch):
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 1, tzinfo=UTC).isoformat())
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    return home


def post(text: str, account: dict, platform: str = "linkedin") -> dict:
    return {"kind": "post", "platform": platform, "account": account, "content": {"text": text},
            "scheduled_at": "2035-01-03T09:00:00+00:00"}


INES = {"id": "urn:li:person:8d2", "name": "Ines Duarte", "handle": "ines-duarte"}


def test_a_later_draft_for_the_same_account_gets_its_picture(home):
    publications.save_publication(home, "demo", AUTHOR, post("Week one of the beta.", {**INES, "avatar_url": PICTURE}))
    later = publications.save_publication(home, "demo", AUTHOR, post("What we fixed after week one.", INES))
    assert later["account"]["avatar_url"] == PICTURE


def test_another_account_or_platform_keeps_its_letter(home):
    publications.save_publication(home, "demo", AUTHOR, post("Week one of the beta.", {**INES, "avatar_url": PICTURE}))
    other = publications.save_publication(home, "demo", AUTHOR,
                                          post("A note from the team.", {"id": "urn:li:org:91", "name": "Presenton"}))
    elsewhere = publications.save_publication(home, "demo", AUTHOR,
                                              post("Beta notes, short version.", {"id": INES["id"]}, platform="x"))
    assert "avatar_url" not in other["account"] and "avatar_url" not in elsewhere["account"]


def test_a_draft_with_its_own_picture_keeps_it(home):
    publications.save_publication(home, "demo", AUTHOR, post("Week one of the beta.", {**INES, "avatar_url": PICTURE}))
    newer = "https://media.example.com/ines-2.jpg"
    saved = publications.save_publication(home, "demo", AUTHOR,
                                          post("What we fixed after week one.", {**INES, "avatar_url": newer}))
    assert saved["account"]["avatar_url"] == newer


def test_the_writer_is_told_once_when_the_account_has_no_picture(home):
    bare = publications.save_publication(home, "demo", AUTHOR, post("Week one of the beta.", INES))
    assert any("save this publication again with its https link" in warning for warning in bare["warnings"])
    fixed = publications.save_publication(home, "demo", AUTHOR, post("Week one of the beta.", {**INES, "avatar_url": PICTURE}),
                                          publication_id=bare["id"], revision=1)
    later = publications.save_publication(home, "demo", AUTHOR, post("What we fixed after week one.", INES))
    assert "warnings" not in fixed and "warnings" not in later
