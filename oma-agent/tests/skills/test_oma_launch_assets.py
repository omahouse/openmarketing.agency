"""Behaviour contracts of the Product Hunt launch asset and program functions.

The asset gates measure real files: ffmpeg makes the pictures and videos here, and OMA's own Chromium renders
cards when it is installed. The launch programs (plan, ready, desk, recap) run on made-up launches.
"""

import json
import os
import re
import runpy
import shutil
import subprocess
import sys
import threading
from contextlib import contextmanager
from datetime import date, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

FUNCTIONS = Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions"
ASSETS = ("product-capture", "ph-gallery", "social-visual", "short-video", "launch-film")
TOOL = FUNCTIONS / "ph-gallery" / "scripts" / "launch_assets.py"
FFMPEG = shutil.which("ffmpeg")
needs_ffmpeg = pytest.mark.skipif(FFMPEG is None, reason="ffmpeg is not installed")


def _chromium():
    if os.environ.get("CHROME_PATH"):  # set in agent terminals; the test env may not resolve pm's Chromium
        return os.environ["CHROME_PATH"]
    try:
        from hermes_cli.browser_runtime import chromium_executable
        return chromium_executable(allow_override=False)
    except Exception:
        return None


def _run(*args, env=None, cwd=None):
    return subprocess.run([sys.executable, "-I", *map(str, args)], capture_output=True, text=True, timeout=300,
                          env=env, cwd=cwd, check=False)


def _ffmpeg(*args):
    subprocess.run([FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=120)


def _png(path, w, h, source="testsrc2"):
    _ffmpeg("-f", "lavfi", "-i", f"{source}=size={w}x{h}", "-frames:v", "1", str(path))


def _check(spec_path, outdir, *extra):
    run = _run(TOOL, "check", spec_path, outdir, "--json", *extra)
    verdict = json.loads(run.stdout)
    assert run.returncode == (0 if verdict["pass"] else 1)
    return verdict


def _captures(tmp_path, checked=True):
    cap = tmp_path / "captures"
    cap.mkdir()
    _png(cap / "s1.png", 2560, 1600)
    _png(cap / "s2.png", 2560, 1600, source="mandelbrot")
    manifest = {"site": "https://tidewell.example", "shots": [
        {"id": sid, "url": f"https://app.tidewell.example/{sid}", "file": f"{sid}.png", "kind": "screen",
         "source": "camofox", "pii_checked": checked} for sid in ("s1", "s2")]}
    (cap / "manifest.json").write_text(json.dumps(manifest))
    return cap


def _spec(tmp_path, name, **fields):
    spec = {"version": 1, "contract": 7, "status": "ok", "captures": "captures/manifest.json", "uses": ["m1"],
            "claims": [{"n": 1, "text": "Each decision becomes a Linear issue", "ids": ["m1"]}], **fields}
    path = tmp_path / f"{name}.json"
    path.write_text(json.dumps(spec))
    return path


STORY = {"before": "Someone says it out loud, and nobody writes it down", "case": "Ship the export button on Friday, for Maya",
         "after": "Friday, and the button is live",
         "lines": ["Maya, can you take it?", "Tidewell hears the decision", "Files it where the work is", "Tells everyone who was there",
                   "And on Friday, it ships", "For teams with too many meetings", "Free for teams of ten"]}
DIRECTION = {"form": "run", "why": "It takes one sentence and gets the job done; a thread would hide the board",
             "idea": "One sentence said in a meeting becomes the shipped button", "carried_by": "the sentence", "story": STORY,
             "look": {"grounds": ["#0F3A2D", "#DCE8D0", "#F2B8A0"], "accent": "#3B5BDB", "from": "https://tidewell.example"}}


@pytest.mark.parametrize("function", ASSETS)
def test_chromium_gets_a_temp_root_short_enough_for_its_socket(function, tmp_path, monkeypatch):
    # Chromium's singleton socket lives under TMPDIR; a campaign role's TMPDIR is deep in its profile, past the Unix
    # socket limit, and Chromium aborted ("Socket path too long") with no capture.
    import importlib.util
    spec = importlib.util.spec_from_file_location(f"assets_{function.replace('-', '_')}",
                                                  FUNCTIONS / function / "scripts" / "launch_assets.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    deep = tmp_path / ("profile-" + "x" * 40) / "cache" / "scratch"
    monkeypatch.setenv("TMPDIR", str(deep))
    assert len(module.chrome_env()["TMPDIR"]) <= 60
    monkeypatch.setenv("TMPDIR", "/tmp")
    assert module.chrome_env()["TMPDIR"] == "/tmp"


def test_asset_functions_ship_the_same_contract_and_program():
    for name in ("scripts/launch_assets.py", "references/contract-7.md", "references/claim-check.md"):
        assert len({(FUNCTIONS / f / name).read_bytes() for f in ASSETS}) == 1, f"{name} differs"


def test_every_function_render_keeps_out_of_the_macos_keychain():
    """A headless Chrome started without these flags asks the person for their login keychain on macOS."""
    renderers = [path for path in FUNCTIONS.glob("*/scripts/*.py") if '"--headless"' in path.read_text()]
    assert renderers
    for path in renderers:
        text = path.read_text()
        assert '"--use-mock-keychain"' in text and '"--password-store=basic"' in text, path


@needs_ffmpeg
def test_captures_must_be_the_brands_own_checked_and_sharp(tmp_path):
    cap = _captures(tmp_path, checked=False)
    manifest = json.loads((cap / "manifest.json").read_text())
    manifest["shots"].append({"id": "x1", "url": "https://competitor.example/", "file": "s1.png", "kind": "screen",
                              "pii_checked": True})
    _png(cap / "small.png", 800, 500)
    manifest["shots"].append({"id": "s3", "url": "https://tidewell.example/p", "file": "small.png", "pii_checked": True})
    _ffmpeg("-f", "lavfi", "-i", "color=c=white:size=2560x1600", "-frames:v", "1", str(cap / "blank.png"))
    manifest["shots"].append({"id": "s4", "url": "https://tidewell.example/b", "file": "blank.png", "pii_checked": True})
    (cap / "manifest.json").write_text(json.dumps(manifest))
    fails = "\n".join(_check(_spec(tmp_path, "cap", function="product-capture", site="https://tidewell.example"), cap)["fails"])
    for reason in ("not checked for personal data", "not on the brand's site", "capture at twice the scale",
                   "blank or nearly one colour"):
        assert reason in fails


@needs_ffmpeg
def test_a_sparse_page_and_black_letters_on_a_clear_ground_are_not_blank(tmp_path):
    cap = _captures(tmp_path)
    manifest = json.loads((cap / "manifest.json").read_text())
    box = "drawbox=x={}:y={}:w={}:h={}:c={}:t=fill:replace=1"
    drawn = {  # name: kind, ground, what stands on it
        "sparse": ("screen", "white:s=2560x1600", [box.format(0, 0, 2560, 24, "0x888888"), box.format(200, 300, 420, 120, "0x666666")]),
        "undrawn": ("screen", "white:s=2560x1600", [box.format(1260, 780, 40, 40, "0x888888")]),  # a page still loading
        "letters": ("part", "black@0:s=800x200", [box.format(80, 60, 300, 70, "black@1")]),
        "nothing": ("part", "black@0:s=800x200", []),
    }
    for name, (kind, ground, things) in drawn.items():
        _ffmpeg("-f", "lavfi", "-i", ",".join([f"color=c={ground}", "format=rgba", *things]), "-frames:v", "1", str(cap / f"{name}.png"))
        manifest["shots"].append({"id": name, "url": "https://tidewell.example/s", "file": f"{name}.png", "kind": kind, "pii_checked": True})
    (cap / "manifest.json").write_text(json.dumps(manifest))
    fails = _check(_spec(tmp_path, "cap", function="product-capture", site="https://tidewell.example"), cap)["fails"]
    assert len(fails) == 2 and "undrawn: blank or nearly one colour" in fails[0] and "nothing: blank" in fails[1], fails


@needs_ffmpeg
def test_gallery_gates_measure_sizes_and_demand_a_real_first_slide(tmp_path):
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    _png(out / "thumbnail.png", 240, 240)
    _png(out / "slide-01.png", 1270, 760)
    _png(out / "slide-02.png", 1270, 760, source="mandelbrot")
    slides = [{"n": 1, "role": "product-working", "capture": "s1", "headline": "Every decision, filed in Linear"},
              {"n": 2, "role": "feature", "capture": "s2", "headline": "A log of this week's decisions"}]
    good = _check(_spec(tmp_path, "g", function="ph-gallery", slides=slides), out)
    assert good["pass"], good["fails"]
    _png(out / "slide-02.png", 1200, 800)
    bad_slides = [{"n": 1, "role": "offer", "headline": "Please upvote us today"},
                  {"n": 2, "role": "feature", "capture": "s9", "headline": "A log of this week's decisions"}]
    fails = "\n".join(_check(_spec(tmp_path, "b", function="ph-gallery", slides=bad_slides), out)["fails"])
    for reason in ("slide 1 shows the product working", "it must be 1270x760", "not in the captures manifest",
                   "vote ask or a rank"):
        assert reason in fails


@needs_ffmpeg
def test_a_social_card_already_used_by_the_campaign_fails_as_not_new(tmp_path):
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    _png(out / "card-01.png", 1080, 1350)
    spec = _spec(tmp_path, "s", function="social-visual", platform="instagram",
                 cards=[{"n": 1, "capture": "s1", "headline": "Who decided, and when"}])
    seen = tmp_path / "seen.json"
    first = _check(spec, out, "--seen", seen)
    # the brand's first asset has nothing to be compared with, and a mistyped path looks the same: it passes and says so
    assert first["pass"] and any("no record of earlier assets" in line for line in first["warns"])
    assert _run(TOOL, "seen", seen, out / "card-01.png", "--used-in", "pub-1").returncode == 0
    fails = "\n".join(_check(spec, out, "--seen", seen)["fails"])
    assert "already used in pub-1" in fails


def _film(path, *shots):
    """A 1920 x 1080 film of flat shots: (ground, seconds, width and height of the one black thing on it)."""
    drawn = [f"color=c={ground}:s=1920x1080:r=30:d={seconds},drawbox=x=700:y=200:w={w}:h={h}:c=black:t=fill[v{i}]"
             for i, (ground, seconds, w, h) in enumerate(shots)]
    joined = "".join(f"[v{i}]" for i in range(len(shots))) + f"concat=n={len(shots)}"
    _ffmpeg("-f", "lavfi", "-i", ";".join([*drawn, joined]), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(path))


@needs_ffmpeg
def test_film_gates_need_size_length_credits_and_the_vertical_cut(tmp_path):
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    _film(out / "film.mp4", ("white", 15, 500, 600), ("0x3B5BDB", 15, 500, 600), ("white", 15, 500, 600))
    beats = [{"n": 1, "job": "problem", "words": "Decisions get lost", "seconds": 2, "carries": True},
             {"n": 2, "job": "product", "captures": ["s1", "s2"], "words": "Each decision becomes a Linear issue", "seconds": 13, "carries": True},
             {"n": 3, "job": "feature", "captures": ["s1"], "words": "It lands with its owner", "seconds": 26, "carries": True},
             {"n": 4, "job": "cta", "words": "tidewell.app", "seconds": 4, "carries": True}]
    spec = _spec(tmp_path, "f", function="launch-film", beats=beats, direction=DIRECTION, cover={"at": 20})
    fails = "\n".join(_check(spec, out)["fails"])
    assert "CREDITS.md" in fails and "film-9x16.mp4" in fails and "cover.jpg: missing" in fails
    (out / "CREDITS.md").write_text("# Credits\nNo music or sound.\n")
    assert _run(TOOL, "vertical", out / "film.mp4", out / "film-9x16.mp4").returncode == 0
    assert _run(TOOL, "cover", out / "film.mp4", out / "cover.jpg", "--at", 20).returncode == 0
    verdict = _check(spec, out)
    assert verdict["pass"], verdict["fails"]
    no_product = _spec(tmp_path, "f2", function="launch-film", beats=beats[:1])
    assert "never shows the product working" in "\n".join(_check(no_product, out)["fails"])


@needs_ffmpeg
def test_the_cover_is_a_moment_of_the_film_that_reads_small(tmp_path):
    """Product Hunt's gallery shows a film's YouTube picture until someone plays it, and YouTube left alone picks any frame. So
    the film brings its own: one of its frames, from a beat where the product does something, with one large thing in it."""
    tool = runpy.run_path(str(TOOL))
    film, cover = tmp_path / "film.mp4", tmp_path / "cover.jpg"
    _film(film, ("white", 10, 500, 600), ("0x3B5BDB", 10, 90, 90), ("0xDCE8D0", 10, 500, 600))
    beats = [{"job": "problem", "words": "Decisions get lost", "seconds": 4},
             {"job": "product", "words": "Each decision becomes a Linear issue", "seconds": 22},
             {"job": "cta", "words": "tidewell.app", "seconds": 4}]

    def faults(at, taken_at=None):
        gates = tool["Gates"]()
        cover.unlink(missing_ok=True)
        if taken_at is not None:
            made = _run(TOOL, "cover", film, cover, "--at", taken_at)
            assert made.returncode == 0 and json.loads(made.stdout)["width"] == 1280, made.stderr
        tool["check_cover"](gates, {"beats": beats, "cover": {"at": at}}, str(tmp_path), str(film))
        return "\n".join(gates.fails)

    assert faults(24, 24) == ""
    assert "`cover.at` is the second of the film" in faults(None)
    assert "missing: run `cover film.mp4 cover.jpg --at 24`" in faults(24)
    assert "in a `problem` beat" in faults(2, 2) and "in a `cta` beat" in faults(28, 28)
    assert "nothing in it is a third of its height" in faults(15, 15)
    assert "not the film's frame at 24 s" in faults(24, 8)  # rendered again after the cover was taken
    assert _run(TOOL, "cover", film, cover, "--at", 31).returncode != 0


@needs_ffmpeg
def test_the_vertical_cut_stands_on_the_films_own_ground(tmp_path):
    """Over a blurred copy of the film, half words showed above and below it. The bands carry the film's ground on, frame by
    frame, and nothing shifts its colour on the way."""
    tool = runpy.run_path(str(TOOL))
    film, cut = tmp_path / "film.mp4", tmp_path / "cut.mp4"
    _film(film, ("white", 1, 500, 600), ("0xFF4D2E", 1, 500, 1080), ("0x18181B", 1, 500, 600))
    made = _run(TOOL, "vertical", film, cut)
    assert made.returncode == 0 and (json.loads(made.stdout)["width"], json.loads(made.stdout)["height"]) == (1080, 1920), made.stderr
    w, h = 27, 48
    for at in (0.5, 1.5, 2.5):
        picture = tool["small"](str(cut), w, h, at)
        rows = [[picture[(y * w + x) * 3:(y * w + x) * 3 + 3] for x in range(w)] for y in range(h)]
        # row 17 is the film's top row, left of the thing in its middle; the bands are above it and below row 31
        ground = rows[17][1]
        for y in (0, 8, 14, 34, 40, 47):
            assert all(max(abs(a - b) for a, b in zip(px, ground)) <= 3 for px in rows[y]), (at, y)


@needs_ffmpeg
def test_the_vertical_cut_knows_the_ground_from_what_stands_on_it(tmp_path):
    """A film with a column of colour beside the product: the bands took whatever most of the edge showed, so the column stopped
    dead at the film's edge, and a card that ran off the top gave the band its own colour and took it back as it moved."""
    tool = runpy.run_path(str(TOOL))
    film, cut = tmp_path / "film.mp4", tmp_path / "cut.mp4"
    red, paper = "0xE8432A", "0xF4EFE4"
    _ffmpeg("-f", "lavfi", "-i",
            f"color=c={paper}:s=1920x1080:r=30:d=1,drawbox=x=0:y=0:w=560:h=1080:c={red}:t=fill[column];"
            f"color=c={red}:s=1920x1080:r=30:d=1,drawbox=x=560:y=0:w=1200:h=900:c=0xDDDDDD:t=fill[card];[column][card]concat=n=2",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(film))
    assert _run(TOOL, "vertical", film, cut).returncode == 0
    w, h = 27, 48
    for at in (0.5, 1.5):
        picture = tool["small"](str(cut), w, h, at)
        rows = [[picture[(y * w + x) * 3:(y * w + x) * 3 + 3] for x in range(w)] for y in range(h)]
        # the film is rows 17 to 30; its left side is the red ground in both shots, its right side paper, then red
        left, right = rows[24][0], rows[24][w - 1]
        assert (max(abs(a - b) for a, b in zip(left, right)) > 60) == (at < 1)
        for y in (0, 8, 15, 32, 40, 47):
            # the column's edge falls in the eighth of the 27 cells
            assert all(max(abs(a - b) for a, b in zip(px, left)) <= 3 for px in rows[y][:7]), (at, y)
            assert all(max(abs(a - b) for a, b in zip(px, right)) <= 3 for px in rows[y][8:]), (at, y)


@needs_ffmpeg
def test_the_vertical_cuts_ground_does_not_flash(tmp_path):
    """Receipts pile up on a lamplit table. For one frame a receipt lay over a corner the ground was read at, and everything above and
    below the film went paper white for that frame."""
    tool = runpy.run_path(str(TOOL))
    film, cut = tmp_path / "film.mp4", tmp_path / "cut.mp4"
    _ffmpeg("-f", "lavfi", "-i",
            "nullsrc=s=32x18:r=30:d=1.5,format=yuv444p,geq=lum='200-3*X':cb=100:cr=150,scale=1920:1080:flags=bilinear,format=yuv420p,"
            "drawbox=x=0:y=600:w=860:h=480:c=0xF9F5EC:t=fill,"
            "drawbox=x=1500:y=700:w=420:h=380:c=0xF9F5EC:t=fill:enable='between(n,20,21)'",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(film))
    assert _run(TOOL, "vertical", film, cut).returncode == 0

    def bands(frame):
        picture = tool["small"](str(cut), 27, 48, (frame - 0.5) / 30)
        return picture[:3], picture[-3:]

    before = bands(15)
    for frame in (19, 20, 21, 22):
        assert all(max(abs(a - b) for a, b in zip(now, was)) <= 3 for now, was in zip(bands(frame), before)), frame


@needs_ffmpeg
def test_the_gates_leave_the_directing_to_the_maker(tmp_path):
    """Rules for how large things are, how long a ground holds, what a line may say and how many pictures a film needs made five
    films of one product alike. The one the owner chose names three things in a line, fills the frame with a grid and stays on
    one dark ground for 21 seconds. The gates check files, facts and credits, and let such a film through."""
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    _film(out / "film.mp4", ("white", 12, 500, 600), ("0x0B1020", 21, 90, 90), ("0x3B5BDB", 12, 500, 600))
    (out / "CREDITS.md").write_text("# Credits\nNo music or sound.\n")
    lines = (("product", "", 6), ("product", "Every decision, in Linear", 6), ("feature", "Search by owner, team or date", 7),
             ("feature", "Export it as Markdown, CSV or JSON", 7), ("proof", "40 tools, connected too", 7), ("offer", "Free for teams of five", 6), ("cta", "tidewell.app", 6))
    beats = [{"n": n, "job": job, "captures": ["s1"], "words": words, "seconds": seconds, "carries": True} for n, (job, words, seconds) in enumerate(lines, 1)]
    spec = _spec(tmp_path, "f", function="launch-film", beats=beats, direction=DIRECTION, cover={"at": 9})
    assert _run(TOOL, "vertical", out / "film.mp4", out / "film-9x16.mp4").returncode == 0
    assert _run(TOOL, "cover", out / "film.mp4", out / "cover.jpg", "--at", 9).returncode == 0
    verdict = _check(spec, out)
    assert verdict["pass"], verdict["fails"]


def test_a_film_is_directed_for_its_own_product(tmp_path):
    """No two brands get the same film: a spec without a chosen form, in another brand's colours, or whose idea does not
    run through the beats goes back before anything is rendered."""
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    brand = tmp_path / "input.json"
    brand.write_text(json.dumps({"brand": {"name": "Tidewell", "style": {"accent": "#3B5BDB"}}}))
    beats = [{"n": n, "job": job, "captures": ["s1"], "words": "Each decision becomes a Linear issue", "seconds": 9}
             for n, job in enumerate(("product", "feature", "feature", "proof", "cta"), 1)]

    def own(name, **fields):
        spec = _spec(tmp_path, name, function="launch-film", **{"beats": beats, "direction": DIRECTION, **fields})
        return "\n".join(x for x in _check(spec, out, "--input", brand)["fails"] if x.startswith("FAIL own"))

    assert "choose the film's form" in own("none", direction=None)
    assert "'tour' is not one of" in own("tour", direction={**DIRECTION, "form": "tour"})
    copied = {**DIRECTION["look"], "grounds": ["#08090B", "#FF5147"], "accent": "#C9F24B"}
    assert "are not the brand's" in own("copied", direction={**DIRECTION, "look": copied})
    assert "the sentence opens the film" in own("unheld")
    carried = [{**b, "carries": b["n"] != 3} for b in beats]
    assert own("good", beats=carried) == ""


def test_a_film_gets_its_stage_once_its_words_are_written(tmp_path):
    """Every film the owner likes opens on a moment the viewer knows and names the product seconds later; the ones an agent made
    without writing the words first opened on the product's name and went through its features. So the stage comes with the words."""
    _captures(tmp_path)
    film, program = tmp_path / "film", FUNCTIONS / "launch-film" / "scripts" / "launch_assets.py"
    brand = tmp_path / "input.json"
    brand.write_text(json.dumps({"brand": {"name": "Tidewell", "style": {"accent": "#3B5BDB"}}}))
    beats = [{"n": n, "job": job, "captures": ["s1"], "seconds": 9, "carries": True} for n, job in enumerate(("product", "feature", "feature", "cta"), 1)]

    def begin(name, tool=program, **story):
        spec = _spec(tmp_path, name, function="launch-film", beats=beats, direction={**DIRECTION, "story": {**STORY, **story}})
        return _run(tool, "begin", spec, film, "--input", brand)

    listed = begin("listed", lines=["Tidewell is meeting notes for teams", *STORY["lines"][1:]])
    assert listed.returncode == 1 and "names Tidewell" in listed.stdout
    assert "names Tidewell" not in begin("wordplay", before="", lines=["All is tidewell, until Friday", *STORY["lines"][1:]]).stdout
    assert "story.before" in begin("nowhere", before="").stdout
    assert "story.lines" in begin("unwritten", lines="Tidewell hears the decision").stdout
    assert not film.exists()
    told = begin("told")
    assert told.returncode == 0, told.stdout + told.stderr
    assert "  Maya, can you take it?\n  Tidewell hears the decision\n" in told.stdout
    assert {path.name for path in film.iterdir()} == {"stage.tsx", "forms.tsx"}
    assert "launch-film's own copy" in begin("elsewhere", tool=TOOL).stderr


def test_every_form_the_gate_accepts_is_explained_and_has_a_worked_film():
    """An agent copies what it is shown: one worked film made one film for every brand. So each form the gate accepts has
    its section in forms.md and a worked film of its own, and no worked film shows a form the gate refuses."""
    film = FUNCTIONS / "launch-film"
    accepted = set(runpy.run_path(str(film / "scripts" / "launch_assets.py"))["FILM_FORMS"])
    explained = set(re.findall(r"^### (\w+): ", (film / "references" / "forms.md").read_text(), re.MULTILINE))
    worked = {path.stem for path in (film / "templates" / "films").glob("*.tsx")}
    assert accepted == explained == worked


def test_a_film_needs_no_score_but_shows_the_product_early_and_holds_its_end(tmp_path):
    """Films are tuned in testing, not judged in a run: the gates read no look or score, only the product by 6 s and
    the address held at the end."""
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    late = [{"n": 1, "job": "problem", "words": "Decisions get lost", "seconds": 8},
            {"n": 2, "job": "product", "captures": ["s1"], "words": "Each decision becomes a Linear issue", "seconds": 20},
            {"n": 3, "job": "cta", "words": "tidewell.app", "seconds": 1}]
    fails = "\n".join(_check(_spec(tmp_path, "l", function="launch-film", beats=late), out)["fails"])
    for reason in ("show it by 6 s", "held 4 s or more"):
        assert reason in fails
    assert "review" not in fails and "/20" not in fails


def test_a_short_names_the_part_of_a_wide_capture_its_words_are_about(tmp_path):
    """A 16:10 screen in a tall card lost its right half; `focus` frames the part the beat is about, and a
    focus outside the capture is refused before anything is rendered."""
    sys.path.insert(0, str(TOOL.parent))
    try:
        import launch_assets
    finally:
        sys.path.remove(str(TOOL.parent))
    shots = {"s1": {"id": "s1", "path": "/x/s1.png"}}
    style = launch_assets.style_of({}, str(tmp_path))
    focused = launch_assets.card(style, 1080, 1920, {"headline": "Pick", "capture": "s1", "focus": [0.5, 0, 0.5, 1]}, shots)
    assert "object-view-box:inset(0.00% 0.00% 0.00% 50.00%)" in focused
    assert 'class="whole"' in launch_assets.card(style, 1080, 1920, {"headline": "Pick", "capture": "s1"}, shots)
    _captures(tmp_path)
    beats = [{"n": 1, "kind": "card", "capture": "s1", "text": "Decisions get lost", "seconds": 2.5,
              "focus": [0.7, 0, 0.5, 1]}]
    spec = _spec(tmp_path, "v", function="short-video", platform="reels", audio={"file": None}, beats=beats)
    assert "focus is [x, y, w, h]" in "\n".join(_check(spec, tmp_path)["fails"])


@needs_ffmpeg
def test_rendered_cards_and_short_video_use_omas_chromium_and_pass_their_gates(tmp_path):
    chromium = _chromium()
    if not chromium:
        pytest.skip("OMA's Chromium is not installed")
    env = {**os.environ, "CHROME_PATH": chromium, "TMPDIR": str(tmp_path)}
    _captures(tmp_path)
    beats = [{"n": 1, "kind": "card", "capture": "s1", "text": "Decisions get lost after calls", "seconds": 2.5},
             {"n": 2, "kind": "card", "capture": "s2", "headline": "Each one becomes a Linear issue", "seconds": 13}]
    spec = _spec(tmp_path, "v", function="short-video", platform="reels", audio={"file": None}, beats=beats)
    out = tmp_path / "out"
    out.mkdir()
    run = _run(TOOL, "assemble", spec, out / "short.mp4", env=env)
    assert run.returncode == 0, run.stderr
    verdict = _check(spec, out)
    assert verdict["pass"], verdict["fails"]
    words = "Incomprehensibilities internationalization counterrevolutionaries electroencephalographically"
    long = _spec(tmp_path, "o", function="social-visual", platform="x",
                 cards=[{"n": 1, "capture": "s1", "headline": words}])
    run = _run(TOOL, "render", long, tmp_path / "over", env=env)
    assert run.returncode == 2 and "does not fit" in run.stderr


@contextmanager
def _web_site(pages):
    """A small web site on this machine: each path's page, or the path it sends a visitor on to. Gives its address."""
    class Site(BaseHTTPRequestHandler):
        def do_GET(self):
            page = pages.get(self.path, "")
            self.send_response(302 if page.startswith("/") else 200)
            if page.startswith("/"):
                self.send_header("Location", page)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            self.wfile.write(page.encode())

        def log_message(self, format, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Site)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        server.server_close()


def _colour(path):
    """The one colour a picture averages to."""
    run = subprocess.run([FFMPEG or "ffmpeg", "-v", "error", "-i", str(path), "-vf", "scale=1:1:flags=area", "-pix_fmt", "rgb24",
                          "-f", "rawvideo", "-"], capture_output=True, check=True, timeout=60)
    return max(zip(run.stdout, ("red", "green", "blue"), strict=True))[1] if max(run.stdout) > 60 else "black"


@needs_ffmpeg
@pytest.mark.platforms("posix")
def test_a_capture_shows_the_page_as_a_visitor_sees_it(tmp_path):
    chromium = _chromium()
    if not chromium:
        pytest.skip("OMA's Chromium is not installed")
    page = "<body style='margin:0;background:#1030d0;color:#fff'>"
    # A late red banner over the whole page, as consent tools show it: "Accept all" would leave the page black, and either
    # way a red "Cookie settings" stays behind.
    banner = """<script>if (!document.cookie.includes('asked=1')) setTimeout(() => {
      const over = (words) => Object.assign(document.body.appendChild(document.createElement('div')),
        { innerHTML: words, style: 'position:fixed;inset:0;background:#e01010' });
      const b = over('<p>We use cookies to improve your visit.</p><button>Accept all</button> <button>Only necessary</button>');
      const [all, few] = b.querySelectorAll('button');
      all.onclick = () => { document.body.style.background = '#000'; b.remove(); };
      few.onclick = () => { document.cookie = 'asked=1; path=/'; b.remove(); over('<button>Cookie settings</button>'); };
    }, 900)</script>"""
    pages = {"/": page + "<ol><li value=3>Tidewell</li></ol><style>@media (prefers-color-scheme: dark) {body {background:#000 !important}}</style>" + banner,
             "/pricing": page + "<button onclick=\"document.body.style.background='#10c030'\">Yearly</button>" + banner,
             "/tour": page + "<header style='position:fixed;top:0;width:100%;height:60px'>Tidewell</header>"
                             "<div style='height:3000px'></div><section style='height:2000px;background:#10c030'>"
                             "<h2 style='margin:0'>Decided this week</h2></section>" + banner,
             "/ask": page + "<input placeholder='What was decided?' oninput=\"if (this.value === 'Ship it') "
                            "document.body.style.background='#10c030'\">" + banner,
             "/app": "/login", "/login": page + "<h1>Sign in</h1>"}
    with _web_site(pages) as site:
        shots = [{"id": "home", "url": f"{site}/", "do": [{"scroll_to": "Tidewell"}]},
                 {"id": "dark", "url": f"{site}/", "dark": True},
                 {"id": "pricing", "url": f"{site}/pricing", "do": [{"click": "Yearly"}]},
                 {"id": "app", "url": f"{site}/app"},
                 {"id": "weekly", "url": f"{site}/pricing", "do": [{"click": "Weekly"}]},
                 {"id": "tour", "url": f"{site}/tour", "do": [{"scroll_to": "Decided this week"}]},
                 {"id": "ask", "url": f"{site}/ask", "do": [{"type": "Ship it", "into": "What was decided?"}, {"wait_ms": 100}]}]
        spec = tmp_path / "shots.json"
        spec.write_text(json.dumps({"site": site, "shots": [{"wait_ms": 200, "viewport": [1200, 750], **s} for s in shots]}))
        run = _run(TOOL, "capture", spec, tmp_path / "captures", env={**os.environ, "CHROME_PATH": chromium})
    cap = tmp_path / "captures"
    taken = {s["id"]: s for s in json.loads((cap / "manifest.json").read_text())["shots"]}
    assert {i: _colour(cap / s["file"]) for i, s in taken.items()} == {
        "home": "blue", "dark": "black", "pricing": "green", "tour": "green", "ask": "green"}
    assert all((s["width"], s["height"], s["pii_checked"]) == (2400, 1500, False) for s in taken.values())
    # Where the page stood in its picture: a film turns one state of a page into the next only when both were taken from the same place.
    assert taken["tour"]["page"] == f"{site}/tour" and taken["tour"]["scrolled"] > 5000 and taken["home"]["scrolled"] == 0
    assert 'closed the cookie banner with "Only necessary"' in run.stdout
    # The two that can't be taken are named with their reason, and cost no other page its picture.
    assert run.returncode == 1 and "2 of 7 not taken" in run.stderr
    assert re.search(r"app: .*needs a sign-in", run.stderr)
    assert "weekly: nothing on the page says 'Weekly'" in run.stderr


def _look(path, x, y, w=1, h=1):
    """What a piece of a picture averages to: red, green, blue, and how solid it is."""
    run = subprocess.run([FFMPEG or "ffmpeg", "-v", "error", "-i", str(path), "-vf", f"format=rgba,crop={w}:{h}:{x}:{y},scale=1:1:flags=area",
                          "-pix_fmt", "rgba", "-f", "rawvideo", "-"], capture_output=True, check=True, timeout=60)
    return tuple(run.stdout)


@needs_ffmpeg
@pytest.mark.platforms("posix")
def test_a_page_is_taken_apart_for_a_film(tmp_path):
    """A film shows the product at work: it needs the field, the button and the result by themselves, and a field to write in."""
    chromium = _chromium()
    if not chromium:
        pytest.skip("OMA's Chromium is not installed")
    env = {**os.environ, "CHROME_PATH": chromium}
    page = """<body style='margin:0;background:#1030d0'><main style='padding:60px;height:3000px'>
      <section style='position:relative;width:400px;height:240px;border-radius:24px;background:#10c030'>
        <textarea placeholder='What was decided?' style='position:absolute;left:20px;top:40px;width:360px;height:90px;padding:10px;
          box-sizing:border-box;border:0;background:none;color:#e01010;font:500 20px/30px sans-serif'>Hold it</textarea>
        <b style='position:absolute;left:20px;top:180px;color:#fff'>128 decisions</b></section>
      <button style='margin-top:300px' onclick="this.textContent = document.querySelector('textarea').value">Save</button></main>"""
    with _web_site({"/": page}) as site:
        shots = [{"id": "ask", "url": f"{site}/", "parts": {
                     "card": "128 decisions", "field": {"take": "css=section", "blank": True},
                     "count": {"take": "css=section", "blank": "128 decisions"},
                     "gone": "Weekly", "hard": {"take": "Save", "blank": True}}},
                 {"id": "saved", "url": f"{site}/", "do": [{"type": "Ship it", "into": "What was decided?"}, {"click": "Save"}],
                  "parts": {"button": "css=button", "card_saved": "css=section"}}]
        spec = tmp_path / "shots.json"
        spec.write_text(json.dumps({"function": "product-capture", "version": 3, "contract": 7, "status": "ok", "site": site,
                                    "captures": "captures/manifest.json", "shots": shots}))
        offers = _run(TOOL, "parts", spec, "ask", env=env)
        run = _run(TOOL, "capture", spec, tmp_path / "captures", env=env)
    assert offers.returncode == 0 and '"128 decisions"' in offers.stdout and '"Save"' in offers.stdout, offers.stdout + offers.stderr
    # What can't be taken is named with its reason, and costs nothing else.
    assert run.returncode == 1 and "2 of 9 not taken" in run.stderr, run.stderr
    assert "gone: nothing on the page says 'Weekly'" in run.stderr and "hard: 'Save' has no field to empty" in run.stderr
    cap = tmp_path / "captures"
    manifest = json.loads((cap / "manifest.json").read_text())
    taken = {s["id"]: s for s in manifest["shots"]}
    assert {i: s["kind"] for i, s in taken.items()} == {
        "ask": "screen", "card": "part", "field": "part", "count": "part", "saved": "screen", "button": "part", "card_saved": "part"}
    # Pressing what can be seen leaves the page where it is, so a film can turn the one picture into the other; and the colour a
    # part stands on is known, so it can move there.
    assert taken["card_saved"]["box"] == taken["card"]["box"] == {"x": 120, "y": 120, "w": 800, "h": 480}
    assert taken["card"]["ground"] == taken["button"]["ground"] == "rgb(16, 48, 208)"
    # Alone, four times its size on the page, and clear outside its round corners.
    assert [taken["card"][k] for k in ("width", "height", "radius", "of")] == [1600, 960, 96, "ask"]
    assert _look(cap / "card.png", 4, 4)[3] == 0
    red, green, _, solid = _look(cap / "card.png", 800, 20)
    assert green > 150 > red and solid == 255
    # The field's words are gone from the picture; where they stood and how they were set is in the manifest.
    place = (120, 200, 280, 120)
    assert _look(cap / "card.png", *place)[0] > 30 > _look(cap / "field.png", *place)[0]
    [words] = taken["field"]["blank"]
    assert [words[k] for k in ("words", "x", "y", "w", "h", "line", "size", "weight", "color", "field")] == [
        "Hold it", 120, 200, 1360, 280, 120, 80, 500, "rgb(224, 16, 16)", True]
    # Named words alone: the number goes, the field keeps what stands in it.
    assert _look(cap / "count.png", *place)[0] > 30 and [w["words"] for w in taken["count"]["blank"]] == ["128 decisions"]
    assert _look(cap / "card.png", 84, 724, 200, 60)[2] > 60 > _look(cap / "count.png", 84, 724, 200, 60)[2]
    assert taken["button"]["says"] == "Ship it"  # typed in place of what stood there, not after it
    manifest["shots"] = [{**s, "pii_checked": True} for s in manifest["shots"]]
    (cap / "manifest.json").write_text(json.dumps(manifest))
    verdict = _check(spec, cap)
    assert verdict["pass"], verdict["fails"]


@needs_ffmpeg
@pytest.mark.platforms("posix")
def test_a_page_is_worked_as_a_visitor_works_it(tmp_path):
    """A list is picked from, a result waited for, an icon pressed by its tip, a picture by its description, and what only fades in
    when it is reached is found."""
    chromium = _chromium()
    if not chromium:
        pytest.skip("OMA's Chromium is not installed")
    page = """<body style='margin:0;background:#1030d0'><script>const paint = (c) => { document.body.style.background = c; }</script>
      <label>Compress <select onchange="setTimeout(() => { out.textContent = '59.5 kB'; paint('#10c030'); }, 1500)">
        <option>MozJPEG</option><option>WebP</option></select></label> <output id=out>2.79 MB</output>
      <button title='Rotate' onclick="paint('#e01010')"><svg width=20 height=20></svg></button>
      <button onclick="paint('#000')"><img alt='Large photo' width=40 height=40 src='data:,'><span>2.8MB</span></button>
      <div style='height:4000px'></div>
      <section id=late style='height:2000px;background:#10c030'><h2 style='margin:0;opacity:0'>Decided this week</h2></section>
      <script>new IntersectionObserver(([e]) => { if (e.isIntersecting) late.firstChild.style.opacity = 1; }).observe(late)</script>"""
    with _web_site({"/": page}) as site:
        shots = [{"id": "webp", "do": [{"type": "WebP", "into": "Compress"}, {"wait_for": "59.5 kB"}]},
                 {"id": "avif", "do": [{"type": "AVIF", "into": "MozJPEG"}]},
                 {"id": "rotated", "do": [{"click": "Rotate"}]},
                 {"id": "sample", "do": [{"click": "Large photo"}]},
                 {"id": "late", "do": [{"scroll_to": "Decided this week"}, {"wait_ms": 200}]}]
        spec = tmp_path / "shots.json"
        spec.write_text(json.dumps({"site": site, "shots": [{"url": f"{site}/", "wait_ms": 200, "viewport": [1200, 750], **s} for s in shots]}))
        env = {**os.environ, "CHROME_PATH": chromium}
        offers = _run(TOOL, "parts", spec, "rotated", env=env)
        run = _run(TOOL, "capture", spec, tmp_path / "captures", env=env)
    assert '"Rotate"' in offers.stdout and 'scroll_to`: "Decided this week"' in offers.stdout, offers.stdout + offers.stderr
    cap = tmp_path / "captures"
    taken = {s["id"]: _colour(cap / s["file"]) for s in json.loads((cap / "manifest.json").read_text())["shots"]}
    assert taken == {"webp": "green", "rotated": "red", "sample": "black", "late": "green"}, run.stderr
    # A line the list does not have is named with those it has.
    assert run.returncode == 1 and "avif: the list 'MozJPEG' has no 'AVIF': it has MozJPEG, WebP" in run.stderr, run.stderr


def test_render_refuses_without_omas_chromium(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "CHROME_PATH"}
    spec = _spec(tmp_path, "s", function="social-visual", platform="x", cards=[{"n": 1, "headline": "Hi"}])
    run = _run(TOOL, "render", spec, tmp_path / "out", env=env)
    assert run.returncode == 1 and "CHROME_PATH is not set" in run.stderr


@pytest.mark.platforms("posix")
def test_a_machine_without_chromium_is_told_how_to_get_it(tmp_path):
    stub = tmp_path / "chromium"  # what CHROME_PATH names there: a script that refuses and names the fix
    stub.write_text("#!/bin/sh\necho 'Chromium is not installed: run `hermes pm install chromium`.' >&2\nexit 1\n", encoding="utf-8")
    stub.chmod(0o755)
    env = {**os.environ, "CHROME_PATH": str(stub)}
    shots = tmp_path / "capture.json"
    shots.write_text(json.dumps({"site": "https://acme.test", "shots": [{"id": "s1", "url": "https://acme.test/"}]}), encoding="utf-8")
    cards = _spec(tmp_path, "s", function="social-visual", platform="x", cards=[{"n": 1, "headline": "Hi"}])
    for command, source in (("capture", shots), ("render", cards)):
        run = _run(TOOL, command, source, tmp_path / command, env=env)
        assert run.returncode == 1 and "hermes pm install chromium" in run.stderr, run.stderr


def _board(start="2026-10-19", eighth=None):
    eighth = eighth or {0: 190, 1: 200, 2: 210, 3: 180, 4: 150, 5: 80, 6: 90}
    d0 = date.fromisoformat(start)
    return [{"date": (d0 + timedelta(days=i)).isoformat(), "top": 600, "eighth": eighth[(d0 + timedelta(days=i)).weekday()]}
            for i in range(56)]


def _program(tmp_path, function, script, data, *extra):
    (tmp_path / "in.json").write_text(json.dumps(data))
    run = _run(FUNCTIONS / function / "scripts" / script, tmp_path / "in.json", *extra)
    return run.returncode, json.loads(run.stdout)


@pytest.mark.parametrize("engaged,weeks", [(120, 2), (60, 3), (20, 4)])
def test_plan_length_follows_the_estimated_supporters(tmp_path, engaged, weeks):
    data = {"today": "2026-12-16", "maker_tz": "Europe/Madrid", "account": {"exists": True, "age_days": 900},
            "reach": {"channels": [{"name": "x", "median_engagements": engaged}]}, "leaderboard": _board(),
            "maker_days": ["Tue", "Wed", "Thu"]}
    code, plan = _program(tmp_path, "launch-plan", "plan.py", data)
    assert code == 0 and plan["weeks_before"] == weeks
    day = date.fromisoformat(plan["launch_day"])
    assert day >= date(2026, 12, 16) + timedelta(weeks=weeks)
    assert plan["weekday"] == "Thu"  # the maker's weekday with the lowest median eighth place
    assert [w["pacific"][11:] for w in plan["waves"] if w["n"]] == ["00:01", "06:00", "11:00", "17:00"]
    assert plan["waves"][0]["maker"][11:] == "09:01"  # 12:01 a.m. Pacific in Madrid


def test_plan_says_no_go_for_a_recent_launch_without_an_update(tmp_path):
    data = {"today": "2026-12-16", "account": {"exists": True, "last_launch": "2026-10-01", "real_update_since": False},
            "reach": {"channels": []}, "leaderboard": _board()}
    code, plan = _program(tmp_path, "launch-plan", "plan.py", data)
    assert code == 1 and not plan["go"] and "no real update" in plan["blockers"][0]


def _planned(engaged=20, today="2027-01-04", **changes):
    return {"today": today, "account": {"exists": True, "age_days": 900}, "leaderboard": _board("2026-11-09"),
            "reach": {"channels": [{"name": "x", "median_engagements": engaged}]}, **changes}


def test_planning_again_keeps_the_launch_day_and_the_week_plan(tmp_path):
    _, first = _program(tmp_path, "launch-plan", "plan.py", _planned())
    chosen = {"launch_day": first["launch_day"], "started": "2027-01-04"}
    for today in ("2027-01-11", "2027-01-18", first["launch_day"]):
        code, again = _program(tmp_path, "launch-plan", "plan.py", _planned(today=today, **chosen))
        assert code == 0 and again["launch_day"] == first["launch_day"]
        assert (again["weeks"], again["waves"], again["schedule_by"]) == (first["weeks"], first["waves"], first["schedule_by"])
        assert again["day_changed"] is None and again["earlier_day"] is None
    # A big launch that turns up on the chosen day is named, and the day people were told stays.
    _, busy = _program(tmp_path, "launch-plan", "plan.py",
                       _planned(today="2027-01-11", busy_days=[first["launch_day"]], **chosen))
    assert busy["launch_day"] == first["launch_day"] and any("the day stays" in note for note in busy["notes"])
    # More reach than the plan counted on: the day stays, and an earlier one is offered, never taken.
    _, reach = _program(tmp_path, "launch-plan", "plan.py", _planned(120, "2027-01-05", **chosen))
    assert reach["launch_day"] == first["launch_day"] and "2027-01-19" <= reach["earlier_day"] < reach["launch_day"]


def test_a_launch_day_that_can_no_longer_be_moves_and_says_why(tmp_path):
    _, first = _program(tmp_path, "launch-plan", "plan.py", _planned())
    day, chosen = first["launch_day"], {"launch_day": first["launch_day"], "started": "2027-01-04"}
    others = [name for name in ("Mon", "Tue", "Wed", "Thu", "Fri") if name != first["weekday"]]
    # Still ahead, but not on the maker's weekdays any more: the next day that works, with week 1 where it was.
    _, plan = _program(tmp_path, "launch-plan", "plan.py", _planned(today="2027-01-18", maker_days=others, **chosen))
    assert plan["day_changed"] == {"from": day, "why": f"the maker can't be online on a {first['weekday']}"}
    assert day < plan["launch_day"]
    assert date.fromisoformat(plan["launch_day"]) - date.fromisoformat(day) <= timedelta(days=7)
    assert plan["weekday"] in others and plan["weeks"][0]["from"] == "2027-01-04"
    assert any(day in note and plan["launch_day"] in note for note in plan["notes"])
    # Passed: the plan starts over from today.
    _, plan = _program(tmp_path, "launch-plan", "plan.py", _planned(today="2027-03-01", **chosen))
    assert plan["day_changed"] == {"from": day, "why": "it has passed"} and plan["weeks"][0]["from"] == "2027-03-01"
    assert date.fromisoformat(plan["launch_day"]) >= date(2027, 3, 1) + timedelta(weeks=4)


def test_ready_refuses_an_incomplete_page_and_a_late_film(tmp_path):
    page = {"name": "Tidewell", "tagline": "Meeting notes that turn decisions into Linear issues", "description": "x",
            "topics": ["Meetings"], "pricing": "free", "thumbnail_url": "https://t.example/t.png",
            "gallery_urls": ["a", "b", "c", "d"], "video_url": "https://youtu.be/x"}
    data = {"stage": "schedule", "now": "2027-01-05T09:00:00Z", "launch_day": "2027-01-12", "account": {"eligible": True},
            "signup_works": True, "page": page, "approved": {"page": True, "gallery": True, "film": True},
            "youtube": True, "film_live_at": "2027-01-11T22:00:00Z"}
    code, ready = _program(tmp_path, "launch-plan", "ready.py", data)
    assert code == 1 and any("less than 12 hours" in f for f in ready["fails"])
    code, ready = _program(tmp_path, "launch-plan", "ready.py", {**data, "film_live_at": "2027-01-10T09:00:00Z"})
    assert code == 0 and ready["go"] and ready["warns"] == []
    # Product Hunt copies the film's picture when it gets the link: worth a word before scheduling, never a hold.
    code, ready = _program(tmp_path, "launch-plan", "ready.py", {**data, "film_live_at": "2027-01-10T09:00:00Z", "film_cover": False})
    assert code == 0 and any("a picture YouTube picked" in w for w in ready["warns"])
    launch = {**data, "stage": "launch", "film_live_at": "2027-01-10T09:00:00Z", "maker_ready": True}
    code, ready = _program(tmp_path, "launch-plan", "ready.py", launch)
    # The first comment is drafted for the maker, so a page without one is not ready.
    assert code == 1 and any("no first comment" in f for f in ready["fails"])
    # Social posts are the social campaign's: missing or unanswered, they warn and never hold the launch.
    launch["page"] = {**page, "first_comment": "I'm Ana and I built Tidewell. What do you re-decide most?"}
    code, ready = _program(tmp_path, "launch-plan", "ready.py", launch)
    assert code == 0 and any("No campaign posts on the brand's social accounts" in w for w in ready["warns"])
    code, ready = _program(tmp_path, "launch-plan", "ready.py", {**launch, "social": {"campaign": "tidewell-social"}})
    assert code == 0 and any("tidewell-social campaign hasn't said" in w for w in ready["warns"])
    code, ready = _program(tmp_path, "launch-plan", "ready.py",
                           {**launch, "social": {"campaign": "tidewell-social", "confirmed": True}})
    assert code == 0 and not any("social" in w for w in ready["warns"])
    # Every running social or community campaign is checked, whatever its name: each one that hasn't answered warns.
    several = [{"campaign": "tidewell-social", "confirmed": True}, {"campaign": "ana-reddit"},
               {"campaign": "tidewell-instagram", "confirmed": False}]
    code, ready = _program(tmp_path, "launch-plan", "ready.py", {**launch, "social": several})
    unanswered = [w for w in ready["warns"] if "hasn't said what it posts" in w]
    assert code == 0 and len(unanswered) == 2
    assert any("ana-reddit" in w for w in unanswered) and any("tidewell-instagram" in w for w in unanswered)
    code, ready = _program(tmp_path, "launch-plan", "ready.py", {**launch, "social": []})
    assert code == 0 and any("No campaign posts on the brand's social accounts" in w for w in ready["warns"])


def test_desk_switches_to_the_fallback_when_not_featured_after_four_hours(tmp_path):
    reads = [{"at": "2027-01-12T09:00:00Z", "upvotes": 20, "comments": 6, "rank": 9, "featured": False},
             {"at": "2027-01-12T12:30:00Z", "upvotes": 38, "comments": 14, "rank": 8, "featured": False}]
    data = {"launch_day": "2027-01-12", "now": "2027-01-12T12:40:00Z", "target": 50, "reads": reads, "answered": 10}
    _, desk = _program(tmp_path, "launch-desk", "desk.py", data)
    assert desk["fallback"] and desk["comments_waiting"] == 4 and desk["next_read_in_hours"] == 0.5
    featured = [dict(r, featured=True) for r in reads]
    _, desk = _program(tmp_path, "launch-desk", "desk.py", {**data, "reads": featured})
    assert not desk["fallback"] and "featured" in desk["note"]


def test_recap_measures_the_share_for_the_next_launch(tmp_path):
    reads = [{"at": "2027-01-12T10:00:00Z", "upvotes": 41, "comments": 15, "rank": 5, "featured": True}]
    data = {"launch_day": "2027-01-12", "estimate": {"engaged": 104, "share": 0.5, "supporters": 52, "target": 50},
            "reads": reads, "results": {"visits": 900, "signups": 60, "reviews": 2}}
    code, recap = _program(tmp_path, "launch-desk", "recap.py", data, "--md", tmp_path / "recap.md")
    assert code == 0 and recap["measured_share"] == 0.39 and recap["day"]["featured"]
    assert "41 supporters" in (tmp_path / "recap.md").read_text()
    unmeasured = {**data, "results": {"visits": None, "signups": 3, "reviews": 0}}
    _program(tmp_path, "launch-desk", "recap.py", unmeasured, "--md", tmp_path / "recap.md")
    assert "visits not measured, 3 signups, 0 reviews" in (tmp_path / "recap.md").read_text()
