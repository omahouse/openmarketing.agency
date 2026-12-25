"""Check a finished social video: does it move, sound, change and fill the frame. A slideshow never passes.

Usage:
  python3 -I check_video.py VIDEO.mp4 --format reel|short|youtube [--credits CREDITS.md] [--cover cover.jpg] [--json]
  python3 -I check_video.py VIDEO.mp4 --looks FOLDER   # no check: pictures of every change of scene and of the closing

Prints one PASS or FAIL block per gate, with the time (m:ss.s) and the measured number of everything to fix.
Exit 0: every gate passes. 1: a gate fails. 2: wrong usage, a missing tool or an unreadable file.

  file     H.264 yuv420p, 30 or 60 fps, faststart, the format's size, length and weight (and the cover's shape)
  sound    a sound stream that is heard from start to end at a social loudness, and CREDITS.md naming the music
  motion   how long the picture is still, or one still picture that is only zoomed, panned, turned or faded
  pace     how often something new fills part of the frame, the longest wait for it, and the first 2 seconds
  variety  how many different pictures the film shows, and how much of it one picture takes
  framing  how long the picture is small in an empty frame, whether one third of the frame stays empty, and whether the
           frame is empty between two scenes
  opening  the first frame: not blank, not blurred, its picture large
  layout   how much of the film repeats one arrangement of picture and words with other colours or words

A WARN is worth a look and never changes the exit code: a judgement that good films can also trigger (a closing or a hold
that hardly moves, a subject that keeps its place, a flash of empty frame), and what framing, layout and the size of the
opening picture show in a youtube film (their limits are measured on vertical films).

Flat colour counts as empty even when it is drawn on purpose, so a flat illustration can read as an empty frame.
It cannot see taste or a word that something covers or cuts, and lively captions or a sticker over a still count as motion:
look at the film as well, with --looks.

How a zoomed still is seen: two moments of one shot are laid on each other with the best single zoom, pan, turn and
brightness change of the whole frame. What still differs moved on its own. In a zoomed still nothing does.

Needs ffmpeg and ffprobe (FFMPEG / FFPROBE or the PATH), numpy, and Pillow for --cover. Frames are read small and one
by one, so a long film needs no more memory than a short one. CREDITS.md defaults to the one beside the video.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field, replace
from functools import lru_cache
from typing import NoReturn

os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")  # small matrices: threads only cost memory

try:
    import numpy as np
except ImportError:
    print("check_video.py needs numpy: run it with OMA's own python3.", file=sys.stderr)
    sys.exit(2)

# --------------------------------------------------------------------------------------------- the bar


@dataclass(frozen=True)
class Format:
    width: int
    height: int
    seconds: tuple
    max_bytes: int


PREVIEW_BYTES = 100 * 1024 * 1024  # the largest file a campaign preview shows
VERTICAL = Format(1080, 1920, (10.0, 30.0), PREVIEW_BYTES)
FORMATS = {"reel": VERTICAL, "short": VERTICAL, "youtube": Format(1920, 1080, (30.0, 180.0), PREVIEW_BYTES)}
LENGTH_SLACK = 0.1  # seconds: sound encoders run a few frames past the picture

LOUDNESS = (-20.0, -12.0)  # LUFS, integrated
TRUE_PEAK = -0.9  # dBTP
SILENT_DB = -50.0  # a tenth of a second under this is silent
SILENT_RUN = 1.5  # seconds: a designed breath is shorter
SILENT_SHARE = 0.15

# Calibrated on real films and slideshows; the numbers are shares of the frame (0..1), seconds or changes a minute.
ALIVE = 0.01  # this much of the frame moved on its own within half a second: the moment is alive
FAST = 0.2  # the frame's corners travel this much of its short side in half a second: a camera move, not a slow zoom
MIX = 0.25  # what a mix of two stills may leave unexplained, against how much the two differ
STILL_SHARE = 0.5
STILL_RUN = 3.5
NEW = 0.06  # this much of the frame differs from the last picture: something new
CHANGES_A_MINUTE = 15.0
WAIT = 5.0
HOLD = 2.0  # seconds in which hardly anything moves before the film: worth a look
CLOSING_HOLD = 1.0  # the same at the very end, where the film should still be alive
CREEP = 1.2  # how much an edge may move in half a second and still be standing: a slow swell is no motion
OPENING = 2.0
OPENING_CHANGE = 0.03
PICTURES = 4
ONE_PICTURE = 0.5
SMALL = 0.14  # a picture's share of the frame times how far it spans the width or height: under this it is small
EMPTY = 0.62  # and only a frame this empty is wrong: a dark or softly lit full-screen shot has little detail too
SMALL_RUN = 2.5
SMALL_SHARE = 0.4
BARE = 0.03  # a third of the frame, or the first frame, with less picture and words than this has nothing in it
BARE_SHARE = 0.5
GAP = 0.08  # seconds: one flat colour for longer than this is a hole between two scenes. Good films have none at all
LONG_GAP = 0.2  # and from here nobody takes it for a flash on the beat
FLAT = 12  # grey levels: a cell this close to the ground has nothing in it
SPARSE = 0.2  # a third of the frame with less than this is close to empty: calm films do it too, so it only warns
SPARSE_RUN = 4.0
OPENING_LOOK = 1.5
SOFT = 0.6  # a frame this much less sharp than the same picture a moment later is blurred
SAME_LAYOUT = 0.75  # the overlap of two scenes' picture and words, from which they are one arrangement
LAYOUT_SCENES = 3
LAYOUT_SHARE = 0.3
SAME_PLACE = 0.6  # this much of one frame's outlines, beyond chance, is found again at the same spot
PLACE_SHARE = 0.55  # of the film: varied ones reach 0.37, ones that hold a subject in the middle start at 0.8
OUTLINE = 10  # grey levels a pixel: the edge of a shape
ARRANGED = 0.6  # in a frame fuller than this the picture is all around, and most arrangements overlap

FPS = 8  # frames read a second
LONG_SIDE = 256  # pixels of a frame's long side as read
BLOCK = 8  # pixels: the frame is judged in blocks this size

# --------------------------------------------------------------------------------------------- tools


def stop(msg) -> NoReturn:
    print(msg, file=sys.stderr)
    sys.exit(2)


def tool(name):
    path = os.environ.get(name.upper()) or shutil.which(name)
    if not path:
        stop(f"{name} is not on the PATH (or in {name.upper()}).")
    return path


def clock(t):
    tenths = round(t * 10)
    return f"{tenths // 600}:{tenths % 600 / 10:04.1f}"


def pct(share):
    return f"{100 * share:.0f} %"


@dataclass
class Gate:
    """What one gate measured, what is wrong and what is worth a look: (where, why) pairs."""

    says: str = ""
    measured: dict = field(default_factory=dict)
    fails: list = field(default_factory=list)
    warns: list = field(default_factory=list)

    def fail(self, where, why):
        self.fails.append((where, why))

    def warn(self, where, why):
        self.warns.append((where, why))


# --------------------------------------------------------------------------------------------- file


@dataclass(frozen=True)
class Probe:
    codec: str
    pix_fmt: str
    width: int
    height: int
    fps: float
    seconds: float
    size: int
    fast: bool
    sound: bool
    sound_late: float  # seconds the sound starts after the picture


def number(text, default=0.0):
    try:
        top, _, low = str(text).partition("/")
        return float(top) / float(low or 1)
    except (ValueError, ZeroDivisionError):
        return default


def faststart(path):
    """True when the index (moov) comes before the media (mdat), so a player starts before the whole file is there."""
    with open(path, "rb") as f:
        while len(head := f.read(8)) == 8:
            size, kind = int.from_bytes(head[:4], "big"), head[4:]
            if kind in (b"moov", b"mdat"):
                return kind == b"moov"
            skip = int.from_bytes(f.read(8), "big") - 16 if size == 1 else size - 8
            if skip < 0:
                return False
            f.seek(skip, 1)
    return False


def probe(path):
    r = subprocess.run([tool("ffprobe"), "-v", "error", "-show_streams", "-show_format", "-of", "json", path],
                       capture_output=True, text=True, timeout=120)
    if r.returncode != 0:
        stop(f"{path} is not a readable video: {r.stderr.strip()[-300:]}")
    data = json.loads(r.stdout)
    streams = data.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not video:
        stop(f"{path} has no picture.")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    return Probe(codec=video.get("codec_name", "?"), pix_fmt=video.get("pix_fmt", "?"),
                 width=int(video.get("width") or 0), height=int(video.get("height") or 0),
                 fps=number(video.get("avg_frame_rate")) or number(video.get("r_frame_rate")),
                 seconds=number(video.get("duration")) or number(data.get("format", {}).get("duration")),
                 size=os.path.getsize(path), fast=faststart(path), sound=audio is not None,
                 sound_late=number(audio.get("start_time")) - number(video.get("start_time")) if audio else 0.0)


def check_file(info, fmt, cover):
    g = Gate(f"{info.width}x{info.height} {info.codec} {info.pix_fmt}, {info.fps:.2f} fps, {info.seconds:.1f} s, "
             f"{info.size / 1048576:.1f} MB, {'faststart' if info.fast else 'no faststart'}",
             {"width": info.width, "height": info.height, "codec": info.codec, "pix_fmt": info.pix_fmt,
              "fps": round(info.fps, 3), "seconds": round(info.seconds, 2), "bytes": info.size, "faststart": info.fast})
    if (info.width, info.height) != (fmt.width, fmt.height):
        g.fail("size", f"it is {info.width}x{info.height}; it must be {fmt.width}x{fmt.height}")
    if info.codec != "h264" or info.pix_fmt != "yuv420p":
        g.fail("codec", f"it is {info.codec} {info.pix_fmt}; encode with -c:v libx264 -pix_fmt yuv420p")
    if min(abs(info.fps - 30), abs(info.fps - 60)) > 0.1:
        g.fail("frame rate", f"it is {info.fps:.2f} fps; render at 30 or 60")
    if not info.fast:
        g.fail("faststart", "the index is at the end of the file; add -movflags +faststart")
    low, high = fmt.seconds
    if not low - LENGTH_SLACK <= info.seconds <= high + LENGTH_SLACK:
        g.fail("length", f"it runs {info.seconds:.1f} s; it must run {low:.0f} to {high:.0f} s")
    if info.size > fmt.max_bytes:
        g.fail("weight", f"it is {info.size / 1048576:.1f} MB; at most {fmt.max_bytes // 1048576} MB shows in a preview")
    if cover:
        check_cover(g, cover, fmt)
    return g


def check_cover(g, cover, fmt):
    try:
        from PIL import Image, ImageStat
    except ImportError:
        stop("--cover needs Pillow: run this with OMA's own python3.")
    try:
        with Image.open(cover) as image:
            w, h = image.size
            contrast = max(ImageStat.Stat(image.convert("RGB")).stddev)
    except OSError as e:
        g.fail("cover", f"{cover} is not a readable picture ({e})")
        return
    g.measured["cover"] = {"width": w, "height": h, "contrast": round(contrast, 1)}
    if abs(w / h - fmt.width / fmt.height) > 0.02 or min(w, h) < 640:
        g.fail("cover", f"it is {w}x{h}; make it {fmt.width}x{fmt.height}")
    if contrast < 4:
        g.fail("cover", "it is one flat colour")


# --------------------------------------------------------------------------------------------- sound

RATE = 16000
MUSIC = re.compile(r"\b(music|tracks?|songs?|score|soundtrack|bed|bgm)\b", re.I)
NO_MUSIC = re.compile(r"\b(no|without( any)?)\s+(\w+\s+){0,2}(music|track|song|soundtrack)\b|"
                      r"\bmusic\b\W*(none|no|n/a|tbd|missing|unknown)\b(?! (attribution|credit))|\btodo\b", re.I)
FILLER = re.compile(r"\b(and|the|for|from|with|used|free|royalty|licen[cs]ed?|source|background|sound|sounds|effects?|"
                    r"https?|www|com|file|link|credits?|by|video|film)\b", re.I)


def names_music(text):
    """True when a line about the music also says which music: a title, an artist, a file or how it was made."""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for i, line in enumerate(lines):
        if not MUSIC.search(line):
            continue
        if line.startswith("#") and i + 1 < len(lines):  # a heading: the name is on the next line
            line += " " + lines[i + 1].lstrip("#")
        if not NO_MUSIC.search(line) and re.search(r"[^\W\d_]{3,}", FILLER.sub(" ", MUSIC.sub(" ", line))):
            return True
    return False


def listen(path):
    """(integrated LUFS, true peak dBTP, loudness in dBFS of every tenth of a second), from one pass over the sound."""
    step = RATE // 10 * 2 * 2  # a tenth of a second of 16-bit stereo
    levels = []
    with tempfile.TemporaryFile() as log:
        cmd = [tool("ffmpeg"), "-hide_banner", "-nostats", "-i", path, "-map", "0:a:0", "-af",
               f"ebur128=peak=true:framelog=quiet,aresample={RATE}", "-ac", "2", "-f", "s16le", "-"]
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=log) as p:
            while chunk := p.stdout.read(step):
                pcm = np.frombuffer(chunk[:len(chunk) // 4 * 4], "<i2").reshape(-1, 2).astype(np.float64) / 32768
                if len(pcm):
                    levels.append(10 * np.log10(max(1e-12, float((pcm ** 2).mean(0).max()))))
        log.seek(0)
        said = log.read().decode("utf-8", "replace")
    if p.returncode != 0:
        stop(f"ffmpeg could not read the sound: {said[-300:]}")
    loud = re.findall(r"\bI:\s+(-?[\d.]+|-?inf|nan) LUFS", said)
    peak = re.findall(r"Peak:\s+(-?[\d.]+|-?inf|nan) dBFS", said)
    return (float(loud[-1]) if loud else -70.0), (float(peak[-1]) if peak else -120.0), levels


def runs(flags):
    """(first, after last) of every run of true flags."""
    edges = np.flatnonzero(np.diff(np.r_[False, np.asarray(flags, bool), False]))
    return [(int(a), int(b)) for a, b in edges.reshape(-1, 2)]


def silent_runs(levels, late, seconds):
    """(start, end) in seconds of every silent stretch over the picture's length, where no sound at all is silence."""
    quiet = [True] * max(0, round(late * 10)) + [v < SILENT_DB for v in levels]
    want = round(seconds * 10)
    quiet = (quiet + [True] * want)[:want]
    return [(a / 10, b / 10) for a, b in runs(quiet)]


def check_sound(path, info, credits):
    g = Gate()
    if not info.sound:
        g.says = "no sound stream"
        g.fail("whole film", "there is no sound: add licensed music and a few effects")
    else:
        check_level(g, path, info)
    if not os.path.isfile(credits):
        g.fail("CREDITS.md", f"{credits} does not exist; name the music, its source and its licence there")
        return g
    with open(credits, encoding="utf-8", errors="replace") as f:
        text = f.read()
    g.measured["credits_name_the_music"] = names_music(text)
    if not text.strip():
        g.fail("CREDITS.md", "it is empty; name the music, its source and its licence")
    elif not names_music(text):
        g.fail("CREDITS.md", 'it does not name the music: add a line such as Music: "Title" by Artist (link). Licence: ...')
    return g


def check_level(g, path, info):
    loud, peak, levels = listen(path)
    gaps = silent_runs(levels, info.sound_late, info.seconds)
    share = sum(b - a for a, b in gaps) / max(0.1, info.seconds)
    longest = max((b - a for a, b in gaps), default=0.0)
    g.says = f"{loud:.1f} LUFS, true peak {peak:.1f} dBTP, silent {pct(share)}, longest silence {longest:.1f} s"
    g.measured = {"lufs": loud, "true_peak": None if peak == float("-inf") else peak, "silent_share": round(share, 3),
                  "longest_silence": round(longest, 1)}
    if share > 0.95:
        g.fail("whole film", "the sound stream is silent: the music was not mixed in")
        return
    for a, b in gaps:
        if b - a > SILENT_RUN:
            g.fail(f"{clock(a)}-{clock(b)}", f"{b - a:.1f} s of silence; a breath is at most {SILENT_RUN} s")
    if share > SILENT_SHARE:
        g.fail("whole film", f"{pct(share)} of it is silent; at most {pct(SILENT_SHARE)}")
    low, high = LOUDNESS
    if not low <= loud <= high:
        g.fail("loudness", f"{loud:.1f} LUFS; it must sit between {low:.0f} and {high:.0f} (aim at -16)")
    if peak > TRUE_PEAK:
        g.fail("true peak", f"{peak:.1f} dBTP clips on phones; limit it to -1.5")


# --------------------------------------------------------------------------------------------- pictures

GREY = np.array([0.299, 0.587, 0.114], np.float32)


def halve(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


def soften(a):
    """A light blur: shrinking a frame leaves stair steps that a slow zoom would show as change."""
    a = np.pad(a, ((1, 1), (1, 1), (0, 0)), mode="edge")
    a = a[:-2] + 2 * a[1:-1] + a[2:]
    return (a[:, :-2] + 2 * a[:, 1:-1] + a[:, 2:]) / 16


class Picture:
    """One small frame: its colours, and its grey at full, half and quarter size for the fit."""

    def __init__(self, rgb):
        self.rgb = soften(rgb.astype(np.float32))
        grey = self.rgb @ GREY
        self.levels = (grey, halve(grey), halve(halve(grey)))
        self.blank = float(grey.std()) < 8


@lru_cache(maxsize=16)
def grid(shape):
    """The place of every pixel, from the middle of the frame."""
    h, w = shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    return x - (w - 1) / 2, y - (h - 1) / 2


def warp(img, fit, x, y, scale):
    """img seen through the fit (zoom, turn, shift). Returns the pixels and which of them the picture covers."""
    h, w = img.shape[:2]
    a, b, tx, ty = fit[:4]
    u = (1 + a) * x - b * y + tx / scale + (w - 1) / 2
    v = b * x + (1 + a) * y + ty / scale + (h - 1) / 2
    inside = (u >= 0) & (v >= 0) & (u <= w - 1) & (v <= h - 1)
    u, v = np.clip(u, 0, w - 1.001), np.clip(v, 0, h - 1.001)
    i, j = u.astype(np.int32), v.astype(np.int32)
    fu, fv = u - i, v - j
    flat, at = img.reshape((h * w,) + img.shape[2:]), j * w + i
    if img.ndim == 3:
        fu, fv = fu[..., None], fv[..., None]
    top = flat[at] * (1 - fu) + flat[at + 1] * fu
    return top * (1 - fv) + (flat[at + w] * (1 - fu) + flat[at + w + 1] * fu) * fv, inside


FIT_PLAN = ((2, 8, 24.0), (1, 5, 10.0), (0, 3, 6.0))  # (level, rounds, grey levels that count as a mismatch)
NO_FIT = (0.0, 0.0, 0.0, 0.0, 1.0, 0.0)  # zoom - 1, turn, shift x, shift y, gain, offset


def fit_still(one, two, start=NO_FIT):
    """The one zoom, turn, shift and brightness change of the whole frame that best turns `one` into `two`.

    Gauss-Newton from coarse to fine. Pixels that do not follow lose their say, so a thing moving over a still
    ground is left over instead of bending the fit."""
    p = np.array(start, np.float64)
    for level, rounds, loose in FIT_PLAN:
        a, b, scale = one.levels[level], two.levels[level], 2 ** level
        x, y = grid(b.shape)
        for _ in range(rounds):
            seen, inside = warp(a, p, x, y, scale)
            gy, gx = np.gradient(seen)
            rest = b - (p[4] * seen + p[5])
            say = inside / (1 + (rest / loose) ** 2) ** 2
            gx, gy = gx * p[4], gy * p[4]
            slopes = np.stack([gx * x + gy * y, gy * x - gx * y, gx / scale, gy / scale, seen / 100, np.ones_like(seen)], -1)
            slopes = slopes.reshape(-1, 6).astype(np.float64)
            pull = slopes * say.reshape(-1, 1)
            system = slopes.T @ pull
            system += np.diag(np.diag(system) * 1e-3 + 1e-3)
            move = np.linalg.solve(system, pull.T @ rest.reshape(-1).astype(np.float64))
            p += move / (1, 1, 1, 1, 100, 1)
            p[0], p[4] = min(1.0, max(-0.5, p[0])), min(4.0, max(0.1, p[4]))
            if abs(move[2]) + abs(move[3]) + (abs(move[0]) + abs(move[1])) * b.shape[0] * scale < 0.02:
                break
    return p


def travel(fit, pic):
    """How far the fit moves the frame's farthest corner, in short sides of the frame."""
    h, w = pic.levels[0].shape
    x, y = np.array([-w, w, w, -w]) / 2, np.array([-h, -h, h, h]) / 2
    a, b, tx, ty = fit[:4]
    return float(np.hypot(a * x - b * y + tx, b * x + a * y + ty).max()) / min(w, h)


def spread_max(a):
    """The largest value among each pixel's neighbours."""
    a = np.maximum(a, np.maximum(np.roll(a, 1, 0), np.roll(a, -1, 0)))
    return np.maximum(a, np.maximum(np.roll(a, 1, 1), np.roll(a, -1, 1)))


def left_over(one, two, fit, loose=0.6):
    """(share of the frame that differs after the fit, share of the frame both pictures cover)."""
    grey = two.levels[0]
    x, y = grid(grey.shape)
    seen, inside = warp(one.rgb, fit, x, y, 1)
    gy, gx = np.gradient(grey)
    allowed = 12 + loose * spread_max(np.maximum(abs(gx), abs(gy)))  # half a pixel of misfit at an edge is not a change
    differs = (np.abs(two.rgb - (fit[4] * seen + fit[5])).max(-1) > allowed) & inside
    h, w = grey.shape
    blocks = (h // BLOCK, BLOCK, w // BLOCK, BLOCK)
    covered = inside.reshape(blocks).mean((1, 3)) > 0.5
    changed = differs.reshape(blocks).mean((1, 3)) > 0.12
    return float((changed & covered).sum() / max(1, covered.sum())), float(covered.mean())


def differs(one, two, starts=(NO_FIT,)):
    """How much of the frame no single camera move explains: the best of the fits from each start."""
    if np.abs(one.rgb - two.rgb).max() <= 12:
        return 0.0, 1.0, np.array(NO_FIT)
    best = None
    for start in starts:
        fit = fit_still(one, two, start)
        share, cover = left_over(one, two, fit)
        share = share if cover > 0.5 else 1.0  # a fit that pushes the picture out of the frame explains nothing
        if best is None or (share, -cover) < (best[0], -best[1]):
            best = (share, cover, fit)
        if share < ALIVE:
            break
    return best


def dissolves(one, two, between):
    """True when the pictures between two stills are only mixes of the two: a crossfade, not motion."""
    if differs(one, two)[0] < NEW:
        return False
    a, b = one.levels[0], two.levels[0]
    sides = np.stack([a.ravel(), b.ravel(), np.ones(a.size, np.float32)], 1).astype(np.float64)
    left, mixed = [], 0
    for pic in between:
        mix = np.linalg.lstsq(sides, pic.levels[0].ravel().astype(np.float64), rcond=None)[0]
        left.append(float((pic.levels[0].ravel() - sides @ mix).std()))
        mixed += min(mix[0], mix[1]) > 0.15  # both pictures show at once: a quick swap of the two is no crossfade
    return mixed >= 2 and max(left) < MIX * float((a - b).std())


# --------------------------------------------------------------------------------------------- composition

CELL = 4  # pixels: the frame is mapped in cells this size
EDGE = 1.5  # grey levels a pixel: a smooth gradient changes less, a photo, a product's shading or words change more
INK = 80  # grey levels: a flat colour this far from the ground is a shape, a pale card on a pale ground is not
THICK = 10  # cells: a picture is at least this wide and high; a line of words or a row of small things is not
LOOK = FPS // 4  # the composition is read from every second frame


def slide(m, size, pick):
    """`pick` (all or any) over every size x size window of a map."""
    m = pick([m[i:len(m) - size + 1 + i] for i in range(size)])
    return pick([m[:, i:m.shape[1] - size + 1 + i] for i in range(size)])


def without_thin(m, size):
    """The map without anything thinner than `size` cells: outlines, stripes, small words."""
    return slide(np.pad(slide(m, size, np.logical_and.reduce), size - 1), size, np.logical_or.reduce)


def without_gaps(m, size):
    return slide(slide(np.pad(m, size - 1), size, np.logical_or.reduce), size, np.logical_and.reduce)


def ground(colours):
    """The colour most of these cells share."""
    bins = (colours // 32).astype(np.int32) @ (64, 8, 1)
    return np.median(colours[bins == np.bincount(bins).argmax()], axis=0)


def detail(rgb, colours):
    """Which cells of a frame hold a picture or words. Flat colour, a smooth gradient and a lone line are empty.

    A flat shape that stands out strongly from the ground counts: the strokes of big type are flat too."""
    a = soften(rgb.astype(np.float32))
    down = np.abs(np.diff(a, axis=0, append=a[-1:])).max(-1)
    across = np.abs(np.diff(a, axis=1, append=a[:, -1:])).max(-1)
    h, w = colours.shape[:2]
    busy = (np.maximum(down, across) > EDGE).reshape(h, CELL, w, CELL).mean((1, 3)) > 0.3
    if not busy.all():
        ink = np.abs(colours - ground(colours[~busy])).max(-1) > INK
        busy |= without_gaps(ink, 6)  # the lines of a block of big type belong together
    return without_thin(without_gaps(busy, 3), 2)


def is_flat(rgb):
    """True when the frame is one flat colour, with next to nothing on it."""
    h, w = (n // CELL for n in rgb.shape[:2])
    colours = rgb.reshape(h, CELL, w, CELL, 3).mean((1, 3)).reshape(-1, 3)
    return float((np.abs(colours - ground(colours)).max(-1) > FLAT).mean()) < BARE


def outline(pic):
    """Where the shapes of a frame have their edges, at half its size. Their colours do not matter."""
    down = np.abs(np.diff(pic.rgb, axis=0, append=pic.rgb[-1:])).max(-1)
    across = np.abs(np.diff(pic.rgb, axis=1, append=pic.rgb[:, -1:])).max(-1)
    edge = np.maximum(down, across) > OUTLINE
    h, w = edge.shape
    return edge.reshape(h // 2, 2, w // 2, 2).any((1, 3))


def pieces(m):
    """(cells, top, left, bottom, right) of every connected piece of a map."""
    left, out = m.copy(), []
    for start in zip(*(v.tolist() for v in np.nonzero(m))):
        if not left[start]:
            continue
        left[start], todo, seen = False, [start], []
        while todo:
            y, x = todo.pop()
            seen.append((y, x))
            for at in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= at[0] < m.shape[0] and 0 <= at[1] < m.shape[1] and left[at]:
                    left[at] = False
                    todo.append(at)
        ys, xs = zip(*seen)
        out.append((len(seen), min(ys), min(xs), max(ys) + 1, max(xs) + 1))
    return out


@dataclass(frozen=True)
class Look:
    """The composition of one frame."""

    used: float  # share of the frame that holds a picture or words
    thirds: tuple  # the same for the top, middle and bottom third
    area: float  # the largest picture: its share of the frame, how far it spans the width or height, and its box
    span: float
    box: tuple
    arrangement: np.ndarray = field(repr=False)  # how full each part of the frame is, in 4 x 4 cells
    colours: np.ndarray = field(repr=False)  # the mean colour of every cell

    @property
    def size(self):
        return self.area * self.span

    @property
    def small(self):
        """The largest picture is small and most of the frame around it is empty."""
        return self.size < SMALL and 1 - self.used > EMPTY


def look(rgb):
    h, w = (n // CELL for n in rgb.shape[:2])
    colours = rgb.reshape(h, CELL, w, CELL, 3).mean((1, 3))
    m = detail(rgb, colours)
    cells, top, left, bottom, right = max(pieces(without_thin(m, THICK)), default=(0, 0, 0, 0, 0))
    return Look(used=float(m.mean()), thirds=tuple(float(m[h * i // 3:h * (i + 1) // 3].mean()) for i in range(3)),
                area=cells / m.size, span=max((right - left) / w, (bottom - top) / h), box=(top, left, bottom, right),
                arrangement=m[:h // 4 * 4, :w // 4 * 4].reshape(h // 4, 4, w // 4, 4).mean((1, 3)),
                colours=colours.astype(np.uint8))


def overlap(one, two):
    """How alike two arrangements are, from 0 to 1."""
    return float(np.minimum(one, two).sum() / max(1e-6, np.maximum(one, two).sum()))


def replaced(one, two):
    """True when much of the frame and of what stands around its picture is new: one scene has made way for the next.

    A product that changes its colour under the same words is still one scene."""
    changed = np.abs(one.colours.astype(np.int16) - two.colours).max(-1) > 12
    held = np.kron(np.maximum(one.arrangement, two.arrangement) > 0.25, np.ones((4, 4), bool))
    held = np.pad(held, [(0, n - k) for n, k in zip(changed.shape, held.shape)])
    around = held.copy()
    top, left, bottom, right = two.box
    around[top:bottom, left:right] = False
    return all(changed[part].mean() > least for part, least in ((held, 0.3), (around, 0.25)) if part.any())


# --------------------------------------------------------------------------------------------- watching

REACH = FPS // 4  # a moment is judged from a quarter second before it to a quarter second after it
CUT = 0.08  # this much of the frame changes in one step, between two calm steps
SAME_COVER = 0.6  # two pictures that share less of the frame than this are two framings
DISSOLVE = 2 * FPS  # frames a crossfade between two stills lasts at most
SETTLE = FPS  # frames a large change may take before the picture it ends on is counted
KEPT = 24  # different pictures remembered for comparison


@dataclass(frozen=True)
class Moment:
    time: float
    moved: float  # share of the frame that moved on its own
    travel: float  # how far the whole frame was zoomed, panned or turned in half a second, in short sides
    dissolve: bool = False  # part of a crossfade from one still to the next
    stands: bool = False  # nothing moves, or an edge creeps so slowly that nobody sees it

    @property
    def still(self):
        return self.dissolve or (self.moved < ALIVE and self.travel < FAST)


class Watch:
    """Sees a film one small frame at a time and keeps only what it measured."""

    def __init__(self):
        self.count = 0
        self.ring = {}
        self.steps = []
        self.paths = []  # the whole-frame move of each step
        self.cuts = set()
        self.moments = []
        self.held = None  # the picture of the last still moment
        self.burst = []  # the pictures since then
        self.first = None
        self.opening = 0.0
        self.shown = None  # the picture on screen since the last change
        self.fit = NO_FIT
        self.settling = None  # the frame a large change began at, while it still runs
        self.changes = []  # frames where something new filled part of the picture
        self.kept = []  # different pictures: [Picture, frames on screen]
        self.current = 0
        self.other = 0  # frames on screen of pictures past KEPT
        self.pictures = 0
        self.looks = []  # the composition of every LOOK-th frame
        self.outlines = []  # and where its shapes have their edges
        self.gaps = []  # (start, end) in seconds of every flat, empty stretch

    def see(self, rgb):
        i, pic = self.count, Picture(rgb)
        if i % LOOK == 0:
            self.looks.append(look(rgb))
            self.outlines.append(outline(pic))
        self.ring[i] = pic
        share, _, path = differs(self.ring[i - 1], pic) if i else (0.0, 1.0, np.array(NO_FIT))
        self.steps.append(share)
        self.paths.append(path)
        self.count += 1
        if i >= 1:
            self._cut(i - 1, self.steps[i])
        if i >= REACH + 1:
            self._moment(i - REACH - 1, i - 1)
        if self.first is None or self.first.blank:  # a fade up from black is not a change
            self.first = self.shown = pic
        elif not self.kept:
            self._keep(pic)
        else:
            self._change(i, pic)
        self.ring.pop(i - 2 * REACH - 2, None)

    def end(self):
        last = self.count - 1
        if last >= 1:
            self._cut(last, 0.0)
        for i in range(max(0, last - REACH), self.count):
            self._moment(i, last)

    def _cut(self, i, after):
        around = max(self.steps[i - 1] if i else 0.0, after)
        if self.steps[i] >= CUT and self.steps[i] > 3 * around:
            self.cuts.add(i)

    def _moment(self, i, last):
        low, high = i, i
        while low > max(0, i - REACH) and low not in self.cuts:
            low -= 1
        while high < min(last, i + REACH) and high + 1 not in self.cuts:
            high += 1
        # a fast pan is too far to find from nothing, so the second try starts from the steps in between, added up
        far = sum((p - NO_FIT for p in self.paths[low + 1:high + 1]), np.array(NO_FIT))
        moved, _, fit = differs(self.ring[low], self.ring[high], (NO_FIT, far))
        creeps = left_over(self.ring[low], self.ring[high], NO_FIT, CREEP)[0]
        self.moments.append(Moment(i / FPS, moved, travel(fit, self.ring[i]) * FPS / 2 / max(1, high - low),
                                   stands=creeps < ALIVE))
        if not self.moments[-1].still:
            if len(self.burst) <= DISSOLVE:
                self.burst.append(self.ring[i])
            return
        n = len(self.burst)
        if self.held and 0 < n <= DISSOLVE and dissolves(self.held, self.ring[i], self.burst):
            self.moments[-1 - n:-1] = [replace(m, dissolve=True) for m in self.moments[-1 - n:-1]]
        self.held, self.burst = self.ring[i], []

    def _change(self, i, pic):
        if i <= OPENING * FPS:
            self.opening = max(self.opening, differs(self.first, pic)[0])
        if self.settling is not None:
            self.shown, self.fit = pic, NO_FIT
            if self.steps[i] < NEW / 3 or i - self.settling >= SETTLE:
                self.settling = None
                self._keep(pic)
            else:
                self._stay()
            return
        share, cover, self.fit = differs(self.shown, pic, (self.fit, NO_FIT))
        if share >= NEW or cover < SAME_COVER:
            self.changes.append(i)
            self.settling = i
            self.shown, self.fit = pic, NO_FIT
        self._stay()

    def _stay(self):
        if self.current is None:
            self.other += 1
        else:
            self.kept[self.current][1] += 1

    def _keep(self, pic):
        """Count the picture the film has settled on, as a new one or as one seen before."""
        for n, (old, _) in enumerate(self.kept):
            share, cover, _ = differs(old, pic)
            if share < NEW and cover >= SAME_COVER:
                self.current = n
                break
        else:
            self.pictures += 1
            self.current = len(self.kept) if len(self.kept) < KEPT else None
            if self.current is not None:
                self.kept.append([pic, 0])
        self._stay()

    @property
    def seconds(self):
        return self.count / FPS


def frames(path, info, pick, times=1, limit=()):
    """The frames that the filter `pick` leaves, one by one, at the small size or `times` it."""
    side = LONG_SIDE / max(info.width, info.height)
    w, h = (max(32, round(v * side / BLOCK) * BLOCK) * times for v in (info.width, info.height))
    size = w * h * 3
    with tempfile.TemporaryFile() as log:
        cmd = [tool("ffmpeg"), "-v", "error", "-threads", "2", *limit, "-i", path, "-map", "0:v:0", "-vf",
               f"{pick},scale={w}:{h}:flags=area,format=rgb24", "-fps_mode", "passthrough", "-f", "rawvideo", "-"]
        with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=log) as p:
            while len(frame := p.stdout.read(size)) == size:
                yield np.frombuffer(frame, np.uint8).reshape(h, w, 3)
        log.seek(0)
        said = log.read().decode("utf-8", "replace")
    if p.returncode != 0:
        stop(f"ffmpeg could not read the picture: {said[-300:]}")


def find_gaps(path, info):
    """Every stretch of flat, empty frames. A gap is shorter than the steps of the watch, so this reads every frame."""
    empty = [is_flat(rgb) for rgb in frames(path, info, "null")]
    return [(a / info.fps, b / info.fps) for a, b in runs(empty) if (b - a) / info.fps > GAP]


def watch(path, info):
    film = Watch()
    for rgb in frames(path, info, f"fps={FPS}"):
        film.see(rgb)
    if film.count < 2:
        stop(f"{path} has fewer than two frames to look at.")
    film.end()
    film.gaps = find_gaps(path, info)
    return film


# --------------------------------------------------------------------------------------------- the picture gates


def still_runs(film):
    """(start, end, moved as a whole) of every stretch inside one shot where nothing moves on its own."""
    out = []
    for a, b in runs([m.still and not m.dissolve for m in film.moments]):
        marks = [a] + [c for c in sorted(film.cuts) if a < c < b] + [b]
        for lo, hi in zip(marks, marks[1:]):
            out.append((lo / FPS, hi / FPS, sum(m.travel > 0.002 for m in film.moments[lo:hi]) * 2 > hi - lo))
    return out


def check_motion(film):
    stills = still_runs(film)
    share = sum(m.still for m in film.moments) / film.count
    longest = max((b - a for a, b, _ in stills), default=0.0)
    moved = sorted(m.moved for m in film.moments)
    g = Gate(f"still or only zoomed {pct(share)} of the film (at most {pct(STILL_SHARE)}), longest {longest:.1f} s "
             f"(at most {STILL_RUN:.1f} s)",
             {"still_share": round(share, 3), "longest_still": round(longest, 2), "cuts": len(film.cuts),
              "median_moved": round(moved[len(moved) // 2], 4)})
    long = [s for s in stills if s[1] - s[0] > STILL_RUN]
    if share > STILL_SHARE:
        g.fail("whole film", f"{pct(share)} of it is a still picture; at most {pct(STILL_SHARE)}. Zooming or panning a "
                             "still is not motion: move the parts of the picture")
        long = long or sorted(stills, key=lambda s: s[0] - s[1])[:3]
    for a, b, travelled in long[:12]:
        what = "one still picture, only zoomed, panned or faded" if travelled else "nothing moves at all"
        g.fail(f"{clock(a)}-{clock(b)}", f"{b - a:.1f} s: {what}")
    note_holds(g, film)
    return g


def note_holds(g, film):
    """Warn about a closing or a long moment in which hardly anything moves, even when a slow swell hides it."""
    stands = [m.stands for m in film.moments]
    g.measured["standing_share"] = round(sum(stands) / max(1, len(stands)), 3)
    for a, b in runs(stands):
        marks = [a] + [c for c in sorted(film.cuts) if a < c < b] + [b]
        for lo, hi in zip(marks, marks[1:]):
            long, last = (hi - lo) / FPS, hi == len(stands)
            if last and long >= CLOSING_HOLD:
                g.warn(f"{clock(lo / FPS)}-{clock(hi / FPS)}", f"the closing hardly moves for its last {long:.1f} s; a slow "
                                                               "swell does not count")
            elif long > HOLD:
                g.warn(f"{clock(lo / FPS)}-{clock(hi / FPS)}", f"hardly anything moves for {long:.1f} s")


def check_pace(film):
    times = [i / FPS for i in film.changes]
    marks = [0.0] + times + [film.seconds]
    waits = [(b - a, a, b) for a, b in zip(marks, marks[1:])]
    rate, wait = len(times) * 60 / film.seconds, max(waits)[0]
    g = Gate(f"{len(times)} changes in {film.seconds:.1f} s = {rate:.0f} a minute (at least {CHANGES_A_MINUTE:.0f}), "
             f"longest wait {wait:.1f} s (at most {WAIT:.1f} s), {pct(film.opening)} of the frame changes in the first "
             f"{OPENING:.0f} s",
             {"changes": len(times), "per_minute": round(rate, 1), "longest_wait": round(wait, 2),
              "opening_change": round(film.opening, 3), "change_times": [round(t, 1) for t in times]})
    if rate < CHANGES_A_MINUTE:
        g.fail("whole film", f"{rate:.0f} changes a minute; at least {CHANGES_A_MINUTE:.0f}: bring something new on screen "
                             f"every {60 / CHANGES_A_MINUTE:.0f} s or sooner")
    for length, a, b in waits:
        if length > WAIT:
            g.fail(f"{clock(a)}-{clock(b)}", f"{length:.1f} s with nothing new on screen; at most {WAIT:.1f} s")
    if film.opening < OPENING_CHANGE:
        g.fail(f"{clock(0)}-{clock(OPENING)}", "nothing visible happens in the opening; start with the action")
    return g


def check_variety(film):
    longest = max((n for _, n in film.kept), default=0) / film.count
    g = Gate(f"{film.pictures} different pictures (at least {PICTURES}), one of them takes {pct(longest)} of the film "
             f"(at most {pct(ONE_PICTURE)})", {"pictures": film.pictures, "one_picture_share": round(longest, 3)})
    if film.pictures < PICTURES:
        g.fail("whole film", f"{film.pictures} different pictures; at least {PICTURES}: change the framing, the subject or "
                             "the place")
    if longest > ONE_PICTURE:
        g.fail("whole film", f"the same picture is on screen {pct(longest)} of the time; at most {pct(ONE_PICTURE)}")
    return g


# --------------------------------------------------------------------------------------------- the composition gates

STEP = LOOK / FPS  # seconds between two looks
THIRDS = ("top", "middle", "bottom")


def joined(flags):
    """The runs of true flags, where a single false one does not end a run."""
    out = []
    for a, b in runs(flags):
        if out and a - out[-1][1] <= 1:
            a = out.pop()[0]
        out.append((a, b))
    return out


def stretch(film, a, b):
    return f"{clock(a * STEP)}-{clock(min(film.seconds, b * STEP))}"


def check_framing(film, vertical):
    looks = film.looks
    empty, share = float(np.median([1 - v.used for v in looks])), float(np.mean([v.small for v in looks]))
    thirds = {name: np.array([v.thirds[n] for v in looks]) for n, name in enumerate(THIRDS)}
    bare = {name: float((used < BARE).mean()) for name, used in thirds.items()}
    g = Gate(f"the picture is small {pct(share)} of the time (at most {pct(SMALL_SHARE)}, {SMALL_RUN:.1f} s at once), "
             f"the usual frame is {pct(empty)} empty, a third of it has nothing in it {pct(max(bare.values()))} of the "
             f"time (at most {pct(BARE_SHARE)})",
             {"small_share": round(share, 3), "empty": round(empty, 3),
              "bare_thirds": {name: round(v, 3) for name, v in bare.items()},
              "sparse_thirds": {name: round(float((used < SPARSE).mean()), 3) for name, used in thirds.items()},
              "picture_sizes": [round(v.size, 3) for v in looks]})
    for a, b in film.gaps:
        note = g.fail if b - a > LONG_GAP else g.warn
        note(f"{clock(a)}-{clock(b)}", f"an empty frame for {b - a:.2f} s: bring the next picture in while the last one leaves")
    note = g.fail if vertical else g.warn
    note_small(film, share, note)
    for name, used in thirds.items():
        if bare[name] > BARE_SHARE:
            note("whole film", f"the {name} third has nothing in it {pct(bare[name])} of the time; at most "
                               f"{pct(BARE_SHARE)}")
        sparse = [r for r in joined(used < SPARSE) if (r[1] - r[0]) * STEP > SPARSE_RUN]
        if sparse:
            g.warn(", ".join(stretch(film, a, b) for a, b in sparse[:8]), f"the {name} third is almost empty")
    return g


def note_small(film, share, note):
    """Name every stretch in which the picture is small, or the longest ones when only their sum is too much."""
    small = joined([v.small for v in film.looks])
    long = [r for r in small if (r[1] - r[0]) * STEP > SMALL_RUN]
    if share > SMALL_SHARE:
        note("whole film", f"the picture is small {pct(share)} of the time; at most {pct(SMALL_SHARE)}")
        long = long or sorted(small, key=lambda r: r[0] - r[1])[:3]
    for a, b in long[:12]:
        area, empty = np.median([(v.area, 1 - v.used) for v in film.looks[a:b]], axis=0).tolist()
        largest = f"the largest picture covers {pct(area)} of the frame" if area else "no picture is large"
        note(stretch(film, a, b), f"{(b - a) * STEP:.1f} s: {largest} and {pct(empty)} of the frame is empty; let the "
                                  "product fill the frame")


@dataclass(frozen=True)
class Shot:
    """A frame of the opening at four times the small size."""

    grey: np.ndarray = field(repr=False)
    look: Look

    @property
    def box(self):
        """The largest picture, or the whole frame when nothing in it is large."""
        return self.look.box if self.look.area else (0, 0, *self.look.colours.shape[:2])

    def sharpness(self, box):
        """How steep the edges in a box of cells are against the same edges at a quarter of the size.

        Near 1 is crisp and 0.25 is blurred, but a real photo with a shallow focus is often under 0.4."""
        top, left, bottom, right = (v * CELL * 4 for v in box)
        part = self.grey[top:bottom, left:right].astype(np.float32)
        steep = [float(np.percentile(np.hypot(np.diff(a, axis=0)[:, :-1], np.diff(a, axis=1)[:-1]), 99.5))
                 for a in (part, halve(halve(part)))]
        return steep[0] / max(1.0, steep[1])

    def shows(self, other, box):
        """True when both frames have the same picture in this box, sharp or not."""
        top, left, bottom, right = box
        a, b = (v.look.colours[top:bottom, left:right].astype(np.float32).ravel() for v in (self, other))
        a, b = a - a.mean(), b - b.mean()
        return float(a @ b) > 0.9 * float(np.sqrt((a @ a) * (b @ b)))


def focus(shots, own, i):
    """How sharp frame i's picture is against the sharpest frame that shows the same picture. 1 is as sharp."""
    shot = shots[i]
    same = [k for k in range(len(shots)) if k != i and shot.shows(shots[k], shot.box)]
    best = max((shots[k].sharpness(shot.box) for k in sorted(same, key=lambda k: -own[k])[:3]), default=0.0)
    return min(1.0, own[i] / max(1e-6, best))


def check_opening(path, info, vertical):
    every = max(1, round(info.fps / 15))
    shots = [Shot((rgb @ GREY).astype(np.uint8), look(halve(halve(rgb.astype(np.float32)))))
             for rgb in frames(path, info, f"select=not(mod(n\\,{every}))", 4, ("-t", str(OPENING_LOOK)))]
    if not shots:
        stop(f"{path} has no first frame.")
    own = [shot.sharpness(shot.box) for shot in shots]
    sharp, first = [focus(shots, own, i) for i in range(len(shots))], shots[0].look
    g = Gate(f"the first frame is {pct(1 - first.used)} empty, its largest picture covers {pct(first.area)}, and it is "
             f"{pct(sharp[0])} as sharp as the same picture gets (at least {pct(SOFT)})",
             {"empty": round(1 - first.used, 3), "picture": round(first.area, 3), "picture_size": round(first.size, 3),
              "sharpness": round(sharp[0], 2), "lowest_sharpness": round(min(sharp), 2)})
    if first.used < BARE:
        g.fail(clock(0), "the first frame is blank; start on the picture, not on a fade")
    elif all(shot.look.small for shot in shots):
        note = g.fail if vertical else g.warn
        note(f"{clock(0)}-{clock(OPENING_LOOK)}", f"the opening picture covers {pct(first.area)} of the frame; open "
                                                  "on a large one")
    elif first.small:  # it grows or is still on its way in: that can be the hook
        g.warn(clock(0), f"the first frame's picture covers only {pct(first.area)} of the frame")
    if sharp[0] < SOFT and first.used >= BARE:
        g.fail(clock(0), f"the first frame is blurred: {pct(sharp[0])} as sharp as the same picture a moment later")
    for a, b in runs([v < SOFT for v in sharp]):
        if a:
            g.warn(f"{clock(a * every / info.fps)}-{clock(b * every / info.fps)}", "the picture is blurred here")
    return g


def scenes(looks):
    """(first look, after last, the look that stands for it) of every scene of a second or more."""
    second = round(1 / STEP)
    marks = [i for i in range(1, len(looks)) if replaced(looks[max(0, i - second // 2)], looks[i])]
    marks = [0] + [i for i, before in zip(marks, [-9] + marks) if i - before > 1] + [len(looks)]
    return [(a, b, looks[(a + b) // 2]) for a, b in zip(marks, marks[1:]) if b - a >= second]


def same_place(film):
    """(share of the film, stretches) in which the shapes of one frame stand at the same spot, in any colour.

    Two busy frames share edges by chance, so what chance explains is taken off first."""
    if not film.outlines:
        return 0.0, []
    lines = np.stack([m.ravel() for m in film.outlines]).astype(np.float32)
    near = np.stack([(spread_max(m)).ravel() for m in film.outlines]).astype(np.float32)
    drawn, luck = lines.sum(1), near.mean(1)
    found = lines @ near.T / np.maximum(1, drawn)[:, None]  # of each frame's outlines (rows), what every frame has there
    same = (found - luck) / np.maximum(1e-6, 1 - luck) > SAME_PLACE
    same[drawn < 0.01 * lines.shape[1]] = False  # too little on it to say where it stands
    best = same[int(same.sum(1).argmax())]
    return float(best.mean()), joined(best)


def check_layout(film, vertical):
    cast = scenes(film.looks)
    # a picture that fills the frame has no arrangement to repeat, and one that comes back is for the variety gate
    arranged = [s for s in cast if s[2].used < ARRANGED]
    alike = [[s for s in arranged if s is one or (replaced(one[2], s[2]) and overlap(
        one[2].arrangement, s[2].arrangement) >= SAME_LAYOUT)] for one in arranged]
    group = max(alike, key=lambda r: sum(b - a for a, b, _ in r), default=[])
    share = sum(b - a for a, b, _ in group) / len(film.looks)
    times = [stretch(film, a, b) for a, b, _ in group]
    g = Gate(f"{len(cast)} scenes, {len(group)} in one arrangement for {pct(share)} of the film (fails from "
             f"{LAYOUT_SCENES} scenes and {pct(LAYOUT_SHARE)})",
             {"scenes": len(cast), "same_layout": len(group), "same_layout_share": round(share, 3), "same_at": times})
    if len(group) >= LAYOUT_SCENES and share > LAYOUT_SHARE:
        note = g.fail if vertical else g.warn
        note(", ".join(times[:8]), f"{len(group)} scenes put the picture and the words in the same places; change the "
                                   "framing, the size or the side")
    place, stays = same_place(film)
    g.measured["same_place_share"] = round(place, 3)
    if place > PLACE_SHARE:
        g.warn(", ".join(stretch(film, a, b) for a, b in stays[:8]), f"one subject keeps its place for {pct(place)} of the "
               "film: show it from nearer, in a group or in use, unless this type of video keeps the frame on purpose")
    return g


# --------------------------------------------------------------------------------------------- pictures to look at

JOIN_FRAMES = 12  # pictures in the row of one change, every second frame of a film at 30 a second
JOINS_A_SHEET = 6
CLOSING_SECONDS = 3.0


def sheet(path, times, columns, height, out):
    """One picture of the frames at these times, row after row."""
    info = probe(path)
    picks = "+".join(f"eq(n\\,{min(round(t * info.fps), round(info.seconds * info.fps) - 1)})" for t in times)
    rows = -(-len(times) // columns)
    subprocess.run([tool("ffmpeg"), "-v", "error", "-y", "-i", path, "-vf",
                    f"select={picks},scale=-2:{height}:out_color_matrix=bt601:out_range=pc,format=yuvj420p,"
                    f"tile={columns}x{rows}:padding=6", "-fps_mode", "passthrough", "-frames:v", "1", "-q:v", "3", str(out)],
                   check=True, timeout=300)


def save_looks(path, folder):
    """Every change of scene frame by frame, and the closing: what two frames a second do not show."""
    info = probe(path)
    film = watch(path, info)
    os.makedirs(folder, exist_ok=True)
    step, half = 2 / 30, JOIN_FRAMES // 2
    joins = []
    # a cut that falls while the change before it still settles is no change of its own, so the cuts are added
    for at in sorted({i / FPS for i in film.cuts.union(film.changes)} | {(a + b) / 2 for a, b in film.gaps}):
        if not joins or at - joins[-1] > step * (half - 1):  # else the row before shows it too
            joins.append(at)
    for n in range(0, len(joins), JOINS_A_SHEET):
        part = joins[n:n + JOINS_A_SHEET]
        name = os.path.join(folder, f"joins-{n // JOINS_A_SHEET + 1}.jpg")
        for row, at in enumerate(part):
            first = min(max(0.0, at - step * half), info.seconds - step * JOIN_FRAMES)
            strip = os.path.join(folder, f".row-{row}.jpg")
            sheet(path, [first + step * k for k in range(JOIN_FRAMES)], JOIN_FRAMES, 320, strip)
        rows = [os.path.join(folder, f".row-{row}.jpg") for row in range(len(part))]
        stack = [a for r in rows for a in ("-i", r)]
        subprocess.run([tool("ffmpeg"), "-v", "error", "-y", *stack, "-filter_complex",
                        (f"vstack=inputs={len(rows)}" if len(rows) > 1 else "null"), "-frames:v", "1", "-q:v", "3", name],
                       check=True, timeout=120)
        for r in rows:
            os.remove(r)
        print(f"{name}: rows at {', '.join(clock(t) for t in part)}")
    start = max(0.0, info.seconds - CLOSING_SECONDS)
    name = os.path.join(folder, "closing.jpg")
    sheet(path, [start + (info.seconds - start) * k / 16 for k in range(16)], 8, 480, name)
    print(f"{name}: {clock(start)}-{clock(info.seconds)}")


# --------------------------------------------------------------------------------------------- the report


def report(gates, path, name, as_json):
    ok = not any(g.fails for g in gates.values())
    if as_json:
        print(json.dumps({"file": path, "format": name, "pass": ok,
                          "gates": {k: {"pass": not g.fails, "measured": g.measured,
                                        "fails": [{"at": at, "why": why} for at, why in g.fails],
                                        "warns": [{"at": at, "why": why} for at, why in g.warns]}
                                    for k, g in gates.items()},
                          "fails": [f"FAIL {k:<7} {at}: {why}" for k, g in gates.items() for at, why in g.fails],
                          "warns": [f"WARN {k:<7} {at}: {why}" for k, g in gates.items() for at, why in g.warns]},
                         indent=1, ensure_ascii=False))
        return ok
    for k, g in gates.items():
        print(f"{'FAIL' if g.fails else 'PASS'} {k:<7} {g.says}")
        for at, why in g.fails:
            print(f"     {'':<7} {at}: {why}")
        for at, why in g.warns:
            print(f"WARN {k:<7} {at}: {why}")
    failed = [k for k, g in gates.items() if g.fails]
    print(f"FAIL: {', '.join(failed)}. Fix these and render again." if failed else f"PASS: {path} is ready as a {name}.")
    return ok


def main(argv=None):
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("video")
    parser.add_argument("--format", choices=sorted(FORMATS))
    parser.add_argument("--looks", metavar="FOLDER", help="write pictures of every change of scene and of the closing")
    parser.add_argument("--credits", help="default: CREDITS.md beside the video")
    parser.add_argument("--cover", help="the cover picture, checked for shape and content")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    if not os.path.isfile(args.video):
        stop(f"{args.video} does not exist.")
    if args.looks:
        save_looks(args.video, args.looks)
        return
    if not args.format:
        parser.error("--format is needed: reel, short or youtube")
    fmt, info = FORMATS[args.format], probe(args.video)
    credits = args.credits or os.path.join(os.path.dirname(os.path.abspath(args.video)), "CREDITS.md")
    gates = {"file": check_file(info, fmt, args.cover), "sound": check_sound(args.video, info, credits)}
    film, vertical = watch(args.video, info), fmt is VERTICAL
    gates.update(motion=check_motion(film), pace=check_pace(film), variety=check_variety(film),
                 framing=check_framing(film, vertical), opening=check_opening(args.video, info, vertical),
                 layout=check_layout(film, vertical))
    sys.exit(0 if report(gates, args.video, args.format, args.json) else 1)


if __name__ == "__main__":
    main()
