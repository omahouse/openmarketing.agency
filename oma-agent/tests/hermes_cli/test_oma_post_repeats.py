"""No two posts of a campaign share their text, on one platform or across platforms."""

from datetime import UTC, datetime

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle
AUTHOR = "demo__worker"
STARS = ("12,345 GitHub stars on Presenton today.\n\nIn September we crossed 10,000.\n\n"
         "It's an open-source AI presentation generator: prompts and documents in, editable decks out.")


@pytest.fixture
def home(bundle, monkeypatch):
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 1, tzinfo=UTC).isoformat())
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    return home


def post(platform: str, text: str, _url: str = "") -> dict:
    return {"kind": "post", "platform": platform, "account": {"id": "1784", "name": "Founder", "handle": "founder"},
            "content": {"text": text}, "scheduled_at": "2035-01-03T09:00:00+00:00"}


def test_a_post_that_repeats_another_platforms_post_is_refused(home):
    first = publications.save_publication(home, "demo", AUTHOR, post("x", STARS, "https://x.com/founder"))
    same_start = STARS.replace("It's an open-source", "Same open-source tool as before. It's an open-source")
    with pytest.raises(publications.PublicationError) as refused:
        publications.save_publication(home, "demo", AUTHOR, post("linkedin", same_start, "https://linkedin.com/in/f"))
    assert refused.value.status == 422
    assert "repeats the x post for 2035-01-03" in str(refused.value) and "new words" in str(refused.value)

    # A revision of the same post is not a repeat of itself.
    publications.save_publication(home, "demo", AUTHOR, post("x", STARS + "\n\nTry it.", "https://x.com/founder"),
                                  publication_id=first["id"], revision=first["revision"])


def test_the_same_news_in_new_words_and_a_shared_short_line_pass(home):
    publications.save_publication(home, "demo", AUTHOR, post("x", STARS, "https://x.com/founder"))
    linkedin = ("Presenton passed 12,345 stars on GitHub this morning, up from 10,000 in early September.\n\n"
                "New: a build that runs on your own models.\n\nTry it.")
    saved = publications.save_publication(home, "demo", AUTHOR, post("linkedin", linkedin, "https://linkedin.com/in/f"))
    assert saved["status"] == "pending_approval"


def test_one_post_to_two_chosen_accounts_of_a_platform_is_not_a_repeat(home):
    publications.save_publication(home, "demo", AUTHOR, post("x", STARS))
    page = {**post("x", STARS), "account": {"id": "1785", "name": "Presenton", "handle": "presenton"}}
    assert publications.save_publication(home, "demo", AUTHOR, page)["status"] == "pending_approval"
