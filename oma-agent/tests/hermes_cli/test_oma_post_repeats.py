"""No two posts of a campaign share their text, on one platform or across platforms. A blog's pages may share facts, and
a change to a live page is no new post."""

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


SITE = "https://hilltoptea.example/blog/"
OURS = ("| Hilltop Tea | $12 a month | Free delivery from two boxes |\n\n"
        "Hilltop Tea sends loose tea from small farms every month, and you can stop at any time.")


def page(title: str, text: str, live: str = "", *fields: dict, deliverable: str = "article") -> dict:
    url = [{"label": "URL", "value": SITE + live}] if live else []
    return {**post("wordpress", text), "account": {"id": "blog", "handle": "hilltoptea.example"},
            "deliverable": deliverable, "content": {"title": title, "text": text, "fields": [*url, *fields]}}


def save(home, draft: dict) -> dict:
    return publications.save_publication(home, "demo", AUTHOR, draft)


@pytest.mark.parametrize("deliverable, note", [
    ("title-fix", "The title and description change so that they answer the search; no word on the page changes."),
    ("thumbnail", "This page has no thumbnail, so shared links show an empty box; this adds the blog's own style of image."),
])
def test_the_same_change_to_two_live_pages_is_not_a_repeat(home, deliverable, note):
    for live in ("green-tea", "oolong"):
        assert save(home, page(f"About {live}", note, live, deliverable=deliverable))["status"] == "pending_approval"


def test_two_comparison_pages_may_share_the_brands_own_facts(home):
    save(home, page("Hilltop Tea vs Leafbox", f"Leafbox is the pick for tea bags.\n\n{OURS}\n\nLeafbox sells bagged tea in "
                    "fixed boxes and ships once a quarter from its own warehouse in the north."))
    second = page("Hilltop Tea vs Steepwell", f"Steepwell suits offices that order in bulk.\n\n{OURS}\n\nIt bills yearly and "
                  "brings a machine with the first order, so a single home pays for more than it drinks.")
    assert save(home, second)["status"] == "pending_approval"
    # The same page again under another title is still refused, and so is a social post that copies a page's lines.
    with pytest.raises(publications.PublicationError, match="repeats the wordpress post"):
        save(home, page("Steepwell or Hilltop Tea?", second["content"]["text"]))
    with pytest.raises(publications.PublicationError, match="repeats the wordpress post"):
        save(home, post("linkedin", f"New on the blog today.\n\n{OURS}"))


def test_a_refresh_can_remove_a_part_and_change_a_long_one(home):
    saved = save(home, page("Tea prices", "Prices changed in November, and Sencha Gold is no longer sold.", "prices",
        {"label": "Section: Sencha Gold", "value": "", "current": "Sencha Gold is our spring pick."},
        {"label": "Section: FAQ: How much does a monthly Hilltop Tea box cost with delivery to Ireland?",
         "value": "It costs $12 a month.", "current": "It costs $10 a month."},
        {"label": "Section: Steeping times", "value": "Three minutes at 80 degrees. " * 100, "current": "Old times."},
        deliverable="refresh"))
    assert saved["content"]["fields"][1]["value"] == ""


@pytest.mark.parametrize("field", [
    {"label": "Section: Sencha Gold", "value": ""},  # nothing says what goes
    {"label": "Description", "value": "", "current": "Tea prices."},  # a page field is never emptied
])
def test_an_empty_field_without_its_reason_is_refused(home, field):
    with pytest.raises(ValueError, match="content.fields.1"):
        save(home, page("Tea prices", "One section goes, because the tea is no longer sold.", "prices", field,
                        deliverable="refresh"))


def test_a_long_article_can_be_saved(home):
    text = "\n\n".join(f"Step {n}. Weigh the leaves, then warm the pot before you pour." for n in range(500))
    assert 16000 < len(text) < 40000
    assert save(home, page("The complete tea guide", text))["status"] == "pending_approval"
