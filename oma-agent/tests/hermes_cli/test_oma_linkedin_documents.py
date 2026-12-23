"""A LinkedIn carousel is a PDF document: saved with one picture per page for the owner, sent as the PDF."""

from datetime import UTC, datetime
from pathlib import Path
import re

import pytest

from hermes_cli.config import atomic_config_write
from hermes_cli.kanban_db_connect import connect_closing
from hermes_cli.kanban_db_dispatch import dispatch_once
from hermes_cli.oma_campaigns import media as publication_media
from hermes_cli.oma_campaigns import platform_rules, publication_tasks, publications
from hermes_cli.oma_campaigns.schema import validate_record
from hermes_cli.oma_campaigns.source import read_mapping
from tests import oma_campaign_fixtures

bundle = oma_campaign_fixtures.bundle

AUTHOR = "demo__worker"
PUBLISHER = "demo__publisher"
SKILL = Path(__file__).resolve().parents[2] / "oma-bundle/skills/oma/oma-campaigns"
ACCOUNT = {"id": "urn:li:organization:5518210", "name": "Crumb"}
TITLE = "5 pricing mistakes from our first year"


def _pdf(pages: int) -> bytes:
    objects = b"".join(b"%d 0 obj << /Type /Page /Parent 1 0 R >> endobj\n" % (n + 2) for n in range(pages))
    return b"%PDF-1.7\n1 0 obj << /Type /Pages /Count " + str(pages).encode() + b" >> endobj\n" + objects + b"%%EOF\n"


def _document(name: str = "pricing-carousel", **extra) -> dict:
    return {"asset_id": f"{name}-pdf", "kind": "document", "title": TITLE, "alt_text": "Eight pages on pricing.",
            "preview": {"name": name, "version": 1, "file": "carousel.pdf"}, **extra}


def _page(number: int, name: str = "pricing-carousel", **extra) -> dict:
    return {"asset_id": f"{name}-p{number}", "kind": "image", "role": "page", "alt_text": f"Page {number}",
            "preview": {"name": name, "version": 1, "file": f"{number:02d}.jpg"}, **extra}


def _post(platform: str = "linkedin", media: list | None = None, kind: str = "post") -> dict:
    draft = {"kind": kind, "platform": platform, "content": {"text": "What we changed (and why).", "media": media or []},
             "scheduled_at": publications._now()}
    if kind == "reply":
        draft["target"] = {"id": "urn:li:share:7001"}
    return draft


@pytest.fixture
def clock(monkeypatch):
    monkeypatch.setattr(publications, "_now", lambda: datetime(2035, 1, 1, tzinfo=UTC).isoformat())


def _campaign(bundle) -> Path:
    home, source, cli = bundle
    path = source / "campaigns/demo/config.yaml"
    atomic_config_write(path, {**read_mapping(path), "model": "provider/test-model", "mode": "approve"})
    assert cli(["install", "demo"]) == 0
    assert cli(["lifecycle", "demo", "resumed"]) == 0
    return home


def _carousel(home: Path, name: str = "pricing-carousel", pages: int = 2, *, last: bytes | None = None,
              pdf: bytes | None = None) -> None:
    """Publish a carousel preview: the PDF and one picture per page."""
    from hermes_cli.oma_workspace import previews

    folder = home / f"{name}-out"
    folder.mkdir()
    (folder / "carousel.pdf").write_bytes(pdf or _pdf(pages) + name.encode())
    for number in range(1, pages + 1):
        picture = last if last is not None and number == pages else f"\xff\xd8\xff {name} page {number}".encode()
        (folder / f"{number:02d}.jpg").write_bytes(picture)
    previews.publish("demo", name, folder, title="Carousel", entry="carousel.pdf", home=home)


def _save(home: Path, draft: dict) -> dict:
    return publications.save_publication(home, "demo", AUTHOR, {**draft, "account": ACCOUNT})


def test_a_linkedin_carousel_saves_as_its_pdf_and_one_picture_per_page(bundle, clock):
    home = _campaign(bundle)
    _carousel(home)
    saved = _save(home, _post(media=[_document(), _page(1), _page(2)]))
    assert saved["status"] == "pending_approval"
    document, *pages = saved["content"]["media"]
    assert document["title"] == TITLE and document["preview"]["file"] == "carousel.pdf"
    assert [(page["role"], page["preview"]["file"]) for page in pages] == [("page", "01.jpg"), ("page", "02.jpg")]
    # A collector checks the post's format with LinkedIn: one document, not a document and two pictures.
    [record] = publications.metric_records(publications._campaign(home, "demo")[0])
    assert record["media"] == {"image": 0, "video": 0, "document": 1}


def test_a_carousel_may_have_up_to_300_pages_beside_its_20_other_media_items():
    def draft(media):
        return {"kind": "post", "content": {"text": "Hi", "media": media}}

    validate_record("publication", draft([_document()] + [_page(n) for n in range(1, 301)]), "Draft")
    pictures = [{"asset_id": f"p{n}", "kind": "image", "url": f"https://cdn.example/{n}.jpg"} for n in range(21)]
    with pytest.raises(ValueError, match="maxContains"):
        validate_record("publication", draft(pictures), "Draft")
    with pytest.raises(ValueError, match=r"media\.0\.title"):
        validate_record("publication", draft([{**_document(), "title": " "}, _page(1)]), "Draft")


@pytest.mark.parametrize("draft, problem", [
    (_post(media=[{key: value for key, value in _document().items() if key != "title"}, _page(1)]),
     "Give the LinkedIn document a `title`"),
    (_post(media=[_document()]), "Add one picture per page of the document"),
    (_post(media=[_document(), _page(1), {"asset_id": "hero", "kind": "image", "url": "https://cdn.example/a.jpg"}]),
     "A LinkedIn document post carries one document (`kind: document`) and its page pictures"),
    (_post(media=[_document(), _document("other"), _page(1)]), "exactly one `kind: document` item"),
    (_post(media=[_page(1), _page(2)]), "exactly one `kind: document` item"),
    (_post(media=[_document(), {**_page(1), "kind": "video"}]), "give it `kind: image`"),
    (_post(media=[_document(), {key: value for key, value in _page(1).items() if key != "preview"}
                  | {"url": "https://cdn.example/1.jpg"}]), "give it `preview`"),
    (_post(media=[{"asset_id": "hero", "kind": "image", "url": "https://cdn.example/a.jpg", "title": "Hero"}]),
     "Only a document has a `title`"),
    (_post(media=[_document()] + [_page(n) for n in range(1, 302)]), "at most 300 pages; this has 301"),
    (_post(kind="reply", media=[_document(), _page(1)]), "save them in a post"),
    (_post("instagram", media=[_document(), _page(1)]), "not document"),
    (_post("instagram", media=[_document(), _page(1)]), "Instagram doesn't show a document page by page"),
    (_post("telegram", media=[_document(), _page(1)]), "Telegram doesn't show a document page by page"),
    (_post("x", media=[_document(), _page(1)]), "X posts take an image or a video, not document"),
])
def test_carousels_a_platform_would_refuse_are_named_before_review(draft, problem):
    errors, _ = platform_rules.check(draft)
    assert any(problem in error for error in errors), errors


def test_a_carousel_and_a_chat_channel_file_pass():
    assert platform_rules.check(_post(media=[_document(), _page(1), _page(2)])) == ([], [])
    assert platform_rules.check(_post(media=[_document()] + [_page(n) for n in range(1, 301)])) == ([], [])
    # Chat channels take a PDF as a plain file, with no pages and no title rule.
    assert platform_rules.check(_post("telegram", media=[_document()])) == ([], [])


def test_a_document_must_be_a_pdf_of_at_most_300_pages(bundle, clock):
    home = _campaign(bundle)
    _carousel(home)
    with pytest.raises(publications.PublicationError, match="is image/jpeg, not a PDF document") as refused:
        _save(home, _post(media=[{**_document(), "preview": _page(1)["preview"]}, _page(2)]))
    assert refused.value.status == 422
    _carousel(home, "fake-carousel", 1, pdf=b"\xff\xd8\xff not a pdf")
    with pytest.raises(publications.PublicationError, match="isn't a PDF file"):
        _save(home, _post(media=[_document("fake-carousel"), _page(1, "fake-carousel")]))
    _carousel(home, "long-carousel", 1, pdf=_pdf(301))
    with pytest.raises(publications.PublicationError, match="has 301 pages; a LinkedIn document has at most 300"):
        _save(home, _post(media=[_document("long-carousel"), _page(1, "long-carousel")]))
    # A PDF whose pages are compressed can't be counted, so it isn't refused for it.
    assert publication_media.pdf_pages(b"%PDF-1.7\n1 0 obj << /Type /ObjStm >> stream ... endstream") is None


def test_carousels_may_share_a_last_page_but_never_a_pdf(bundle, clock):
    home = _campaign(bundle)
    follow = b"\xff\xd8\xff follow us"
    _carousel(home, "first-carousel", last=follow)
    _carousel(home, "second-carousel", last=follow)
    first = _save(home, _post(media=[_document("first-carousel"), _page(1, "first-carousel"),
                                     _page(2, "first-carousel")]))
    assert _save(home, _post(media=[_document("second-carousel"), _page(1, "second-carousel"),
                                    _page(2, "second-carousel")]))
    reused = {**_document("first-carousel"), "asset_id": "again"}
    with pytest.raises(publications.PublicationError, match=f"already used by publication {first['id']}"):
        _save(home, _post(media=[reused, _page(1, "second-carousel")]))


def _approved(home: Path, draft: dict) -> dict:
    saved = _save(home, draft)
    return publications.approve_publication(home, "demo", saved["id"], 1, "operator",
                                            schedule_version=saved["schedule_version"])


def test_the_publisher_gets_the_pdf_and_only_asks_for_the_pages_to_fall_back(bundle, clock, monkeypatch, tmp_path):
    static = tmp_path / "static"
    static.mkdir()
    monkeypatch.setenv("OMA_STATIC_DIR", str(static))
    monkeypatch.setenv("OMA_CONSOLE_URL", "https://oma.example.com")
    home = _campaign(bundle)
    _carousel(home)
    post = _approved(home, _post(media=[_document(), _page(1), _page(2)]))
    hosted = []

    def run_cells(_home, batch):
        name = re.search(r"upload_local_file\('([^']*)'\)", batch[-1]).group(1).rsplit("/", 1)[-1]
        hosted.append(name)
        return ["OMA_OK"] * (len(batch) - 1) + [f'OMA_UPLOAD {{"s3key": "files/{name}", "s3_url": null, "error": ""}}']

    # The PDF goes out from the Console's public files; the page pictures stay out of it.
    [document] = publication_media.upload(home, "demo", PUBLISHER, post["id"], 1, run_cells=run_cells)
    assert hosted == [] and document.keys() == {"asset_id", "kind", "title", "url"}
    assert document["title"] == TITLE
    assert re.fullmatch(r"https://oma\.example\.com/static/[a-f0-9]{32}/carousel\.pdf", document["url"])
    # A tool that takes only a file reference gets one too, and the link stays the Console's.
    [with_file] = publication_media.upload(home, "demo", PUBLISHER, post["id"], 1, files=True, run_cells=run_cells)
    assert with_file == {**document, "file": {"name": "carousel.pdf", "mimetype": "application/pdf",
                                              "s3key": "files/pricing-carousel-pdf-carousel.pdf"}}
    # When LinkedIn refuses the PDF, the pages come in page order as files for a picture post.
    pages = publication_media.upload(home, "demo", PUBLISHER, post["id"], 1, files=True, pages=True,
                                     run_cells=run_cells)
    assert [(page["asset_id"], page["role"], page["file"]["s3key"]) for page in pages] == [
        ("pricing-carousel-p1", "page", "files/pricing-carousel-p1-01.jpg"),
        ("pricing-carousel-p2", "page", "files/pricing-carousel-p2-02.jpg")]
    assert all(page["url"].startswith("https://oma.example.com/static/") for page in pages)
    # Without Composio, the Console's link is still there for tools that take one.
    with pytest.raises(publications.PublicationError, match="Pass the media's url where the tool takes a link") as no:
        publication_media.upload(home, "demo", PUBLISHER, post["id"], 1, files=True)
    assert no.value.status == 409


def _running_claim(home: Path, publication: dict) -> str:
    with connect_closing(board="campaign-demo") as conn:
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda *_, **__: None)
    return publications.claim_publication(home, "demo", PUBLISHER, publication["id"], 1)["claim_token"]


def test_a_fallback_post_tells_the_owner_how_it_went_out(bundle, clock):
    home = _campaign(bundle)
    _carousel(home)
    post = _approved(home, _post(media=[_document(), _page(1), _page(2)]))
    token = _running_claim(home, post)
    with pytest.raises(publications.PublicationError, match="provider receipt"):
        publications.finish_publication(home, "demo", PUBLISHER, post["id"], 1, token,
                                        {"note": "The pages went out as pictures."})
    note = "LinkedIn refused the PDF, so the 2 pages went out as a picture post."
    done = publications.finish_publication(home, "demo", PUBLISHER, post["id"], 1, token, {
        "provider_id": "urn:li:share:7002", "url": "https://www.linkedin.com/feed/update/urn:li:share:7002/",
        "note": note})
    assert done["status"] == "published" and done["result"]["note"] == note


def test_the_publisher_is_told_the_document_route_and_its_fallback():
    linkedin = (SKILL / "channels/linkedin.md").read_text(encoding="utf-8")
    for step in ("LINKEDIN_UPLOAD_DOCUMENT", "LINKEDIN_INITIALIZE_DOCUMENT_UPLOAD", "LINKEDIN_GET_DOCUMENT",
                 "https://api.linkedin.com/rest/posts", "x-restli-id", "--pages --files", "Never post the text alone"):
        assert step in linkedin, step
    x = (SKILL / "channels/x.md").read_text(encoding="utf-8")
    assert "--files" in x and "TWITTER_UPLOAD_MEDIA" in x
    guide = (SKILL / "references/social-publishing.md").read_text(encoding="utf-8")
    assert '"role": "page"' in guide and "--files" in guide
    assert "`note`" in publication_tasks._task_body("pub-example", 3)


POST = "We cut our build from 9 minutes to 2. The cache was the easy part."
COMMENT = "The full write-up: https://crumb.example/build?utm_content={publication_id}"


def _commented(text: str = f"{POST}\n---\n{COMMENT}", **extra) -> dict:
    return {**_post(), "content": {"text": text, "media": []}, **extra}


def test_a_linkedin_post_and_its_first_comment_are_each_checked_against_their_own_limit():
    assert platform_rules.check(_commented("p" * 3000 + "\n---\n" + "c" * 1250)) == ([], [])
    for text, problem in ((f"{'p' * 3001}\n---\n{COMMENT}", "3,001"),
                          (f"{POST}\n---\n{'c' * 1251}", "comments are at most 1,250 characters; the first comment has 1,251"),
                          (f"{POST}\n---\nOne\n---\nTwo", "takes one first comment"),
                          (f"{POST}\n---\n", "first comment after the `---` line is empty")):
        errors, _ = platform_rules.check(_commented(text))
        assert any(problem in error for error in errors), (problem, errors)
    # A reply has no first comment of its own, and neither has a post elsewhere.
    assert platform_rules.first_comment(_commented(kind="reply")) is None
    assert platform_rules.first_comment(_commented(platform="facebook")) is None


def test_the_publisher_gets_the_first_comment_apart_and_its_receipt_says_what_became_of_it(bundle, clock):
    home = _campaign(bundle)
    post = _approved(home, _commented())
    # The owner approves the post and its comment together.
    assert post["content"]["text"].startswith(f"{POST}\n---\nThe full write-up:")
    with connect_closing(board="campaign-demo") as conn:
        dispatch_once(conn, board="campaign-demo", spawn_fn=lambda *_, **__: None)
    claim = publications.claim_publication(home, "demo", PUBLISHER, post["id"], 1)
    assert claim["content"]["text"] == POST
    assert claim["first_comment"] == COMMENT.replace("{publication_id}", post["id"])

    def finish(**result):
        return publications.finish_publication(home, "demo", PUBLISHER, post["id"], 1, claim["claim_token"],
                                               {"provider_id": "urn:li:share:7002", **result})

    with pytest.raises(publications.PublicationError, match="has an approved first comment"):
        finish()
    with pytest.raises(publications.PublicationError, match="has an approved first comment"):
        finish(first_comment_id="c1", first_comment_error="LinkedIn refused it.")
    done = finish(first_comment_id="urn:li:comment:(urn:li:share:7002,1)")
    assert done["status"] == "published" and "note" not in done["result"]
    assert finish(first_comment_id="urn:li:comment:(urn:li:share:7002,1)")["status"] == "published"


def test_a_refused_first_comment_leaves_the_post_published_and_asks_the_owner_to_add_it(bundle, clock):
    home = _campaign(bundle)
    post = _approved(home, _commented())
    token = _running_claim(home, post)
    done = publications.finish_publication(home, "demo", PUBLISHER, post["id"], 1, token, {
        "provider_id": "urn:li:share:7002", "first_comment_error": "LinkedIn answered 403 to the comment."})
    assert done["status"] == "published"
    assert done["result"]["note"] == ("The post is live, but LinkedIn did not take its first comment. Copy that comment "
                                      "from here and add it yourself.")
    assert "first_comment_error" not in done["result"]
    # The comment stays with the post, so the owner can copy it.
    assert COMMENT.split("?")[0] in done["content"]["text"]


def test_a_post_without_a_first_comment_records_none(bundle, clock):
    home = _campaign(bundle)
    post = _approved(home, _post())
    token = _running_claim(home, post)
    with pytest.raises(publications.PublicationError, match="has no first comment"):
        publications.finish_publication(home, "demo", PUBLISHER, post["id"], 1, token,
                                        {"provider_id": "urn:li:share:7002", "first_comment_id": "c1"})
