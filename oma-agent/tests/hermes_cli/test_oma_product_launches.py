"""Exercise product launches: the launch catalog, forced approval, delivery, and the launch page OMA keeps."""

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import re

import httpx2
import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli import kanban_db
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import (
    connection_state, directory_ledger, directory_listings, launch_catalog, launch_film, launches, owner_posts, publications,
    quota, skips,
)
from hermes_cli.oma_campaigns.directory_provider import DirectoryProviderError
from hermes_cli.oma_campaigns.directory_web import load_catalog, web_directory
from hermes_cli.oma_campaigns.launch_producthunt import ProductHuntProvider, public_launch_url
from hermes_cli.oma_campaigns.launch_producthunt import validate_details as producthunt_details
from hermes_cli.oma_campaigns.launch_tinylaunch import TinyLaunchProvider
from hermes_cli.oma_campaigns.launch_tinylaunch import validate_details as tinylaunch_details
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_campaigns.storage import connect_campaign_data
from tests.oma_campaign_fixtures import bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"
PRODUCT = "https://www.demo.example/"
MAILBOX = "founder@demo.example"
KEY = "0123456789abcdef0123456789abcdef"
TINY = {"tagline": "Release notes your users read", "description": "Demo turns changelogs into release notes.",
        "category": 3, "logo_url": "https://www.demo.example/logo.png", "maker": {"first_name": "Demo",
                                                                                "handle": "demo_team"}}
HUNT = {"tagline": "Release notes your users read", "description": "Demo turns changelogs into release notes.",
        "pricing": "free_options", "topics": ["Developer Tools"], "thumbnail_url": "https://www.demo.example/logo.png",
        "gallery_urls": ["https://www.demo.example/g1.png"], "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "first_comment": "I built Demo after losing a week of release notes."}


def _launch(platform="tinylaunch", details=TINY):
    return {"kind": "product-launch", "platform": platform, "account": {"id": MAILBOX},
            "content": {"title": "Demo", "text": json.dumps(details)},
            "target": {"id": "demo.example", "url": PRODUCT}, "scheduled_at": publications._now()}


@pytest.fixture
def launch_campaign(bundle):
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    brand = source / "brand"
    brand.mkdir()
    atomic_config_write(brand / "config.yaml", {"id": "demo", "name": "Demo", "description": "A software product",
                                                "website": {"status": "verified", "url": PRODUCT}})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    binding = {"source": "composio", "integrations": ["gmail"]}
    config = {**read_mapping(path), "integrations": binding["integrations"], "integration_connections": {"composio": binding}}
    atomic_config_write(path, {**config, connection_state.APPLIED: connection_state.route_digest(config)})
    return home, path


def _start_publisher():
    """The board starts the publisher's next card. It ends each card after its delivery; one card per profile runs at a
    time."""
    with connect_closing(board="campaign-demo") as conn:
        for card in kanban_db.list_tasks(conn, status="running", assignee=PUBLISHER):
            assert kanban_db.complete_task(conn, card.id, summary="Done.", expected_run_id=card.current_run_id)
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda *_, **__: None)


def _approve(home, payload):
    saved = publications.save_publication(home, "demo", AUTHOR, payload)
    return saved["id"], _release(home, saved)


def _release(home, saved):
    """The owner approves the saved revision, and the publisher's card starts."""
    approved = publications.approve_publication(home, "demo", saved["id"], saved["revision"], "operator",
                                                schedule_version=saved["schedule_version"])
    _start_publisher()
    with connect_closing(board="campaign-demo") as conn:
        return conn.execute("SELECT body FROM tasks WHERE id = ?", (approved["task_id"],)).fetchone()[0]


class LaunchBoard:
    """A launch route that books on submit and later reports the launch live."""

    def __init__(self):
        self.receipt = {"status": "missing"}
        self.submissions = []
        self.fail_once = False

    def mailbox(self, address, account_id=None):
        assert address == MAILBOX

    def status(self, url, submission_id=None, **options):
        assert options.keys() == {"email", "name", "description", "launch_date"}
        return self.receipt

    def submit(self, url, email, name, description, *, key=None):
        self.submissions.append(key)
        if self.fail_once:
            self.fail_once = False
            raise DirectoryProviderError("The sign-in code has not arrived yet.")
        self.receipt = {"status": "queued", "submission_id": "41", "launch_date": "1970-01-10",
                        "listing_url": "https://www.tinylaunch.com/launch/41"}
        return self.receipt


def _tick(home, provider, now):
    [attempt] = directory_ledger.due(home, now)
    directory_listings.reconcile_attempt(home, attempt, provider=provider, now=now)


# Catalog -----------------------------------------------------------------------------------------


def test_the_launch_catalog_holds_eight_free_boards_apart_from_the_directories():
    ids = [entry["id"] for entry in launch_catalog.launches()]
    assert ids == ["product-hunt", "tinylaunch", "toolfound-mcp", "saas-page", "launchonit", "devhunt", "fazier",
                   "peerlist"]
    assert all("free" in entry["cost"].lower() for entry in launch_catalog.launches())
    directory_ids = {entry["id"] for entry in load_catalog()["directories"]}
    assert not directory_ids & set(ids)
    assert web_directory("devhunt")["name"] == "DevHunt"
    assert web_directory("devhunt-org") is None
    unattended = launch_catalog.match_launches(no_person=True)
    assert {"tinylaunch", "toolfound-mcp", "saas-page"} <= {entry["id"] for entry in unattended}
    assert not any(entry["person_steps"] for entry in unattended)


def test_product_hunt_launches_from_its_own_campaign_not_the_launch_boards_list():
    planned = {entry["id"] for entry in launch_catalog.match_launches()}
    assert "product-hunt" not in planned and "tinylaunch" in planned
    assert launch_catalog.own_campaign_boards() == [
        {"id": "product-hunt", "name": "Product Hunt", "play": "product-hunt-launch"}]
    # Still a launch board: its own campaign saves and submits Product Hunt launches as before.
    assert launch_catalog.is_launch("product-hunt")


def test_launch_copy_is_validated_per_board():
    assert tinylaunch_details(json.dumps(TINY), PRODUCT)["category"] == 3
    with pytest.raises(ValueError):
        tinylaunch_details(json.dumps({**TINY, "maker": {"first_name": "D", "handle": "x"}}), PRODUCT)
    assert producthunt_details(json.dumps(HUNT), PRODUCT)["pricing"] == "free_options"
    with pytest.raises(ValueError):
        producthunt_details(json.dumps({**HUNT, "topics": ["a", "b", "c", "d"]}), PRODUCT)
    with pytest.raises(ValueError):
        producthunt_details(json.dumps({**HUNT, "boost": True}), PRODUCT)


# Drafts and approval -----------------------------------------------------------------------------


def test_launches_always_wait_for_a_person_even_in_yolo(launch_campaign):
    home, path = launch_campaign
    atomic_config_write(path, {**read_mapping(path), "mode": "yolo"})
    saved = publications.save_publication(home, "demo", AUTHOR, _launch())
    assert saved["status"] == "pending_approval" and saved["task_id"] is None
    with pytest.raises(ValueError):
        publications.approve_publication(home, "demo", saved["id"], 1, None)


def test_launch_boards_and_directories_do_not_mix(launch_campaign):
    home, _ = launch_campaign
    with pytest.raises(ValueError):
        publications.save_publication(home, "demo", AUTHOR, {**_launch(), "kind": "directory-listing",
                                                             "platform": "devhunt"})
    with pytest.raises(ValueError):
        publications.save_publication(home, "demo", AUTHOR, {**_launch(), "platform": "tracxn-com"})


def test_one_launch_per_board_per_campaign(launch_campaign):
    home, _ = launch_campaign
    publications.save_publication(home, "demo", AUTHOR, _launch())
    with pytest.raises(ValueError, match="TinyLaunch"):
        publications.save_publication(home, "demo", AUTHOR, _launch())


def test_a_product_hunt_topic_is_checked_with_product_hunt_before_approval(launch_campaign, monkeypatch):
    from hermes_cli.oma_campaigns import launch_producthunt

    home, _ = launch_campaign
    topics = {"Developer Tools": "t1", "Medical": "t2", "Artificial Intelligence": "t3"}

    def call(tool, arguments):
        assert tool == "get_launch_context" and arguments["url"] == PRODUCT
        rows = [{"id": value, "name": key} for key, value in topics.items()
                if arguments["topic"].split()[0].casefold() in key.casefold()]
        return {"status": "ok", "data": {"context": {"lookups": {"topics": rows or [
            {"id": "t3", "name": "Artificial Intelligence"}, {"id": "t4", "name": "Productivity"}]}}}}

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider",
                        lambda home: ProductHuntProvider(home, call=call))
    # A category name from get_categories is refused at save, with the real topics to choose from.
    wrong = _launch("product-hunt", {**HUNT, "topics": ["Medical", "Workflow Automation"]})
    with pytest.raises(publications.PublicationError, match="no topic named 'Workflow Automation'") as error:
        publications.save_publication(home, "demo", AUTHOR, wrong)
    assert "Artificial Intelligence, Productivity" in str(error.value) and "get_categories" in str(error.value)
    saved = publications.save_publication(home, "demo", AUTHOR,
                                          _launch("product-hunt", {**HUNT, "topics": ["Medical", "Developer Tools"]}))
    assert saved["status"] == "pending_approval"

    # A reviewer's edit passes the same checks: a topic Product Hunt doesn't have is refused, and nothing is saved.
    def edit(details, title="Demo", revision=1):
        return publications.edit_publication(home, "demo", saved["id"], revision, "operator", json.dumps(details), title)

    with pytest.raises(publications.PublicationError, match="no topic named 'Workflow Automation'"):
        edit({**HUNT, "topics": ["Workflow Automation"]})
    with pytest.raises(publications.PublicationError, match="1 to 60 characters"):
        edit({**HUNT, "tagline": "x" * 61})
    with pytest.raises(publications.PublicationError, match="Name the product"):
        edit(HUNT, title=" ")
    edited = edit({**HUNT, "tagline": "Release notes people finish reading", "topics": ["Developer Tools"]}, "Demo app")
    assert edited["revision"] == 2 and edited["status"] == "pending_approval"
    assert edited["content"]["title"] == "Demo app"
    assert json.loads(edited["content"]["text"])["tagline"] == "Release notes people finish reading"
    assert edited["target"] == saved["target"] and edited["account"] == saved["account"]


def test_a_product_hunt_draft_saves_when_product_hunt_cannot_be_asked(launch_campaign, monkeypatch):
    from hermes_cli.oma_campaigns import launch_producthunt

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, _ = launch_campaign
    assert publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", HUNT))["status"] == "pending_approval"


def test_a_product_hunt_page_reaches_approvals_only_when_it_is_whole(launch_campaign, monkeypatch):
    """Approving locks a draft, so a page without its gallery, video or first comment waits out of Approvals."""
    from hermes_cli.oma_campaigns import launch_producthunt

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, _ = launch_campaign
    partial = {key: value for key, value in HUNT.items() if key not in ("gallery_urls", "first_comment")}
    saved = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", partial))
    assert saved["status"] == "draft"
    assert "the gallery images and the maker's first comment" in saved["warnings"][-1]
    assert saved["id"] not in {item["id"] for item in publications.list_publications(home, "demo")["publications"]}
    with pytest.raises(publications.PublicationError, match="isn't complete yet"):
        publications.approve_publication(home, "demo", saved["id"], 1, "operator")
    whole = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", HUNT),
                                          publication_id=saved["id"], revision=1)
    assert whole["status"] == "pending_approval" and whole["revision"] == 2
    # Without a film to wait for (no YouTube channel and no launch film made), the page goes without one.
    no_film = json.dumps({key: value for key, value in HUNT.items() if key != "video_url"})
    assert launch_producthunt.page_waits_for(no_film) == ["the video's YouTube link"]
    assert launch_producthunt.page_waits_for(no_film, video=False) == []
    # Product Hunt plays only the full watch link, so a shortened one is refused at save.
    with pytest.raises(ValueError, match="full YouTube link"):
        publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", {**HUNT, "video_url": "https://youtu.be/dQw4w9WgXcQ"}),
                                      publication_id=saved["id"], revision=2)


def test_a_page_waits_for_the_film_the_campaign_made(launch_campaign, monkeypatch):
    """A campaign that made the film waits for its link even before YouTube is connected, until the person chooses to
    launch without it."""
    from hermes_cli.oma_campaigns import launch_producthunt
    from hermes_cli.oma_workspace.previews import previews_root

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, _ = launch_campaign
    (previews_root(home) / "demo" / "launch-film" / "v1").mkdir(parents=True)
    no_film = {key: value for key, value in HUNT.items() if key != "video_url"}
    saved = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", no_film))
    assert saved["status"] == "draft"
    assert "the video's YouTube link" in saved["warnings"][-1]
    # The person chose to launch without the film: the page says so and goes to Approvals.
    with pytest.raises(ValueError, match="without_video is true"):
        publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", {**HUNT, "without_video": True}),
                                      publication_id=saved["id"], revision=1)
    again = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", {**no_film, "without_video": True}),
                                          publication_id=saved["id"], revision=1)
    assert again["status"] == "pending_approval"


@pytest.fixture
def film_campaign(launch_campaign, monkeypatch):
    """A launch campaign with YouTube connected, whose video maker has published the film with its cover and credits."""
    from hermes_cli.oma_campaigns import launch_producthunt
    from hermes_cli.oma_workspace import previews

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, path = launch_campaign
    _connect(path, "gmail", "youtube")
    out = home / "film-out"
    out.mkdir()
    for name, content in (("film.mp4", b"the film"), ("film-9x16.mp4", b"its vertical cut"), ("cover.jpg", b"\xff\xd8\xff\xe0"),
                          ("CREDITS.md", b"## Music\n\n\"Digital Lemonade\" by Kevin MacLeod, CC BY 4.0\n")):
        (out / name).write_bytes(content)
    previews.publish("demo", "launch-film", out, title="Launch film", entry="film.mp4", home=home)
    return home, path


def _connect(path, *platforms):
    binding = {"source": "composio", "integrations": list(platforms)}
    config = {**read_mapping(path), "integrations": list(platforms), "integration_connections": {"composio": binding}}
    config.pop(connection_state.APPLIED, None)
    atomic_config_write(path, {**config, connection_state.APPLIED: connection_state.route_digest(config)})


def _upload(**content):
    """The film's upload exactly as the launch guide shows writers, due now."""
    guide = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns/references/product-launches.md"
    shown = re.search(r"### Product Hunt launch film\n.*?```json\n(.*?)\n```", guide.read_text(encoding="utf-8"), re.DOTALL)
    assert shown is not None
    draft = json.loads(shown.group(1))
    return {**draft, "content": {**draft["content"], **content}, "scheduled_at": publications._now()}


def _page_without_film(**fields):
    return _launch("product-hunt", {**{key: value for key, value in HUNT.items() if key != "video_url"}, **fields})


def _send(home, upload, result):
    """The owner approves the film's upload, and the publisher records what YouTube answered."""
    publication_id, _body = _approve(home, upload)
    token = publications.claim_publication(home, "demo", PUBLISHER, publication_id, 1)["claim_token"]
    return publication_id, token, publications.finish_publication(home, "demo", PUBLISHER, publication_id, 1, token, result)


def _saved(home, publication_id):
    page = publications.get_publication(home, "demo", AUTHOR, publication_id)
    return page["status"], json.loads(page["content"]["text"]).get("video_url")


FILM_OUT = {"provider_id": "dQw4w9WgXcQ", "url": "https://youtu.be/dQw4w9WgXcQ"}
FILM_LINK = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


def test_the_film_goes_to_youtube_and_its_link_into_the_waiting_page(film_campaign, monkeypatch):
    """Product Hunt plays a film only from its YouTube link. The page waits for it out of Approvals; once the owner approved
    the film and it is on YouTube, OMA puts the link in and the whole page comes to Approvals, with no agent in between."""
    home, _ = film_campaign
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film())
    assert page["status"] == "draft" and "OMA puts it in by itself" in page["warnings"][-1]
    # Days may pass before the film is out: the time the page was saved with no longer matters.
    now = publications._now
    monkeypatch.setattr(publications, "_now", lambda: datetime.fromisoformat(now()).replace(year=2100).isoformat())
    film, token, finished = _send(home, _upload(), FILM_OUT)
    assert finished["status"] == "published"
    assert finished["launch_page"] == {"id": page["id"], "revision": 2, "status": "pending_approval"}
    assert _saved(home, page["id"]) == ("pending_approval", FILM_LINK)
    # The same receipt recorded twice changes nothing more.
    again = publications.finish_publication(home, "demo", PUBLISHER, film, 1, token, FILM_OUT)
    assert again["status"] == "published" and "launch_page" not in again
    assert publications.get_publication(home, "demo", AUTHOR, page["id"])["revision"] == 2


def _swap(home, upload, media, text=None):
    """The owner puts other media in the upload on its edit page."""
    return publications.edit_publication(home, "demo", upload["id"], upload["revision"], "owner",
                                         text or upload["content"]["text"], None, media)


def _own_cut(home, name="our-cut"):
    from hermes_cli.oma_workspace import previews

    cut = home / f"{name}.mp4"
    cut.write_bytes(b"\0\0\0\x18ftypmp42" + name.encode())
    return {"preview": {"name": name, "version": previews.publish("demo", name, cut, home=home)["version"], "file": cut.name}}


def test_the_owners_own_cut_in_the_films_place_still_gives_the_page_its_link(film_campaign):
    home, _ = film_campaign
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film())
    upload = publications.save_publication(home, "demo", AUTHOR, _upload())
    cut = _own_cut(home)
    edited = _swap(home, upload, [cut])
    assert [item["preview"] for item in edited["content"]["media"]] == [cut["preview"]], "the film's cover went with it"
    assert edited["launch_film"] is True, "it is asked about as the film it replaces"
    body = _release(home, edited)
    assert "This is the launch film" in body and "leave the one YouTube gives it" in body and "YOUTUBE_UPDATE_THUMBNAIL" not in body
    token = publications.claim_publication(home, "demo", PUBLISHER, upload["id"], 2)["claim_token"]
    finished = publications.finish_publication(home, "demo", PUBLISHER, upload["id"], 2, token, FILM_OUT)
    assert finished["launch_page"]["id"] == page["id"]
    assert _saved(home, page["id"])[1] == FILM_LINK


def test_the_films_card_sets_its_cover_before_the_receipt_hands_the_link_over(film_campaign):
    """Product Hunt keeps a copy of the video's picture from the moment it gets the link."""
    home, _ = film_campaign
    publication_id, body = _approve(home, _upload())
    steps = [f"media upload {publication_id} 1 --files", "YOUTUBE_UPLOAD_VIDEO", "YOUTUBE_UPDATE_THUMBNAIL", "read the video back",
             "Only then record the receipt", f"publications finish {publication_id} 1"]
    places = [body.index(step) for step in steps]
    assert places == sorted(places)
    # Any other video is delivered as before.
    other = _upload(title="A second video", text="Another story for the channel.", media=[
        {"asset_id": "clip", "kind": "video", "alt_text": "A clip.", "url": "https://cdn.example/clip.mp4"}])
    assert "the launch film" not in _approve(home, other)[1]


def test_a_page_saved_after_the_film_went_out_gets_its_link(film_campaign):
    home, _ = film_campaign
    assert "launch_page" not in _send(home, _upload(), FILM_OUT)[2]
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film(gallery_urls=[]))
    assert _saved(home, page["id"]) == ("draft", FILM_LINK)  # it still lacks its gallery
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film(), publication_id=page["id"], revision=1)
    assert _saved(home, page["id"]) == ("pending_approval", FILM_LINK)


def test_a_page_keeps_the_choice_its_person_made_about_the_film(film_campaign):
    """A page that goes without the film, or that has the link of a video the maker uploaded, is left as it is."""
    home, _ = film_campaign
    _send(home, _upload(), FILM_OUT)
    without = publications.save_publication(home, "demo", AUTHOR, _page_without_film(without_video=True))
    assert _saved(home, without["id"]) == ("pending_approval", None)
    theirs = "https://www.youtube.com/watch?v=aaaaaaaaaaa"
    publications.save_publication(home, "demo", AUTHOR, _page_without_film(video_url=theirs), publication_id=without["id"], revision=1)
    assert _saved(home, without["id"]) == ("pending_approval", theirs)


def test_a_film_youtube_refused_leaves_the_page_waiting(film_campaign):
    home, _ = film_campaign
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film())
    _film, _token, refused = _send(home, _upload(), {"error": "YouTube couldn't process the film.", "next_step": "revise"})
    assert refused["status"] == "failed" and "launch_page" not in refused
    assert _saved(home, page["id"]) == ("draft", None)


def test_the_films_upload_needs_its_cover_and_the_credit_its_music_asks_for(film_campaign):
    """Product Hunt shows the cover until someone plays the film, and a Creative Commons track is only free with its credit."""
    home, _ = film_campaign
    media = _upload()["content"]["media"]
    with pytest.raises(publications.PublicationError) as refused:
        publications.save_publication(home, "demo", AUTHOR, _upload(media=media[:1], text="Demo turns changelogs into release notes."))
    assert refused.value.status == 422
    assert '"role": "cover"' in str(refused.value) and '"file": "cover.jpg"' in str(refused.value)
    assert "Creative Commons Attribution" in str(refused.value)
    named = _upload(text="Demo turns changelogs into release notes.\n\nMusic: Digital Lemonade by Kevin MacLeod, CC BY 4.0")
    saved = publications.save_publication(home, "demo", AUTHOR, named)
    assert saved["status"] == "pending_approval"
    # The owner may word it their way in Approvals, and the credit stays.
    with pytest.raises(publications.PublicationError, match="Creative Commons Attribution"):
        publications.edit_publication(home, "demo", saved["id"], 1, "operator", "Release notes people read.", "Demo")
    edited = publications.edit_publication(home, "demo", saved["id"], 1, "operator",
                                           "Release notes people read.\n\nMusic: Digital Lemonade, Kevin MacLeod (CC BY 4.0)", "Demo")
    assert edited["revision"] == 2 and edited["status"] == "pending_approval"


def test_the_films_upload_waits_in_approvals_for_youtube_to_be_connected(film_campaign):
    """No card asks for the connection: the upload's own Approve button leads there."""
    home, path = film_campaign
    _connect(path, "gmail")
    saved = publications.save_publication(home, "demo", AUTHOR, _upload())
    assert saved["status"] == "pending_approval"
    with pytest.raises(publications.PublicationError, match="YouTube isn't connected"):
        publications.approve_publication(home, "demo", saved["id"], 1, "operator", schedule_version=saved["schedule_version"])
    _connect(path, "gmail", "youtube")
    assert publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                            schedule_version=saved["schedule_version"])["status"] == "approved"


def _yes(home, film):
    return publications.approve_publication(home, "demo", film["id"], film["revision"], "operator",
                                            schedule_version=film["schedule_version"])


def _no(home, film, **skip):
    return publications.delete_publication(home, "demo", film["id"], film["revision"], "operator", skip=skip)


def _lead_heard():
    """Everything the team lead was told about the owner's noes: the cards, and what was added to one before it started."""
    with connect_closing(board="campaign-demo") as conn:
        cards = [card for card in kanban_db.list_tasks(conn) if card.created_by == skips.AUTHOR]
        return "\n\n".join([card.body for card in cards]
                           + [comment.body for card in cards for comment in kanban_db.list_comments(conn, card.id)])


def test_in_every_mode_the_owner_is_asked_about_the_film_and_a_yes_has_no_deadline(film_campaign, monkeypatch):
    """Nobody else says they like it: not yolo, and not YouTube being connected. The owner may answer the next day."""
    home, path = film_campaign
    atomic_config_write(path, {**read_mapping(path), "mode": "yolo"})
    _connect(path, "gmail")
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    assert (film["status"], film["approval"], film["launch_film"]) == ("pending_approval", None, True)
    _connect(path, "gmail", "youtube")
    assert publications.release_connection_holds(home, "demo") == []
    # Any other video of a yolo campaign still goes out by itself.
    other = publications.save_publication(home, "demo", AUTHOR, _upload(title="A second video", text="Another story.", media=[
        {"asset_id": "clip", "kind": "video", "alt_text": "A clip.", "url": "https://cdn.example/clip.mp4"}]))
    assert other["status"] == "approved" and "launch_film" not in other

    later = datetime.fromisoformat(publications._now()) + timedelta(hours=30)
    monkeypatch.setattr(publications, "_now", later.isoformat)
    with connect_campaign_data(path.parent) as conn:
        assert conn is not None
        [row] = conn.execute(publications._SELECT + " WHERE p.id = ?", (film["id"],)).fetchall()
    assert quota._expired_at(row, json.loads(row["draft"]), later) is None  # so the plan makes no second one
    said = _yes(home, film)
    assert said["status"] == "approved" and said["task_id"]


def test_a_no_that_says_what_to_change_has_the_film_made_again_every_time(film_campaign):
    """Any other draft is made again once. A launch has one film, so a second no doesn't leave it out."""
    home, _ = film_campaign
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    for words in ("Show the product sooner.", "The music is too loud.", "The last line is hard to read."):
        assert _no(home, film, note=words, remake=True)["remake"] is True
        heard = _lead_heard()
        assert f"> {words}" in heard and f"save --remake-of {film['id']}`, and the owner is asked again" in heard
        assert "Leave the idea out: don't make it again." not in heard
        film = publications.save_publication(home, "demo", AUTHOR, _upload(), remake_of=film["id"])
        assert (film["status"], film["remade_after"]["note"]) == ("pending_approval", words)
    assert _yes(home, film)["status"] == "approved"


@pytest.mark.parametrize("button", ["Launch without a film", "Delete"])
def test_a_no_with_nothing_to_change_launches_without_a_film(film_campaign, button):
    """The launch page waits for the film's link, so the team lead hears of this no too, whichever button it came from,
    and nobody asks for a link."""
    home, _ = film_campaign
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    if button == "Delete":
        assert publications.delete_publication(home, "demo", film["id"], 1, "operator")["stopped"] == "rejected"
    else:
        assert _no(home, film)["remake"] is False
    heard = _lead_heard()
    assert "the launch goes without a film" in heard and "`without_video: true`" in heard
    assert "don't ask the owner to upload one or for a link" in heard
    with pytest.raises(publications.PublicationError, match="didn't ask for this draft to be made again|skipped no draft"):
        publications.save_publication(home, "demo", AUTHOR, _upload(), remake_of=film["id"])


@pytest.mark.parametrize("button", ["Launch without a film", "Delete"])
def test_a_no_to_the_owners_own_cut_lets_the_launch_go_on_too(film_campaign, button):
    """The page waits for this upload's link whoever made the video, so a no to it can't leave the page waiting."""
    home, _ = film_campaign
    first = _swap(home, publications.save_publication(home, "demo", AUTHOR, _upload()), [_own_cut(home)])
    cut = _swap(home, first, [_own_cut(home, "second-cut")])
    assert cut["revision"] == 3 and cut["launch_film"] is True, "also when they change their mind about the cut"
    if button == "Delete":
        publications.delete_publication(home, "demo", cut["id"], 3, "operator")
    else:
        assert _no(home, cut)["remake"] is False
    heard = _lead_heard()
    assert "the launch goes without a film" in heard and "`without_video: true`" in heard


def test_the_owner_picks_the_cover_and_another_version_of_the_film(film_campaign):
    """A video they put in themselves needs no cover, but the film's music keeps its credit."""
    from hermes_cli.oma_workspace import previews

    home, _ = film_campaign
    previews.publish("demo", "launch-film", home / "film-out", title="Launch film", entry="film.mp4", home=home)
    film = {"name": "launch-film", "version": 2}
    upload = publications.save_publication(home, "demo", AUTHOR, _upload())
    newer = _swap(home, upload, [{"preview": {**film, "file": "film.mp4"}}])
    assert newer["launch_film"] is True and len(newer["content"]["media"]) == 1
    with pytest.raises(publications.PublicationError, match="Creative Commons Attribution"):
        _swap(home, newer, None, "Release notes people read.")
    kept = {"asset_id": newer["content"]["media"][0]["asset_id"]}
    covered = _swap(home, newer, [kept, {"preview": {**film, "file": "cover.jpg"}, "role": "cover"}])
    assert "YOUTUBE_UPDATE_THUMBNAIL" in _release(home, covered)


def test_words_alone_ask_for_a_new_film(film_campaign):
    """A screen that sends the owner's words without "make a better one" never launches without a film by mistake."""
    home, _ = film_campaign
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    assert _no(home, film, note="Show the product sooner.")["remake"] is True
    assert "the owner wants it changed" in _lead_heard()


def test_a_yes_sends_the_film_at_once_whatever_time_it_was_saved_with(film_campaign):
    """Its card says the film goes on YouTube when the owner says yes, so a writer's later time doesn't hold it back."""
    home, _ = film_campaign
    ahead = (datetime.fromisoformat(publications._now()) + timedelta(days=3)).isoformat()
    film = publications.save_publication(home, "demo", AUTHOR, {**_upload(), "scheduled_at": ahead})
    said = _yes(home, film)
    _start_publisher()
    assert publications.claim_publication(home, "demo", PUBLISHER, film["id"], said["revision"])["claim_token"]


@pytest.fixture
def youtube_waits(film_campaign, monkeypatch):
    """Each call has YouTube answer the film's next try with a wait of 20 hours, and lets 21 hours pass, or ``passed``."""
    from hermes_cli.oma_workspace.publication_recovery import recover_publication_handoffs

    home, _ = film_campaign
    now = [datetime.fromisoformat(publications._now())]
    monkeypatch.setattr(publications, "_now", lambda: now[0].isoformat())

    def waits(said, reason, *, passed=21):
        _start_publisher()
        token = publications.claim_publication(home, "demo", PUBLISHER, said["id"], said["revision"])["claim_token"]
        said = publications.retry_publication(home, "demo", PUBLISHER, said["id"], said["revision"], token,
                                              (now[0] + timedelta(hours=20)).isoformat(), reason)
        recover_publication_handoffs(home)
        now[0] += timedelta(hours=passed)
        return said

    return waits


USED_UP = "YouTube's uploads for today are used up; they start again at midnight Pacific time."


def test_the_yes_stands_while_youtube_has_oma_wait(film_campaign, youtube_waits):
    """The day's uploads may be used up. The owner said they like the film, so nobody asks them again: OMA sends it by
    itself when the wait is over, and the launch page gets its link."""
    from hermes_cli.oma_workspace.attention import read_attention

    home, _ = film_campaign
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film())
    said = youtube_waits(_yes(home, publications.save_publication(home, "demo", AUTHOR, _upload())), USED_UP)
    assert (said["status"], said["approval"]["by"], said["wait_reason"]) == ("approved", "operator", USED_UP)
    assert read_attention(home, "approval")[0] == []
    _start_publisher()
    token = publications.claim_publication(home, "demo", PUBLISHER, said["id"], said["revision"])["claim_token"]
    publications.finish_publication(home, "demo", PUBLISHER, said["id"], said["revision"], token, FILM_OUT)
    assert _saved(home, page["id"]) == ("pending_approval", FILM_LINK)


def test_a_film_youtube_keeps_refusing_comes_back_with_what_youtube_said(film_campaign, youtube_waits):
    """Not with the question again: they said they like it. A yes then still waits for the time YouTube named."""
    from gateway import oma_alert_actions
    from hermes_cli.oma_workspace.attention import read_attention

    home, _ = film_campaign
    said = _yes(home, publications.save_publication(home, "demo", AUTHOR, _upload()))
    for _wait in range(publications.MAX_DELIVERY_WAITS):
        said = youtube_waits(said, USED_UP)
        assert said["status"] == "approved"
    said = youtube_waits(said, USED_UP, passed=1)
    assert (said["status"], said["approval"]) == ("pending_approval", None)
    [item] = read_attention(home, "approval")[0]
    alert = oma_alert_actions.build_alert("approval", item, "https://oma.example")
    assert alert.text.startswith("📝 Not posted yet") and USED_UP in alert.text
    assert "Do you like this film?" not in alert.text and "Release time: " in alert.text
    assert owner_posts.show(home, "demo", said["id"])["goes_out"] != "when the owner says they like this film"
    assert _yes(home, said)["scheduled_at"] == said["scheduled_at"]


def test_why_they_stopped_the_film_after_their_yes_is_what_to_change(film_campaign):
    """From a chat the owner can still stop an upload they said yes to. Their reason has the film made again."""
    home, _ = film_campaign
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    _yes(home, film)
    owner_posts.cancel(home, "demo", film["id"], "operator", "The price in it is wrong.", False)
    heard = _lead_heard()
    assert "> The price in it is wrong." in heard and "the launch goes without a film" not in heard
    again = publications.save_publication(home, "demo", AUTHOR, _upload(), remake_of=film["id"])
    assert (again["status"], again["remade_after"]["note"]) == ("pending_approval", "The price in it is wrong.")


def test_a_yes_after_launching_without_a_film_still_puts_it_in_the_page(film_campaign):
    """They refused the film, then put it back from History and said yes: their last word counts, and the page comes to
    them again with the film in it."""
    home, _ = film_campaign
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    _no(home, film)
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film(without_video=True))
    assert _saved(home, page["id"]) == ("pending_approval", None)
    back = publications.restore_publication(home, "demo", film["id"], "operator")
    assert back["status"] == "pending_approval"
    said = _yes(home, back)
    _start_publisher()
    token = publications.claim_publication(home, "demo", PUBLISHER, film["id"], said["revision"])["claim_token"]
    out = publications.finish_publication(home, "demo", PUBLISHER, film["id"], said["revision"], token, FILM_OUT)
    assert out["launch_page"] == {"id": page["id"], "revision": 2, "status": "pending_approval"}
    assert _saved(home, page["id"]) == ("pending_approval", FILM_LINK)


def test_a_page_told_to_go_without_the_film_after_the_yes_stays_without_it(film_campaign):
    """The other way round: the owner changed their mind while the film was on its way to YouTube."""
    home, _ = film_campaign
    publication_id, _body = _approve(home, _upload())
    token = publications.claim_publication(home, "demo", PUBLISHER, publication_id, 1)["claim_token"]
    page = publications.save_publication(home, "demo", AUTHOR, _page_without_film(without_video=True))
    out = publications.finish_publication(home, "demo", PUBLISHER, publication_id, 1, token, FILM_OUT)
    assert "launch_page" not in out and _saved(home, page["id"]) == ("pending_approval", None)


def test_a_chat_asks_whether_the_owner_likes_the_film_and_takes_a_late_yes(film_campaign, monkeypatch):
    from gateway import oma_alert_actions
    from hermes_cli.oma_workspace import approval_rounds
    from hermes_cli.oma_workspace.attention import read_attention

    home, _ = film_campaign
    # However late a writer sets it, the question doesn't wait for the day's round of drafts.
    ahead = (datetime.fromisoformat(publications._now()) + timedelta(days=3)).isoformat()
    film = publications.save_publication(home, "demo", AUTHOR, {**_upload(), "scheduled_at": ahead})
    items = read_attention(home, "approval")[0]
    assert approval_rounds.split(home, items) == (items, [])
    alert = oma_alert_actions.build_alert("approval", items[0], "https://oma.example")
    assert alert.text.startswith("🎬 Do you like this film?\n\n")
    assert "If yes, OMA uploads it to YouTube and uses it in your Product Hunt launch." in alert.text
    assert "Watch it in OMA, or say there what to change: https://oma.example/approvals/demo/" in alert.text
    assert "Release time" not in alert.text and [button.label for button in alert.buttons] == ["Yes, upload it"]
    assert 'Reply "yes" to this message' in alert.plain_text

    later = datetime.fromisoformat(ahead) + timedelta(days=1)
    monkeypatch.setattr(publications, "_now", later.isoformat)
    answer = oma_alert_actions._approve(home, {"key": ["demo", film["id"], 1], "schedule_version": film["schedule_version"]},
                                        "Ana (whatsapp)")
    assert answer.ok and "OMA uploads the film to YouTube" in answer.message
    assert publications.get_publication(home, "demo", AUTHOR, film["id"])["status"] == "approved"


def test_the_films_card_asked_for_in_a_chat_asks_the_same(film_campaign, monkeypatch):
    """The owner can ask a chat what waits for them: there the film has no release time either."""
    from gateway import oma_alert_actions
    from hermes_cli.oma_workspace.attention import read_attention

    home, _ = film_campaign
    monkeypatch.setenv("HERMES_SESSION_PLATFORM", "telegram")
    monkeypatch.setenv("HERMES_SESSION_CHAT_ID", "42")
    film = publications.save_publication(home, "demo", AUTHOR, _upload())
    asked = owner_posts.ask(home, "demo", film["id"], "approve")
    assert asked["post"]["goes_out"] == "when the owner says they like this film"
    [card] = read_attention(home, "post_card")[0]
    alert = oma_alert_actions.build_alert("post_card", card, "")
    assert alert.text.startswith("🎬 Do you like this film?\n\n") and oma_alert_actions.FILM_YES_DOES in alert.text
    assert [button.label for button in alert.buttons] == ["Yes, upload it"]
    assert owner_posts.tapped(home, list(card.key), card.schedule_version, "Ana (telegram)") == launch_film.YES_SENDS
    assert publications.get_publication(home, "demo", AUTHOR, film["id"])["status"] == "approved"


def test_only_the_wide_film_is_the_launch_film(film_campaign):
    """The vertical cut is for the social campaigns. Its link never lands in the page, whoever uploads it."""
    media = _upload()["content"]["media"]
    upright = {**media[0], "preview": {**media[0]["preview"], "file": "film-9x16.mp4"}}
    assert launch_film.film_item(_upload()) == media[0]
    assert launch_film.film_item(_upload(media=[upright, media[1]])) is None
    assert launch_film.film_item({**_upload(), "platform": "instagram"}) is None


@pytest.mark.parametrize("result, link", [
    ({"provider_id": "dQw4w9WgXcQ"}, FILM_LINK),
    ({"provider_id": "video dQw4w9WgXcQ", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3s"}, FILM_LINK),
    ({"provider_id": "x", "url": "https://youtu.be/dQw4w9WgXcQ?si=a"}, FILM_LINK),
    ({"provider_id": "x", "url": "https://www.youtube.com/shorts/dQw4w9WgXcQ"}, FILM_LINK),
    ({"provider_id": "x", "url": "https://studio.youtube.com/"}, None),
    ({"error": "refused"}, None),
    (None, None),
])
def test_a_receipt_becomes_the_full_watch_link(result, link):
    assert launch_film.watch_link(result) == link


def test_a_page_waits_for_a_film_still_being_made(launch_campaign, monkeypatch, bundle):
    """The page often finishes before the film: a campaign with a video maker holds the page out of Approvals for
    the film's link even before any film preview exists."""
    from hermes_cli.oma_campaigns import launch_producthunt

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, _ = launch_campaign
    path = bundle[1] / "campaigns/demo/config.yaml"
    config = read_mapping(path)
    atomic_config_write(path, {**config, "agents": [*config["agents"], "demo__video-maker"]})
    no_film = {key: value for key, value in HUNT.items() if key != "video_url"}
    saved = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", no_film))
    assert saved["status"] == "draft"
    assert "the video's YouTube link" in saved["warnings"][-1]


def test_a_page_of_the_product_hunt_play_waits_for_the_day_its_plan_chose(launch_campaign, monkeypatch, bundle):
    """The play tells supporters the launch day, so a page that leaves the day to Product Hunt's next open one stays
    out of Approvals. Any other campaign's launch may still take the next open day."""
    from hermes_cli.oma_campaigns import launch_producthunt

    def down(tool, arguments):
        raise OSError("offline")

    monkeypatch.setattr(launch_producthunt, "ProductHuntProvider", lambda home: ProductHuntProvider(home, call=down))
    home, _ = launch_campaign
    open_day = {**HUNT, "launch_date": "next-open"}
    outside = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", open_day))
    assert outside["status"] == "pending_approval"
    path = bundle[1] / "campaigns/demo/config.yaml"
    play = home / "oma" / "plays" / "product-hunt-launch"
    play.mkdir(parents=True)
    (play / "play.yaml").write_text("id: product-hunt-launch\n", encoding="utf-8")
    atomic_config_write(path, {**read_mapping(path), "play": "product-hunt-launch"})
    for revision, details in enumerate((HUNT, open_day), 1):
        saved = publications.save_publication(home, "demo", AUTHOR, _launch("product-hunt", details),
                                              publication_id=outside["id"], revision=revision)
        assert saved["status"] == "draft" and "the plan's launch day (launch_date" in saved["warnings"][-1]
    whole = publications.save_publication(home, "demo", AUTHOR,
                                          _launch("product-hunt", {**HUNT, "launch_date": "2027-02-02"}),
                                          publication_id=outside["id"], revision=3)
    assert whole["status"] == "pending_approval"


def test_a_browser_launch_board_gets_browser_steps(launch_campaign):
    home, _ = launch_campaign
    payload = _launch("devhunt", {"tagline": "Release notes your users read", "description": "Demo for developers."})
    publication_id, body = _approve(home, payload)
    assert "launch-submit" not in body and "directory-account devhunt" in body
    claim = publications.claim_publication(home, "demo", PUBLISHER, publication_id, 1)
    publications.finish_publication(home, "demo", PUBLISHER, publication_id, 1, claim["claim_token"], {
        "provider_id": "devhunt:demo", "url": "https://devhunt.org/tool/demo"})
    [record] = launches.campaign_launches(home, "demo")
    assert record["state"] == "launched" and record["launch_url"] == "https://devhunt.org/tool/demo"
    assert launches.live_launches(home, "demo") == [record]


# Delivery ----------------------------------------------------------------------------------------


def test_an_api_launch_is_booked_followed_and_its_page_kept(launch_campaign):
    home, _ = launch_campaign
    publication_id, body = _approve(home, _launch())
    assert f"launch-submit {publication_id} 1" in body
    board = LaunchBoard()
    board.fail_once = True
    start = directory_listings.start_submission(home, "demo", PUBLISHER, publication_id, 1, provider=board, now=100)
    assert start["state"] == "prepared"
    _tick(home, board, 100)
    retry = directory_ledger.get(home, publication_id)
    assert retry["state"] == "prepared" and retry["detail"] == "launch-retry"
    assert retry["submission_started_at"] is None
    _tick(home, board, retry["next_check_at"])
    assert board.submissions == [publication_id, publication_id]
    booked = directory_ledger.get(home, publication_id)
    assert booked["state"] == "queued" and booked["launch_date"] == "1970-01-10"
    [record] = launches.campaign_launches(home, "demo")
    assert record["state"] == "scheduled"
    assert record["launch_url"] == "https://www.tinylaunch.com/launch/41"
    [preview] = publications.list_publications(home, "demo")["publications"]
    assert preview["launch_url"] == record["launch_url"] and preview["launch_date"] == "1970-01-10"
    assert launches.live_launches(home, "demo") == []
    board.receipt = {**board.receipt, "status": "live"}
    _tick(home, board, booked["next_check_at"])
    assert publications.get_publication(home, "demo", PUBLISHER, publication_id)["status"] == "published"
    [live] = launches.live_launches(home, "demo")
    assert live["state"] == "live" and live["launch_url"] == "https://www.tinylaunch.com/launch/41"


def test_a_launch_is_never_sent_twice_for_the_same_product(launch_campaign):
    home, _ = launch_campaign
    publication_id, _ = _approve(home, _launch())
    board = LaunchBoard()
    board.receipt = {"status": "existing"}
    directory_listings.start_submission(home, "demo", PUBLISHER, publication_id, 1, provider=board, now=100)
    _tick(home, board, 100)
    assert board.submissions == []
    [record] = launches.campaign_launches(home, "demo")
    assert record["state"] == "already launched"


def test_a_launch_the_board_refused_for_its_copy_frees_the_board_for_the_corrected_draft(launch_campaign):
    home, _ = launch_campaign
    first, _ = _approve(home, _launch())
    board = LaunchBoard()

    def refuse(url, email, name, description, *, key=None):
        raise DirectoryProviderError("TinyLaunch has no category named 'Medtech'. Revise the launch.",
                                     needs_action=True, next_step="revise")

    board.submit = refuse
    directory_listings.start_submission(home, "demo", PUBLISHER, first, 1, provider=board, now=100)
    _tick(home, board, 100)
    assert publications.get_publication(home, "demo", PUBLISHER, first)["status"] == "failed"
    # The failed draft can't be edited, so the fix is a new draft; the refusal must not read as "already sent".
    second, _ = _approve(home, _launch())
    board = LaunchBoard()
    directory_listings.start_submission(home, "demo", PUBLISHER, second, 1, provider=board, now=200)
    _tick(home, board, 200)
    assert board.submissions and directory_ledger.get(home, first) is None
    # A launch the board may hold (it returned an ID) keeps the board, so the product is never sent twice.
    assert directory_ledger.get(home, second)["provider_id"] == "41"
    assert not directory_listings._release_refused(home, "tinylaunch", "demo.example")


# TinyLaunch --------------------------------------------------------------------------------------


def _reply(code, data=None, *, kind="application/json", raw=None):
    content = raw if raw is not None else json.dumps(data if data is not None else {}).encode()
    return httpx2.Response(code, headers={"content-type": kind}, stream=httpx2.ByteStream(content))


@pytest.fixture
def private_home(tmp_path, monkeypatch):
    home, private = tmp_path / "hermes", tmp_path / "private"
    home.mkdir()
    private.mkdir(mode=0o700)
    monkeypatch.setenv("OMA_CONNECTOR_PRIVATE_DIR", str(private))
    return home


def test_tinylaunch_signs_in_with_the_mailed_code_and_books_only_a_free_date(private_home):
    now = datetime(2026, 12, 7, tzinfo=UTC).timestamp()
    sent = []

    def receive(request):
        path, method = request.url.path, request.method
        body = json.loads(request.content) if request.content else None
        sent.append((method, path, body))
        if path == "/api/v1/launch-dates":
            return _reply(200, {"windows": [
                {"date": "2026-12-07", "bookable_free": True}, {"date": "2026-12-08", "bookable_free": False},
                {"date": "2026-12-09", "bookable_free": True}]})
        if path == "/api/v1/auth/request-code":
            return _reply(200, {"ok": True})
        if path == "/api/v1/auth/verify":
            assert body == {"email": MAILBOX, "code": "123456"}
            return _reply(200, {"access_token": "t" * 32})
        if path == "/api/v1/maker":
            return _reply(404 if method == "GET" else 201, {})
        if path == "/api/v1/startups" and method == "GET":
            return _reply(200, {"startups": []})
        if path == "/api/v1/startups":
            assert body["logo"]["filename"] == "logo.png" and body["category_id"] == 3
            return _reply(201, {"id": 7})
        if path == "/logo.png":
            return _reply(200, kind="image/png", raw=b"\x89PNG")
        if path == "/api/v1/launches":
            assert body == {"startup_id": 7, "date": "2026-12-09"}
            return _reply(201, {"id": 41, "date": "2026-12-09", "premium": False})
        raise AssertionError(path)

    provider = TinyLaunchProvider(private_home, transport=httpx2.MockTransport(receive),
                                  read_mail=lambda email, since: {"code": "123456"}, sleep=lambda _: None,
                                  clock=lambda: now)
    receipt = provider.submit(PRODUCT, MAILBOX, "Demo", json.dumps(TINY), key=KEY)
    assert receipt == {"status": "queued", "submission_id": "41", "launch_date": "2026-12-09",
                       "listing_url": "https://www.tinylaunch.com/launch/41"}
    assert not any(body and ("premium" in body or "paid" in body) for _, _, body in sent)
    assert provider.status(PRODUCT, "41", launch_date="2026-12-09")["status"] == "queued"


def test_tinylaunch_refuses_a_launch_that_is_not_free(private_home):
    def receive(request):
        if request.url.path == "/api/v1/launches":
            return _reply(201, {"id": 41, "premium": True, "payment_url": "https://pay.example/"})
        if request.url.path == "/api/v1/launch-dates":
            return _reply(200, {"windows": [{"date": "2999-01-01", "bookable_free": True}]})
        if request.url.path == "/api/v1/startups" and request.method == "GET":
            return _reply(200, {"startups": [{"id": 7, "url": PRODUCT}]})
        return _reply(200, {"access_token": "t" * 32})

    provider = TinyLaunchProvider(private_home, transport=httpx2.MockTransport(receive),
                                  read_mail=lambda email, since: {"code": "123456"}, sleep=lambda _: None)
    with pytest.raises(DirectoryProviderError) as raised:
        provider.submit(PRODUCT, MAILBOX, "Demo", json.dumps(TINY), key=KEY)
    assert raised.value.may_have_written


# Product Hunt ------------------------------------------------------------------------------------


class Hunt:
    """Product Hunt's MCP tools, as far as a launch uses them."""

    def __init__(self, *, preview_name="Demo", start_status="draft"):
        self.calls = []
        self.preview_name = preview_name
        self.start_status = start_status
        self.updates = []
        self.assets = 0

    def __call__(self, tool, arguments):
        self.calls.append(tool)
        ok = lambda data: {"status": "ok", "data": data}
        if tool == "get_launch_context":
            if "launch_date" in arguments:
                return ok({"context": {"date": {"available": True}}})
            if "topic" in arguments:
                return ok({"context": {"lookups": {"topics": [{"id": "t1", "name": "Developer Tools"}]}}})
            return ok({"context": {"eligibility": {"eligible": True}, "resolution": "new",
                                   "requirements": {"launch_date": {"earliest": "2026-12-10"}}}})
        if tool == "get_my_account":
            return ok({"id": "42", "scopes": ["launches:write"]})
        if tool == "start_launch":
            assert arguments["idempotency_key"] == f"oma-{KEY}-start"
            return ok({"launch_id": "L1", "status": self.start_status, "created": True})
        if tool == "prepare_launch_asset":
            self.assets += 1
            return ok({"asset": {"id": f"a{self.assets}", "status": "ready"}})
        if tool == "get_launch":
            return ok({"launch_id": "L1", "status": self.start_status, "revision": "r1",
                       "assessment": {"submission": "ready"}})
        if tool == "update_launch":
            self.updates.append(arguments["changes"])
            return ok({"outcome": "applied"})
        if tool == "submit_launch" and arguments.get("preview"):
            return ok({"outcome": "needs_confirmation", "confirmation_token": "c" * 20, "preview": {"submit": {
                "post": {"name": self.preview_name, "tagline": HUNT["tagline"], "url": PRODUCT},
                "launch": {"date": "2026-12-10"}}}})
        if tool == "submit_launch":
            return ok({"launch_id": "L1", "status": "scheduled", "values": {"launchDate": "2026-12-10"}})
        raise AssertionError(tool)


def test_product_hunt_submits_only_when_the_preview_matches_the_approved_draft(tmp_path):
    hunt = Hunt()
    provider = ProductHuntProvider(tmp_path, call=hunt, sleep=lambda _: None)
    receipt = provider.submit(PRODUCT, MAILBOX, "Demo", json.dumps(HUNT), key=KEY)
    assert receipt == {"status": "queued", "submission_id": "L1", "launch_date": "2026-12-10"}
    assert hunt.calls.count("submit_launch") == 2

    changed = Hunt(preview_name="Other")
    with pytest.raises(DirectoryProviderError) as raised:
        ProductHuntProvider(tmp_path, call=changed, sleep=lambda _: None).submit(
            PRODUCT, MAILBOX, "Demo", json.dumps(HUNT), key=KEY)
    assert raised.value.next_step == "manual" and not raised.value.may_have_written
    assert changed.calls.count("submit_launch") == 1


def test_a_product_hunt_draft_it_calls_unscheduled_still_gets_its_images_and_is_submitted(tmp_path):
    gallery = [f"https://www.demo.example/gallery-{index}.png" for index in range(6)]
    hunt = Hunt(start_status="unscheduled")
    receipt = ProductHuntProvider(tmp_path, call=hunt, sleep=lambda _: None).submit(
        PRODUCT, MAILBOX, "Demo", json.dumps({**HUNT, "gallery_urls": gallery}), key=KEY)
    assert receipt["status"] == "queued" and hunt.calls.count("submit_launch") == 2
    assert hunt.updates[0]["galleryAssetIds"] == ["a2", "a3", "a4", "a5", "a6", "a7"]
    assert hunt.updates[0]["thumbnailAssetId"] == "a1"


def test_an_unscheduled_product_hunt_launch_is_not_reported_as_booked(tmp_path):
    def call(tool, arguments):
        assert tool == "get_launch"
        return {"status": "ok", "data": {"launch_id": "L1", "status": "unscheduled",
                                         "values": {"launchDate": "2026-12-10"}}}

    assert ProductHuntProvider(tmp_path, call=call).status(PRODUCT, "L1")["status"] == "unknown"


def test_product_hunt_asks_to_connect_when_it_is_not_signed_in(tmp_path):
    def call(tool, arguments):
        return {"status": "error", "error": {"code": "unauthorized", "message": "sign in"}}

    with pytest.raises(DirectoryProviderError) as raised:
        ProductHuntProvider(tmp_path, call=call).mailbox(MAILBOX)
    assert raised.value.next_step == "reconnect" and "Connect Product Hunt" in str(raised.value)


class _Composio:
    """Composio's router with three Product Hunt sign-ins: a call that names none of them is refused."""

    users = {"product_hunt_mcp_a": "founder", "product_hunt_mcp_b": "demoapp", "product_hunt_mcp_c": "otherbrand"}

    def __init__(self):
        self.accounts = []

    def __call__(self, home, tool, arguments):
        step = arguments["tools"][0]
        self.accounts.append(step.get("account"))
        if step.get("account") is None:
            body = {"successful": False, "data": {"results": [{"error": "Multiple product_hunt_mcp accounts connected. "
                    "Specify which to use via the 'account' field:\n" + "\n".join(f'- "{a}"' for a in self.users),
                    "tool_slug": step["tool_slug"], "index": 0}]}}
        else:
            user = {"id": "42", "username": self.users[step["account"]], "scopes": ["launches:write"]}
            body = {"successful": True, "data": {"results": [{"response": {"successful": True, "data": {
                "data": user, "status": "ok"}}, "tool_slug": step["tool_slug"], "index": 0}]}}
        return type("Result", (), {"structured_content": None,
                                   "content": [type("Text", (), {"text": json.dumps(body)})()]})()


def test_product_hunt_launches_from_the_approved_account_when_several_are_signed_in(tmp_path, monkeypatch):
    from hermes_cli.oma_campaigns import launch_producthunt

    router = _Composio()
    monkeypatch.setattr(launch_producthunt, "_call_router", router)
    monkeypatch.setattr(ProductHuntProvider, "_direct_tokens", lambda self: False)
    provider = ProductHuntProvider(tmp_path)
    assert provider.mailbox(MAILBOX, handle="@demoapp") == "product_hunt_mcp_b"
    provider._call("get_my_account", {})
    assert router.accounts[-1] == "product_hunt_mcp_b", "every later step uses the chosen sign-in"
    # The next step of the same launch starts from the stored sign-in.
    again = ProductHuntProvider(tmp_path)
    assert again.mailbox(MAILBOX, "product_hunt_mcp_b") == "product_hunt_mcp_b"

    with pytest.raises(DirectoryProviderError) as raised:
        ProductHuntProvider(tmp_path).mailbox(MAILBOX)
    assert raised.value.next_step == "revise" and "@founder, @demoapp, @otherbrand" in str(raised.value)
    with pytest.raises(DirectoryProviderError) as raised:
        ProductHuntProvider(tmp_path).mailbox(MAILBOX, handle="someoneelse")
    assert raised.value.next_step == "reconnect" and "is @someoneelse" in str(raised.value)
    # A single sign-in that is not the approved account never launches it.
    with pytest.raises(DirectoryProviderError) as raised:
        ProductHuntProvider(tmp_path).mailbox(MAILBOX, "product_hunt_mcp_a", handle="demoapp")
    assert "is @founder, not @demoapp" in str(raised.value)


@pytest.mark.parametrize(("accounts", "handle", "options"), [
    ({}, None, {}),
    ({}, "@DemoApp", {"handle": "demoapp"}),
    ({"product-hunt-mcp": "product_hunt_mcp_b"}, None, {"account_id": "product_hunt_mcp_b"}),
    ({"product-hunt-mcp": "product_hunt_mcp_b"}, "@DemoApp", {"handle": "demoapp", "account_id": "product_hunt_mcp_b"}),
])
def test_a_product_hunt_launch_uses_the_account_the_owner_chose(launch_campaign, accounts, handle, options):
    home, path = launch_campaign
    binding = {"source": "composio", "integrations": ["gmail", "product-hunt-mcp"], **({"accounts": accounts} if accounts else {})}
    config = {**read_mapping(path), "integrations": binding["integrations"], "integration_connections": {"composio": binding}}
    atomic_config_write(path, {**config, connection_state.APPLIED: connection_state.route_digest(config)})
    publication_id, _ = _approve(home, _launch("product-hunt", {**HUNT, **({"maker_handle": handle} if handle else {})}))
    asked = []

    class Provider(LaunchBoard):
        def mailbox(self, address, account_id=None, *, handle=None):
            asked.append({**({"handle": handle} if handle else {}), **({"account_id": account_id} if account_id else {})})
            return account_id

    directory_listings.start_submission(home, "demo", PUBLISHER, publication_id, 1, provider=Provider(), now=100)
    assert asked == [options]


def test_a_product_hunt_launch_may_name_the_account_that_launches_it():
    from hermes_cli.oma_campaigns.launch_producthunt import maker_handle

    named = {**HUNT, "maker_handle": "@DemoApp"}
    assert producthunt_details(json.dumps(named), PRODUCT)["maker_handle"] == "@DemoApp"
    assert maker_handle(json.dumps(named)) == "demoapp"
    assert maker_handle(json.dumps(HUNT)) is None
    with pytest.raises(ValueError, match="maker_handle"):
        producthunt_details(json.dumps({**HUNT, "maker_handle": "not a handle"}), PRODUCT)


def test_the_launch_page_is_the_public_post_not_the_editor():
    assert public_launch_url({"url": "https://www.producthunt.com/launches/L1/edit",
                              "post": {"url": "https://www.producthunt.com/posts/demo"}}) == \
        "https://www.producthunt.com/posts/demo"


def test_the_person_is_sent_each_launch_page_once(launch_campaign):
    from hermes_cli.oma_workspace.attention import read_attention

    home, _ = launch_campaign
    payload = _launch("devhunt", {"tagline": "Release notes your users read", "description": "Demo for developers."})
    publication_id, _ = _approve(home, payload)
    assert read_attention(home, "launch") == ([], False)
    claim = publications.claim_publication(home, "demo", PUBLISHER, publication_id, 1)
    publications.finish_publication(home, "demo", PUBLISHER, publication_id, 1, claim["claim_token"], {
        "provider_id": "devhunt:demo", "url": "https://devhunt.org/tool/demo"})
    items, partial = read_attention(home, "launch")
    assert not partial
    [item] = items
    assert "Demo is launched on DevHunt" in item.label and item.reason == "https://devhunt.org/tool/demo"
    assert item.key == ("demo", publication_id, 1)
