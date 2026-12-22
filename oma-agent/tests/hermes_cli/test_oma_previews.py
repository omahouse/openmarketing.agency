"""Static previews: published once per version, listed newest first, and read back without leaving the folder."""

from base64 import b64decode
from hashlib import sha256
import json
import os
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import pytest

from hermes_cli.oma_workspace import previews, server


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setattr(previews, "get_default_hermes_root", lambda home=None: tmp_path)
    return tmp_path


def _site(tmp_path, html="<h1>Hi</h1>"):
    site = tmp_path / "site"
    (site / "css").mkdir(parents=True)
    (site / "index.html").write_text(html)
    (site / "css" / "main.css").write_text("h1{color:red}")
    (site / ".hidden").write_text("skip")
    return site


def test_each_publish_is_a_new_version_that_never_changes(home, tmp_path):
    site = _site(tmp_path)
    first = previews.publish("newsletter", "issue-template", site, title="Issue template")
    (site / "index.html").write_text("<h1>Second</h1>")
    second = previews.publish("newsletter", "issue-template", site)
    assert (first["version"], second["version"]) == (1, 2)
    assert {f["path"] for f in first["files"]} == {"index.html", "css/main.css"}, "hidden files are skipped"

    root = home / "oma"
    content, media = previews.read_preview_file(root, "newsletter", "issue-template", 1, "index.html")
    assert content == b"<h1>Hi</h1>" and media == "text/html; charset=utf-8"
    assert previews.read_preview_file(root, "newsletter", "issue-template", 2, "index.html")[0] == b"<h1>Second</h1>"
    assert previews.read_preview_file(root, "newsletter", "issue-template", 1, "css/main.css")[1].startswith("text/css")

    [listed] = previews.list_previews(root)
    assert listed["name"] == "issue-template" and [v["version"] for v in listed["versions"]] == [2, 1]
    assert listed["versions"][1]["title"] == "Issue template"


def test_a_single_file_publishes_as_its_own_entry(home, tmp_path):
    page = tmp_path / "report.html"
    page.write_text("<p>report</p>")
    meta = previews.publish("newsletter", "weekly-report", page)
    assert meta["entry"] == "report.html" and len(meta["files"]) == 1


def test_reads_stay_inside_the_published_version(home, tmp_path):
    previews.publish("newsletter", "issue-template", _site(tmp_path))
    root = home / "oma"
    (home / "secret.txt").write_text("no")
    version = root / "previews" / "newsletter" / "issue-template" / "v1"
    os.symlink(home / "secret.txt", version / "link.txt")
    for path in ("../../../../secret.txt", "link.txt", "preview.json", ".hidden", "css/../index.html", ""):
        with pytest.raises(previews.PreviewError):
            previews.read_preview_file(root, "newsletter", "issue-template", 1, path)
    with pytest.raises(previews.PreviewError):
        previews.read_preview_file(root, "../x", "issue-template", 1, "index.html")


def test_publishing_rejects_bad_names_and_a_missing_entry(home, tmp_path):
    site = _site(tmp_path)
    with pytest.raises(previews.PreviewError):
        previews.publish("Newsletter", "issue-template", site)
    with pytest.raises(previews.PreviewError):
        previews.publish("newsletter", "issue-template", site, entry="home.html")
    os.symlink(site, tmp_path / "linked")
    with pytest.raises(previews.PreviewError):
        previews.publish("newsletter", "issue-template", tmp_path / "linked")


def test_agents_publish_from_the_command_line(home, tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("OMA_CONSOLE_URL", "https://oma.example.test")
    capsys.readouterr()
    assert previews.main(["publish", "newsletter", "issue-template", str(_site(tmp_path)), "--title", "Issue"]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert printed["url"] == "https://oma.example.test/previews/newsletter/issue-template?version=1"
    assert printed["version"] == 1 and printed["files"] == 2
    assert previews.main(["publish", "newsletter", "issue-template", str(tmp_path / "missing")]) == 2


def test_version_detail_marks_text_files_editable(home, tmp_path):
    previews.publish("newsletter", "issue-template", _site(tmp_path))
    detail = previews.version_detail(home / "oma", "newsletter", "issue-template", 1)
    assert {f["path"]: f["editable"] for f in detail["files"]} == {"index.html": True, "css/main.css": True}


def test_delete_a_version_or_the_whole_asset(home, tmp_path):
    site = _site(tmp_path)
    for _ in range(3):
        previews.publish("newsletter", "issue-template", site)
    root = home / "oma"
    assert previews.delete(root, "newsletter", "issue-template", 2) == {"versions": [1, 3]}
    assert [v["version"] for v in previews.list_previews(root)[0]["versions"]] == [3, 1]
    with pytest.raises(previews.PreviewError):
        previews.delete(root, "newsletter", "issue-template", 2)
    assert previews.delete(root, "newsletter", "issue-template") == {"versions": []}
    assert previews.list_previews(root) == []
    assert os.listdir(root / "previews" / "newsletter") == [previews.HIGHEST], "no deleted files stay behind"


@pytest.mark.parametrize("deleted", [2, None], ids=["newest version", "whole asset"])
def test_a_deleted_version_number_is_never_used_again(home, tmp_path, deleted):
    site = _site(tmp_path)
    for _ in range(2):
        previews.publish("newsletter", "issue-template", site)
    root = home / "oma"
    previews.delete(root, "newsletter", "issue-template", deleted)
    (site / "index.html").write_text("<h1>Another picture</h1>")
    assert previews.publish("newsletter", "issue-template", site)["version"] == 3
    with pytest.raises(previews.PreviewError):
        previews.read_preview_file(root, "newsletter", "issue-template", 2, "index.html")


def test_deleting_the_last_versions_one_by_one_keeps_the_highest_number(home, tmp_path):
    site = _site(tmp_path)
    for _ in range(3):
        previews.publish("newsletter", "issue-template", site)
    for version in (3, 1, 2):
        previews.delete(home / "oma", "newsletter", "issue-template", version)
    assert previews.list_previews(home / "oma") == []
    assert previews.publish("newsletter", "issue-template", site)["version"] == 4


def test_a_large_file_is_read_in_parts_that_make_up_the_file(home, tmp_path, monkeypatch):
    monkeypatch.setattr(previews, "PART_SIZE", 4)
    video = tmp_path / "film.mp4"
    video.write_bytes(b"0123456789")
    previews.publish("social", "film", video)
    root = home / "oma"

    parts = [previews.read_preview_part(root, "social", "film", 1, "film.mp4", offset, 100) for offset in (0, 4, 8, 12)]
    assert [content for content, _, _ in parts] == [b"0123", b"4567", b"89", b""]
    assert {(media, size) for _, media, size in parts} == {("video/mp4", 10)}
    assert previews.read_preview_part(root, "social", "film", 1, "film.mp4", 2, 3)[0] == b"234"
    assert previews.preview_file_digest(root, "social", "film", 1, "film.mp4") == (sha256(b"0123456789").hexdigest(), "video/mp4")
    for path in ("../film.mp4", "preview.json", "other.mp4"):
        with pytest.raises(previews.PreviewError):
            previews.read_preview_part(root, "social", "film", 1, path)


def test_a_video_far_over_the_old_limit_publishes_and_one_over_100_mb_names_the_limit(home, tmp_path):
    video = tmp_path / "film.mp4"
    with open(video, "wb") as handle:
        handle.truncate(100 * 1024 * 1024)
    assert previews.publish("social", "film", video)["version"] == 1
    assert previews.read_preview_part(home / "oma", "social", "film", 1, "film.mp4", 100 * 1024 * 1024 - 1)[0] == b"\0"
    with open(video, "ab") as handle:
        handle.write(b"x")
    with pytest.raises(previews.PreviewError, match="film.mp4 is larger than 100 MB"):
        previews.publish("social", "film", video)


def test_the_console_asks_for_a_file_part_by_part(home, tmp_path, monkeypatch):
    monkeypatch.setattr(previews, "PART_SIZE", 4)
    video = tmp_path / "film one.mp4"
    video.write_bytes(b"0123456789")
    previews.publish("social", "film", video)
    key = "a" * 64

    def get(query):
        url = f"http://127.0.0.1:{http.server_address[1]}/workspace/previews/social/film/1/files/film%20one.mp4{query}"
        with urlopen(Request(url, headers={"Authorization": f"Bearer {key}"}), timeout=5) as response:
            answer = json.load(response)
        assert (answer["mediaType"], answer["size"]) == ("video/mp4", 10)
        return b64decode(answer["content"])

    with server.WorkspaceHTTPServer(("127.0.0.1", 0), home / "oma", key) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        try:
            assert [get(f"?offset={offset}&length=4") for offset in (0, 4, 8)] == [b"0123", b"4567", b"89"]
            assert get("") == b"0123", "without a range it is the first part"
            with pytest.raises(HTTPError, match="404"):
                get("?offset=-1&length=4")
        finally:
            http.shutdown()
