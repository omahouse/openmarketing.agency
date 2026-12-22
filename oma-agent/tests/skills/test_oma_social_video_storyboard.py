"""Behaviour contracts of social-video's storyboard: every mistake is found at once and said with its fix, and a good
storyboard becomes a plan whose cuts sit on the beat. No network, no picture library, no render."""

import copy
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

FUNCTION = Path(__file__).resolve().parents[2] / "oma-bundle" / "skills" / "functions" / "social-video"
sys.path.insert(0, str(FUNCTION / "scripts"))

from sv import brand as brands
from sv import storyboard as sb
import itertools

PHOTOS = ["mug-blue", "mug-sand", "mug-moss", "mug-detail", "kitchen"]
SETS = ["clay", "sky", "dark"]
GOOD = {
    "format": "short", "brand": "brand", "music": "warm acoustic", "scenes": [
        {"type": "drop", "photo": "mug-blue", "words": "Your *morning* mug.", "seconds": 2.4},
        {"type": "closeup", "photo": "mug-detail", "words": "Glazed by hand", "seconds": 2.2},
        {"type": "swap", "photo": ["mug-blue", "mug-sand", "mug-moss"], "words": "Pick a glaze", "labels": ["Blue", "Sand", "Moss"], "seconds": 4},
        {"type": "photo", "photo": "kitchen", "words": "Big enough for soup", "seconds": 2.4},
        {"type": "end", "photo": "mug-blue", "words": "Which one is yours?", "more": "tidewell.example", "seconds": 2.8},
    ],
}


def board(**changes):
    return {**copy.deepcopy(GOOD), **changes}


def with_scene(n, **changes):
    data = copy.deepcopy(GOOD)
    data["scenes"][n].update(changes)
    data["scenes"][n] = {k: v for k, v in data["scenes"][n].items() if v is not None}
    return data


def mistakes(data):
    with pytest.raises(sb.Mistakes) as e:
        sb.check(data, PHOTOS, SETS)
    return e.value.list


def test_a_good_storyboard_passes_and_photo_names_may_carry_a_folder_or_ending():
    made = sb.check(with_scene(0, photo="images/mug-blue.webp"), PHOTOS, SETS)
    assert [s.type for s in made.scenes] == ["drop", "closeup", "swap", "photo", "end"]
    assert made.scenes[0].photos == ["mug-blue"]
    assert made.seconds == pytest.approx(13.8)


@pytest.mark.parametrize("data, says", [
    (with_scene(0, type="dorp"), ['scene 1: there is no scene type "dorp"', 'Did you mean "drop"?']),
    (with_scene(0, colour="red"), ['"colour" is not a field here', "Use only: type, photo, words"]),
    (with_scene(0, x=40), ['"x" is not a field here']),
    (with_scene(0, words="A mug that is glazed by hand in our own kiln"), ["characters, at most 34 fit", "Shorten"]),
    (with_scene(0, words=None), ['"words" is missing']),
    (with_scene(0, words="Start *with the* mug"), ["one single word with stars"]),
    (with_scene(0, words="Morning \U0001f600"), ["emoji"]),
    (with_scene(0, photo="mug-blu"), ['there is no photo "mug-blu"', 'Did you mean "mug-blue"?']),
    (with_scene(0, photo=None), ['"photo" is missing']),
    (with_scene(2, photo="mug-blue", labels=["Blue"]), ["takes 2 to 4 photos, you gave 1"]),
    (with_scene(2, photo=["mug-blue", "mug-blue"], labels=["Blue", "Blue"]), ["same photo more than once"]),
    (with_scene(2, labels=["Blue"]), ["one short label per photo (3)"]),
    (with_scene(2, labels=["Blue", "Sand", "Moss from the north"]), ["at most 14 fit"]),
    (with_scene(0, seconds="2.4"), ["Give a number from 1.8 to 5"]),
    (with_scene(0, seconds=9), ["9 seconds; this scene works from 1.8 to 5"]),
    (with_scene(4, seconds=2.4, words="Which one of them is yours today", more="tidewell.example"), ["too short to read"]),
    (with_scene(0, set="purple"), ["name of a brand colour", "clay, sky, dark"]),
    (with_scene(1, type="drop", photo="mug-sand"), ['scenes 1 and 2 are both "drop"', "Put another type between them"]),
    (board(music=""), ["There is no music", "mood words"]),
    (board(format="story"), ['"format" must be one of: reel, short, youtube']),
    (board(title="Mugs"), ['"title" is not a field of the storyboard']),
    (board(scenes=[]), ['"scenes" must be a list']),
    (board(scenes=GOOD["scenes"][:4]), ['The last scene must be "end"', "4 scenes; a short needs at least 5"]),
    (board(scenes=[GOOD["scenes"][-1], *GOOD["scenes"]]), ['Use "end" once']),
])
def test_each_mistake_is_said_with_its_fix(data, says):
    text = "\n".join(mistakes(data))
    for part in says:
        assert part in text


def test_all_mistakes_come_at_once():
    data = with_scene(0, type="dorp")
    data["scenes"][1]["photo"] = "nowhere"
    data["scenes"][3]["speed"] = 2
    data["music"] = None
    assert len(mistakes(data)) >= 4


def test_length_and_variety_belong_to_the_format():
    long = "\n".join(mistakes(board(format="youtube")))
    assert "a youtube is 30 to 180" in long and "at least 10" in long and "different scene types" in long
    slow = copy.deepcopy(GOOD)
    slow["scenes"] = [{**s, "seconds": 5} for s in slow["scenes"][:4]] + [
        {"type": "slide", "photo": "mug-sand", "words": "Thick walls", "seconds": 5}, {"type": "float", "photo": "mug-moss", "words": "Still light", "seconds": 5},
        {**GOOD["scenes"][4], "seconds": 5}]
    assert any("35 seconds; a short is 10 to 30" in m and "fewer seconds" in m for m in mistakes(slow))


def test_the_same_photo_everywhere_is_a_mistake():
    data = copy.deepcopy(GOOD)
    data["scenes"] = [{"type": t, "photo": "mug-blue", "words": w, "seconds": 2.6}
                      for t, w in (("drop", "One"), ("closeup", "Two"), ("slide", "Three"), ("float", "Four"), ("end", "Five"))]
    text = "\n".join(mistakes(data))
    assert "Only 1 different photos, at least 3" in text and "scenes 1, 2 and 3 all show mug-blue" in text


def test_a_step_says_what_is_done():
    step = {"type": "step", "photo": "mug-sand", "words": "Rinse it warm", "seconds": 3.5}
    data = board(scenes=[*GOOD["scenes"][:4], step, GOOD["scenes"][4]])
    assert any('"action" must say what is done: wash' in m for m in mistakes(data))
    step.update(action="wash", number=1)
    assert sb.check(data, PHOTOS, SETS).scenes[4].action == "wash"


class Prepared:
    def __init__(self, cut=True, why="", parts=()):
        self.cut, self.why, self.parts = cut, why, list(parts)


def test_a_photo_that_cannot_be_cut_out_is_kept_for_whole_photo_scenes():
    made = sb.check(with_scene(0, photo="kitchen"), PHOTOS, SETS)
    ready = {n: Prepared() for n in PHOTOS} | {"kitchen": Prepared(False, "the product runs out of the picture")}
    with pytest.raises(sb.Mistakes) as e:
        sb.check_photos(made, ready)
    assert len(e.value.list) == 1  # scene 4 shows the same photo whole, and that is fine
    assert "scene 1 (drop): kitchen can't be cut out: the product runs out of the picture" in e.value.list[0]
    assert "mug-blue" in e.value.list[0]


def test_snap_needs_parts_on_the_photo():
    made = sb.check(with_scene(1, type="snap", photo="mug-moss", seconds=2.6), PHOTOS, SETS)
    with pytest.raises(sb.Mistakes, match="Use one of: mug-sand"):
        sb.check_photos(made, {n: Prepared(parts=[{}] if n == "mug-sand" else []) for n in PHOTOS})


def test_a_broken_file_is_explained(tmp_path):
    file = tmp_path / "storyboard.json"
    with pytest.raises(sb.Mistakes, match="There is no storyboard"):
        sb.read(file)
    file.write_text('{"format": "short",\n "scenes": [}', encoding="utf-8")
    with pytest.raises(sb.Mistakes, match="not valid JSON at line 2"):
        sb.read(file)


# ---------------------------------------------------------------------------------------- the brand record


def record(tmp_path, text):
    folder = tmp_path / "brand"
    (folder / "images").mkdir(parents=True)
    for name in ("mug-blue.jpg", "mug-sand.webp"):
        (folder / "images" / name).write_bytes(b"x")
    (folder / "config.yaml").write_text(text, encoding="utf-8")
    return folder


COLOURS = "palette: {ink: '#1d1433', paper: '#fffaf2', danger: '#c01818', clay: '#d9896a', sky: '#8fc7ff', line: '#dddddd'}\n"


def test_the_brand_comes_from_its_record(tmp_path):
    folder = record(tmp_path, "name: Tidewell\nwebsite:\n  url: https://www.tidewell.example/\nimages: [images/mug-blue.jpg, images/gone.jpg]\n" + COLOURS)
    b = brands.load(folder)
    assert (b.name, b.url, list(b.photos), b.ink) == ("Tidewell", "tidewell.example", ["mug-blue"], "#1d1433")
    assert {"clay", "sky"} <= set(b.sets) and not {"danger", "line", "ink"} & set(b.sets)


def test_photos_are_found_when_the_record_does_not_list_them(tmp_path):
    assert set(brands.load(record(tmp_path, "name: Tidewell\n")).photos) == {"mug-blue", "mug-sand"}


@pytest.mark.parametrize("text", [None, "name: [unclosed\n"])
def test_a_missing_or_broken_record_is_explained(tmp_path, text):
    folder = record(tmp_path, text) if text else tmp_path / "nowhere"
    with pytest.raises(brands.NoBrand, match="config.yaml"):
        brands.load(folder)


@pytest.mark.parametrize("product", ["#c5e53c", "#565656", "#dcc9b5", "#2e2b52", "#ffffff"])
def test_every_set_keeps_its_words_readable_and_its_product_apart(tmp_path, product):
    b = brands.load(record(tmp_path, "name: Tidewell\n" + COLOURS))
    used = []
    for _ in range(6):
        s = brands.choose_set(b, product, used)
        assert brands.contrast(s["ink"], s["wall"]) >= brands.WANT_TEXT
        assert brands.distance(s["wall"], product) > 0.1
        assert s["accent"] != "#c01818"  # the colour of errors never decorates
        used.append(s["wall"])
    assert len(set(used)) >= 3
    assert all(a != z for a, z in itertools.pairwise(used))


# ---------------------------------------------------------------------------------------- the plan


def test_cuts_sit_on_the_beat_and_the_film_keeps_its_length():
    pytest.importorskip("numpy")
    from sv import film
    seconds, beat = [2.4, 3.1, 2.6, 4.0, 2.8], 60 / 104
    starts, total = film.on_beats(seconds, beat, 30)
    grid = beat / 2 * film.FPS
    for f in starts[1:]:
        at = (f + film.TURN_LEAD) / grid
        assert abs(at - round(at)) * grid <= 1
    assert starts == sorted(set(starts)) and starts[0] == 0
    assert total / film.FPS == pytest.approx(sum(seconds), abs=beat)
    assert film.on_beats([10, 10, 10.2], 0.7, 30)[1] <= 30 * film.FPS


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_every_scene_with_sound_makes_it_inside_the_scene(tmp_path):
    """The render and the sound read one timing file: what is heard happens while its scene is on screen."""
    kinds = [k for k in sb.KINDS]
    part = {"file": "part-0.webp", "x": 0, "y": 0, "w": 0.1, "h": 0.1}
    scenes = [{"type": k, "from": i * 100, "frames": 100, "action": "wipe", "photos": [{"parts": [part, part, part]}] * max(1, sb.KINDS[k].photos[0])}
              for i, k in enumerate(kinds)]
    code = f"import {{ soundsOf }} from {json.dumps((FUNCTION / 'kit' / 'src' / 'timing.mjs').as_uri())}; console.log(JSON.stringify(soundsOf({json.dumps({'beat': 15, 'scenes': scenes})})))"
    script = tmp_path / "sounds.mjs"
    script.write_text(code, encoding="utf-8")
    run = subprocess.run(["node", str(script)], capture_output=True, text=True, timeout=60, check=True)
    heard = json.loads(run.stdout)
    assert heard and all(0 <= h["frame"] < 100 * len(kinds) for h in heard)
    assert not any(kinds[h["frame"] // 100] == "end" for h in heard)
    from sv import sound
    assert {h["kind"] for h in heard} <= set(sound.EFFECTS)
    chosen = sound.pick_effects(heard, 30, 6, (len(kinds) - 1) * 100 / 30)
    assert 0 < len(chosen) <= 6
    assert all(b[0] - a[0] >= sound.APART for a, b in itertools.pairwise(chosen))


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not installed")
def test_a_stretch_of_music_with_a_long_pause_is_not_used(tmp_path):
    from sv import sound
    file = tmp_path / "track.wav"
    pause = "sine=f=330:r=48000:d=30,volume='if(between(t,5,11),0,1)':eval=frame"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", pause, str(file)], check=True, timeout=60)
    assert not sound.heard_throughout(file, 2, 12)
    assert sound.heard_throughout(file, 14, 12)
    assert not sound.heard_throughout(file, 25, 12)  # the track ends before the film


def test_the_skill_documents_every_scene_and_its_example_passes():
    text = (FUNCTION / "SKILL.md").read_text(encoding="utf-8")
    for name in [*sb.KINDS, *sb.ACTIONS]:
        assert f"`{name}`" in text
    data = json.loads(re.search(r"```json\n(.*?)```", text, re.DOTALL).group(1))
    names = {n for s in data["scenes"] for n in ([s["photo"]] if isinstance(s["photo"], str) else s["photo"])}
    sb.check(data, sorted(names), [])


def test_the_checker_and_the_storyboard_agree_on_length_and_size():
    pytest.importorskip("numpy")
    import importlib.util
    from sv import film
    spec = importlib.util.spec_from_file_location("check_video", FUNCTION / "scripts" / "check_video.py")
    checker = importlib.util.module_from_spec(spec)
    sys.modules["check_video"] = checker
    spec.loader.exec_module(checker)
    for name, fmt in sb.FORMATS.items():
        other = checker.FORMATS[name]
        assert (fmt.width, fmt.height, tuple(fmt.seconds)) == (other.width, other.height, tuple(other.seconds))
        assert other.max_bytes == film.PREVIEW_LIMIT


def test_a_film_that_fits_a_preview_keeps_its_full_quality(tmp_path, monkeypatch):
    from sv import film
    calls = []
    monkeypatch.setattr(film, "run", lambda *args, **_: calls.append(args))
    silent = tmp_path / "silent.mp4"
    with open(silent, "wb") as handle:
        handle.truncate(60 * film.MB)
    assert film.small_enough(silent, 180, tmp_path) == silent and not calls
    with open(silent, "ab") as handle:
        handle.truncate(101 * film.MB)
    assert film.small_enough(silent, 180, tmp_path) != silent and len(calls) == 2
