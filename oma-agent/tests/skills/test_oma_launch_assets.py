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
from datetime import date, timedelta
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


DIRECTION = {"form": "run", "why": "It takes one sentence and gets the job done; a thread would hide the board",
             "idea": "One sentence said in a meeting becomes the shipped button", "carried_by": "the sentence",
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
    beats = [{"n": 1, "job": "problem", "big": "the lost note", "ground": "#FFFFFF", "words": "Decisions get lost", "seconds": 2,
              "carries": "slips off the desk", "picture": "full"},
             *({"n": n, "job": "product", "captures": ["s1", "s2"], "big": big, "ground": ground, "carries": carries, "words": words,
                "verb": verb, "seconds": 13, "picture": "beside" if n < 4 else "under"}
               for n, big, ground, carries, words, verb in (
                   (2, "the Linear issue", "#3B5BDB", "opens the issue", "Each decision becomes a Linear issue", "becomes"),
                   (3, "the owner's name", "#FFFFFF", "lands on the owner", "It lands with its owner", "lands"),
                   (4, "the release", "#0B1020", "stamps the release", "And on Friday, it ships", "ships"))),
             {"n": 5, "job": "cta", "ground": "#3B5BDB", "words": "tidewell.app", "seconds": 4, "carries": "becomes the logo"}]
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
def test_a_film_of_small_things_on_one_ground_goes_back_with_the_seconds(tmp_path):
    """Two films of one product passed every gate; one is the bar the owner set, the other is flat. The flat one stays 20 s on
    one ground and shows small things in rows. `frame` says so on a preview, the gate on the finished film."""
    _film(tmp_path / "weak.mp4", ("0x0B1020", 30, 90, 90), ("white", 12, 500, 600))
    weak = _run(TOOL, "frame", tmp_path / "weak.mp4", "--form", "work")
    assert weak.returncode == 1
    assert "30 s on one ground (#" in weak.stdout and "from 0 s)" in weak.stdout and "Nothing large: 0 to 30 s" in weak.stdout
    _film(tmp_path / "bar.mp4", ("0x0B1020", 14, 500, 600), ("white", 14, 90, 90), ("0x3B5BDB", 14, 500, 600))
    bar = _run(TOOL, "frame", tmp_path / "bar.mp4", "--form", "work")
    assert bar.returncode == 0 and bar.stdout.rstrip().endswith("PASS"), bar.stdout
    # a flight keeps one world, and shows interface: it may hold its ground longer and needs no large thing
    assert _run(TOOL, "frame", tmp_path / "weak.mp4", "--form", "flight").returncode == 0


BAKERY = [  # job, ground, words, the verb the picture does
    ("product", "#FFFFFF", "Bread should rise", "rise"), ("feature", "#FFFFFF", "The crust cracks", "cracks"),
    ("feature", "#0B1020", "Out it comes", "comes"), ("proof", "#3B5BDB", "Gone by noon", "gone"), ("cta", "#FFFFFF", "bakery.app", "")]


def _seen(tmp_path):
    """What the gate says of a storyboard's picture and words: seen(name, change) checks BAKERY's with `change(n)` over beat n."""
    _captures(tmp_path)
    out = tmp_path / "out"
    out.mkdir()
    beats = [{"n": n, "job": job, "captures": ["s1"], "words": words, "verb": verb, "seconds": 8, "big": "the loaf", "ground": ground,
              "picture": ("beside", "around", "row", "scene", None)[n - 1]} for n, (job, ground, words, verb) in enumerate(BAKERY, 1)]

    def seen(name, change, direction=DIRECTION):
        spec = _spec(tmp_path, name, function="launch-film", beats=[{**b, **change(b["n"])} for b in beats], direction=direction)
        return "\n".join(x for x in _check(spec, out)["fails"] if x.startswith("FAIL seen"))

    return seen


def test_a_storyboard_names_one_large_thing_and_a_ground_for_every_beat(tmp_path):
    seen = _seen(tmp_path)
    assert seen("good", lambda n: {}) == ""
    assert "`big` names the one thing" in seen("empty", lambda n: {"big": ""} if n == 2 else {})
    assert "`ground` is this beat's colour" in seen("groundless", lambda n: {"ground": "dark"} if n == 2 else {})
    assert "24 s on one ground since beat 1" in seen("held", lambda n: {"ground": "#FFFFFF"} if n == 3 else {})
    assert "beats 1, 2, 3 fill the frame with a page, a grid or rows" in seen("rows", lambda n: {"big": "a grid of cards"} if n < 4 else {})
    assert "beats 1, 2, 3, 4 fill the frame with controls or code" in seen("pressed", lambda n: {"big": "the oven's Start button"} if n < 5 else {})
    assert seen("one-press", lambda n: {"big": "the oven's Start button"} if n < 4 else {}) == ""


def test_every_beat_has_a_picture_of_its_own(tmp_path):
    """Once the template had a block for it, an agent set nine of ten beats as words on one half and a thing on the other. Each
    beat was right, and the film looked like a template."""
    seen = _seen(tmp_path)
    assert "beat 2: `picture` says how the beat fills the frame: beside, around, under" in seen("unnamed", lambda n: {"picture": ""} if n == 2 else {})
    assert "beats 1, 2, 3, 4: `picture` says" in seen("unknown", lambda n: {"picture": "half and half"})
    halves = seen("halves", lambda n: {"picture": "beside"} if n < 4 else {})
    assert "beats 1, 2, 3 all set the words beside the thing: that is one picture, 2 times at most in 4 beats" in halves
    assert "1 different picture in 4 beats; 2 or more" in seen("same", lambda n: {"picture": "scene"})
    # a film told in messages, inside an interface or as one drawing holds one picture on purpose
    held = {**DIRECTION, "form": "thread"}
    assert "picture" not in seen("held", lambda n: {"picture": None}, held)


def test_the_guide_builds_every_picture_with_blocks_that_exist():
    """The table in forms.md is what an agent builds from: each picture the gate knows has its row, and every block, place and
    helper the row names is in the template."""
    film = FUNCTIONS / "launch-film"
    table = (film / "references/forms.md").read_text(encoding="utf-8").split("## Give every scene its own picture")[1].split("\n## ")[0]
    rows = {row.split("|")[1].strip(" `"): row for row in table.splitlines() if row.startswith("| `") and not row.startswith("| `picture`")}
    assert set(rows) == set(runpy.run_path(str(TOOL))["PICTURES"])
    template = "".join((film / "templates" / name).read_text(encoding="utf-8") for name in ("stage.tsx", "forms.tsx"))
    for name, row in rows.items():
        for block in re.findall(r"<([A-Z]\w+)", row):
            assert f"export const {block}:" in template, f"{name}: <{block}>"
        for place in re.findall(r"place: '([\w-]+)'", row):
            assert re.search(rf"^  '?{place}'?: \{{ x:", template, re.MULTILINE), f"{name}: place {place}"
        for helper in re.findall(r"=\{([A-Z_]{3,})\}", row):
            assert f"export const {helper}" in template, f"{name}: {helper}"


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


def test_the_words_of_a_film_say_what_the_picture_does(tmp_path):
    """A film opened on five seconds of silent icons, then listed what the product has. The bar says what each thing does, as
    it does it."""
    seen = _seen(tmp_path)
    assert "no words for the first 8 s" in seen("silent", lambda n: {"words": "", "verb": ""} if n == 1 else {})
    assert "0 of 4 lines say what the picture does" in seen("told", lambda n: {"verb": ""})
    assert "which is not in its line" in seen("elsewhere", lambda n: {"verb": "bakes"} if n == 2 else {})
    assert "no picture can do that" in seen("claimed", lambda n: {"words": "It supports sourdough", "verb": "supports"} if n == 2 else {})
    assert "\"rise\" again, as in beat 1" in seen("twice", lambda n: {"words": "And they rise", "verb": "rise"} if n == 2 else {})
    for line in ("Order by phone, text or email", "Rye, spelt, sourdough", "Sliced, boxed, and sent"):
        assert "a list in one line" in seen("list", lambda n: {"words": f"{line}.", "verb": ""} if n == 2 else {}), line
    # spoken lines with a comma, the people it is for, and what someone types are not lists of features
    for line in ("Press send, and it ships", "And on Friday, it bakes and sells", "For cafés, shops and hotels",
                 "Plan a week of dinners for five people with lentils, rice and greens"):
        assert seen("spoken", lambda n: {"words": f"{line}.", "verb": ""} if n == 2 else {}) == "", line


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
    does = {1: "slips off the desk", 2: "opens the issue", 4: "stamps the release", 5: "becomes the logo"}
    assert own("good", beats=[{**b, "carries": does.get(b["n"])} for b in beats]) == ""
    # it is there and does nothing, or the same thing in every shot: then it is decoration
    assert "`carries` says what the sentence does there" in own("there", beats=[{**b, "carries": True} for b in beats])
    assert "the sentence does the same all through the film (shows)" in own("same", beats=[{**b, "carries": f"The sentence shows beat {b['n']}"} for b in beats])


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


def test_render_refuses_without_omas_chromium(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "CHROME_PATH"}
    spec = _spec(tmp_path, "s", function="social-visual", platform="x", cards=[{"n": 1, "headline": "Hi"}])
    run = _run(TOOL, "render", spec, tmp_path / "out", env=env)
    assert run.returncode == 1 and "CHROME_PATH is not set" in run.stderr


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
