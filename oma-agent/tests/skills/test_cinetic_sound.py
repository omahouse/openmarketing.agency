"""The cinetic kit's sfx.mjs: the credits always name the audio that is really in the film."""

import http.server
import json
import shutil
import subprocess
import threading
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "oma-bundle/skills/video/cinetic/kit/scripts"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


@pytest.fixture
def film(tmp_path):
    """A film project whose kit fetches from a server on this machine; returns ``run``, its folder and the requests."""
    web, kit, project = tmp_path / "web", tmp_path / "kit", tmp_path / "film"
    for folder in (web, kit, project / "src"):
        folder.mkdir(parents=True)
    requests: list[str] = []

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args):
            super().__init__(*args, directory=str(web))

        def log_message(self, *args):
            requests.append(self.path)

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    for name in ("calm", "bright"):
        (web / f"{name}.mp3").write_bytes(name.encode() * 200)
    shutil.copy(SCRIPTS / "sfx.mjs", kit)
    (kit / "music-shortlist.json").write_text(json.dumps({"licences": {}, "tracks": [
        {"id": f"track-{name}", "title": f"{name.title()} Song", "artist": f"{name.title()} Artist", "licence": "cc0",
         "page_url": f"https://example.com/{name}", "file_url": f"{base}/{name}.mp3"} for name in ("calm", "bright")]}))
    (kit / "sfx-catalogue.json").write_text(json.dumps({"sounds": [
        {"id": f"tap-{name}", "title": f"{name.title()} tap", "role": "tap", "licence": "cc0", "align": "onset",
         "page": f"https://example.com/{name}", "file_url": f"{base}/{name}.mp3"} for name in ("calm", "bright")]}))

    def run(*args, ok=True):
        done = subprocess.run([NODE, str(kit / "sfx.mjs"), *args], cwd=project, capture_output=True, text=True,
                              timeout=60, check=False)
        assert (done.returncode == 0) == ok, done.stderr
        return done.stdout

    yield run, project, requests, web
    server.shutdown()
    server.server_close()


def _bed(project: Path) -> tuple[bytes, dict]:
    music = project / "public/music"
    return (music / "bed.mp3").read_bytes()[:4], json.loads((music / "music.json").read_text())["bed"]


def test_a_new_track_under_a_used_name_replaces_the_audio_with_its_credit(film):
    run, project, requests, _ = film
    (project / "src/Film.tsx").write_text('<Music src="music/bed.mp3" />')
    run("music", "track-calm")
    run("music", "track-calm")
    assert requests == ["/calm.mp3"], "the same track is fetched once"

    run("music", "track-bright")
    audio, record = _bed(project)
    assert (audio, record["title"]) == (b"brig", "Bright Song")
    credits = run("credits")
    assert "Bright Song" in credits and "Calm Song" not in credits


def test_a_failed_fetch_keeps_the_old_track_and_its_credit(film):
    run, project, _, web = film
    run("music", "track-calm")
    (web / "bright.mp3").unlink()
    run("music", "track-bright", ok=False)
    audio, record = _bed(project)
    assert (audio, record["title"]) == (b"calm", "Calm Song")


def test_a_project_whose_record_already_names_the_wrong_track_is_repaired(film):
    run, project, _, _ = film
    run("music", "track-bright")
    # What the old script left behind: the first track's audio under the second track's record.
    index = project / "public/music/music.json"
    record = json.loads(index.read_text())
    record["bed"].pop("sha256", None)
    index.write_text(json.dumps(record))
    (project / "public/music/bed.mp3").write_bytes(b"calm" * 200)

    run("music", "track-bright")
    audio, record = _bed(project)
    assert (audio, record["title"]) == (b"brig", "Bright Song")


def test_each_sound_effect_keeps_its_own_file_and_credit(film):
    run, project, _, _ = film
    run("get", "tap-calm")
    run("get", "tap-bright", "tap-calm")
    folder = project / "public/sfx"
    index = json.loads((folder / "sfx.json").read_text())
    assert {key: ((project / "public" / item["src"]).read_bytes()[:4], item["title"]) for key, item in index.items()} == {
        "tap-calm": (b"calm", "Calm tap"), "tap-bright": (b"brig", "Bright tap")}
