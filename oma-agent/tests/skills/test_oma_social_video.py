"""Behaviour contracts of the social video checker: slideshows, silence, sameness and empty frames fail; a film that
moves and fills the frame passes.

Every video is made here with ffmpeg from pictures drawn with numpy, so nothing is downloaded or committed.
"""

import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

np = pytest.importorskip("numpy")  # the checker runs on OMA's Python, which has numpy; a bare test env may not

CHECK = (Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions" / "physical-product-video" / "scripts"
         / "check_video.py")
FFMPEG = shutil.which("ffmpeg")
pytestmark = pytest.mark.skipif(FFMPEG is None or shutil.which("ffprobe") is None, reason="ffmpeg is not installed")

W, H, FPS = 216, 384, 30
ENCODE = ("-c:v", "libx264", "-preset", "ultrafast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart")
TONE = "sine=frequency=330:sample_rate=48000,volume=6dB"
CREDITS = '# Credits\n\n- Music: "Paper Boats" by Ada Lindqvist (https://music.example/paper-boats). Licence: CC BY 4.0\n'


def _ffmpeg(*args, **kwargs):
    subprocess.run([FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True,
                   timeout=120, **kwargs)


def _picture(seed, w=W, h=H):
    """A still with a ground, large shapes and small detail, different for every seed."""
    rng = np.random.default_rng(seed)
    pic = np.empty((h, w, 3), np.uint8)
    pic[:] = rng.integers(60, 200, 3)
    for _ in range(14):
        x, y = rng.integers(0, w - 20), rng.integers(0, h - 20)
        pic[y:y + rng.integers(15, h // 3), x:x + rng.integers(15, w // 2)] = rng.integers(0, 255, 3)
    return pic


def _write(path, frames, *extra):
    """Encode drawn frames, with a steady tone as the sound."""
    args = [FFMPEG or "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
            "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-f", "lavfi", "-i", TONE, "-shortest", *extra, *ENCODE,
            "-c:a", "aac", str(path)]
    subprocess.run(args, input=b"".join(f.tobytes() for f in frames), check=True, timeout=180)
    return path


def _moving(seconds, scene=2.0, pictures=(1, 2, 3, 4, 5, 6), size=60):
    """Scenes in which three blocks travel on their own paths over a ground that also drifts."""
    grounds = {n: _picture(n) for n in pictures}
    for i in range(int(seconds * FPS)):
        t = i / FPS
        n = pictures[int(t / scene) % len(pictures)]
        frame = np.roll(grounds[n], int(t * 6), axis=1)
        for k in range(3):
            x = int((W - size) * (0.5 + 0.5 * np.sin(t * (1.6 + 0.5 * k) + k * 2 + n)))
            y = int((H - size) * (0.5 + 0.5 * np.cos(t * (1.3 + 0.4 * k) + k)))
            frame[y:y + size, x:x + size] = ((250, 250, 250), (20, 20, 20), (240, 90, 30))[k]
        yield frame


def _stills(tmp_path, filters, seconds, cards=5, sound=TONE, seeds=None):
    """A slideshow: each card is one picture, moved only by the ffmpeg filter it is given."""
    inputs, graph = [], ""
    for k, seed in enumerate(seeds or range(10, 10 + cards)):
        still = tmp_path / f"card-{k}.ppm"
        pic = _picture(seed, W * 4, H * 4)
        still.write_bytes(b"P6 %d %d 255\n" % (W * 4, H * 4) + pic.tobytes())
        inputs += ["-loop", "1", "-framerate", str(FPS), "-t", str(seconds), "-i", still]
        graph += f"[{k}:v]{filters},setsar=1,trim=duration={seconds},setpts=PTS-STARTPTS,format=yuv420p[v{k}];"
    graph += "".join(f"[v{k}]" for k in range(cards)) + f"concat=n={cards}:v=1:a=0[v]"
    out = tmp_path / "stills.mp4"
    _ffmpeg(*inputs, "-f", "lavfi", "-i", sound, "-filter_complex", graph, "-map", "[v]", "-map", f"{cards}:a",
            "-t", seconds * cards, *ENCODE, "-c:a", "aac", out)
    return out


@pytest.fixture(scope="module")
def checker():
    """The checker as a module, to ask one gate without reading the whole film again."""
    spec = importlib.util.spec_from_file_location("oma_check_video", CHECK)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look their module up
    spec.loader.exec_module(module)
    yield module
    del sys.modules[spec.name]


def _reasons(gate):
    return " | ".join(f"{at}: {why}" for at, why in gate.fails)


def _run(*args):
    return subprocess.run([sys.executable, "-I", str(CHECK), *map(str, args)], capture_output=True, text=True,
                          timeout=240, check=False)


def _check(video, *extra, kind="reel"):
    run = _run(video, "--format", kind, "--json", *extra)
    assert run.returncode in {0, 1}, run.stderr
    verdict = json.loads(run.stdout)
    assert run.returncode == (0 if verdict["pass"] else 1)
    return verdict


def _why(verdict, gate):
    return " | ".join(f"{f['at']}: {f['why']}" for f in verdict["gates"][gate]["fails"])


@pytest.fixture(scope="module")
def film(tmp_path_factory):
    """A film that moves, changes and sounds, at the real size, with its credits beside it."""
    folder = tmp_path_factory.mktemp("film")
    _write(folder / "film.mp4", _moving(12), "-vf", "scale=1080:1920:flags=neighbor")
    (folder / "CREDITS.md").write_text(CREDITS)
    return folder / "film.mp4"


def test_a_film_that_moves_and_sounds_passes_every_gate(film):
    verdict = _check(film)
    assert verdict["pass"], verdict["fails"]
    run = _run(film, "--format", "reel")
    assert run.returncode == 0
    for gate in ("file", "sound", "motion", "pace", "variety", "framing", "opening", "layout"):
        assert f"PASS {gate}" in run.stdout


ZOOM = f"zoompan=z='1+0.0008*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={W}x{H}:fps={FPS}"
PAN = f"crop=iw*0.8:ih*0.8:x='(iw-ow)*t/3':y=0,scale={W}:{H}"


@pytest.mark.parametrize("move", [ZOOM, PAN, f"scale={W}:{H}"], ids=["zoom", "pan", "still"])
def test_a_slideshow_fails_motion_however_the_stills_are_moved(tmp_path, move):
    verdict = _check(_stills(tmp_path, move, 3))
    motion = verdict["gates"]["motion"]
    assert not motion["pass"]
    assert motion["measured"]["still_share"] > 0.9
    assert "still picture" in _why(verdict, "motion")


def test_crossfades_between_stills_are_not_motion(tmp_path):
    a, b = _picture(1).astype(float), _picture(2).astype(float)

    def frames():
        for i in range(12 * FPS):
            t = i / FPS % 4  # a, fade, b, fade
            mix = min(1, max(0, t - 1)) if t < 3 else 4 - t
            yield (a * (1 - mix) + b * mix).astype(np.uint8)
    verdict = _check(_write(tmp_path / "fades.mp4", frames()))
    assert verdict["gates"]["motion"]["measured"]["still_share"] > 0.9
    assert not verdict["gates"]["motion"]["pass"]


def test_a_long_dead_hold_fails_with_its_time(tmp_path):
    frames = list(_moving(12))
    frames[4 * FPS:9 * FPS] = [frames[4 * FPS]] * (5 * FPS)
    why = _why(_check(_write(tmp_path / "hold.mp4", frames)), "motion")
    assert "nothing moves at all" in why
    assert "0:04." in why or "0:03." in why


def test_motion_with_nothing_new_fails_pace(tmp_path):
    ground = _picture(3)

    def frames():
        for i in range(12 * FPS):
            frame = ground.copy()
            x = int(80 + 12 * np.sin(i / 5))
            frame[180:210, x:x + 40] = 255
            yield frame
    verdict = _check(_write(tmp_path / "loop.mp4", frames()))
    assert verdict["gates"]["motion"]["pass"], _why(verdict, "motion")
    assert "nothing new on screen" in _why(verdict, "pace")
    assert "the same picture" in _why(verdict, "variety")


def test_a_still_opening_fails_pace(tmp_path):
    frames = list(_moving(12))
    frames[:int(2.5 * FPS)] = [frames[0]] * int(2.5 * FPS)
    assert "opening" in _why(_check(_write(tmp_path / "late.mp4", frames)), "pace")


def test_two_framings_taking_turns_fail_variety_but_not_pace(tmp_path):
    a, b = _picture(1), _picture(2)

    def frames():
        for i in range(12 * FPS):
            frame = (a, b)[i // (2 * FPS) % 2].copy()
            x = int(80 + 12 * np.sin(i / 5))
            frame[180:210, x:x + 40] = 255
            yield frame
    verdict = _check(_write(tmp_path / "turns.mp4", frames()))
    assert verdict["gates"]["pace"]["pass"], _why(verdict, "pace")
    assert verdict["gates"]["variety"]["measured"]["pictures"] == 2
    assert not verdict["gates"]["variety"]["pass"]


@pytest.mark.parametrize("sound, reason", [
    (None, "there is no sound"),
    ("anullsrc=r=48000:cl=stereo", "the sound stream is silent"),
    (f"{TONE},volume=0:enable='between(t,4,7)'", "s of silence"),
    (f"{TONE},volume=-20dB", "LUFS"),
    (f"{TONE},volume=14dB", "clips"),
    ("sine=frequency=330:duration=8,volume=6dB", "0:08.0-0:12.0"),
], ids=["none", "silent", "gap", "quiet", "loud", "runs-out"])
def test_sound_must_be_heard_from_start_to_end(checker, film, tmp_path, sound, reason):
    out = tmp_path / "sound.mp4"
    if sound is None:
        _ffmpeg("-i", film, "-an", "-c:v", "copy", "-movflags", "+faststart", out)
    else:
        _ffmpeg("-i", film, "-f", "lavfi", "-i", sound, "-map", "0:v", "-map", "1:a", "-t", "12", "-c:v", "copy", "-c:a",
                "aac", "-movflags", "+faststart", out)
    info = checker.probe(str(out))
    assert reason in _reasons(checker.check_sound(str(out), info, str(film.parent / "CREDITS.md")))
    assert not checker.check_file(info, checker.VERTICAL, None).fails


def test_a_film_that_only_lacks_sound_fails_only_sound(film, tmp_path):
    out = tmp_path / "mute.mp4"
    _ffmpeg("-i", film, "-an", "-c:v", "copy", "-movflags", "+faststart", out)
    verdict = _check(out, "--credits", film.parent / "CREDITS.md")
    assert [g for g, v in verdict["gates"].items() if not v["pass"]] == ["sound"]


def test_a_short_breath_in_the_music_is_allowed(checker, film, tmp_path):
    out = tmp_path / "breath.mp4"
    _ffmpeg("-i", film, "-f", "lavfi", "-i", f"{TONE},volume=0:enable='between(t,5,5.8)'", "-map", "0:v", "-map", "1:a",
            "-t", "12", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", out)
    assert not checker.check_sound(str(out), checker.probe(str(out)), str(film.parent / "CREDITS.md")).fails


@pytest.mark.parametrize("text, names", [
    (CREDITS, True),
    ("## Music\n\nPaper Boats, Ada Lindqvist\n", True),
    ("Track: Paper Boats. No attribution required.", True),
    ("", False),
    ("# Credits\nNo music or sound.\n", False),
    ("## Music\n- none\n", False),
    ("- Music: public/music/bed.mp3 (TODO: write its title)", False),
    ("Photos by Ada Lindqvist\n", False),
    (None, False),
])
def test_credits_name_the_music(checker, film, tmp_path, text, names):
    credits = tmp_path / "CREDITS.md"
    if text is not None:
        credits.write_text(text)
    gate = checker.check_sound(str(film), checker.probe(str(film)), str(credits))
    assert ("CREDITS.md" in _reasons(gate)) is not names


def test_the_file_gate_names_each_thing_to_encode_again(checker, film, tmp_path):
    out = tmp_path / "wrong.mp4"
    _ffmpeg("-i", film, "-t", "6", "-r", "25", "-vf", "scale=540:960", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt",
            "yuv444p", "-c:a", "copy", out)
    why = _reasons(checker.check_file(checker.probe(str(out)), checker.VERTICAL, None))
    for reason in ("540x960", "yuv444p", "25.00 fps", "+faststart", "10 to 30 s"):
        assert reason in why


def test_a_vertical_film_is_no_youtube_film(film):
    why = _why(_check(film, kind="youtube"), "file")
    assert "1920x1080" in why
    assert "30 to 180 s" in why


def test_a_reel_too_heavy_for_the_preview_fails(checker, film, tmp_path):
    heavy = tmp_path / "heavy.mp4"
    padding = 100 * 1024 * 1024
    heavy.write_bytes(film.read_bytes() + padding.to_bytes(4, "big") + b"free")
    with open(heavy, "ab") as handle:
        handle.truncate(heavy.stat().st_size + padding - 8)
    assert "at most 100 MB" in _reasons(checker.check_file(checker.probe(str(heavy)), checker.VERTICAL, None))


def test_the_cover_has_the_films_shape_and_a_picture(checker, film, tmp_path):
    pytest.importorskip("PIL")
    good, wide, flat = tmp_path / "good.jpg", tmp_path / "wide.jpg", tmp_path / "flat.jpg"
    _ffmpeg("-i", film, "-frames:v", "1", good)
    _ffmpeg("-i", film, "-frames:v", "1", "-vf", "scale=1920:1080", wide)
    _ffmpeg("-f", "lavfi", "-i", "color=c=gray:size=1080x1920", "-frames:v", "1", flat)
    assert _check(film, "--cover", good)["gates"]["file"]["pass"]

    def why(cover):
        return _reasons(checker.check_file(checker.probe(str(film)), checker.VERTICAL, str(cover)))
    assert "1920x1080" in why(wide)
    assert "one flat colour" in why(flat)
    assert "not a readable picture" in why(tmp_path / "none.jpg")


def test_wrong_use_and_unreadable_files_exit_2(film, tmp_path):
    noise = tmp_path / "noise.mp4"
    noise.write_bytes(b"not a video at all" * 100)
    for args in ((film,), (film, "--format", "story"), (tmp_path / "gone.mp4", "--format", "reel"),
                 (noise, "--format", "reel")):
        run = _run(*args)
        assert run.returncode == 2, args
        assert run.stderr


# ------------------------------------------------------------------------------------------- framing, opening, layout

SMALL_W, SMALL_H = 144, 256  # the size the checker reads a vertical film at
CREAM, PANEL, LIME, NAVY = (242, 238, 230), (232, 218, 204), (160, 215, 30), (40, 50, 90)


def _product(w, h, colour, scale=1):
    """A shaded, textured thing with holes: what a photo of a product looks like to the checker."""
    y, x = np.mgrid[0:h, 0:w] / scale
    wave = 26 * np.sin(x / 2.3) * np.cos(y / 2.9) + 14 * np.sin((x + 2 * y) / 7)
    return np.clip(np.array(colour) + wave[..., None], 0, 255).astype(np.uint8)


def _scene(box=None, colour=LIME, back=CREAM, panel=None, words=None, scale=1):
    """One composed frame: a product in `box`, in a flat `panel`, with a line of small words. Boxes: x, y, w, h."""
    frame = np.empty((SMALL_H * scale, SMALL_W * scale, 3), np.uint8)
    frame[:] = back
    if panel:
        x, y, w, h = (v * scale for v in panel)
        frame[y:y + h, x:x + w] = PANEL
    if box:
        x, y, w, h = (v * scale for v in box)
        frame[y:y + h, x:x + w] = _product(w, h, colour, scale)
    if words:
        x, y, w, seed = words
        ink = np.random.default_rng(seed).random((8, w)) > 0.5
        frame[y * scale:(y + 8) * scale, x * scale:(x + w) * scale][np.kron(ink, np.ones((scale, scale), bool))] = 20
    return frame


def _big_type():
    """Two lines of heavy letters with wide, flat strokes that take up most of the frame."""
    frame = _scene()
    for y in (30, 138):
        for x in (10, 80):
            frame[y:y + 88, x:x + 54] = 20
            frame[y + 24:y + 64, x + 18:x + 36] = CREAM
    return frame


def _row():
    """Four small products side by side: together they span the frame, and most of it is empty."""
    frame = _scene(words=(30, 50, 80, 1))
    for x in range(0, SMALL_W, 36):
        frame[150:182, x:x + 34] = _product(34, 32, LIME)
    return frame


def _dim_shot():
    """A softly lit full-screen shot: detail in a few small places, and shading everywhere else."""
    frame = _scene(**FULL)
    y, x = np.mgrid[0:SMALL_H, 0:SMALL_W]
    shade = np.clip(np.stack([60 + 50 * np.sin(x / 70 + y / 90)] * 3, -1), 0, 255).astype(np.uint8)
    lit = (y // 26 + x // 24) % 2 == 0
    return np.where(lit[..., None], frame, shade)


SMALL_CARD = {"box": (45, 95, 54, 40), "panel": (28, 80, 88, 80), "words": (28, 50, 70, 1)}
FULL = {"box": (0, 0, SMALL_W, SMALL_H)}
WIDE = {"box": (4, 90, 136, 90), "words": (30, 50, 80, 1)}


def _film(checker, *stretches):
    """A film as the picture gates see it: (seconds, frame) after (seconds, frame)."""
    film = checker.Watch()
    for seconds, frame in stretches:
        film.looks += [checker.look(frame)] * round(seconds / checker.STEP)
    film.count = len(film.looks) * checker.LOOK
    return film


@pytest.mark.parametrize("frame", [_scene(**SMALL_CARD), _row()], ids=["card", "row"])
def test_small_products_in_an_empty_frame_fail_framing_with_their_time(checker, frame):
    film = _film(checker, (4, _scene(**FULL)), (4, frame), (8, _scene(**FULL)))
    gate = checker.check_framing(film, True)
    assert [at for at, _ in gate.fails] == ["0:04.0-0:08.0"]
    assert "of the frame is empty" in _reasons(gate)


@pytest.mark.parametrize("frame", [
    _scene(**FULL), _scene(**WIDE), _big_type(), _scene(box=(45, 15, 54, 225)),
    _dim_shot(),
], ids=["full-screen", "across-the-frame", "big-type", "tall-bottle", "dim-shot"])
def test_a_large_picture_or_big_type_passes_framing(checker, frame):
    gate = checker.check_framing(_film(checker, (12, frame)), True)
    assert not gate.fails, gate.fails


def test_a_short_moment_of_empty_space_is_allowed_but_not_again_and_again(checker):
    full, small = (3, _scene(**FULL)), (2, _scene(**SMALL_CARD))
    assert not checker.check_framing(_film(checker, full, small, full, small, full), True).fails
    often = checker.check_framing(_film(checker, small, (1.5, full[1]), small, (1.5, full[1]), small), True)
    assert "whole film: the picture is small" in _reasons(often)


def test_a_third_that_stays_bare_fails_and_an_almost_empty_one_warns(checker):
    top_half = {"box": (0, 0, SMALL_W, 150)}
    bare = checker.check_framing(_film(checker, (12, _scene(**top_half))), True)
    assert "the bottom third has nothing in it" in _reasons(bare)
    sparse = checker.check_framing(_film(checker, (12, _scene(**top_half, words=(30, 210, 80, 1)))), True)
    assert not sparse.fails
    assert any("bottom third" in why for _, why in sparse.warns)


def test_a_wide_film_only_gets_warnings_for_its_framing(checker):
    gate = checker.check_framing(_film(checker, (12, _scene(**SMALL_CARD))), False)
    assert gate.warns
    assert not gate.fails


@pytest.mark.parametrize("box", [WIDE["box"], (0, 90, SMALL_W, 130)], ids=["wide", "large"])
def test_one_arrangement_in_other_colours_fails_layout(checker, box):
    colours = ((LIME, (230, 208, 202)), (NAVY, CREAM), ((200, 170, 140), (170, 190, 170)))
    looks = [(3, _scene(box=box, words=(30, 50, 80, n), colour=colour, back=back))
             for n, (colour, back) in enumerate(colours)]
    gate = checker.check_layout(_film(checker, *looks), True)
    assert gate.measured["same_layout"] == 3
    assert "0:00.0-0:03.0, 0:03.0-0:06.0, 0:06.0-0:09.0" in _reasons(gate)
    assert not checker.check_layout(_film(checker, *looks), False).fails


def test_other_arrangements_and_full_screen_scenes_pass_layout(checker):
    varied = [(3, _scene(**WIDE)), (3, _scene(box=(0, 0, 90, 130), words=(40, 200, 90, 2), back=(170, 190, 170))),
              (3, _scene(box=(60, 120, 84, 136), colour=NAVY, words=(8, 30, 60, 3)))]
    assert not checker.check_layout(_film(checker, *varied), True).fails
    full = [(3, _scene(**FULL, colour=colour)) for colour in (LIME, NAVY, (200, 170, 140))]
    assert not checker.check_layout(_film(checker, *full), True).fails


def test_a_product_that_changes_colour_under_the_same_words_is_one_scene(checker):
    swaps = [(2, _scene(**WIDE, colour=colour)) for colour in (LIME, NAVY, (200, 170, 140))]
    assert checker.check_layout(_film(checker, *swaps), True).measured["scenes"] == 1


def _blurred(frame, reach=24):
    for axis in (0, 1):
        total = np.cumsum(np.pad(frame.astype(float), [(reach, reach) if a == axis else (0, 0) for a in range(3)],
                                 mode="edge"), axis)
        frame = (np.take(total, range(2 * reach, total.shape[axis]), axis)
                 - np.take(total, range(total.shape[axis] - 2 * reach), axis)) / (2 * reach)
        frame = np.pad(frame, [(0, 1) if a == axis else (0, 0) for a in range(3)], mode="edge")[
            tuple(slice(0, n) for n in (SMALL_H * 4, SMALL_W * 4, 3))]
    return frame.astype(np.uint8)


def _opening(checker, path, *stretches):
    """The verdict on an opening made of (frames, frame) after (frames, frame), at four times the small size."""
    frames = b"".join(frame.tobytes() * count for count, frame in stretches)
    subprocess.run([FFMPEG or "ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s",
                    f"{SMALL_W * 4}x{SMALL_H * 4}", "-r", str(FPS), "-i", "-", *ENCODE, str(path)], input=frames,
                   check=True, timeout=120)
    return checker.check_opening(str(path), checker.probe(str(path)), True)


def test_the_first_frame_must_be_there_sharp_and_large(checker, tmp_path):
    steps = _scene(**WIDE, scale=4)
    steps[400:680:40, 40:540] = 20  # hard edges, as a product has
    soft, blank, small = _blurred(steps), _scene(scale=4), _scene(**SMALL_CARD, scale=4)
    out = tmp_path / "opening.mp4"
    good = _opening(checker, out, (45, steps))
    assert not good.fails and not good.warns
    assert "the first frame is blank" in _reasons(_opening(checker, out, (6, blank), (39, steps)))
    assert "the first frame is blurred" in _reasons(_opening(checker, out, (10, soft), (35, steps)))
    assert "the opening picture covers" in _reasons(_opening(checker, out, (45, small)))
    landing = _opening(checker, out, (14, steps), (6, soft), (25, steps))
    assert not landing.fails
    assert [at for at, _ in landing.warns] == ["0:00.5-0:00.7"]


def test_warnings_are_reported_and_do_not_change_the_verdict(checker, capsys):
    gate = checker.Gate("measured")
    gate.warn("0:01.0", "worth a look")
    assert checker.report({"framing": gate}, "film.mp4", "reel", False)
    assert "WARN framing 0:01.0: worth a look" in capsys.readouterr().out
    assert checker.report({"framing": gate}, "film.mp4", "reel", True)
    verdict = json.loads(capsys.readouterr().out)
    assert verdict["pass"] and verdict["warns"] and not verdict["fails"]
    assert verdict["gates"]["framing"]["warns"] == [{"at": "0:01.0", "why": "worth a look"}]


# ------------------------------------------------------------------------- gaps, holds, one place, pictures to look at


@pytest.mark.parametrize("empty, verdict", [(2, None), (4, "warns"), (9, "fails")], ids=["a-cut", "a-flash", "a-gap"])
def test_an_empty_frame_between_two_scenes_is_named_with_its_time(checker, tmp_path, empty, verdict):
    """The film is watched eight times a second; a hole of a tenth of a second needs every frame."""
    frames = list(_moving(6))
    frames[3 * FPS:3 * FPS + empty] = [np.full((H, W, 3), (30, 120, 235), np.uint8)] * empty
    out = _write(tmp_path / "gap.mp4", frames)
    film = checker.watch(str(out), checker.probe(str(out)))
    for vertical in (True, False):
        gate = checker.check_framing(film, vertical)
        named = {kind: [at for at, why in getattr(gate, kind) if "an empty frame" in why] for kind in ("fails", "warns")}
        assert [kind for kind, times in named.items() if times] == ([verdict] if verdict else []), named
        assert all(at.startswith("0:03.0-") for times in named.values() for at in times)


def test_a_sky_or_a_dim_shot_is_no_gap(checker):
    y, x = np.mgrid[0:SMALL_H, 0:SMALL_W]
    sky = np.stack([90 + y * 0.4, 140 + y * 0.3, 220 + 0 * x], -1).astype(np.uint8)
    assert checker.is_flat(np.full((SMALL_H, SMALL_W, 3), CREAM, np.uint8))
    assert not any(checker.is_flat(frame) for frame in (sky, _dim_shot(), _scene(**SMALL_CARD)))


def _disc(radius, back=(232, 98, 44)):
    """A large flat shape, drawn with soft edges so that it can grow by less than a pixel."""
    y, x = np.mgrid[0:SMALL_H, 0:SMALL_W]
    ink = np.clip(radius - np.hypot(y - SMALL_H / 2, x - SMALL_W / 2) + 0.5, 0, 1)[..., None]
    return (np.array(back) * (1 - ink) + np.array((53, 51, 46)) * ink).astype(np.uint8)


def _watched(checker, frames):
    film = checker.Watch()
    for frame in frames:
        film.see(frame)
    film.end()
    return film


@pytest.mark.parametrize("swell, warns", [(0.0, True), (0.6, True), (24.0, False)], ids=["still", "creeping", "growing"])
def test_a_closing_that_only_swells_slowly_is_named(checker, swell, warns):
    """`swell` is in small pixels a second. The film before it moves."""
    moving = [_disc(20 + 14 * (i % 4)) for i in range(4 * checker.FPS)]
    closing = [_disc(40 + swell * i / checker.FPS) for i in range(2 * checker.FPS)]
    gate = checker.check_motion(_watched(checker, moving + closing))
    assert any("the closing hardly moves" in why for _, why in gate.warns) is warns, gate.warns
    assert not gate.fails


def _outlined(x, y, ink, back):
    """A thin-lined square, the way a line icon looks, at one place of the frame."""
    frame = np.full((SMALL_H, SMALL_W, 3), back, np.uint8)
    frame[y:y + 70, x:x + 70] = ink
    frame[y + 5:y + 65, x + 5:x + 65] = back
    return frame


def test_a_subject_that_keeps_its_place_in_other_colours_is_named(checker):
    colours = [((53, 51, 46), back) for back in ((232, 98, 44), (197, 230, 85), (255, 143, 80))]
    colours += [((247, 245, 241), back) for back in ((31, 127, 235), (147, 92, 255), (32, 120, 69))]
    held = [_outlined(36, 90, *c) for c in colours for _ in range(checker.FPS)]
    places = ((2, 4), (70, 180), (36, 90), (0, 180), (70, 10), (20, 50))
    moved = [_outlined(*at, *c) for at, c in zip(places, colours) for _ in range(checker.FPS)]
    named = checker.check_layout(_watched(checker, held), True)
    assert named.measured["same_place_share"] > 0.9
    assert any("one subject keeps its place" in why for _, why in named.warns)
    other = checker.check_layout(_watched(checker, moved), True)
    assert not any("keeps its place" in why for _, why in other.warns), other.warns


def test_looks_writes_every_change_of_scene_and_the_closing_without_a_verdict(film, tmp_path):
    folder = tmp_path / "looks"
    run = _run(film, "--looks", folder)
    assert run.returncode == 0, run.stderr
    names = sorted(p.name for p in folder.iterdir())
    assert names[0] == "closing.jpg" and names[1:] == [f"joins-{n}.jpg" for n in range(1, len(names))]  # no rows stay behind
    rows = [int(m) * 60 + float(s) for line in run.stdout.splitlines() if "joins-" in line
            for m, s in re.findall(r"(\d+):(\d\d\.\d)", line)]
    for cut in (2, 4, 6, 8, 10):  # a row shows 0.4 s before its time and a third of a second after it
        assert any(at - 0.4 <= cut <= at + 0.34 for at in rows), (cut, rows)
    assert "PASS" not in run.stdout
