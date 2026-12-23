"""The cinetic kit's own engine: numbers from frames, and one sound file from what is heard on every frame."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

KIT = Path(__file__).resolve().parents[2] / "oma-bundle/skills/video/cinetic/kit"
NODE = shutil.which("node")
FFMPEG = shutil.which("ffmpeg")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is not installed")


def _node(module, code, cwd=None):
    """What an expression over the module `m` is, through a real node."""
    script = f"const m = await import({json.dumps((KIT / module).as_uri())}); console.log(JSON.stringify({code}));"
    done = subprocess.run([NODE, "--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
                          cwd=cwd, capture_output=True, text=True, timeout=60, check=False)
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)


def test_interpolate_goes_on_outside_its_range_unless_clamped():
    maths = "src/engine/maths.ts"
    assert _node(maths, "[-5, 0, 5, 20, 40].map((f) => m.interpolate(f, [0, 10, 30], [0, 100, 0]))") == [-50, 0, 50, 50, -50]
    clamp = "{ extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }"
    assert _node(maths, f"[-5, 5, 40].map((f) => m.interpolate(f, [0, 10], [2, 4], {clamp}))") == [2, 3, 4]
    refused = "(() => { try { m.interpolate(1, [5, 5], [0, 1]); } catch (e) { return e.message; } })()"
    assert "go up" in _node(maths, refused)


def test_a_spring_starts_and_ends_where_it_is_told():
    start, end, late, stretched, held = _node("src/engine/maths.ts", """[
        m.spring({ frame: 0, fps: 30, from: 3, to: 7 }), m.spring({ frame: 300, fps: 30, from: 3, to: 7 }),
        m.spring({ frame: 10, fps: 30, delay: 10 }), m.spring({ frame: 60, fps: 30, durationInFrames: 60 }),
        Math.max(...Array.from({ length: 90 }, (_, f) => m.spring({ frame: f, fps: 30, config: { damping: 5, overshootClamping: true } })))]""")
    assert (start, late) == (3, 0)
    assert end == pytest.approx(7, abs=1e-3)
    assert stretched == pytest.approx(1, abs=0.01)
    assert held <= 1


def test_chance_is_the_same_on_every_render_and_stays_in_its_range():
    code = """{ r: Array.from({ length: 500 }, (_, i) => m.random(`a${i}`)), again: m.random('a7'),
        n: Array.from({ length: 2000 }, (_, i) => m.noise2D('s' + (i % 9), i * 0.37, i * 0.11)), step: Math.abs(m.noise2D('s', 2, 3) - m.noise2D('s', 2.001, 3)) }"""
    got, second = _node("src/engine/maths.ts", code), _node("src/engine/maths.ts", code)
    assert got == second
    assert all(0 <= v < 1 for v in got["r"]) and got["again"] == got["r"][7]
    assert len(set(got["r"])) > 490
    assert all(-1 <= v <= 1 for v in got["n"]) and max(got["n"]) > 0.4 and min(got["n"]) < -0.4
    assert got["step"] < 0.01


HEARD = """[...Array(10).fill([]), ...Array.from({ length: 10 }, () => [{ src: 'public/tone.wav', start: 5, trim: 3, rate: 2, volume: 0.5 }]), ...Array(10).fill([])]"""


def test_a_sound_that_is_seen_late_is_picked_up_where_it_would_be():
    assert _node("scripts/engine.mjs", f"m.soundRuns({HEARD}, 30)") == [
        {"src": "public/tone.wav", "rate": 2, "first": 10, "at": pytest.approx((3 + 5 * 2) / 30), "volume": [0.5] * 10}]
    part = "Array(4).fill([{ src: 'a.wav', start: 0, trim: 0, rate: 1, volume: 1 }])"
    assert _node("scripts/engine.mjs", f"m.soundRuns({part}, 30, 60).map((r) => r.at)") == [2], "a part of the film starts inside its music"


def test_the_same_sound_twice_at_once_is_heard_twice():
    twice = "Array(3).fill(Array(2).fill({ src: 'a.wav', start: 0, trim: 0, rate: 1, volume: 1 }))"
    assert [len(r["volume"]) for r in _node("scripts/engine.mjs", f"m.soundRuns({twice}, 30)")] == [3, 3]


@pytest.mark.skipif(FFMPEG is None, reason="ffmpeg is not installed")
def test_the_mix_is_as_long_as_the_film_and_sounds_only_where_it_should(tmp_path):
    np = pytest.importorskip("numpy")
    (tmp_path / "public").mkdir()
    subprocess.run([FFMPEG, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=5", "-ac", "2",
                    str(tmp_path / "public/tone.wav")], check=True, timeout=60)
    assert _node("scripts/engine.mjs", f"m.mixSound({json.dumps(str(tmp_path))}, {HEARD}, 30, 'mix.wav')", cwd=tmp_path) == 1
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(tmp_path / "mix.wav"), "-f", "f32le", "-"], check=True, capture_output=True, timeout=60)
    sound = np.frombuffer(raw.stdout, np.float32).reshape(-1, 2)
    assert len(sound) == 48000, "30 frames at 30 a second"
    loud = [float(np.abs(sound[a:b]).max()) for a, b in ((0, 15900), (17000, 31000), (32100, 48000))]
    assert loud[0] == 0 and loud[2] == 0 and loud[1] > 0.03


@pytest.mark.skipif(FFMPEG is None, reason="ffmpeg is not installed")
def test_many_loud_sounds_together_do_not_clip(tmp_path):
    np = pytest.importorskip("numpy")
    (tmp_path / "public").mkdir()
    subprocess.run([FFMPEG, "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1,volume=8", "-ac", "2",
                    str(tmp_path / "public/tone.wav")], check=True, timeout=60)
    heard = "Array(15).fill(Array(6).fill({ src: 'public/tone.wav', start: 0, trim: 0, rate: 1, volume: 1 }))"
    _node("scripts/engine.mjs", f"m.mixSound({json.dumps(str(tmp_path))}, {heard}, 30, 'mix.wav')", cwd=tmp_path)
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", str(tmp_path / "mix.wav"), "-f", "f32le", "-"], check=True, capture_output=True, timeout=60)
    sound = np.frombuffer(raw.stdout, np.float32)
    assert (np.abs(sound) > 0.999).mean() < 0.05, "a clipped sine sits on its ceiling most of the time"
