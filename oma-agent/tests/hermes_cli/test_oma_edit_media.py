"""The owner changes a post's pictures and videos on its edit page: takes one off, puts another in its place, or adds one
from the campaign's assets or their own computer. The post stays the same post, still waiting for their approval."""

from base64 import b64encode
from datetime import UTC, datetime
import json
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.oma_campaigns import media as publication_media
from hermes_cli.oma_campaigns import publications
from hermes_cli.oma_campaigns.source import read_mapping
from hermes_cli.oma_workspace import previews, public_files, uploads
from hermes_cli.oma_workspace.server import WorkspaceHTTPServer
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PNG = b"\x89PNG\r\n\x1a\n"
MP4 = b"\x00\x00\x00\x18ftypmp42"
PDF = b"%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF\n"


@pytest.fixture
def home(bundle, monkeypatch) -> Path:
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 1, tzinfo=UTC).isoformat())
    path, source, cli = bundle
    config = source / "campaigns/demo/config.yaml"
    atomic_config_write(config, {**read_mapping(config), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return path


def _asset(home: Path, name: str, file: str, content: bytes) -> dict:
    """Publish one file as a campaign asset and give the reference a post names it by."""
    source = home / f"{name}-out" / file
    source.parent.mkdir()
    source.write_bytes(content)
    return {"name": name, "version": previews.publish("demo", name, source, home=home)["version"], "file": file}


def _save(home: Path, platform: str, media: list, text: str = "What we changed.", **content) -> dict:
    return publications.save_publication(home, "demo", AUTHOR, {
        "kind": "post", "platform": platform, "account": {"id": "acct-1", "name": "Demo"}, "scheduled_at": publications._now(),
        "content": {"text": text, "media": media, **content}})


def _edit(home: Path, saved: dict, media: list | None, text: str | None = None, title: str | None = None) -> dict:
    return publications.edit_publication(home, "demo", saved["id"], saved["revision"], "owner",
                                         text or saved["content"]["text"], title, media)


def _upload(home: Path, name: str, content: bytes, area: str = "chat") -> str:
    return uploads.save(home, {"name": name, "type": "", "content": b64encode(content).decode()}, area)["id"]


def test_the_owner_puts_takes_off_and_reorders_a_posts_media(home):
    first, second = _asset(home, "first", "one.png", PNG + b"1"), _asset(home, "second", "two.png", PNG + b"2")
    third = _asset(home, "third", "three.png", PNG + b"3")
    saved = _save(home, "x", [{"asset_id": "one", "kind": "image", "alt_text": "The first", "preview": first},
                              {"asset_id": "two", "kind": "image", "preview": second}])

    edited = _edit(home, saved, [{"preview": third}, {"asset_id": "one"}])
    assert (edited["revision"], edited["status"]) == (2, "pending_approval")
    added, kept = edited["content"]["media"]
    assert added["kind"] == "image" and added["preview"] == third and added["asset_id"] not in ("one", "two")
    assert kept == {"asset_id": "one", "kind": "image", "alt_text": "The first", "preview": first}, "a kept item stays as it was"
    assert edited["content"]["text"] == "What we changed."

    bare = _edit(home, edited, [])
    assert not bare["content"].get("media"), "a post on X needs no picture"
    # Words alone, as before: the media stays what it is.
    worded = _edit(home, edited | {"revision": 3}, None, "Other words.")
    assert worded["revision"] == 4 and not worded["content"].get("media")


def test_a_video_goes_in_a_pictures_place_with_a_cover_of_its_own(home):
    photo, film = _asset(home, "photo", "photo.png", PNG), _asset(home, "film", "film.mp4", MP4)
    saved = _save(home, "instagram", [{"asset_id": "photo", "kind": "image", "preview": photo}])
    edited = _edit(home, saved, [{"preview": film}, {"asset_id": "photo"}])
    assert [item["kind"] for item in edited["content"]["media"]] == ["video", "image"]
    covered = _edit(home, edited, [{"asset_id": edited["content"]["media"][0]["asset_id"]}, {"preview": photo, "role": "cover"}])
    assert [(item["kind"], item.get("role")) for item in covered["content"]["media"]] == [("video", None), ("image", "cover")]


@pytest.mark.parametrize(("platform", "media", "problem"), [
    ("instagram", [], "Instagram posts need"),
    ("youtube", ["photo"], "YouTube posts take a video"),
    ("tiktok", ["film", "photo"], "exactly one video"),
])
def test_what_a_platform_would_refuse_is_refused_when_the_owner_saves(home, platform, media, problem):
    assets = {"photo": _asset(home, "photo", "photo.png", PNG), "film": _asset(home, "film", "film.mp4", MP4),
              "old": _asset(home, "old", "old.mp4", MP4 + b"old")}
    link = {"url": "https://cdn.example.test/old.mp4"} if platform == "tiktok" else {"preview": assets["old"]}
    saved = _save(home, platform, [{"asset_id": "old", "kind": "video", **link}], title="A film")
    with pytest.raises(publications.PublicationError, match=problem) as refused:
        _edit(home, saved, [{"preview": assets[name]} for name in media])
    assert refused.value.status == 422
    assert publications.get_publication(home, "demo", AUTHOR, saved["id"])["revision"] == 1


def test_tiktok_takes_only_a_link_to_a_file_on_the_brands_own_site(home):
    """TikTok fetches media from the domain verified in the brand's app, so a file of the campaign can't go there."""
    saved = _save(home, "tiktok", [{"asset_id": "old", "kind": "video", "url": "https://brand.example.test/old.mp4"}])
    with pytest.raises(publications.PublicationError, match="public link"):
        _edit(home, saved, [{"preview": _asset(home, "film", "film.mp4", MP4)}])
    link = "https://brand.example.test/media/new-cut.mp4?v=2"
    edited = _edit(home, saved, [{"url": link, "kind": "video"}])
    assert edited["content"]["media"] == [{"asset_id": "new-cut", "kind": "video", "url": link}]
    for wrong in ("http://brand.example.test/a.mp4", "brand.example.test/a.mp4", "https://brand.example.test/a b.mp4", "https://brand.example.test"):
        with pytest.raises(publications.PublicationError, match="starting with https"):
            _edit(home, edited, [{"url": wrong, "kind": "video"}])


def test_the_publisher_is_told_how_a_campaign_file_goes_out_on_any_platform(home):
    saved = _save(home, "reddit", [], title="How we read ads")
    edited = _edit(home, saved, [{"preview": _asset(home, "photo", "photo.png", PNG)}])
    approved = publications.approve_publication(home, "demo", saved["id"], 2, "owner", schedule_version=edited["schedule_version"])
    plain = _save(home, "x", [], "No picture.")
    told = f"media upload {saved['id']} 2`"
    with connect_closing(board="campaign-demo") as conn:
        body = conn.execute("SELECT body FROM tasks WHERE id = ?", (approved["task_id"],)).fetchone()[0]
        task = publications.approve_publication(home, "demo", plain["id"], 1, "owner", schedule_version=plain["schedule_version"])["task_id"]
        other = conn.execute("SELECT body FROM tasks WHERE id = ?", (task,)).fetchone()[0]
    assert told in body and "media upload" not in other


def test_the_owner_may_reuse_a_file_of_another_post_but_not_twice_in_one(home):
    """Every post an agent writes needs its own picture. The owner who picks the same one means it."""
    photo = _asset(home, "photo", "photo.png", PNG)
    _save(home, "facebook", [{"asset_id": "photo", "kind": "image", "preview": photo}], "The first post.")
    saved = _save(home, "x", [], "The second post.")
    assert _edit(home, saved, [{"preview": photo}])["content"]["media"][0]["preview"] == photo
    with pytest.raises(publications.PublicationError, match="same file"):
        _edit(home, saved | {"revision": 2}, [{"preview": photo}, {"preview": photo}])
    with pytest.raises(publications.PublicationError, match="already used by publication"):
        _save(home, "linkedin", [{"asset_id": "photo", "kind": "image", "preview": photo}], "An agent's third post.")


@pytest.mark.parametrize("media", [
    "photo", [{"asset_id": "someone-elses"}], [{"asset_id": "one"}, {"asset_id": "one"}], [{"url": "https://example.test/a.png"}],
    [{"preview": {"name": "photo", "version": 1}}], [{"preview": {"name": "photo", "version": 1, "file": "photo.png"}, "role": "page"}],
    [{"preview": {"name": "missing", "version": 1, "file": "photo.png"}}], [{"preview": {"name": "notes", "version": 1, "file": "notes.txt"}}],
])
def test_media_the_edit_page_would_never_send_is_refused(home, media):
    photo = _asset(home, "photo", "photo.png", PNG)
    _asset(home, "notes", "notes.txt", b"words")
    saved = _save(home, "x", [{"asset_id": "one", "kind": "image", "preview": photo}])
    with pytest.raises(publications.PublicationError) as refused:
        _edit(home, saved, media)
    assert refused.value.status == 422


def test_a_document_keeps_its_pages_and_the_owners_own_pdf_needs_none(home):
    folder = home / "carousel-out"
    folder.mkdir()
    (folder / "carousel.pdf").write_bytes(PDF)
    (folder / "01.png").write_bytes(PNG)
    previews.publish("demo", "carousel", folder, entry="carousel.pdf", home=home)
    where = {"name": "carousel", "version": 1}
    page = {"asset_id": "p1", "kind": "image", "role": "page", "preview": {**where, "file": "01.png"}}
    document = {"asset_id": "doc", "kind": "document", "title": "Our pricing", "preview": {**where, "file": "carousel.pdf"}}
    saved = _save(home, "linkedin", [document, page])

    kept = _edit(home, saved, [{"asset_id": "doc"}], "New words.")
    assert kept["content"]["media"] == [document, page], "its pages go with it"
    own = _asset(home, "deck", "Pricing deck.pdf", PDF + b"own")
    swapped = _edit(home, kept, [{"preview": own}])
    assert [(item["kind"], item.get("title")) for item in swapped["content"]["media"]] == [("document", "Pricing deck")]
    # Its words can still be changed afterwards.
    assert _edit(home, swapped, None, "Newer words.")["revision"] == 4
    photo = _asset(home, "photo", "photo.png", PNG + b"photo")
    assert [item["kind"] for item in _edit(home, swapped | {"revision": 4}, [{"preview": photo}])["content"]["media"]] == ["image"]


def test_an_upload_becomes_an_asset_a_post_can_carry(home):
    added = publication_media.add_upload(home, "demo", _upload(home, "Team photo (1).png", PNG + b"team"))
    assert added == {"campaign": "demo", "name": "team-photo-1", "version": 1, "file": "Team photo (1).png",
                     "title": "Team photo (1)", "kind": "image", "size": len(PNG) + 4}
    saved = _save(home, "x", [])
    ref = {key: added[key] for key in ("name", "version", "file")}
    assert _edit(home, saved, [{"preview": ref}])["content"]["media"][0]["preview"] == ref

    # Another file of the same name is another asset, never a new version of the first one.
    again = publication_media.add_upload(home, "demo", _upload(home, "Team photo (1).png", PNG + b"other", "onboarding"))
    assert (again["name"], again["version"]) == ("team-photo-1-2", 1)
    assert publication_media.add_upload(home, "demo", _upload(home, "影片.mp4", MP4))["kind"] == "video"


@pytest.mark.parametrize(("name", "content"), [("notes.txt", b"words"), ("fake.png", b"<html>"), ("fake.mp4", b"not a film at all"),
                                               ("drawing.svg", b"<svg/>")])
def test_an_upload_that_no_post_can_carry_is_refused(home, name, content):
    with pytest.raises(publications.PublicationError, match="can’t go in a post") as refused:
        publication_media.add_upload(home, "demo", _upload(home, name, content))
    assert refused.value.status == 422
    assert previews.list_previews(home / "oma", "demo") == []


def test_a_form_that_takes_links_gets_a_lasting_one(home, tmp_path, monkeypatch):
    photo = _asset(home, "logo", "Our logo.png", PNG)
    with pytest.raises(publications.PublicationError, match="public web address") as refused:
        publication_media.public_link(home, "demo", **photo)
    assert refused.value.status == 409
    monkeypatch.setattr(public_files, "public_base", lambda: "https://oma.example.test")
    monkeypatch.setattr(public_files, "static_root", lambda: tmp_path)
    url = publication_media.public_link(home, "demo", **photo)["url"]
    assert url.startswith("https://oma.example.test/static/") and url.endswith("/Our-logo.png")
    assert (tmp_path / url.split("/static/")[1]).read_bytes() == PNG
    with pytest.raises(publications.PublicationError, match="picture"):
        publication_media.public_link(home, "demo", **_asset(home, "film", "film.mp4", MP4))


def test_the_console_adds_a_file_and_saves_it_into_the_post(home, tmp_path, monkeypatch):
    monkeypatch.setattr(public_files, "public_base", lambda: "https://oma.example.test")
    monkeypatch.setattr(public_files, "static_root", lambda: tmp_path)
    saved, key = _save(home, "x", []), "a" * 64

    def post(path: str, body: dict) -> dict:
        request = Request(f"http://127.0.0.1:{http.server_address[1]}/workspace/campaigns/{path}", json.dumps(body).encode(),
                          {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}, method="POST")
        with urlopen(request, timeout=5) as response:
            return json.load(response)

    with WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", key) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            added = post("demo/files", {"upload": _upload(home, "photo.png", PNG)})
            ref = {name: added[name] for name in ("name", "version", "file")}
            edited = post(f"demo/publications/{saved['id']}/edit",
                          {"revision": 1, "approver": "owner", "text": "What we changed.", "media": [{"preview": ref}]})
            assert edited["content"]["media"][0]["preview"] == ref
            assert post("demo/files/link", ref)["url"].startswith("https://oma.example.test/static/")
            for path, body, status in (("demo/files", {"upload": "0" * 16}, "422"), ("demo/files", {}, "422"),
                                       ("nobody/files", {"upload": "0" * 16}, "404"), ("demo/files/link", {"name": "photo"}, "422")):
                with pytest.raises(HTTPError, match=status):
                    post(path, body)
        finally:
            http.shutdown()
