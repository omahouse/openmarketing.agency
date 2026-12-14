"""Public files: on a public HTTPS Console, copied world-readable under a fresh random ID and removable; without
one, hosted by Composio for about an hour."""

import json
import os
import stat

import httpx2
import pytest

from hermes_cli.oma_workspace import composio_files, public_files

SIGNED = "https://temp.example.r2.cloudflarestorage.com/f?X-Amz-Date=20261214T074624Z&X-Amz-Expires=3600"


@pytest.fixture
def static_dir(tmp_path, monkeypatch):
    root = tmp_path / "static"
    root.mkdir()
    monkeypatch.setenv("OMA_STATIC_DIR", str(root))
    monkeypatch.setenv("OMA_CONSOLE_URL", "https://oma.example.com")
    return root


def test_publish_prints_public_urls_for_world_readable_copies(static_dir, tmp_path, capsys):
    site = tmp_path / "launch"
    (site / "img").mkdir(parents=True)
    (site / "img" / "hero shot.png").write_bytes(b"png")
    (site / ".draft").write_text("skip")
    old = os.umask(0o077)  # The Agent runs with a private umask; the Console reads as another user.
    try:
        assert public_files.main(["publish", str(site)]) == 0
    finally:
        os.umask(old)
    output = json.loads(capsys.readouterr().out)
    assert output["host"] == "console"
    assert output["url"] == f"https://oma.example.com/static/{output['id']}/img/hero%20shot.png"
    assert output["urls"] == [output["url"]]
    published = static_dir / output["id"]
    assert (published / "img" / "hero shot.png").read_bytes() == b"png"
    assert not (published / ".draft").exists()
    assert stat.S_IMODE((published / "img" / "hero shot.png").stat().st_mode) == 0o644
    assert {stat.S_IMODE(path.stat().st_mode) for path in (published, published / "img")} == {0o755}
    assert sorted(os.listdir(static_dir)) == [output["id"]]


def test_each_publish_gets_its_own_id_and_delete_takes_it_offline(static_dir, tmp_path):
    image = tmp_path / "card.png"
    image.write_bytes(b"one")
    first = public_files.publish(image)
    second = public_files.publish(image)
    assert first["id"] != second["id"]
    public_files.delete(first["id"])
    assert sorted(os.listdir(static_dir)) == [second["id"]]
    with pytest.raises(public_files.PublicFileError):
        public_files.delete("../static")


def _sandbox(uploads):
    """A Composio sandbox that stores each file and answers with its short link."""
    def run(_home, batch):
        uploads.append(batch)
        key = f"session_scope/p1/files/{len(uploads)}"
        return ["OMA_OK"] * (len(batch) - 1) + [
            f'OMA_UPLOAD {{"s3key": "{key}", "s3_url": "https://backend.composio.dev/api/v3/sl/{len(uploads)}", '
            '"error": ""}']
    return run


def _redirects(request):
    assert request.method == "HEAD" and request.url.host == "backend.composio.dev"
    return httpx2.Response(302, headers={"location": SIGNED})


@pytest.mark.parametrize("console", ["http://localhost:3000", "https://oma.example.com"])
def test_without_a_public_console_composio_hosts_each_file_for_an_hour(static_dir, tmp_path, monkeypatch, console):
    monkeypatch.setenv("OMA_CONSOLE_URL", console)
    if console.startswith("https://"):
        monkeypatch.delenv("OMA_STATIC_DIR")  # A public Console without a public files directory can't serve them.
    site = tmp_path / "post"
    (site / "slides").mkdir(parents=True)
    (site / "slides" / "hero shot.png").write_bytes(b"png bytes")
    (site / "cover.jpg").write_bytes(b"jpeg bytes")
    uploads = []
    result = public_files.put_online(site, tmp_path, run=_sandbox(uploads), transport=httpx2.MockTransport(_redirects))
    assert result["host"] == "composio" and "id" not in result
    assert result["urls"] == [SIGNED, SIGNED] and result["url"] == SIGNED
    assert result["expires_at"] == "2026-12-14T08:46:24Z"
    assert "about an hour" in result["note"] and "Don't put it in an email" in result["note"]
    assert [(item["path"], item["file"]) for item in result["files"]] == [
        ("cover.jpg", {"name": "cover.jpg", "mimetype": "image/jpeg", "s3key": "session_scope/p1/files/1"}),
        ("slides/hero shot.png", {"name": "hero-shot.png", "mimetype": "image/png", "s3key": "session_scope/p1/files/2"}),
    ]
    # Each file goes to its own sandbox path, named without characters a shell or URL would mangle.
    assert "/slides/hero-shot.png'" in uploads[1][-1] and "upload_local_file" in uploads[1][-1]
    assert os.listdir(static_dir) == []


def test_a_composio_link_that_does_not_resolve_falls_back_to_the_short_link(static_dir, tmp_path, monkeypatch):
    monkeypatch.setenv("OMA_CONSOLE_URL", "http://localhost:3000")
    image = tmp_path / "card.png"
    image.write_bytes(b"png")
    result = public_files.put_online(image, tmp_path, run=_sandbox([]),
                                     transport=httpx2.MockTransport(lambda _request: httpx2.Response(500)))
    assert result["url"] == "https://backend.composio.dev/api/v3/sl/1" and result["expires_at"] is None


def test_composio_publishes_stay_small(static_dir, tmp_path, monkeypatch):
    monkeypatch.setenv("OMA_CONSOLE_URL", "http://localhost:3000")
    folder = tmp_path / "many"
    folder.mkdir()
    for index in range(public_files.COMPOSIO_MAX_FILES + 1):
        (folder / f"{index}.png").write_bytes(b"png")
    with pytest.raises(public_files.PublicFileError, match="at most 20 files"):
        public_files.put_online(folder, tmp_path, run=_sandbox([]))


def test_refuses_symlinks_and_explains_when_nothing_can_host_the_file(static_dir, tmp_path, monkeypatch, capsys):
    secret = tmp_path / "secret.txt"
    secret.write_text("private")
    link = tmp_path / "link.txt"
    link.symlink_to(secret)
    assert public_files.main(["publish", str(link)]) == 2
    assert os.listdir(static_dir) == []
    # No public Console and no Composio connection: nothing can host it, and the error says what to set up.
    monkeypatch.setenv("OMA_CONSOLE_URL", "http://localhost:3000")
    assert public_files.main(["publish", str(secret)]) == 2
    error = capsys.readouterr().err
    assert "no public HTTPS address and Composio isn't connected" in error


def test_composio_reports_an_incomplete_or_refused_upload(tmp_path):
    with pytest.raises(composio_files.ComposioFileError, match="card.png arrived incomplete"):
        composio_files.upload(tmp_path, "/mnt/files/x/card.png", b"png", "image/png", label="card.png",
                              run=lambda _home, batch: ["OMA_MISMATCH"])
    with pytest.raises(composio_files.ComposioFileError, match="didn't store card.png: quota"):
        composio_files.upload(tmp_path, "/mnt/files/x/card.png", b"png", "image/png", label="card.png",
                              run=lambda _home, batch: ['OMA_UPLOAD {"s3key": null, "error": "quota"}'])
    assert composio_files.expires_at(SIGNED) == "2026-12-14T08:46:24Z"
    assert composio_files.expires_at("https://example.com/f.png") is None
